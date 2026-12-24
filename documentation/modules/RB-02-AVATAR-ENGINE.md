# RB-02 — Avatar Engine

Status: domain persistence, authenticated owner-scoped API, human canonical-avatar constraint, optimistic profile updates and revision history implemented. Runtime verification remains pending; an initial owner-only WebGL face-mesh renderer is integrated into the browser world client.

## Purpose
An identity is the principal; an avatar is an embodiment owned by that principal. A human or artificial identity may own multiple avatars, with at most one non-archived default avatar.

## Domain
- Kinds: humanoid, creature, abstract and custom.
- Rig classes: humanoid, quadruped, none and custom. These are renderer-neutral classifications, not skeleton implementations.
- Lifecycle: draft → active → archived.
- Visibility: private, unlisted or public.
- Appearance: JSON object for semantic appearance parameters; executable content is forbidden.
- Asset manifest: logical asset references only. Binary meshes, textures, animations and audio require a later asset ingestion/storage pipeline.

## Persistence and operations
Migration 007 creates rb_avatars with restrictive identity ownership, owner-scoped key uniqueness, JSON object checks, lifecycle constraints, a partial unique index for one default avatar and a public discovery index.

Implemented repository operations: validate input; create for an active identity; find by ID; list by owner; select default; activate a draft; archive an avatar. Creation, default selection and lifecycle changes append audit events in the same database transaction.

Repository methods are persistence primitives, not authorization boundaries. A future application/API layer must derive actor identity from a validated session and enforce ownership or explicit permissions. Never trust actor IDs from request bodies.

## Application/API layer
The authenticated API derives the owner and actor exclusively from the active bearer session:
- POST /v1/avatars — create an avatar owned by the current identity.
- GET /v1/avatars — list the current identity's avatars.
- PATCH /v1/avatars/:id — update profile fields with mandatory expectedVersion.
- GET /v1/avatars/:id/revisions — retrieve up to 100 prior profile revisions.
- POST /v1/avatars/:id/default — select the default embodiment.
- POST /v1/avatars/:id/activate — activate a draft.
- DELETE /v1/avatars/:id — archive an embodiment.

Human identity constraint: migration 012 installs a database trigger preventing more than one non-archived avatar for a human identity. Artificial identities retain the multi-avatar capability. The constraint is enforced in PostgreSQL, not merely in the API. Existing duplicate human avatars, if any, are not silently deleted or merged; they require an explicit reconciliation before the migration is applied.

Profile updates use optimistic concurrency through expectedVersion. The previous profile snapshot is written to rb_avatar_revisions in the same transaction as the update and audit event. Asset manifests remain logical references, not uploaded binary assets.


## Face reconstruction worker

Owner-scoped status endpoint: `GET /v1/avatars/:avatarId/face-reconstructions/:reconstructionId`. It returns the processing status and the face profile only after it reaches the review stage; it never returns private source keys or signed source URLs. The private preview endpoint is `GET /v1/avatars/:avatarId/face-reconstructions/:reconstructionId/preview`; it requires the owning identity's active session and a `review_required` job, and returns a five-minute signed URL for the preview only. The owner-only asset endpoint `GET /v1/avatars/:avatarId/face-reconstructions/:reconstructionId/assets` returns five-minute signed URLs for the exact five validated assets (`headMesh`, `baseColor`, `normal`, `roughness`, `preview`) while the job is `review_required` or `completed`. It checks the active session, avatar ownership and reconstruction ownership; it returns no storage keys and never makes the bucket public. Explicit approval is `POST /v1/avatars/:avatarId/face-reconstructions/:reconstructionId/approve` with `{ expectedVersion }`. Approval locks the avatar and reconstruction, checks ownership/status/version, attaches the verified mesh/material manifest and reviewed face profile, records the prior avatar revision and audit event, and changes the reconstruction to `completed` in one database transaction. A stale avatar version or non-reviewable job is rejected; no provider output is published automatically. The owner must inspect the private preview and explicitly approve before any avatar asset is attached.

Migration 025 adds durable processing attempts, a five-minute lease, retry scheduling, an error code and a validated face profile column. Migration 026 adds a separate cleanup lease, bounded retry counter and cleanup error field; it also allows the source-deletion timestamp to be recorded without erasing the reconstruction's completed/review status. The worker claims one due job at a time with `FOR UPDATE SKIP LOCKED`, so multiple worker processes do not intentionally claim the same queued row. Expired processing leases can be reclaimed. Failed attempts are retried with backoff and the job becomes failed after three attempts.

