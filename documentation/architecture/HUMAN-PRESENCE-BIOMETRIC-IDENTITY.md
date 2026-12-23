# REALITY BRIDGE — Human Presence, Biometric Trust & Digital Self

**Architecture decision:** future-facing domain contract for RB-01 Identity and RB-02 Avatar.  
**Status:** design baseline; hardware integrations and runtime implementation are not yet deployed.

## 1. Product principle: one person, one persistent digital self

REALITY BRIDGE is not designed around disposable game characters. A verified human identity owns exactly one canonical personal avatar: a persistent digital representation of that person across worlds, devices and experiences.

The canonical avatar is not a login account, skin or temporary character. It is the durable embodiment associated with the human identity. Its identity binding must not be transferable through ordinary profile editing or marketplace transactions.

A person may change clothing, accessories, hairstyle, expression, equipment and context-specific presentation. These are versioned appearance states and wearable layers of the same avatar, not additional personal avatars. Temporary projections, privacy-preserving silhouettes or accessibility representations may be rendered in a scene, but they do not create a second canonical identity.

Artificial identities are a separate class of principal. An artificial identity may have its own embodiment policy and must never be represented as a human identity or inherit a human's biometric credential.

## 2. Human identity and avatar relationship

- One human principal has one immutable identity UUID.
- One human principal has one canonical personal avatar UUID.
- Avatar appearance changes create versioned state, not a new identity or avatar.
- The canonical relationship is enforced in the data model and service layer, not only in client UI.
- Identity recovery, account closure, legal requests and exceptional correction follow audited governance workflows.
- A biometric match is an authentication signal, not proof of legal identity by itself and not authorization to perform every action.

Before enforcing the one-avatar invariant in production, existing data must be inventoried and reconciled. The current RB-02 foundation permits multiple avatar rows per identity; this is a known gap against the target human-avatar invariant. Do not silently delete or merge existing records.

## 3. Biometric-first authentication

Target experience: the person approaches or opens a supported device, performs a device-local biometric verification, and enters REALITY BRIDGE without typing a username or password during routine access.

Preferred trust flow:
1. During enrollment, the device creates a cryptographic key pair in a hardware-backed keystore / secure authenticator.
2. The private key remains non-exportable on the device.
3. The user verifies locally with a supported biometric modality (iris, face or fingerprint, depending on hardware and platform policy).
4. The authenticator signs a server challenge after successful local verification.
5. REALITY BRIDGE validates the signature, challenge freshness, origin, credential status and risk signals, then issues a scoped session.
6. The user can revoke a lost device and enroll a replacement through a separately secured recovery process.

Use passkeys / WebAuthn-compatible public-key authentication where supported. Biometric matching should remain inside the operating system or secure hardware boundary. REALITY BRIDGE should receive cryptographic proof and authenticator metadata, never raw iris images or biometric templates.

### Iris-specific constraints

Iris authentication requires suitable capture hardware, illumination, sensor quality, liveness / presentation-attack resistance and platform support. Many current phones do not expose a general-purpose iris authenticator. Therefore:
- Iris is an optional authenticator capability, not a universal prerequisite.
- Never claim iris support based only on the presence of a camera.
- Do not implement custom iris matching in the app as a substitute for a trusted authenticator.
- Support alternative passkey biometrics and non-biometric recovery.
- Provide explicit consent, purpose limitation, retention limits, revocation and accessible alternatives.
- A biometric is not a secret; it cannot be rotated after compromise. Protect the cryptographic credential instead.

## 4. Credential and privacy boundaries

RB-01 should model authenticators as registered public-key credentials, separate from identity profile data and sessions. Store credential ID, public key, relying-party binding, transports / authenticator metadata, creation and last-used timestamps, backup / sync properties where provided, and revocation state. Do not store biometric templates.