Run the separate reconstruction process with `FACE_RECONSTRUCTION_WORKER_AUTOSTART=true npm run worker:face-reconstruction` after compiling. Run the independent source-retention process with `FACE_SOURCE_CLEANUP_AUTOSTART=true npm run worker:face-source-cleanup` after compiling. It only claims due jobs whose status is not `queued` or `processing`, so it will not remove images needed by an active reconstruction. It deletes each original object idempotently, retries failures with capped backoff (up to 20 attempts), and stores `source_deleted_at` only after all known source keys have been removed. If cleanup keeps failing, the row remains visible with `source_cleanup_error` for operational review. Configure `FACE_RECONSTRUCTION_PROVIDER_URL` (HTTPS only) and `FACE_RECONSTRUCTION_PROVIDER_KEY`, in addition to the private Supabase Storage settings. The worker generates five-minute signed read URLs and sends job metadata plus capture view, expression, MIME type, SHA-256 and byte count to `POST {provider-url}/v1/reconstruct`. The provider must return JSON with `profile` and `assets`; the profile must match schema version 1, the requested presentation style, include eyes/skin/geometry, valid iris/skin hex colors, mark coordinates/confidence in [0,1], and set `reviewRequired=true`. A valid result is saved as `review_required`, never auto-published. The validator additionally bounds geometry, skin material parameters, asymmetry, mark count/size/position/provenance, expression blendshape weights and supported view/expression labels. The asset manifest must contain exactly five descriptors: `headMesh` (GLB or glTF), `baseColor`, `normal`, `roughness` and `preview`; each descriptor includes a SHA-256, MIME type, byte count and a storage key under `face-reconstruction-results/<jobId>/`. Unknown assets, unsupported MIME types, unsafe paths and oversized files are rejected. Before a result can enter `review_required`, the worker downloads every declared object from the configured private bucket using bounded streaming reads and verifies the exact byte count, SHA-256 and binary signature. GLB files must have a valid glTF 2.0 header and container length; JSON glTF must be version 2.0 and cannot reference external network resources; PNG/JPEG/WebP/KTX2 assets must match their declared binary signatures. Objects larger than 100 MiB are rejected. This verifies integrity and basic container format, not that a mesh is visually correct, rigged, non-malicious at the decoder level, or free of malformed geometry; a sandboxed asset parser and render validation are still required before production use. Automated tests cover valid profiles, invalid marks, namespace escape, MIME rejection and presentation-style mismatch.

This repository now contains the worker orchestration and provider contract, not a face-generation model. A compatible HTTPS reconstruction provider must still be deployed and configured; until then, queued jobs remain queued. The worker does not claim that it generated a mesh or textures: `assets` is provider-supplied metadata and must be backed by separately verified private asset storage before avatar publication.

## WebGL face-mesh rendering integration

The browser world client now reads the approved reconstruction reference from the active owner's avatar manifest, requests the owner-scoped signed asset endpoint, downloads the private headMesh GLB without credentials, validates the GLB 2.0 container and the first triangle primitive's POSITION/index accessors, normalizes its bounds to the avatar head volume, and renders that mesh in place of the owner's provisional cube head. If the signed asset is absent, expired, unsupported or malformed, the renderer keeps the procedural head rather than blocking world entry. The browser does not receive source photographs or storage object keys.

Current limits: the renderer currently loads the first triangle primitive, POSITION, TEXCOORD_0 and optional NORMAL attributes, applies vertex-normal diffuse lighting, and applies approved baseColor, tangent-space normal and roughness maps (PNG/JPEG/WebP) when their required UV/normal/tangent attributes are present. Normal mapping is skipped safely if the GLB does not provide tangents; roughness uses the green channel. Index buffers preserve their GLB 8-, 16- or 32-bit component width; 32-bit indices require OES_element_index_uint, while 8-/16-bit meshes remain available on WebGL 1 without that extension. It does not yet apply the normal or roughness maps, face rigging/blendshapes, node transforms, skeletal animation or other avatars' approved meshes. The endpoint is owner-only, so the reconstructed face is currently visible only to its owner in their own client; shared-world distribution requires a separate consent-aware, moderation-aware public avatar asset delivery policy. GLB geometry is structurally checked in the browser but is not a substitute for server-side sandboxed parsing and render validation. Non-power-of-two base-color textures use linear filtering without mipmaps to remain WebGL 1 compatible; KTX2 is not decoded by this renderer.

## Personal likeness / face reconstruction
The target avatar-creation flow accepts a user-selected reference photograph and a self-selected visual presentation style: masculine, feminine or neutral. This is a rendering preference; the system must not infer sex, gender identity, age or other sensitive attributes from the photograph.

The user must explicitly consent before the image is stored or sent to a reconstruction provider. The original image is private and must never be exposed through public avatar manifests, world presence, social profiles or public asset URLs. The ingestion endpoint now requires an authenticated session and explicit versioned consent. It stores originals through a server-side Supabase Storage adapter, verifies the configured bucket reports public=false before upload, validates MIME signatures and enforces 10 MiB per image / 50 MiB per capture set. Malware/content scanning, image decoding and dimension limits, and encryption-policy verification still require implementation. Signed preview access is owner-scoped. Migration 026 and the separate cleanup worker now enforce scheduled deletion of original capture objects. Never store face embeddings unless a separately reviewed requirement and explicit consent justify it.

Migration 022 creates rb_avatar_face_reconstructions to track owner, avatar, presentation style, consent version/time, processing state, provider job reference, result manifest and source deletion lifecycle. One active reconstruction is permitted per avatar. Migration 023 makes the legacy single-source key nullable and adds rb_avatar_face_capture_assets: one private object-storage reference per captured view/expression, with MIME, SHA-256, byte count and capture time. The database limits each image to 10 MiB, each set to seven images and 50 MiB total, and prevents duplicate view/expression pairs. Source deletion is scheduled after 30 days by default. Migration 026 records retry state and a cleanup lease. The cleanup worker deletes the legacy source key (when present) and all multi-capture object keys from private storage, then records source_deleted_at while retaining capture metadata and reconstruction results. It does not delete approved head meshes, textures or preview assets.

Target pipeline: (1) user selects a humanoid avatar and uploads a clear front-facing image they have rights to use; (2) validate file signature, dimensions, size and content; (3) store the original privately and create a consent-bound record; (4) queue a replaceable face reconstruction / likeness-fitting provider; (5) generate a rig-compatible head mesh and texture/material assets; (6) return a private preview for owner approval; (7) attach versioned asset references only after approval; (8) delete the original according to retention policy or immediately on request.

Accuracy is a target, not a guarantee: pose, lighting, occlusion, image quality and provider capability affect likeness. The user must be able to correct or reject the preview. The provider, private storage, upload route, scanning, queue worker, mesh fitting and preview/approval UI are not yet integrated. No face reconstruction is claimed to be operational.

## High-fidelity digital likeness target
The target is a recognizable, riggable digital double, not a generic face filter. Preserve individual geometry and asymmetry, including forehead, cheekbones, jaw, chin, nose, lips, eyelids, eye spacing, brows, hairline and ear shape where captured. Preserve iris color and pattern, skin tone and undertone, pore detail, fine lines, freckles, moles, scars, birthmarks and other visible marks at their measured positions and relative scale. Do not invent marks to fill missing evidence.

### Capture protocol
A single selfie is insufficient to reconstruct hidden side geometry, expression-specific features or reliable proportions. The production capture experience must guide the user through at least four separate captures: (1) frontal face with a relaxed/serious neutral expression, (2) frontal natural smile or laugh, (3) left profile and (4) right profile. Recommended additional captures are left and right three-quarter views; a guided frown or gentle eye-squint may optionally capture expression-specific lines. The capture UI must show a live pose/expression guide and confirm each required shot before continuing.

Neutral and smiling captures serve different purposes. The neutral image establishes resting geometry and permanent marks; the smiling image captures the user's characteristic smile, mouth width and asymmetry, cheek lift, eye crinkle, nasolabial folds and other dynamic expression features. Profiles establish nose, forehead, lip, chin and jaw projection. The reconstruction must model expression-dependent creases separately from permanent wrinkles, scars, freckles, moles and birthmarks. It must not turn temporary smile lines into permanent skin marks or erase them from the smile animation. Preserve natural asymmetry rather than forcing a perfectly symmetrical face.