Security requirements:
- Challenge-response with single-use, short-lived, server-generated challenges.
- Origin / RP ID validation and anti-replay checks.
- Hardware-backed key preference where available.
- Step-up authentication for sensitive operations.
- Device enrollment and revocation audit events.
- Rate limiting, anomaly detection and session revocation.
- Recovery that does not depend on a single biometric or a single device.
- Data minimization, encryption in transit and at rest, and least-privilege access.
- Never expose biometric modality or device metadata publicly unless strictly necessary and consented.

## 5. Continuous presence without continuous surveillance

The goal is persistent presence, not constant biometric scanning. Authentication establishes a trusted session; session continuity is then maintained through cryptographic session controls, device posture and explicit re-authentication for risk-sensitive actions.

Do not continuously scan the user's iris, face, voice or surroundings. Do not infer identity from ambient cameras. Presence sensors and spatial tracking must be opt-in, transparent, purpose-limited and independently controllable.

## 6. The world must feel real

The long-term realism target is achieved by integrating multiple systems, not by graphics alone:

- RB-03 World Engine: persistent places, objects, ownership and world rules.
- RB-04 Spatial Engine: coordinate frames, scale, orientation, collision, navigation and spatial anchors.
- RB-08 Reality Sync Engine: authorized mapping between physical locations and digital counterparts, with freshness and provenance.
- RB-10 Persistence Engine: durable world state and recovery.
- RB-11 MultiDevice Engine: continuity across phone, browser, desktop, AR and VR.
- RB-14 Simulation Engine: physics, time, environmental and agent simulation.
- RB-15 Observability Engine: latency, consistency, availability and safety telemetry.

A believable world needs stable scale, convincing movement, spatial audio, responsive interactions, persistent consequences, coherent time, social presence and low-latency synchronization. Visual fidelity must be progressive: mobile and web clients should receive appropriate levels of detail without changing the underlying world identity or state.

## 7. Staged delivery

### Stage A — identity and embodiment contract
Define canonical human-avatar invariant, credential registry, device enrollment, revocation, recovery and audit events. Reconcile current RB-02 multi-avatar assumptions before enforcing constraints.

### Stage B — passkey authentication
Implement WebAuthn / passkey challenge-response and hardware-backed platform authentication. Keep the existing credential flow as a controlled fallback during migration.

### Stage C — canonical digital self
Implement a single canonical avatar for each human identity, versioned appearance, wearable layers and renderer-neutral descriptors. Keep artificial identity embodiment policies separate.

### Stage D — persistent spatial presence
Connect avatar instances to RB-03 / RB-04 world and spatial contracts. Persist location, movement state, interactions and world transitions with explicit privacy controls.

### Stage E — biometric modality expansion
Support iris only through platform authenticators and hardware that expose trustworthy iris-backed user verification. Test device compatibility and accessibility before enabling it as a supported modality.

### Stage F — reality-grade experience
Integrate spatial audio, physics, high-fidelity rendering, physical-digital anchors, multiplayer synchronization and multi-device continuity.

## 8. Non-negotiable acceptance criteria

1. No raw iris image or biometric template is stored by REALITY BRIDGE.
2. A biometric unlocks a cryptographic authenticator; the server validates signed challenges.
3. Iris support is hardware- and platform-dependent, never assumed universal.
4. Every human identity has one canonical personal avatar; appearance variants do not create alternate personal identities.
5. Artificial identities remain distinct from human principals and human biometric credentials.
6. Recovery, revocation and step-up authentication work when a device is lost or compromised.
7. Persistent presence never implies always-on biometric or environmental surveillance.
8. Physical-world mappings have provenance, permissions and privacy boundaries.
9. World realism is measured across spatial coherence, persistence, latency, interaction and accessibility, not only polygon count or visual effects.

## 9. Immediate engineering consequence

The existing RB-02 schema is a foundation, not the final human-avatar model. The next implementation should add a dedicated authenticator / passkey domain under RB-01 and revise RB-02 around a canonical human embodiment with versioned appearance. Before a production migration, inspect existing rows and prepare a non-destructive reconciliation path. Do not add iris-specific biometric storage.