Use consistent diffuse lighting, no beauty filters, no sunglasses and minimal occlusion. Where supported, a short guided head-turn video can provide additional multi-view evidence. The user can manually add or correct small marks and details that the capture cannot resolve. Do not infer hidden anatomy or exact color from unreliable lighting.

### Reconstruction architecture
- Landmark and segmentation stage: face landmarks, facial region segmentation, hair/skin/eye masks and per-view quality scoring.
- Geometry stage: multi-view fitting to a parametric, topology-stable head mesh with identity-specific proportions, asymmetry and facial blendshapes. The head must remain animatable and compatible with the avatar rig.
- Appearance stage: physically based skin/eye/hair materials, high-resolution albedo and normal/displacement detail, micro-roughness and localized mark layers. Freckles, moles, scars and birthmarks are represented as editable localized texture/geometry details, not generic overlays.
- Eye stage: separate left/right eye geometry and iris textures, preserving the user's visible iris color and eye shape.
- Expression stage: fit a recognizable smile profile and facial blendshapes from neutral and smiling captures. Preserve mouth shape, smile asymmetry, cheek lift, eye crinkle and expression-dependent folds as animated geometry/deformation or expression-specific detail layers, not permanent painted wrinkles.
- Hair stage: hairline and color first; strand/groom representation can be added when the target device can render it, with a lower-cost card/mesh fallback.
- Runtime stage: LODs and texture budgets for mobile, desktop and XR; identical approved identity features across render tiers.
- Validation stage: owner-only turntable preview, lighting-neutral comparison views, detail editor and explicit approve/reject controls. No generated face is published to a shared world before approval.

### Technology selection policy
Use a replaceable provider adapter and benchmark candidate reconstruction models on the same consented capture set. Evaluate identity likeness, geometric fidelity, preservation of small marks, animation/rig compatibility, texture quality, latency, per-avatar cost, data residency, deletion guarantees and commercial licensing. Prefer a riggable parametric mesh plus PBR textures as the canonical avatar asset. Neural radiance fields or 3D Gaussian splats may be useful as capture references or visual previews, but must not be the sole canonical representation because the avatar needs a controllable skeleton, facial expressions, collision and real-time LODs. Do not hard-code a vendor before comparative evaluation.

### Detail confidence and correction
Every reconstructed attribute should retain provenance and a confidence score. Low-confidence details are flagged for owner correction instead of being silently fabricated. Permanent marks and expression-dependent lines must have separate classifications and provenance; each must be reviewable in neutral and smiling previews. The owner can adjust eye color, skin tone, marks, hairline and facial proportions in a private editor. Capture-derived appearance is not a biometric identity verification system and must never be used to authenticate the account holder.

### Device tiers
Generate a high-quality master head asset and device-specific optimized derivatives. Desktop/high-end XR may use dense geometry, high-resolution textures and strand hair; mobile uses baked detail, optimized topology, texture atlases and lower LODs. Optimization must preserve recognizable marks and eye color rather than deleting identity-defining features.

## Face reconstruction contracts and status
- Migrations 022–024 define private job and multi-image capture metadata; image bytes remain outside PostgreSQL.
- src/engines/avatar/face-capture-intake.ts implements a consent-bound intake service with an injected private-storage adapter. It validates required captures (front/neutral, front/smiling, left profile/neutral, right profile/neutral), unique view/expression pairs, 4–7 images, 10 MiB per image, 50 MiB total, JPEG/PNG/WebP signatures and SHA-256 hashes. It creates the job and capture metadata in one database transaction, audits creation and attempts to remove stored objects if persistence fails.
- The authenticated multipart endpoint is `POST /v1/avatars/:avatarId/face-captures`. It accepts `presentationStyle`, `consentAccepted=true`, `consentVersion=2026-12-v1`, and file fields `capture_front_neutral`, `capture_front_smiling`, `capture_profile_left_neutral`, `capture_profile_right_neutral`; optional fields are `capture_three_quarter_left_neutral`, `capture_three_quarter_right_neutral` and `capture_front_frowning`. It returns HTTP 202 with a queued reconstruction ID; queued means intake persisted, not that AI reconstruction has started.
- The Supabase Storage adapter requires `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and optionally `FACE_CAPTURE_PRIVATE_BUCKET` (default `private-face-captures`). It checks that the configured bucket exists and reports `public=false` before uploading. Create that bucket as private and keep the service-role key server-side only; never expose it to the browser.
- Supabase Storage is wired as the private object-storage provider. The bucket must already exist and be private; the server checks its privacy flag before upload. No malware scanner, image decoder/dimension validator, signed preview delivery or reconstruction worker is wired yet. Signature checks are not a substitute for content scanning.
- Types are defined in src/engines/avatar/face-reconstruction-types.ts, including capture view/expression contracts, smile features, expression-specific detail layers and seven-shot/50 MiB set limits.
- Minimum capture set: front/neutral, front/smiling, left profile/neutral and right profile/neutral. Three-quarter views and optional frown/eye-squint captures improve fitting; capture set limits are defined in the type contract.
- Implemented: private binary upload/storage adapter, provider worker contract, owner-only preview/approval API and source-retention cleanup worker. Deferred: malware/content scanning, full image decoding/dimension validation, actual face mesh fitting provider, interactive approval viewer, asset CDN, normal/roughness map application and full avatar rig/animation.
- Acceptance: explicit consent, private source image, validation and deletion controls; reconstructed likeness must be owner-previewed and approved before publication.

## Deferred
Avatar editor, renderer adapters (Unreal/Three.js), rig/skeleton formats, asset upload/scanning/CDN, animation pipeline, marketplace, cosmetics, ownership transfer, cross-platform compatibility, public asset moderation and RB-03 world instantiation.

## Acceptance criteria
1. Every avatar has an active identity owner at creation.
2. Avatar keys are unique per owner.
3. Only one non-archived default avatar can exist per identity.
4. Archived avatars cannot be selected as default.
5. Mutations and audit events commit atomically.
6. Binary asset storage is not implied by JSON manifests.
7. Public APIs must enforce session-derived authorization before exposure.

## Next milestone
Start RB-03 World Engine as a complete persistent-world vertical slice and define the runtime contract that instantiates the canonical avatar into a world.

### Facial rig y expresiones en el cliente 3D
El renderer WebGL interpreta los morph targets de posición (`POSITION`) incluidos en la primitiva facial GLB, valida su estructura y limita su cantidad a 16. Usa los nombres de `mesh.extras.targetNames` cuando están presentes y admite pesos externos mediante `faceExpressionWeights` en el estado del mundo. Si el proveedor incluye un target de parpadeo reconocible (`blink`, `eye_close`, `eyes_close` o `close_eyes`), el cliente ejecuta un parpadeo breve y periódico; si no existe, no inventa deformaciones faciales. Los pesos se limitan a [-1, 1] y el búfer dinámico solo se actualiza cuando cambia la combinación de pesos.

**Límite actual:** esta integración aplica morph targets de posición; no crea un rig esquelético ni genera expresiones que no estén incluidas en la malla. Los pesos de sonrisa, ceño y otras expresiones todavía requieren que el perfil aprobado y el proveedor entreguen targets con nombres compatibles y que el cliente reciba sus pesos. No se ha verificado todavía en un navegador real ni se ha ejecutado una compilación.


### Perfil aprobado conectado a expresiones del avatar
Al entrar al mundo, el cliente solicita el estado de la reconstrucción facial mediante la ruta autenticada del propietario. Solo carga `faceDetailProfile` cuando el trabajo está en `review_required` o `completed`; toma los pesos del conjunto `neutral` como estado inicial y los normaliza a nombres de morph target en minúsculas. La función de cliente `window.rbSetFaceExpression(expression)` permite solicitar `neutral`, `smiling`, `frowning` o `eyes_squinting` cuando el perfil aprobado contiene esa expresión. La función rechaza expresiones desconocidas o ausentes, filtra nombres no válidos y limita los pesos al intervalo [0, 1]. Al cerrar sesión o abandonar el estado autenticado se limpian el perfil y los pesos.

La API de expresiones no crea geometría: solo aplica los pesos que el proveedor haya entregado y que coincidan con los morph targets del GLB. El parpadeo periódico sigue dependiendo de un target compatible presente en la malla. La expresión todavía no se activa automáticamente por emociones, conversación o contacto físico; eso requiere un sistema de comportamiento y eventos de interacción. No se ha ejecutado una prueba de navegador ni una compilación en esta entrega.
