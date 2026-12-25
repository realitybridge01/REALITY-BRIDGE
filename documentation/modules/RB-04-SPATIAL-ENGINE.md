# RB-04 — Spatial Engine: Hybrid Physical/Digital Presence

## Purpose
RB-04 gives REALITY BRIDGE one persistent spatial model that can be inhabited remotely or synchronized to a person's real-world movement. A human identity keeps one canonical avatar; presence mode changes the controller and input source, not identity or avatar.

## Presence modes
- `remote`: keyboard, gamepad or touch drives the avatar in virtual local-meter coordinates.
- `physical`: device GPS is mapped to the world's local-meter frame using a configured geospatial origin.
- `spectator`: the user observes without moving the avatar.

The same world and membership model is used for all modes. A person at home and a person walking in the corresponding physical place can meet in the same virtual space. This initial slice stores spatial coordinates in the same world coordinate frame; rendering and realtime transport are later integrations.

## Coordinate frame
For physical synchronization, a published world's `spatial_config` must include:
```json
{
  "origin": {
    "latitude": 27.49,
    "longitude": -109.94
  }
}
```
The adapter maps GPS latitude/longitude to a local tangent-plane approximation in meters (east/north), using the origin latitude for longitude scaling. This is suitable for a bounded city/region pilot, not planetary-scale geodesy. A future geospatial service must use a proper geodetic projection/ellipsoid and PostGIS where available.

## Control authority
A membership has one control lease. A lease is bound to an authenticated server session, has a 90-second expiry, and is renewed by accepted movement updates. A second session cannot take over until the lease expires. Remote movement is rejected while the membership is in physical mode; the client must explicitly claim a new mode. A lease is not a device attestation and must not be treated as proof of physical location.

## Physical safety policy
- Physical updates require reported GPS accuracy no worse than 25 m.
- Vehicle motion state is rejected; client motion classification is advisory and must not be trusted as the only vehicle detector.
- Implausible speed is rejected using elapsed server time and reported GPS accuracy.
- Physical samples must be fresh; future or stale timestamps are rejected.
- Active restricted geofences reject physical movement into their polygon.
- A lost/poor GPS fix must stop spatially sensitive actions rather than extrapolate movement.
- The client should use a low-distraction walking UI, audio/haptics, and never require screen interaction while crossing streets or driving.

These checks reduce risk but cannot guarantee safety: GPS drift, spoofing, sensor limitations, map errors and incomplete geofence data remain possible. Do not place gameplay objectives in roads, rail corridors, water, private property or restricted facilities. Geofence data requires trusted operator curation and current authoritative sources.

## API
All routes require an active bearer session.
- `POST /v1/worlds/:id/control` — body `{"mode":"remote"|"physical"|"spectator"}`; claims the single 90-second control lease.
- `POST /v1/worlds/:id/move` — sequence-checked movement. Remote body includes `position:{x,y,z}`; physical body includes `gps:{latitude,longitude,altitude?,accuracyM}`; both include `mode`, `expectedSequence`, `observedAt`, optional `rotation` and `motionState`.
- `GET /v1/worlds/:id/nearby?radius=50` — nearby active presences in the same world coordinate frame, 1–500 m.

## Persistence
Migration 014 adds normalized position/orientation fields, mode, motion metadata, monotonically increasing movement sequence, expiring control leases, operator safety zones and append-only spatial events. Existing JSON position/rotation columns are retained for backward compatibility.

## Explicit non-goals of this slice
No map provider, GPS SDK, AR renderer, navigation, WebSocket fan-out, indoor positioning, authoritative road network, anti-spoofing attestation or emergency-response service is included. No runtime migration, build, integration test or field safety validation is claimed by this commit. Before public use, integrate trusted geospatial datasets, client sensor permissions, realtime transport, server-side risk policy, privacy controls and independent field testing.

## RB-04.2 — Geospatial projection and operator geofences

The geospatial adapter projects WGS84 latitude/longitude to a bounded local tangent-plane approximation in meters, with antimeridian-safe longitude deltas and mean-latitude scaling. This is appropriate only for a bounded city pilot; it is not a global navigation or surveying coordinate reference system.

Safety-zone polygons are stored in the same local-meter coordinate frame as the world origin. The current implementation accepts one closed Polygon ring (no holes or MultiPolygon yet), validates finite bounded vertices, minimum ring size and nonzero area, and blocks physical-mode movement when the projected point lies inside or on a restricted polygon. Caution zones are catalogued for future client warnings but do not currently block movement.

Authenticated API:
- `GET /v1/worlds/:id/safety-zones` lists zones for a public world or its owner.
- `POST /v1/worlds/:id/safety-zones` creates a zone; only the world owner may create one. Body: `{"zoneKey":"school-campus","safetyLevel":"restricted","geometry":{"type":"Polygon","coordinates":[[[0,0],[0,100],[100,100],[100,0],[0,0]]]}}`.

The geofence engine is a defensive layer, not a guarantee of safety or a substitute for authoritative road, rail, water, private-property and emergency-service datasets. Public launch requires operator-reviewed data provenance, update cadence, test coverage for polygon boundaries and field validation.
 
## RB-04.3 — Physical Safety & Mobility Intelligence

The server-side mobility policy is deterministic and conservative. It returns one of four tiers:
- `safe`: normal interaction for remote/spectator presence or a fresh, precise stationary physical sample.
- `caution`: low-distraction interaction for walking/running, unclassified motion, or an operator-defined caution geofence.
- `degraded`: pause physical movement and suspend screen interaction when GPS is stale (>15 s), precision is absent/worse than 25 m, or the client reports vehicle motion.
- `restricted`: stop physical movement and suspend screen interaction inside an active restricted geofence.

Authenticated endpoint: `GET /v1/worlds/:id/safety-status`. It evaluates the user's active membership, most recent server timestamp, reported motion state, GPS accuracy and operator geofences. The response includes `tier`, `interaction`, `movement` and machine-readable `reasons`.

Client contract:
- `normal`: ordinary world controls.
- `low_distraction`: hide text-heavy/gameplay controls; use optional audio/haptic cues only where the device and user permit them.
- `suspend_screen`: disable screen-dependent gameplay and request the user to stop safely before resuming.
- `pause` / `stop`: freeze physical avatar updates; never extrapolate through missing GPS.

Motion labels remain advisory. GPS alone cannot reliably distinguish a pedestrian from a passenger in a vehicle, and this engine does not yet integrate Android Activity Recognition, Apple Core Motion, road/rail datasets, crossing detection, or device haptics/audio. A caution geofence is only as trustworthy as its operator-supplied geometry. This is a conservative interaction policy, not a certified pedestrian-safety system or emergency service.

## RB-04.4 — Native Mobility Sensor Bridge

The server accepts normalized observations from native clients through:
- `POST /v1/worlds/:id/mobility-signal`
- Bearer session required; membership must be active and in `physical` mode.
- JSON body: `{"platform":"android","activity":"walking","confidence":86,"sampledAt":"2026-12-23T18:00:00.000Z"}`.
- `platform`: `android` or `ios`; `activity`: `stationary`, `walking`, `running`, `vehicle`, `unknown`; confidence 0–100.
- Observations older than 120 seconds or more than 5 seconds in the future are rejected.
- HTTP 202 means accepted for advisory processing, not that the device or its classification was verified.

The safety-status endpoint considers the newest observation received within 30 seconds only when its confidence is at least 70. It reports the source, sample time, confidence and whether it influenced the decision. A client can forge these fields; the backend does not treat them as attestation or as the sole basis for safety decisions. GPS plausibility and geofence policy remain independent safeguards.

### Native adapter responsibilities

Android adapter:
- Use the platform Activity Recognition API / Activity Recognition Transition API with explicit runtime permission and user-visible disclosure.
- Normalize detected activity to the shared enum and preserve the platform confidence.
- Subscribe only while the user has explicitly enabled physical-presence mode; stop updates on leave, logout, permission revocation or app disable.
- Use fused location provider for location, not accelerometer-only dead reckoning; never claim background updates are available without required permissions and OS policy compliance.

iOS adapter:
- Use Core Motion activity classification where available, with authorization/availability checks and conservative fallback to `unknown`.
- Normalize stationary, walking, running and automotive observations to the shared enum.
- Stop motion/location updates when physical presence ends or permission is revoked.
- Do not infer that a device is being held by the identity owner.

Shared client behavior:
- Submit sampledAt as the sensor sample time, not the upload time.
- Throttle uploads (suggested 10–15 seconds while physical mode is active, and immediately on meaningful transition); avoid continuous high-rate telemetry.
- Never transmit raw accelerometer/gyroscope streams in this API.
- On signal loss, do not reuse stale classifications; safety status falls back to GPS and server-observed state.
- Haptic/audio feedback is a client capability and must respect OS focus, accessibility settings and user preferences. Never issue an alert that encourages looking at the display while moving.

### Data minimization and limitations

Sensor observations are sensitive mobility data. Migration 017 removes the immutable trigger and provides `rb_purge_mobility_sensor_events(interval)`, constrained to 1–90 days; operations must schedule the purge and publish a retention policy before production. Current endpoint stores normalized activity only, not raw sensor samples or biometric data. This is a backend ingestion contract, not completed Android/iOS native code: the repository currently has no native application targets. Platform SDK integration, permission UX, background behavior, haptics/audio and device testing remain pending.


## RB-04.3 — Authoritative avatar body contact foundation

Remote avatar movement now passes through a server-authoritative horizontal body-collision resolver. Each avatar is approximated as a 0.38 m radius, 1.75 m tall body. Overlap is resolved by separating bodies while preserving the movement vector where possible, allowing sliding and close shoulder brushes rather than a menu-driven interaction. Contacts are persisted as `body.contact` spatial events and returned with the movement result. A per-world transaction advisory lock serializes movement resolution before membership row locks to avoid reciprocal movement deadlocks.

The browser renderer now animates simple procedural humanoid primitives from each avatar's walking/running/stationary motion state. This is a movement visualization only: it is not yet a skeletal rig, animation asset pipeline, full rigid-body solver, articulated shoulder collision, ragdoll, or combat system. Physical-mode GPS presence is not treated as virtual body collision.

The same-instance presence projection now preserves 0.25 m coordinate increments for virtual avatars so close-range rendering can represent body spacing. Collision candidates are limited to `remote` virtual memberships; physical LIVE presence is deliberately excluded from virtual body contact.


### RB-04.4 — Difusión de contacto y reacción visual
Después de resolver y persistir un contacto, el servidor emite un evento SSE `contact` a las sesiones activas del actor y de la contraparte exacta, siempre dentro de la misma instancia. La consulta de destinatarios relaciona `otherMembershipId` con la membresía concreta y no transmite la ubicación ni la identidad interna de la otra persona. La normal del contacto se invierte para la contraparte y la intensidad se normaliza a [0, 1]. Cada cliente aplica una reacción breve a su avatar local y al avatar contraparte visible en su escena, usando normales opuestas para orientar el retroceso. La animación incluye desplazamiento corporal, desfase de cabeza y asimetría de hombros; es visual y no modifica la física autoritativa del servidor.

**Límites:** solo reacciona el cliente que recibe el evento; no hay todavía animación articulada de hombros, respuesta de fuerza del cuerpo contrario, predicción de contacto ni combate. SSE es una entrega en tiempo real de mejor esfuerzo y no reemplaza persistencia ni reconciliación de estado. No se han ejecutado pruebas de navegador, compilación TypeScript ni pruebas multiusuario.


### RB-04.5 — Transferencia de impulso entre cuerpos virtuales

La resolución de contacto ahora transfiere una fracción acotada del movimiento entrante al avatar contraparte. El servidor calcula el componente de aproximación sobre la normal del contacto y aplica un desplazamiento máximo de 0.12 m por actualización; no genera impulso si el actor no se aproxima o si el contacto es demasiado leve. Antes de aceptar el desplazamiento, comprueba que el destino no invada el volumen horizontal de un tercer cuerpo. Los desplazamientos se guardan en la misma transacción que el movimiento original, incrementan la secuencia espacial de la contraparte y generan el evento persistente `body.displaced` más una entrada de auditoría. El evento SSE privado de contacto entrega a la contraparte desplazada su nueva posición y secuencia autoritativas; el cliente reconcilia ambos valores antes de su siguiente movimiento para evitar conflictos de versión. La difusión de presencia existente publica la nueva posición a las sesiones de la instancia.

Solo se consideran membresías activas `remote`: las presencias físicas/LIVE y los espectadores nunca reciben empujes de esta simulación. Esta etapa no simula todavía masa, aceleración acumulada, fricción, equilibrio, tropiezos, caídas ni recuperación; tampoco resuelve cadenas de empujes cuando un cuerpo está bloqueado. El límite de 0.12 m evita saltos grandes por una sola actualización, pero los parámetros requieren calibración mediante pruebas de movimiento multiusuario.

 
### RB-04.6 — Balance, stagger y caída

Se incorpora un modelo determinista de respuesta corporal. Cada contacto calcula una pérdida acotada de equilibrio a partir de la penetración y del desplazamiento de aproximación proyectado sobre la normal. Los roces ligeros conservan la postura; los impactos significativos producen un estado `staggering` con ventana de recuperación; una caída requiere simultáneamente penetración profunda y aproximación sustancial. El servidor persiste balance, estado corporal, impulso y vencimiento en `rb_spatial_body_states`, para actor y contraparte virtual, dentro de la misma transacción espacial. En la siguiente actualización de movimiento de la instancia, los estados vencidos avanzan de tambaleo/caída a recuperación y después a postura normal; esta recuperación es oportunista y no depende de un proceso en segundo plano.

El cliente recibe el estado por SSE y representa el tambaleo, descenso del torso y recuperación visual. La caída actual es una representación procedural simplificada: todavía no hay rotación articulada del cuerpo, física de suelo, detección de apoyo, animación de ragdoll ni controlador de levantamiento. El estado persistido no se utiliza todavía para bloquear acciones o movimiento, y la recuperación no se ejecuta en tiempo real si toda la instancia permanece inactiva. Eso requiere un scheduler de simulación y el siguiente paso de integración del ciclo de recuperación. La migración 027 está creada pero no ejecutada.

 
### RB-04.7 — Pose corporal y pasos de recuperación

El renderer 3D incorpora una respuesta procedural de pose para los estados de tambaleo y caída: inclinación limitada del torso, contrainclinación de cabeza, acompañamiento de brazos y desplazamiento alternado de pies durante la recuperación del equilibrio. La inclinación se deriva del impulso autoritativo recibido en el evento de contacto; no se infiere intención ni se dispara una acción social automática.

Esta etapa mejora la lectura visual del desequilibrio, pero sigue usando segmentos rígidos cúbicos y rotación local por pieza. No es un esqueleto articulado, no calcula centro de masa ni polígono de soporte, no detecta apoyo real de pies y no ejecuta una simulación física de suelo. La siguiente etapa debe sustituir la pose procedural por un rig con articulaciones y un controlador de locomoción de recuperación, conservando el servidor como autoridad de posición y estado.


### RB-04.8 — Rig procedural por articulaciones

Se sustituyeron los bloques rígidos de brazos y piernas por segmentos conectados mediante puntos articulares calculados en cada fotograma. Cada extremidad se compone de segmentos superior e inferior, con codos y rodillas visibles, muñecas, tobillos y pies. La fase de marcha, el impulso de contacto y la respuesta de caída modifican las posiciones de los puntos para producir flexión y pasos de recuperación. La orientación de cada segmento se calcula a partir de sus extremos, incluyendo segmentos descendentes.

**Alcance real:** es un rig procedural 2.5D basado en segmentos y articulaciones cinemáticas, no un esqueleto glTF/skin con pesos, jerarquía ósea, IK ni dinámica muscular. La profundidad de las articulaciones se aproxima; no hay aún rotación completa 3D de cada articulación, límites anatómicos, foot locking, detección de suelo ni retargeting de animaciones. El servidor sigue siendo autoridad de movimiento y colisión; esta pose solo representa visualmente el estado recibido.


### RB-04.9 — Segmentos orientados en espacio 3D y apoyo visual del pie

Los segmentos de extremidades ahora construyen una base ortonormal tridimensional a partir de los puntos inicial y final de cada hueso procedural. El eje longitudinal sigue el vector real entre articulaciones y los otros dos ejes se calculan por producto cruzado, por lo que los brazos y piernas pueden inclinarse también en profundidad, no solo dentro del plano vertical. Se añadieron segmentos de tobillo a pie y una altura mínima visual para evitar que el pie atraviese el plano horizontal durante la pose normal.

**Límites:** el apoyo es una restricción visual local, no una consulta de terreno ni una colisión física. No existe todavía IK de dos huesos, foot locking durante la fase de apoyo, jerarquía de transformaciones, skinning de malla, animación glTF ni sincronización determinista de pose entre clientes. La geometría corporal sigue siendo procedural y el estado físico autoritativo permanece en el servidor.


### RB-04.10 — IK de dos huesos y fase de apoyo

Las piernas ahora resuelven la posición de la rodilla mediante una solución geométrica de dos segmentos: el objetivo del tobillo define el eje cadera-tobillo, la ley de cosenos determina la distancia sobre ese eje y un vector de flexión selecciona el plano de la rodilla. Las longitudes se mantienen acotadas para evitar soluciones degeneradas cuando el objetivo queda fuera del alcance de la pierna. La fase de marcha distingue apoyo y oscilación: durante el apoyo fija la altura del pie y reduce su desplazamiento local; durante la oscilación eleva el pie y lo desplaza con la zancada.

**Límites:** el apoyo todavía se calcula en coordenadas locales del avatar y no conserva un punto de contacto fijo en coordenadas mundiales mientras el cuerpo avanza. No es foot locking completo ni IK de brazos. El objetivo del tobillo es procedural, no procede de un controlador de locomoción, terreno o colisión. No hay todavía centro de masa, límites articulares anatómicos ni simulación dinámica.


### RB-04.11 — Compensación del centro de masa durante la marcha

El controlador procedural identifica una fase de apoyo a partir de la fase alternada de ambas piernas. Mientras hay locomoción, desplaza ligeramente el torso, la cabeza, los hombros, las caderas y los objetivos de los pies hacia la zona de soporte estimada. El desplazamiento está limitado para evitar oscilaciones excesivas y se deriva de la misma fase de marcha que gobierna la IK de las piernas.

**Límites:** esta compensación es cinemática y aproximada; no calcula masa corporal real, aceleración, gravedad, polígono de soporte ni fuerzas de reacción. La posición del pie apoyado todavía depende de la posición actual del avatar y no queda anclada a una coordenada mundial persistente. La locomoción tampoco está sincronizada con una autoridad de animación del servidor.


### RB-04.12 — Anclaje mundial de pies y transiciones de locomoción

El renderer mantiene un anclaje por avatar y pierna durante la fase de apoyo. Al entrar en apoyo captura la posición del pie en coordenadas del mundo y la conserva mientras dura esa fase; al pasar a oscilación libera el anclaje y vuelve a calcular la trayectoria. Se añade un controlador temporal por avatar que integra la fase de marcha con delta de tiempo acotado, suaviza el cambio de velocidad entre caminar y correr y atenúa gradualmente la locomoción al detenerse. Los controladores y anclajes inactivos se depuran para limitar memoria.

**Límites:** el anclaje es local al cliente y dura únicamente la fase de apoyo; no es un evento replicado ni una restricción física del servidor. La orientación yaw del avatar aún no rota el objetivo de los pies, y las identidades de avatares cercanos sin identificador estable pueden caer en una clave de respaldo basada en posición. Las transiciones de caída y recuperación todavía se superponen a la locomoción procedural sin un grafo formal de estados.


### RB-04.13 — Máquina de estados de locomoción y reacción corporal

El controlador visual por avatar unifica el movimiento y la respuesta a contactos en modos explícitos: `idle`, `walking`, `running`, `braking`, `staggering`, `on_ground`, `getting_up` y `recovered`. Los cambios conservan la fase de marcha y suavizan la reducción de locomoción al frenar; mientras el avatar está en el suelo, levantándose o tambaleándose, el ciclo de pasos no continúa como si caminara normalmente. Al terminar una caída recibida, el controlador visual introduce una ventana breve de levantamiento antes de reanudar el movimiento solicitado. Los objetivos de los pies y sus anclajes durante apoyo ahora se rotan por el yaw del avatar, y las presencias cercanas utilizan su orientación recibida cuando está disponible.

**Alcance y límites:** la máquina de estados es local al renderer y deriva sus transiciones de `motionState` y del último `contactReaction`; no es todavía un estado de animación autoritativo ni persistido en servidor. `getting_up` y `recovered` son transiciones visuales, no acciones físicas validadas. La orientación de los objetivos de los pies sí considera yaw, pero el rig completo aún no aplica una jerarquía de transformaciones local al cuerpo: hombros, brazos y ejes de articulación siguen aproximados en coordenadas del mundo. La clave de respaldo de avatares cercanos usa el índice de la lista cuando no hay ID, por lo que un cambio de orden puede reiniciar su controlador. No se han ejecutado build, pruebas automatizadas ni pruebas de navegador/multiusuario.


### RB-04.14 — Orientación integral del rig y propagación de pose

El renderer transforma ahora los puntos principales del torso, cabeza, hombros, codos, muñecas y caderas desde el espacio local del avatar al espacio del mundo usando su yaw. Los objetivos de tobillo siguen la misma orientación, de modo que las piernas y los brazos dejan de construirse enteramente sobre los ejes globales. El cliente también propaga el cuaternión de orientación de cada presencia cercana al renderer 3D; el renderer usa esa orientación para dibujar su rig.

**Límites:** esto no convierte el rig procedural en un esqueleto con jerarquía de huesos ni aplica skinning; cada segmento sigue dibujándose como geometría independiente. La pose remota se sincroniza a partir de la orientación y el estado de movimiento que ya publica presencia, no mediante un canal de animación dedicado ni interpolación temporal de snapshots. La rotación de la cara aprobada todavía no recibe un transform yaw propio, y el plano de flexión de rodillas no usa una solución IK completamente local. No se han ejecutado build, pruebas automatizadas, ni pruebas de navegador o de dos clientes.


### RB-04.15 — Interpolación temporal y sincronización de movimiento

El renderer 3D mantiene un búfer corto de snapshots por avatar remoto, identificado por su ID estable. Los snapshots nuevos se ordenan por `movement_sequence`; secuencias repetidas o antiguas no reemplazan el estado más reciente. La representación se dibuja con un retraso de interpolación de 120 ms, mezclando posición linealmente y orientación mediante interpolación esférica de cuaterniones (SLERP). El estado de locomoción cambia según el punto medio entre muestras. El búfer conserva como máximo tres muestras por avatar y elimina pistas inactivas para limitar memoria.

La interpolación es exclusivamente visual: no modifica posiciones persistidas, control de movimiento, colisiones ni decisiones del servidor. No extrapola posiciones futuras cuando faltan muestras. El cliente mantiene el movimiento propio directamente ligado a la respuesta autoritativa y aplica el búfer solo a presencias remotas.

**Límites:** el retraso fijo de 120 ms todavía no se adapta a RTT, jitter ni frecuencia de snapshots; si solo existe una muestra, se muestra directamente. La secuencia protege frente a paquetes fuera de orden cuando está disponible; en respuestas antiguas sin secuencia se usa una firma de estado para evitar duplicados, pero no puede ordenar con certeza snapshots retrasados. No hay pruebas automatizadas de interpolación, medición de latencia, reconciliación predictiva ni pruebas de navegador/multiusuario. La física y la autoridad de posición siguen siendo del servidor.


### RB-04.16 — Búfer adaptativo frente a jitter

Se sustituye el retraso visual fijo por un estimador por avatar remoto. A partir del intervalo de llegada de snapshots se calcula una media móvil y una variación suavizada de esos intervalos (jitter de recepción). El retraso elegido es `1.25 × intervalo medio + 3 × jitter`, limitado a 80–280 ms. El búfer admite hasta seis muestras y descarta las que superan 1.25 s, manteniendo límites de memoria y evitando que un retraso de red creciente provoque saltos inmediatos.

Este estimador mide variabilidad de llegada observada por el cliente; **no equivale a RTT ni identifica por sí solo pérdida de paquetes**. No se añade predicción extrapolada: cuando el búfer se queda sin muestras futuras, la representación se mantiene en la última muestra disponible. La secuencia de movimiento continúa descartando actualizaciones obsoletas. No se cambia la autoridad del servidor ni la física.

**Pendiente:** telemetría explícita de RTT mediante ping/pong, detección cuantificada de pérdida, recuperación de snapshots tras huecos de secuencia y pruebas bajo latencia/jitter simulados. El cliente actualiza el búfer cuando llegan eventos o refrescos de presencia; por tanto, la calidad adaptativa depende de la frecuencia de esos snapshots.


### RB-04.17 — Telemetría RTT y recuperación de snapshots

El cliente mide RTT de aplicación mediante una solicitud autenticada cada 10 segundos a `POST /v1/worlds/:id/telemetry-ping`. El servidor verifica que la identidad conserve una membresía activa en ese mundo y devuelve el nonce recibido junto con su hora de servidor; no persiste muestras ni utiliza el reloj del cliente para decisiones físicas. El cliente calcula RTT observado y jitter como variación suavizada entre mediciones, y expone ambos valores en el indicador de estado de la escena.

Al recibir una instantánea SSE de presencia, el cliente compara `movement_sequence` por avatar con la instantánea previa. Si observa un salto superior a una unidad, incrementa el contador de huecos y solicita una lectura nueva de `GET /v1/worlds/:id/presence`; la recuperación se limita a una solicitud cada 1.5 segundos. La respuesta de presencia es autoritativa y sustituye el conjunto remoto local. No se interpolan ni fabrican posiciones para cubrir muestras ausentes.

**Alcance y límites:** RTT es una medición de ida y vuelta HTTP de aplicación, no latencia unidireccional de red. Un salto de secuencia demuestra que el cliente no observó todas las actualizaciones intermedias, pero no distingue pérdida de transporte, coalescencia de eventos o menor frecuencia de publicación. La recuperación obtiene el estado actual, no reproduce eventos omitidos. El endpoint no escribe en base de datos. La medición y la reconciliación son cliente-servidor; no cambian la autoridad espacial, la física ni el orden de movimientos. No se han ejecutado build, pruebas automatizadas ni pruebas de navegador/multiusuario.

### RB-04.18 — Ciclo de simulacion corporal en servidor

El servidor ejecuta un ciclo cada 250 ms y reclama hasta 200 estados vencidos con `FOR UPDATE SKIP LOCKED`, evitando que dos procesos reclamen simultaneamente la misma fila. Los avatares virtuales activos avanzan de `staggering` o `fallen` a `recovering`; despues de 600 ms pasan a `standing`, con equilibrio restaurado e impulso cero. Cada transicion se persiste en `rb_spatial_body_states` y registra `body.state_changed` en el historial espacial.

El servidor difunde `body-state` por SSE. Antes de enviar el evento, comprueba que el avatar pertenezca a la instantanea de presencia visible para cada conexion, evitando filtrar estados entre instancias distintas del mismo mundo. Las instantaneas iniciales y de reconciliacion incluyen estado corporal, equilibrio, impulso, orientacion y secuencia de movimiento. La recuperacion ya no depende de que el usuario genere otro movimiento. Solo se procesan membresias activas en modo `remote`; presencia fisica/LIVE y espectadores quedan fuera.

**Limites operativos:** el ciclo necesita que la migracion 027 este aplicada. El temporizador es local al proceso; `SKIP LOCKED` permite multiples procesos, pero no sustituye un servicio dedicado ni particion por region. La transicion de recuperacion es un modelo de estados, no una simulacion continua de gravedad, masa, suelo o ragdoll. No se han ejecutado compilacion, migraciones, pruebas automatizadas ni pruebas multiusuario.


### RB-04.19 — Control de locomoción durante caída y recuperación

El servidor consulta y bloquea la fila corporal de la membresía dentro de la misma transacción de movimiento. Mientras el estado vigente sea `fallen` o `recovering`, rechaza cualquier actualización de locomoción remota con `body_recovery_in_progress` (HTTP 423); no cambia posición, orientación ni secuencia. Las operaciones independientes de salida del mundo y liberación de control permanecen disponibles.

Durante `staggering`, el servidor limita cada desplazamiento horizontal a 0.35 m por actualización y convierte una solicitud de carrera en caminata. En estado `standing`, conserva el movimiento solicitado. Los vencimientos ya alcanzados no bloquean movimiento mientras el ciclo de recuperación termina de procesarlos. El cliente detiene las entradas locales durante caída/levantamiento y muestra el estado corporal, pero la restricción decisiva permanece en el servidor.

**Límites:** el límite de 0.35 m es por solicitud, no una velocidad temporal calibrada; una cadencia de solicitudes anormal podría aumentar la velocidad agregada. La recuperación sigue dependiendo de la migración 027 aplicada y del ciclo RB-04.18 activo. Se agregaron pruebas unitarias para caída, recuperación, tambaleo y postura estable, pero no se han ejecutado compilación, pruebas ni validación multiusuario.


**Corrección RB-04.19.1:** la lectura del estado corporal bloquea la fila sin filtrar por `state_until`. El mero vencimiento temporal no permite locomoción: solo la transición persistida por `advanceBodyRecovery` libera el bloqueo. Así, un retraso del temporizador no abre una ventana para eludir la caída o el levantamiento. La fila se mantiene bloqueada durante la misma transacción que valida y actualiza el movimiento.


### RB-04.20 — Evaluador de estabilidad por polígono de soporte

Se añade un evaluador determinista de estabilidad corporal que estima la proyección horizontal del centro de masa después de un impulso. La estimación combina velocidad horizontal, impulso horizontal, masa corporal y altura del centro de masa; después compara la proyección con el polígono de soporte suministrado en coordenadas locales del avatar. El resultado informa la proyección, si permanece dentro del soporte, el margen firmado hasta el borde y una clasificación inicial: `standing`, `staggering` o `fallen`.

El cálculo limita masa, altura, coordenadas y cantidad de vértices; rechaza entradas no finitas y polígonos degenerados. La inversión del orden de los vértices no altera el resultado. El modelo está diseñado para polígonos convexos y para una simulación acotada de estabilidad, no para sustituir un solver de cuerpos rígidos.

**Integración pendiente:** esta primera entrega es una primitiva matemática aislada y todavía no participa en el repositorio espacial, el ciclo RB-04.18 ni el renderer. Antes de conectarla, el servidor debe construir una base de soporte confiable a partir de la postura/locomoción autoritativa; no debe aceptar como verdad física un polígono de pies enviado sin validar por el cliente. También faltan masa/perfil corporal derivados del avatar, articulaciones con límites, fricción, contacto con suelo y pruebas integradas de varios avatares. No se afirma compilación ni ejecución de pruebas en este commit.


### RB-04.21 — Integración inicial de estabilidad en contactos

El servidor ahora deriva un polígono de soporte conservador según el estado de locomoción (`stationary`, `walking` o `running`) y evalúa el equilibrio durante la resolución de contactos. La velocidad se estima con el desplazamiento solicitado y el tiempo transcurrido desde la última presencia, con límites de magnitud. La orientación del avatar transforma velocidad e impulso al marco local antes de evaluar la proyección del centro de masa. La clasificación de estabilidad puede elevar la severidad de la respuesta de contacto existente, pero no reducir una caída ya detectada por las reglas conservadoras previas.

La geometría de soporte es una aproximación server-owned, no una reconstrucción real de pies articulados. La masa de 75 kg y la altura de 0.95 m son parámetros provisionales de simulación; el factor de conversión del impulso normalizado también requiere calibración con telemetría y perfiles corporales. No se ha integrado aún una simulación de articulaciones ni un solver de fricción/contacto. Esta etapa requiere compilación y pruebas de integración antes de desplegarse.


### RB-04.22 — Respuesta de contacto diferenciada por avatar

La respuesta de equilibrio de cada participante se evalúa en su propio marco local: orientación (yaw), estado de locomoción, velocidad conocida e impulso con normal opuesta. El servidor ya no reutiliza una misma clasificación de caída para ambos cuerpos. La contraparte recibe una respuesta independiente y el evento persistido incluye estado, balance, duración e impulso de ambos lados.

La velocidad del actor se estima a partir del desplazamiento recibido y se limita a ±4 m/s; la contraparte desplazada por el contacto se evalúa inicialmente con velocidad voluntaria cero, porque el esquema actual no conserva una muestra anterior de velocidad propia para ese cuerpo. Masa (75 kg), altura del centro de masa (0.95 m) y escala del impulso (48.75) siguen siendo parámetros provisionales, no mediciones antropométricas. La evaluación sigue siendo un modelo de estabilidad simplificado: no es un solver de cuerpos rígidos, fricción, articulaciones ni suelo.


### RB-04.23 — Pose articulada autoritativa

El servidor produce objetivos de pose acotados por estado corporal: inclinación de torso y cabeza, elevación de cada brazo, flexión de codos y rodillas y descenso del centro corporal. La pose del actor y la de la contraparte se calculan por separado y se incluyen en el evento de contacto. El cliente conserva interpolación y cinemática inversa de dos segmentos para dibujar extremidades, pero ya no inventa la pose de impacto cuando recibe los objetivos del servidor.

El evento distingue explícitamente `bodyState/pose` del participante local y `otherBodyState/otherPose` de la contraparte. Se eliminó la inversión automática de impulsos como sustituto de la respuesta física remota: cada lado recibe su propio vector y su propia pose. La pose es un conjunto de objetivos cinemáticos limitados, no una simulación musculoesquelética ni un solver de articulaciones con dinámica.

### RB-04.24 — Pose autoritativa durante recuperación

El ciclo corporal ahora calcula una pose articulada server-owned en cada transición persistida de recuperación. La evaluación usa el estado siguiente (recovering o standing), el equilibrio, el impulso y el yaw vigente de la membresía. El evento body.state_changed conserva esa pose en su payload de auditoría y el evento SSE body-state la entrega a los clientes visibles. El cliente incorpora la pose recibida a la reacción corporal y aplica la interpolación temporal existente; ya no necesita inventar los objetivos articulares para la transición transmitida.

La transición de recuperación mantiene la ventana de 600 ms existente: la pose de levantamiento se interpola hacia la postura neutral y el evento final standing entrega objetivos neutrales. La selección de destinatarios sigue limitada por la presencia visible del avatar en cada conexión, y el ciclo continúa excluyendo presencia física/LIVE.

**Límites:** la interpolación de la pose sigue siendo visual y se ejecuta en el renderer; el servidor transmite objetivos de pose, no una trayectoria musculoesquelética continua. Las instantáneas de presencia ahora incluyen la pose articulada calculada para estados virtuales activos, de modo que un cliente que entra o se reconecta durante una recuperación recibe los mismos objetivos corporales. No se han ejecutado compilación, pruebas automatizadas, migraciones ni validación multiusuario en esta etapa.

### RB-04.25 — Apoyo de manos durante caída y levantamiento

La pose articulada server-owned añade dos objetivos acotados: intensidad de apoyo de manos (`handSupport`, 0–1) y alcance longitudinal (`handReach`, metros). En `fallen`, ambas manos se llevan hacia una zona de apoyo cercana al plano del suelo y las rodillas mantienen flexión; en `recovering`, el apoyo disminuye parcialmente para representar el paso desde una postura baja hacia la incorporación. `staggering` y `standing` no activan apoyo manual. Los valores se validan y limitan en el constructor de pose del servidor.

El renderer mezcla las trayectorias libres de brazos con los objetivos de codo y muñeca de apoyo, y dibuja las palmas cerca del suelo. La intensidad se interpola con el peso temporal de la pose autoritativa que ya llega por SSE o por la instantánea de presencia. No se acepta pose enviada por el cliente y no se modifica la física ni la posición autoritativa del avatar.

**Límites importantes:** es una representación cinemática aproximada de apoyo de cuatro puntos, no una restricción física de contacto. Las palmas se posicionan visualmente cerca del plano del suelo, pero aún no existe detección de colisión mano-suelo, distribución de carga, solver de fricción, articulación anatómica ni anclaje mundial persistente de las manos. Los pies permanecen en el plano visual de suelo y las rodillas usan la IK existente; la continuidad del apoyo bajo movimiento del torso requiere una etapa posterior. No se han ejecutado build, pruebas automatizadas ni pruebas multiusuario en esta etapa.

### RB-04.26 — Anclajes mundiales de manos

El servidor ahora calcula anclajes mundiales para codos y muñecas de ambos brazos cuando el estado corporal es `fallen` o `recovering`. `buildArticulatedBodyPose` recibe la posición horizontal y el yaw autoritativos de la membresía; convierte las posiciones locales de apoyo a coordenadas del mundo y adjunta `handAnchors` a la pose. Los anclajes se incluyen en los eventos de contacto, en las transiciones de recuperación y en las instantáneas de presencia. Para la contraparte desplazada por una colisión, se utiliza la posición posterior al desplazamiento.

El renderer interpola los brazos libres hacia esos puntos mundiales, manteniendo las muñecas cerca del plano del suelo. La distancia de alcance se conserva entre `fallen` y `recovering`, de modo que los objetivos de las manos no saltan al comenzar el levantamiento. Los anclajes dejan de existir en los estados `standing` y `staggering`. Las coordenadas publicadas de avatares virtuales remotos ahora conservan precisión de mundo para que el root renderizado coincida con los anclajes calculados; las presencias físicas siguen sin exponer posición en esta consulta y no reciben poses simuladas.

**Límites:** el anclaje es autoritativo en sus coordenadas objetivo, pero todavía no es una restricción física: el servidor no resuelve fuerzas de reacción, fricción ni la trayectoria del brazo entre hombro, codo y muñeca. El renderer interpola visualmente la cadena y no hay todavía una prueba de contacto geométrico mano-suelo. Las coordenadas exactas de presencia se aplican únicamente a avatares virtuales remotos; debe mantenerse separada esa vía de cualquier fuente de localización física LIVE. No se han ejecutado build, typecheck, pruebas automatizadas ni validación multiusuario para esta etapa.

### RB-04.27 — Persistencia de anclajes de apoyo

La migración `database/migrations/028_spatial_hand_support_anchors.sql` añade `support_anchors` (JSONB) a `rb_spatial_body_states`, con una restricción de tipo objeto. El servidor valida cada punto y rechaza estructuras incompletas, valores no finitos o coordenadas fuera de límites antes de reutilizarlas.

Los anclajes se guardan junto con el estado de equilibrio cuando ocurre una caída. En impactos posteriores, el servidor bloquea y lee el estado corporal de ambos participantes; si siguen en `fallen` o `recovering`, reutiliza los mismos anclajes en lugar de calcular otros desde la nueva posición. La recuperación también conserva los anclajes al entrar en `recovering` y los elimina al completar `standing`. Las instantáneas de presencia leen el mismo JSONB, por lo que una reconexión recibe los anclajes persistidos.

**Orden de despliegue:** aplicar primero la migración 028 y después desplegar el código que consulta la nueva columna. La migración no se ejecuta automáticamente desde esta modificación del repositorio. No se han ejecutado build, typecheck, pruebas automatizadas ni validación de concurrencia en base de datos.

### RB-04.28 — Transferencia de carga entre manos y piernas

`ArticulatedBodyPose` ahora incluye objetivos server-owned para `leftHandLoad`, `rightHandLoad`, `leftLegLoad`, `rightLegLoad` y `supportShiftX`. En `fallen`, ambas manos reciben carga de apoyo distribuida según el lado del impulso, mientras las piernas mantienen una contribución baja. En `recovering`, la carga de las manos disminuye y la contribución de ambas piernas aumenta; `standing` deja la carga en las piernas y elimina la carga de las manos. Todos los valores se acotan antes de enviarse al cliente.

El renderer utiliza la distribución lateral para graduar por separado el acercamiento de cada brazo a su anclaje, desplaza el torso y la cadera hacia el lado de apoyo y añade una flexión limitada a las rodillas según la carga de las piernas. La transición visual sigue la ventana temporal de la pose recibida; los puntos de las muñecas persisten en sus coordenadas mundiales durante el apoyo.

**Límites:** estos valores son objetivos cinemáticos heurísticos, no fuerzas medidas ni una solución de equilibrio estático. No se calcula todavía el centro de presión, la fricción, la reacción del suelo, el torque articular ni la carga real soportada por cada extremidad. La contribución de piernas se representa mediante desplazamiento corporal y flexión visual, sin solver de contacto pie-suelo. No se han ejecutado build, typecheck ni pruebas automatizadas en esta etapa.

### RB-04.29 — Restricciones de alcance y cinemática inversa de brazos

Se incorpora `constrainTwoBoneTarget` en `dynamics.ts` como utilidad geométrica pura: valida entradas, mantiene el objetivo por encima del plano de suelo configurado y limita su distancia al intervalo alcanzable por dos segmentos de longitudes conocidas. Las pruebas cubren objetivos demasiado lejanos, demasiado próximos, por debajo del suelo y entradas no finitas.

En `world-3d.js`, cuando existe carga de apoyo, la muñeca interpolada hacia el anclaje se limita al alcance de los segmentos de brazo (0.31 m y 0.30 m en esta aproximación); después `solveTwoBone` calcula el codo usando un sesgo de flexión hacia arriba. Se aplica una altura visual mínima al codo para reducir penetración del suelo. La muñeca permanece en el anclaje exacto únicamente si ese punto es alcanzable desde el hombro; si no lo es, se prioriza una articulación geométricamente alcanzable y el objetivo se aproxima.

**Límites:** la longitud de brazos es provisional y debe calibrarse con las proporciones reales del avatar. El sesgo del codo y el límite vertical son heurísticos; no constituyen una restricción física rígida ni un solver de contacto. La restricción de muñeca se calcula en el renderer, por lo que todavía no existe una solución server-side compartida y reproducible para toda la cadena articular. No se han ejecutado build, typecheck ni pruebas automatizadas en esta etapa.

### RB-04.30 — Anclajes persistentes de pies y transferencia hacia las piernas

Se amplía el objeto JSONB `support_anchors` para incluir `feet.left` y `feet.right`, conservando compatibilidad con filas antiguas que solo contienen anclajes de manos. `validateHandSupportAnchors` valida los dos puntos de pie con las mismas restricciones de coordenadas finitas y límites que los puntos de muñeca y codo. La pose generada en `fallen` crea dos anclajes de pie en el marco mundial usando la posición y orientación del avatar. Al pasar a `recovering`, los anclajes existentes se reutilizan; `advanceBodyRecovery` los mantiene durante la fase de incorporación y los elimina al completar `standing`.

El renderer consulta esos puntos y aproxima progresivamente cada pie a su anclaje según `leftLegLoad` o `rightLegLoad`, manteniendo la altura visual del suelo. Los objetivos de carga aumentan en `recovering`, por lo que las piernas reciben gradualmente mayor contribución mientras disminuye el apoyo de las manos. Se añadieron pruebas para comprobar que los anclajes de ambos pies se generan, permanecen separados y sobreviven a la transición `fallen` → `recovering`.

**Límites:** el modelo sigue siendo cinemático. La carga no se deriva de fuerzas de reacción del suelo; el pie se interpola hacia un punto anclado y la rodilla se resuelve con IK visual. No se modelan fricción, torque, deslizamiento físico, balance dinámico ni colisiones pie-suelo. La geometría de apoyo es una aproximación provisional. No se han ejecutado build, typecheck ni pruebas automatizadas en esta etapa.

### RB-04.30 — Contacto de pies y transición de apoyo

Se formaliza `footContactWeight` como objetivo cinemático independiente de `leftLegLoad` y `rightLegLoad`. La pose `fallen` conserva un contacto parcial de pies (0.22); `recovering` eleva la influencia del anclaje a 0.88 y `standing` la libera (0). Los valores se limitan al intervalo [0,1] en el servidor.

Los anclajes de ambos pies ya forman parte del objeto persistido `support_anchors.feet`: se generan en coordenadas mundiales a partir de la raíz y orientación del avatar, se validan y se reutilizan durante caída/recuperación. El renderer ahora interpola la posición de cada pie hacia su anclaje usando `footContactWeight`, en vez de inferir el contacto a partir de la carga general de la pierna. Esto separa la influencia geométrica del anclaje de la distribución de carga de la extremidad.

**Límites:** 0.22 y 0.88 son pesos heurísticos, no fuerzas ni porcentajes de masa soportada. El pie sigue representado por una geometría simplificada; no se calcula polígono de contacto, fricción, centro de presión, torque de tobillo ni deslizamiento por solver. El renderer todavía mantiene bloqueo local de pies durante locomoción, que no equivale a un anclaje autoritativo del servidor. No se han ejecutado build, typecheck ni pruebas automatizadas en esta etapa.


### RB-04.31 — Compatibilidad de anclajes y autoridad de apoyo de pies

Se cierra la compatibilidad entre filas históricas de rb_spatial_body_states y el esquema ampliado de apoyo. Los registros que contienen anclajes de codos y muñecas pero todavía no incluyen feet.left y feet.right conservan sus anclajes originales de manos; el servidor completa el par de pies desde la raíz y orientación espaciales autoritativas disponibles. Los anclajes de pies ya existentes se preservan sin regenerarlos durante la transición de caída a recuperación.

El contrato TypeScript de la pose articulada ahora declara explícitamente el par opcional de anclajes de pies, evitando que el tipo público oculte parte del estado JSON persistido.

En el renderer, un anclaje de pie con peso autoritativo positivo prevalece sobre el bloqueo local de la fase de marcha. Al liberarse el apoyo autoritativo, el cliente puede volver a crear un bloqueo local nuevo desde la posición vigente, sin reutilizar un anclaje de marcha anterior. Esto impide que el estado local sobrescriba la posición de apoyo recibida del servidor.

Se amplían las pruebas unitarias de dinámica para cubrir recuperación desde registros históricos que solo contienen anclajes de manos, preservación de esos puntos y generación diferenciada de los dos anclajes de pies.

**Límites y verificación:** el apoyo continúa siendo cinemático; esta entrega no añade colisión pie-suelo, fuerzas de reacción, fricción, centro de presión ni un solver dinámico. Se han actualizado código y pruebas en el repositorio, pero no se afirma ejecución de build, typecheck, pruebas automatizadas, migraciones ni validación visual multiusuario en este entorno.


### RB-04.32 — Validación de entradas y límite de carga del resolvedor de colisiones

El resolvedor horizontal de cuerpos ahora valida antes de calcular: posición actual y propuesta, posiciones de todos los cuerpos cercanos, identificador del actor, identificadores de cada cuerpo, duplicados y tamaño máximo de la colección. Se rechazan coordenadas no finitas, valores fuera del límite espacial de ±1.000.000 m, identificadores vacíos o mayores de 128 caracteres, identificadores duplicados y lotes superiores a 256 cuerpos.

La validación es fail-closed y usa el error estable `invalid_collision_input`; no sustituye una entrada inválida por coordenadas cero ni permite que valores no finitos contaminen la resolución. El límite de 256 cuerpos acota el trabajo de las pasadas de separación y la comprobación de desplazamientos.

Se añaden pruebas de regresión para NaN, Infinity, coordenadas fuera de rango, cuerpos cercanos inválidos, IDs duplicados, rechazo de 257 elementos y aceptación del máximo de 256.

**Alcance:** esto endurece el resolvedor horizontal existente. No añade todavía contacto pie-suelo, fricción, gravedad ni dinámica rígida. La validación del límite de 256 también debe mantenerse coherente con el límite de consulta del repositorio que alimenta este resolvedor.


#### RB-04.32 — Acotación de candidatos en la consulta PostgreSQL

La consulta que alimenta `resolveBodyCollisions` ya no bloquea ni carga todos los miembros remotos activos de una instancia. Filtra candidatos por la caja horizontal de ±0,775 m alrededor de la posición propuesta y por una diferencia vertical inferior a 1,75 m. Recupera como máximo 257 filas: 256 candidatos admitidos por el resolvedor y una fila centinela adicional que hace que el resolvedor rechace el movimiento si se supera el presupuesto. Esto evita un recorrido y bloqueo de filas sin límite por cada movimiento. La consulta mantiene orden estable por ID y bloquea únicamente las filas candidatas.


### RB-04.33 — Envolvente de movimiento remoto autoritativa

El servidor valida cada desplazamiento remoto contra la posición persistida y el tiempo de la última actualización almacenado en PostgreSQL. No usa `observedAt` del cliente como reloj de movimiento. Los límites horizontales iniciales son 0,6 m/s para stationary, 2,2 m/s para walking/unknown y 6,5 m/s para running; el desplazamiento vertical se limita a 3,0 m/s. Se añade una tolerancia espacial pequeña para cuantización y latencia.

Los intervalos superiores a dos segundos requieren resincronización en lugar de convertir el tiempo desconectado en permiso para recorrer grandes distancias. Los timestamps inválidos o futuros se rechazan. El estado vehicle se rechaza explícitamente hasta que exista una entidad de vehículo autorizada, propiedad, control y reglas de movimiento integradas.

La verificación se aplica después de la limitación de locomoción por estado corporal y antes de consultar/resolver colisiones. Se agregan pruebas para límites walking/running, exceso horizontal y vertical, vehicle no soportado, intervalos largos y marcas temporales inválidas.

**Calibración pendiente:** las velocidades son valores iniciales de seguridad para el prototipo, no parámetros finales de diseño del juego. Deben calibrarse por mundo, locomoción, perfil de avatar y telemetría antes de abrir movimiento de vehículos o movimiento rápido especializado.


### RB-04.34 — Orden de snapshot y eventos SSE

El endpoint de eventos registra la conexión antes de consultar el snapshot inicial de presencia. Mientras se obtiene ese snapshot, los eventos en vivo se almacenan en una cola limitada por conexión; primero se envía el snapshot y después se vacía la cola. Esto cierra la ventana en la que un movimiento podía ocurrir entre la lectura inicial y el alta del stream, perdiéndose para ese cliente.

En la implementación inicial de RB-04.34, los eventos en vivo recibían un `id` secuencial por stream. RB-04.36 sustituyó ese identificador efímero por el cursor durable de `rb_spatial_events`; la cola previa al snapshot continúa limitada a 256 eventos y el buffer de salida a 1 MiB. También se destruye un stream cuyo buffer de salida supera 1 MiB. El heartbeat comienza después del snapshot, evita escribir sobre respuestas cerradas y se limpia al cerrar la conexión.

El cliente compara `movement_sequence` de cada avatar y no reemplaza una posición más reciente con una actualización atrasada que llegue en la cola posterior al snapshot.

**Estado histórico superado:** al cerrar RB-04.34 todavía no existía replay durable. Esa limitación se abordó en RB-04.36 mediante `Last-Event-ID` y reconciliación de snapshots; no se debe tomar este párrafo como descripción del código actual.


### RB-04.35 — Integridad del registro durable de eventos

La auditoría del esquema encontró que `rb_spatial_events` ya dispone de una clave primaria `BIGSERIAL` apta para funcionar como cursor durable global. Sin embargo, la restricción `event_type` de la migración 014 solo admitía eventos de control y presencia, mientras que el repositorio espacial también escribe `body.displaced`, `body.contact` y `body.state_changed`. En PostgreSQL esos inserts fallaban por violación de la restricción.

La migración `029_spatial_event_cursor_integrity.sql` amplía la restricción para incluir los tres tipos corporales y crea el índice compuesto `(world_id,id)` para lecturas ordenadas por mundo y cursor. Conserva el carácter append-only del registro y no modifica ni elimina eventos existentes.

El ID es global, no consecutivo por mundo: los huecos entre eventos de un mismo mundo son normales. El replay deberá consultar `WHERE world_id=$1 AND id>$2 ORDER BY id`, nunca asumir que el siguiente ID será exactamente el anterior más uno.

**Estado al cierre de RB-04.35:** la migración 029 estaba creada, pero no se había aplicado. El consumo de `Last-Event-ID` fue incorporado posteriormente en RB-04.36. La aplicación de las migraciones 029 y 030 sigue sin verificarse.


### RB-04.36 — Reconciliación SSE con cursor durable

El servidor lee el cursor global de `rb_spatial_events` como texto y lo compara con `BigInt`, evitando la pérdida de precisión de JavaScript `Number` frente a un PostgreSQL `BIGSERIAL`. La migración `030_spatial_event_commit_order.sql` elimina el `DEFAULT nextval` y asigna el ID desde un trigger `BEFORE INSERT`, después de adquirir un advisory lock transaccional por mundo. Así, dos transacciones del mismo mundo no pueden reservar cursores efectivos en un orden distinto al de sus commits. `Last-Event-ID` se valida; valores ausentes, malformados o futuros se restablecen al high-water mark del mundo.

Cada conexión inicia con una instantánea de presencia y un ID SSE durable. Después consulta el registro cada 500 ms. Si existen eventos posteriores en la misma instancia del participante, genera una instantánea actualizada con el cursor más reciente. Si solo avanzó el registro en otra instancia, emite un evento `cursor` sin contenido de presencia, de modo que el cliente avance su checkpoint sin recibir datos de otra instancia.

El filtro de recuperación exige que el evento pertenezca a una membresía activa de la misma instancia que la identidad conectada. No transmite directamente el payload histórico de eventos de otros participantes. El cliente conserva el último ID por mundo en `localStorage` y lo envía como `Last-Event-ID` al reconectar. Cada snapshot también reconcilia los estados corporales persistentes: un avatar que vuelve a `standing` elimina la reacción corporal persistida anterior en el cliente, en lugar de mantener visualmente una caída ya recuperada.

**Semántica deliberada:** esta versión ofrece recuperación de estado mediante snapshots reconciliados, no reproducción exacta de cada evento de contacto o animación. Los eventos transitorios ocurridos durante una desconexión no se recrean; el estado espacial y corporal persistente se vuelve a consultar. El log es append-only y todavía no tiene política de retención, por lo que el cursor sigue siendo válido mientras se conserve la tabla.

**Orden del cursor:** la garantía de orden es por mundo. El trigger usa la misma clave de advisory lock que la serialización del movimiento remoto; el ID efectivo se obtiene después de adquirir el lock y el lock se conserva hasta el commit. Los IDs de mundos diferentes pueden intercalarse, lo cual es válido porque las consultas siempre filtran por `world_id`.

**Estado de despliegue:** las migraciones 029 y 030 existen en `main`, pero no hay confirmación de que se hayan aplicado en PostgreSQL. Sin aplicar ambas migraciones, no debe considerarse habilitada en producción la garantía de cursor durable y commit-order.

**Estado histórico de RB-04.36:** el sondeo se realizaba cada 500 ms por stream, con un máximo de dos streams por identidad. RB-04.37 reemplaza ese modelo por un dispatcher compartido por mundo.


### RB-04.37 — Dispatcher compartido por mundo

Se elimina el intervalo de polling individual de cada conexión SSE. El servidor mantiene un único dispatcher activo por mundo con un intervalo de 500 ms y una marca `busy` que impide ejecuciones solapadas. El dispatcher se crea cuando aparece el primer stream listo y se destruye cuando se cierra el último.

En cada ciclo realiza una lectura del high-water cursor del mundo y, si hay streams atrasados, una consulta agrupada que identifica las identidades con eventos visibles dentro de sus instancias activas. El cursor se calcula por identidad y se compara individualmente contra el cursor de cada stream; esto conserva la corrección cuando una identidad tiene dos conexiones con posiciones de replay diferentes.

Las identidades afectadas comparten una única promesa de lectura de presencia por ciclo. Todas sus conexiones reciben el mismo snapshot reconciliado, mientras que las identidades sin eventos visibles reciben únicamente un evento `cursor`, sin datos de otras instancias. El servidor mantiene además un índice `worldStreamsByWorld` para que el dispatcher y los broadcasters recorran solo las conexiones del mundo correspondiente, sin filtrar el conjunto global de streams. Los broadcasts de presencia y estado corporal también comparten la lectura por identidad cuando existen varias conexiones abiertas. La planificación de reconciliación está aislada en `src/engines/spatial/reconciliation.ts` y dispone de pruebas unitarias para cursores independientes, conexiones duplicadas, límites y precisión de `BIGSERIAL`.

Se establece un máximo de 512 streams SSE simultáneos por mundo, además del límite existente de dos streams por identidad. Si el buffer de salida supera 1 MiB se cierra la conexión para que el cliente se recupere mediante snapshot. El dispatcher destruye conexiones cuyo ciclo de consulta falla, evitando conservar clientes con estado de sincronización desconocido.

**Coste por mundo:** en un ciclo con actividad se ejecutan una consulta de high-water y una consulta agrupada de eventos visibles; las lecturas de snapshot se limitan a identidades afectadas, no al número total de streams. El dispatcher sigue siendo local al proceso Node.js: varias réplicas de servidor todavía ejecutarían un dispatcher por mundo en cada réplica. Un bus compartido entre procesos y pruebas de carga quedan para una etapa posterior.

**Estado de despliegue:** implementación en `main`; pruebas unitarias agregadas, todavía sin ejecución confirmada en CI. Las migraciones 029 y 030 continúan pendientes de verificación en la base de datos.


### RB-04.38 — Despertar de dispatchers entre réplicas

La sincronización entre procesos utiliza PostgreSQL `LISTEN/NOTIFY`, sin introducir Redis, NATS ni otro servicio obligatorio. La migración `031_spatial_event_commit_notifications.sql` instala un trigger `AFTER INSERT` sobre `rb_spatial_events`. El trigger publica en el canal `rb_spatial_events` únicamente el identificador del mundo y el cursor durable. PostgreSQL entrega la notificación después del commit de la transacción; los payloads de presencia y los datos personales no se transmiten por el canal.

Cada proceso Node.js mantiene una conexión dedicada del pool para ejecutar `LISTEN rb_spatial_events`. Al recibir una notificación válida, despierta el dispatcher local del mundo correspondiente. Si el dispatcher está ocupado, el ciclo periódico de respaldo (500 ms) detecta cualquier cursor pendiente. Cada réplica consulta PostgreSQL y reconcilia exclusivamente los streams que mantiene localmente; no intenta escribir en conexiones pertenecientes a otros procesos.

El listener valida el JSON, UUID y cursor decimal antes de invocar el dispatcher. Si la conexión se pierde, libera el cliente defectuoso y reintenta la suscripción con espera de tres segundos. El cierre ordenado detiene el listener y cancela el reintento. La base de datos continúa siendo la fuente durable: las notificaciones son señales de activación, no un bus de mensajes con garantía de replay.

**Límites:** PostgreSQL puede agrupar notificaciones iguales dentro de una transacción; el dispatcher siempre vuelve a consultar el high-water cursor y no depende de recibir una notificación por evento. Las notificaciones no sustituyen el registro append-only ni el cursor SSE. Cada réplica mantiene su dispatcher y su conjunto de sockets; el canal compartido solo comunica que hay cambios. La migración 031 debe aplicarse en la base de datos antes de esperar activación inmediata entre réplicas.

**Estado de verificación:** migración, listener, integración del servidor y pruebas unitarias del parser están en `main`. La aplicación de la migración, la reconexión real y las pruebas multi-réplica siguen pendientes de ejecución en un entorno PostgreSQL.


### RB-04.39 — Verificación de consistencia distribuida

Se añade una ruta de recuperación inmediata: cuando una conexión PostgreSQL vuelve a completar `LISTEN rb_spatial_events`, el proceso despierta todos sus dispatchers de mundos activos. Esto cubre la ventana en que la réplica pudo perder notificaciones mientras estaba desconectada; la reconciliación vuelve a consultar el cursor durable y no intenta reproducir un payload perdido. El sondeo periódico de 500 ms permanece como respaldo incluso cuando el listener está conectado.

La suite incorpora pruebas de integración PostgreSQL opcionales en `tests/spatial-event-notify-postgres.integration.test.mjs`. Con `DATABASE_URL` configurada, comprueban que dos conexiones distintas reciben una notificación confirmada y que una notificación emitida dentro de una transacción revertida no se entrega. Sin una base configurada, Node Test Runner marca esos casos como omitidos; no se debe interpretar un skip como validación de infraestructura.

El aislamiento de presencia sigue aplicado en la consulta de reconciliación: el evento debe pertenecer a una membresía activa y la identidad receptora debe tener una membresía activa en el mismo `world_id` e `instance_id`. El filtro de identidad se parametriza como UUID y cada réplica solo emite a sus propios sockets. La notificación compartida no contiene datos de presencia y no autoriza por sí sola a consultar ni emitir datos.

El listener utiliza una conexión dedicada del pool configurado. Con el tamaño actual del pool (`max: 5`), queda disponible una conexión menos para consultas ordinarias por proceso. La capacidad debe revisarse si aumentan la concurrencia o las necesidades de conexión.

**Estado de verificación:** están añadidas las pruebas PostgreSQL de fan-out y rollback, pero no se han ejecutado contra una base real en esta sesión. La prueba de dos réplicas completas, la pérdida/reconexión de red y la consulta de aislamiento entre instancias siguen pendientes. La migración 031 continúa requiriendo aplicación explícita.


### RB-04.40 — Métricas agregadas y diagnóstico espacial

Se incorpora un módulo de métricas por proceso en `src/engines/spatial/observability.ts`. Expone un identificador aleatorio de instancia, contadores de dispatchers, reconciliaciones, snapshots, cursores, streams SSE, desbordamientos y ciclo de vida del listener PostgreSQL. También acumula cantidad, total, máximo y promedio de duración para los ciclos de polling y la obtención de snapshots.

El endpoint `GET /internal/metrics/spatial` requiere un secreto configurado en `SPATIAL_METRICS_TOKEN` y un encabezado `Authorization: Bearer ...`. Si el secreto no está configurado, la ruta responde como inexistente; no publica métricas accidentalmente. La comparación del token usa longitud y comparación de bytes de tiempo constante. La respuesta no incluye IDs de mundos, identidades, coordenadas ni payloads de presencia: solo agregados de proceso y gauges de mundos/streams activos.

La instrumentación no añade Redis, NATS ni dependencias. Las métricas son locales a cada proceso y se reinician con él; no son un almacén histórico ni sustituyen un sistema de telemetría persistente. Se agregan pruebas unitarias de contadores, agregados de duración, gauges y ausencia de etiquetas de identidad/ubicación.

**Estado de verificación:** código y pruebas incorporados en `main`; no se afirma ejecución de build, typecheck ni pruebas en este entorno. Para consultar el endpoint en un despliegue se debe configurar `SPATIAL_METRICS_TOKEN` como secreto de entorno. No se ha probado la ruta contra un servidor activo.


### RB-04.41 — Latencia de entrega y sincronización entre réplicas

La migración `032_spatial_event_recorded_at.sql` añade `recorded_at` a `rb_spatial_events`, con valor predeterminado `clock_timestamp()`. Es una marca de tiempo de inserción en la base de datos; no representa exactamente el instante de commit, por lo que la medición incluye también el tiempo que la transacción permanezca abierta después de insertar el evento.

El dispatcher obtiene la marca de tiempo más reciente de los eventos visibles para cada identidad receptora y mide el intervalo hasta escribir el snapshot reconciliado en su stream SSE. También registra por separado el intervalo entre la recepción local de una notificación PostgreSQL y el inicio del polling correspondiente. Las métricas son agregadas por proceso y no conservan IDs de mundo o identidad.

Se añaden los agregados `event_to_sse_write` y `notification_to_poll` (cantidad, total, máximo y promedio), además de pruebas para timestamps inválidos/futuros y medición independiente de la notificación. Esto permite observar la demora desde el registro del evento hasta su entrega SSE y distinguirla del despertar del dispatcher.

**Límites:** la latencia medida termina en la escritura al socket del servidor, no en la recepción ni renderizado del dispositivo cliente. No es una medición de latencia de red extremo a extremo. La migración 032 debe aplicarse antes de desplegar este código; no se ha aplicado ni verificado en una base real. Tampoco se han ejecutado build, typecheck o pruebas automatizadas en este entorno.


### RB-04.42 — Confirmación de aplicación del cliente

Se incorpora `POST /v1/worlds/:id/ack`. El endpoint exige sesión bearer activa, membresía activa en el mundo, cursor decimal válido que no supere el high-water durable y secuencia de movimiento entera segura. Los cursores BIGINT se mantienen como cadenas y se comparan con `BigInt`, sin pérdida de precisión por conversión a Number.

La migración `033_spatial_client_acknowledgements.sql` guarda el último cursor confirmado por mundo, identidad y sesión. Las actualizaciones son monotónicas: un ACK atrasado no puede hacer retroceder el cursor ni la secuencia aplicada. El endpoint responde HTTP 202 después de persistir la confirmación.

El cliente web procesa los eventos durables `presence` y `cursor`, espera un `requestAnimationFrame` después de aplicar el estado y dibujar la escena, y luego envía el ACK. Los eventos transitorios `contact` y `body-state` no avanzan el cursor durable y no generan ACK independientes. El servidor mide además `event_to_client_ack`, usando el timestamp de inserción del último evento incluido en el cursor y el momento de recepción del ACK.

Se corrigen dos expresiones de ruta internas que no incluían `events` ni `telemetry-ping` en el segundo matcher; ambas rutas quedaban bloqueadas antes de alcanzar sus manejadores aunque la validación exterior las admitía. El matcher interno ahora contempla también `ack`.

**Límites:** `requestAnimationFrame` confirma que el navegador llegó al siguiente ciclo de renderizado tras actualizar el estado; no demuestra que cada píxel haya sido presentado físicamente por el panel. La latencia incluye el viaje del ACK HTTP de regreso al servidor y no es una medida de percepción humana. Los ACK se retienen por sesión; la migración crea `rb_purge_spatial_client_acknowledgements(interval)`, que permite purgar filas con una retención elegida entre 1 y 90 días. La operación debe programarse y supervisarse; la función no crea un cron automáticamente. La migración 033 no está aplicada y no se han ejecutado build, typecheck, pruebas ni validación multi-réplica en este entorno.


### RB-04.43 — Recuperación monotónica entre réplicas

La reconexión SSE consulta el ACK persistido para la combinación exacta de mundo, identidad autenticada y sesión autenticada. El cursor de reanudación es el mayor entre `Last-Event-ID` del navegador y el ACK durable, siempre limitado al high-water actual de PostgreSQL. Un cursor guardado futuro o malformado no se acepta. El servidor sigue enviando una instantánea inicial del estado actual antes de reanudar el flujo.

La migración 033 vincula las filas ACK mediante claves foráneas a mundo, identidad y sesión; borrar una sesión elimina sus confirmaciones. La función de purga utiliza delimitadores PL/pgSQL válidos y limita la retención solicitada a 1–90 días.

Se añaden pruebas unitarias de reanudación para cursor atrasado, cursor más nuevo, ACK futuro, cursor ausente, datos malformados y precisión BIGINT.

**Alcance:** la lógica y la migración quedan implementadas en el repositorio. No se ejecutó PostgreSQL real ni una prueba de dos procesos API. La notificación LISTEN/NOTIFY existente permite que cada réplica despierte su dispatcher local; esa propiedad aún requiere validación con las migraciones 031–033 aplicadas.


### RB-04.44 — Aislamiento de notificaciones por mundo

Se extrae el despacho de notificaciones PostgreSQL a `dispatchSpatialEventNotification`. El helper valida primero el payload mediante el parser común (UUID de mundo y cursor decimal normalizado con `BigInt`) y solo entonces invoca el callback del dispatcher. Los payloads inválidos no alcanzan ningún dispatcher; los errores del callback no rompen el listener PostgreSQL.

El listener de cada proceso utiliza este mismo helper, por lo que el identificador `worldId` recibido es el único destino entregado al callback. La reconciliación y la emisión siguen siendo locales a los streams del proceso; `LISTEN/NOTIFY` no transporta presencia ni sockets entre réplicas.

Se agregan pruebas unitarias para dos mundos con cursores distintos y para garantizar que un payload inválido no invoque el dispatcher. Se conservan las pruebas de integración PostgreSQL existentes para fan-out entre conexiones y rollback de notificaciones.

**Límite de verificación:** esto valida el enrutamiento de notificaciones a nivel de helper y la lógica del listener por inspección estática. No equivale a levantar dos procesos API, probar pérdida de red/reconexión ni comprobar el trigger real contra una base PostgreSQL. Las pruebas automatizadas no se ejecutaron en esta sesión. Las migraciones 029–033 siguen pendientes de aplicación/verificación en la base de datos.


### RB-04.45 — Recuperación de dispatchers tras reconexión

Se extrae `wakeSpatialWorldDispatchers(worldIds, wake)` para representar y probar la recuperación local ejecutada cuando PostgreSQL confirma nuevamente `LISTEN rb_spatial_events`. El servidor entrega las claves de `worldDispatchers` activas; el helper intenta despertar cada mundo y aísla excepciones síncronas para que un dispatcher defectuoso no interrumpa la recuperación de los demás.

Se agregan pruebas unitarias para:
- despertar todos los mundos activos después de restaurar la suscripción;
- continuar con los siguientes mundos si el callback de uno falla.

El callback de recuperación sigue iniciando `pollWorldDispatcher` para cada mundo local. La recuperación depende de la consulta durable de eventos y del snapshot de reconciliación; la notificación no se usa como transporte del estado.

**Límite:** las pruebas cubren la enumeración y el aislamiento de fallos del fan-out, no la desconexión TCP real, el temporizador de reintento de tres segundos, la restauración de LISTEN ni dos procesos API simultáneos. No se ejecutaron build ni pruebas en esta sesión; las migraciones 029–033 continúan pendientes de aplicación/verificación en PostgreSQL.


### RB-04.46 — Ciclo de vida del listener PostgreSQL

El listener ahora conserva una única función de cierre activa. Si se inicia otra instancia, primero detiene la anterior, limpia su temporizador de reconexión y libera su conexión dedicada. Esto evita que una generación antigua permanezca escuchando mientras la nueva generación ya no puede completar su callback `onReady`.

Se extraen predicados puros para comprobar que una generación sigue vigente y para impedir programar más de un reintento simultáneo. El cierre explícito y `closeDatabase()` invalidan las generaciones pendientes; si una llamada `pool.connect()` termina después del cierre o del reemplazo, la conexión obtenida se libera sin ejecutar `LISTEN` ni `onReady`.

Se agregan tres pruebas unitarias para generación vigente, generación obsoleta y programación única del reintento.

**Límite de verificación:** las pruebas cubren los predicados de control, no una conexión PostgreSQL simulada ni fallos TCP reales. No se ejecutaron build, typecheck ni pruebas en esta sesión. La reconexión real y el apagado del pool aún requieren prueba de integración con PostgreSQL.


### RB-04.47 — Pruebas deterministas del ciclo de vida del listener

Se extrajo `createSpatialEventListenerController` a `src/engines/spatial/listener-lifecycle.ts`. El controlador recibe dependencias para conectar, despachar notificaciones, programar/cancelar temporizadores y registrar transiciones. El adaptador de producción en `src/system/database.ts` lo conecta al `Pool` de PostgreSQL y conserva las métricas existentes.

La suite `tests/spatial-listener-lifecycle.test.mjs` utiliza clientes simulados con interfaz compatible con `PoolClient` y temporizadores controlados. Cubre:
- conexión y ejecución de `LISTEN rb_spatial_events`;
- despacho solo del canal espacial;
- desconexión por `error` y `end` sin duplicar reintentos;
- reconexión tras ejecutar el temporizador;
- cancelación del reintento al detener;
- cierre mientras `connect()` sigue pendiente;
- reemplazo de un listener por otro.

Estas pruebas ejercitan el controlador y el adaptador simulado; **no sustituyen** una prueba de PostgreSQL real ni simulan una caída TCP del servidor. No se ejecutaron build, typecheck o pruebas en este cambio. La validación de integración contra PostgreSQL configurado sigue pendiente.


### RB-04.48 — Integración PostgreSQL del listener de producción

Se agrega `tests/spatial-event-listener-postgres.integration.test.mjs`. Cuando existe `DATABASE_URL`, importa el adaptador compilado de producción (`dist/system/database.js`), inicia `startSpatialEventListener()`, espera el callback de conexión, publica un evento confirmado con `pg_notify('rb_spatial_events', ...)` desde una segunda conexión y comprueba que el handler recibe exactamente el `worldId` y el cursor decimal.

El bloque `finally` detiene el listener, ejecuta `closeDatabase()` y cierra el pool publicador. Sin `DATABASE_URL`, el test se marca como omitido; no intenta abrir conexiones.

La prueba verifica el recorrido PostgreSQL → listener real del adaptador → parser/dispatcher → handler, y el cierre ordenado. No verifica reconexión tras caída TCP, múltiples procesos de servidor ni aplicación de migraciones espaciales. **No se ejecutó en este cambio**, porque no se dispone de una conexión PostgreSQL de integración confirmada.


### RB-04.49 — Resiliencia ante fallos y cierre

Se amplía `tests/spatial-listener-lifecycle.test.mjs` con escenarios de fallo inicial de `connect()`, error al ejecutar `LISTEN` y finalización tardía de una conexión perteneciente a una generación reemplazada. Los casos comprueban reintento único, liberación de la conexión fallida y que una generación antigua no ejecute `onReady`.

La prueba PostgreSQL de producción ahora también publica una segunda notificación después de detener el listener y cerrar el pool del adaptador; comprueba que el handler no recibe nuevos eventos.

Se ajusta el tipo de los listeners `error` y `end` para ser compatible con los eventos tipados de `pg.PoolClient`, y se elimina un import de tipo que dejó de utilizarse.

**Cobertura añadida:** fallos de conexión simulados y error de suscripción; reconexión controlada; cierre que bloquea nuevos despachos; generación obsoleta; integración PostgreSQL condicionada a `DATABASE_URL`.

**Pendiente:** ejecutar las pruebas, build y typecheck; ejecutar la prueba PostgreSQL con una base real; probar interrupción TCP real y recuperación de PostgreSQL. Los tests simulados no demuestran por sí mismos la recuperación ante caída del servidor.


### RB-04.50 — Auditoría de consistencia del flujo durable

La revisión cruzada del flujo PostgreSQL → dispatcher → SSE → cliente → ACK detectó dos imprecisiones y las corrige:

1. **ACK de cursor inexistente:** el endpoint ya no acepta un cursor positivo solo porque sea menor o igual al high-water. Consulta el evento exacto por `(world_id,id)` y acepta únicamente el cursor cero (sentinela de flujo vacío) o un ID durable existente. Esto evita confirmar posiciones intermedias inventadas que no fueron emitidas por el servidor.
2. **Correspondencia cursor/timestamp:** la consulta de reconciliación ahora obtiene `recorded_at` del mismo registro que aporta el mayor ID, usando orden explícito por ID descendente. Antes, `MAX(id)` y `MAX(recorded_at)` podían proceder de filas distintas, distorsionando la métrica de antigüedad.

Se añade `isKnownSpatialAckCursor` y una prueba unitaria para el sentinela cero, coincidencia exacta, cursor intermedio y cursor ausente.

**Contrato revisado:** los IDs SSE durables son cursores de eventos espaciales de un mundo; los ACK se guardan por mundo, identidad y sesión. Los eventos transitorios `contact` y `body-state` no avanzan el cursor durable. El cursor de reanudación continúa limitado al high-water y se reconcilia mediante una instantánea de presencia.

**Límites detectados que permanecen:** el ACK confirma que el cliente ejecutó su actualización local y alcanzó el siguiente ciclo de renderizado; no demuestra presentación física de píxeles. Los snapshots representan estado actual, no reproducen animaciones transitorias perdidas. El dispatcher sigue usando un high-water global por mundo y filtra cambios visibles por la misma instancia. Las migraciones 029–033 deben estar aplicadas en PostgreSQL; no se han aplicado ni validado en esta sesión.

**Verificación:** cambios y prueba incorporados en `main`; no se ejecutaron build, typecheck, suite automatizada ni integración PostgreSQL en este entorno.


### RB-04.51 — Consistencia transaccional del estado corporal

La auditoría de `updateSpatialPresence` encontró que un contacto podía calcular un resultado `standing` mientras persistía una fila corporal anterior en estado `staggering`. Además, el UPSERT anterior usaba `GREATEST` para `state_until`, lo que impedía limpiar una ventana de recuperación antigua al volver a `standing`.

Se corrige el UPSERT de `rb_spatial_body_states`:
- Si el resultado autoritativo es `standing`, actualiza el balance y limpia `state_until`.
- Si existe una caída todavía vigente, conserva `fallen` y su vencimiento.
- Si el resultado sigue siendo no normal, conserva la política de balance mínimo y el vencimiento calculado.
- Cuando ya existe una fila corporal, también persiste la transición a `standing`; no se deja un estado anterior activo solo porque el nuevo resultado sea normal.

La actualización de posición del actor, desplazamientos de contrapartes, secuencias, estados corporales, eventos espaciales y auditoría se ejecutan dentro de la misma transacción de `updateSpatialPresence`. La transición de recuperación y su evento `body.state_changed` también comparten una transacción en `advanceBodyRecovery`. Un error antes del commit revierte las escrituras de esa operación.

**Límites:** esta revisión confirma el límite transaccional por inspección estática del repositorio y corrige la transición obsoleta de `staggering` a `standing`. No se ejecutaron pruebas, build, typecheck ni pruebas de concurrencia con PostgreSQL. La atomicidad declarada depende de que las tablas y triggers implicados permanezcan dentro de la misma base PostgreSQL y transacción.


### RB-04.52 — Broad phase de colisiones y desplazamientos encadenados

La consulta de cuerpos candidatos se amplía para cubrir no solo el contacto inicial del avatar que se mueve, sino también los cuerpos que pueden bloquear el desplazamiento transferido a una contraparte.

- `COLLISION_BROADPHASE_RADIUS_METERS = 1.68` cubre el radio corporal combinado, el desplazamiento transferido máximo (0.12 m) y el radio necesario para detectar un tercer cuerpo en el destino.
- `COLLISION_BROADPHASE_VERTICAL_METERS = 2 × BODY_HEIGHT_METERS` cubre contactos en cadena entre niveles verticales.
- La consulta mantiene `ORDER BY id`, `FOR UPDATE` y el límite de 257 filas. Si hay más de 256 candidatos, la validación existente rechaza la operación en lugar de resolver con información parcial.
- Se añade una comprobación posterior al solver: si el avatar que se mueve todavía se solapa con algún candidato tras los pases acotados, lanza `collision_resolution_incomplete`; la transacción revierte en vez de confirmar una posición solapada.
- La prueba de tercer cuerpo se desplaza a una posición fuera del antiguo radio de consulta, pero dentro del nuevo volumen capaz de bloquear el empuje.

La operación de movimiento continúa serializada con un advisory transaction lock por `world_id`, antes de bloquear filas de membresía. Esto evita que dos movimientos simultáneos del mismo mundo resuelvan usando el mismo estado anterior. El bloqueo es más amplio que una instancia: distintas instancias del mismo mundo también se serializan. Es una decisión conservadora de seguridad, con coste potencial de concurrencia.

**Pendiente de validación:** build, typecheck, tests automatizados, prueba PostgreSQL con dos transacciones concurrentes y medición del impacto del radio ampliado en el límite de 256 candidatos. No se afirma todavía que las colisiones multiusuario estén certificadas en ejecución.


### RB-04.53 — Propagación acotada de empujes entre cuerpos

El resolvedor de desplazamientos deja de descartar automáticamente un empuje cuyo destino está ocupado por un tercer cuerpo. Ahora intenta propagar el desplazamiento en la misma dirección mediante una cadena determinista.

- Los candidatos se procesan por identificador estable.
- Cada cuerpo puede desplazarse como máximo 0.12 m respecto de su posición inicial durante una resolución.
- La cadena tiene un máximo de 16 cuerpos y 8 niveles de profundidad.
- Cada intento trabaja sobre una copia provisional de las posiciones. Si un bloqueo no puede desplazarse dentro de los límites, ese intento se descarta sin aplicar movimientos parciales.
- Si la cadena se completa, se consolidan juntos los desplazamientos resultantes y se devuelve una posición final por membresía. El repositorio persiste esos cambios dentro de la transacción espacial existente, incrementando la secuencia y registrando eventos para cada cuerpo desplazado.
- Se agregan pruebas de propagación a un segundo y tercer cuerpo y de determinismo frente al orden de entrada.

La propagación es una aproximación discreta de contacto horizontal; no es todavía un solver de dinámica rígida, masa, fricción ni conservación física de energía. Tampoco resuelve una simulación global de todos los cuerpos en movimiento al mismo instante: los movimientos entrantes siguen serializados por el bloqueo transaccional del mundo.

**Pendiente de validación:** ejecutar build, typecheck y tests; probar cadenas con PostgreSQL real, conflictos de secuencia de múltiples clientes y límites de profundidad/cantidad; verificar que eventos y snapshots reflejen todas las membresías desplazadas. No se declara certificada la dinámica multiusuario hasta completar esas pruebas.


### RB-04.54 — Invariante de separación del resultado multi-cuerpo

Después de combinar las cadenas de empuje aceptadas, el resolvedor valida la disposición final antes de devolverla al repositorio:

- Cada cuerpo desplazado debe conservar la separación mínima respecto del avatar que inició el movimiento.
- Cada par de cuerpos desplazados debe conservar la separación horizontal mínima cuando sus intervalos verticales se solapan.
- Si la combinación de cadenas produce una superposición, se lanza `collision_resolution_incomplete`; la transacción espacial no debe persistir posiciones parciales.
- Se añade una prueba que comprueba la separación final entre el actor y todos los cuerpos desplazados, además de la separación entre cada pareja de cuerpos desplazados.

La comprobación es deliberadamente conservadora: valida las entidades que fueron desplazadas por esta resolución, no repara superposiciones preexistentes entre cuerpos que no participaron. El broad phase sigue limitado a los candidatos consultados y no equivale a una simulación global de toda la instancia.

**Pendiente:** ejecutar build, typecheck y suite automatizada; validar en PostgreSQL que una cadena aceptada actualiza todas las membresías, secuencias, eventos y auditorías dentro de una sola transacción, y que cualquier error revierte el conjunto completo. No se declara validación de runtime en esta etapa.


### RB-04.55 — Restricciones de colisión con obstáculos estáticos

Se añade al resolvedor una entrada opcional `StaticCollisionObstacle`:

- Identificador estable, centro 3D, radio horizontal y límites verticales `minZ/maxZ`.
- Valida dimensiones, coordenadas, identificadores y un máximo de 512 obstáculos por llamada.
- El avatar se separa del obstáculo sin generar desplazamientos ni tratarlo como una identidad/membresía.
- Si el movimiento propuesto cruza el obstáculo, la normal conserva el lado de origen para evitar resolver al otro lado por tunneling.
- Una cadena de empuje se rechaza si el destino de cualquier cuerpo invade un obstáculo estático.
- La separación vertical permite pasar por encima o por debajo cuando el volumen corporal no intersecta el intervalo del obstáculo.

Se añaden pruebas para penetración del avatar, bloqueo de una cadena, separación vertical y dimensiones inválidas.

**Límite importante de esta entrega:** el resolvedor ya acepta y aplica obstáculos, pero el repositorio todavía no consulta ni persiste una colección de obstáculos del mundo, por lo que esta capacidad no está activa en el flujo de movimiento de producción. Tampoco se implementa todavía geometría de paredes poligonales, puertas dinámicas ni obstáculos móviles. Antes de activarla hay que definir el contrato de almacenamiento/edición, el aislamiento por mundo e instancia y el índice espacial; después se conecta la consulta a `updateSpatialPresence`.

**Pendiente de validación:** build, typecheck, pruebas automatizadas y pruebas PostgreSQL. No se afirma ejecución de pruebas en esta etapa.

### RB-04.56 — Persisted, instance-scoped static obstacles

Migration `034_spatial_static_obstacles.sql` adds `rb_spatial_static_obstacles`. Each obstacle belongs to one world runtime instance through a composite foreign key; it cannot be attached to an instance from another world. The initial geometry is a vertical cylinder described by center coordinates, radius, and a vertical interval. Active obstacles are queried inside the movement transaction, using bounded coordinate and height filters, and passed into the authoritative collision resolver. More than 512 candidates fails closed instead of silently truncating geometry.

The integration affects only `remote` virtual movement. Physical LIVE presence is not blocked or redirected by virtual scene geometry. Obstacles are not yet exposed through a management API, editor, or authoring UI; this migration provides persistence and runtime consumption only. Polygonal walls, openings, dynamic doors, movable scene objects, obstacle versioning/cache invalidation, and administrative authorization remain future work.

**Rollout:** migration 034 must be applied before deploying code that reads `rb_spatial_static_obstacles`. Existing worlds remain unchanged because the table starts empty. No migration application, build, TypeScript check, unit test, database integration test, or runtime validation is claimed here.

### RB-04.57 — Persisted convex polygon collision

Migration `035_spatial_static_polygons.sql` introduces `rb_spatial_static_polygons`, scoped to a single world instance with a composite foreign key. The movement transaction loads only polygons whose stored XY bounds overlap the swept actor path and whose vertical interval can intersect the avatar. The query is capped at 257 rows; more than 256 candidates fails closed.

The initial geometry contract is deliberately bounded:
- One closed ring with 3–128 unique vertices.
- Convex polygons only; concave or open rings are rejected by the runtime resolver.
- Local-meter coordinates bounded to the world coordinate limit.
- Vertical interval controls whether the footprint blocks movement.
- Polygon footprints are treated as solid static geometry; avatars cannot enter them, and movement segments crossing the footprint are stopped to prevent tunneling.
- Push-chain destinations are also checked against polygon footprints.

This is a solid-footprint primitive, not yet a full architectural wall system. It can represent solid building footprints and terrain blockers, but not room interiors with wall openings, doors, windows, holes, concave outlines, multiple rings, or movable geometry. Those require a separate boundary/portal model and authoring workflow. No public polygon CRUD API or editor is included yet.

**Rollout:** apply migration 034 and then 035 before deploying the corresponding movement code. Both tables are empty after migration, so existing worlds have no new collision geometry until operators populate them through a future authorized authoring path. No migration application, build, TypeScript check, unit test, database integration test, or runtime validation is claimed here.
### RB-04.58 — Wall segments and traversable portals

Migration `036_spatial_walls_and_portals.sql` adds `rb_spatial_walls`, scoped to one world instance. A wall is a bounded 2D segment with thickness and a vertical interval. Its `openings` array stores normalized intervals along the segment (`start`/`end`, 0–1) and a state:
- `open`: the interval is removed from the solid wall, allowing traversal when the opening is wide enough for the avatar capsule.
- `closed`: the interval remains solid and blocks movement, providing the first door-state primitive.

The authoritative movement transaction loads nearby active walls with a 257-row sentinel and passes them to the collision resolver. The resolver checks wall thickness, vertical clearance, push-chain destinations and final separation. Wall and portal geometry is instance-isolated. Physical LIVE movement is not constrained by virtual walls.

This establishes line-segment walls and door-like openings, not a complete room graph or architectural editor. It does not yet model hinged/sliding door animation, access permissions, portal links between separately streamed regions, windows with glass/material behavior, wall-mounted objects, acoustic propagation, or room topology. Opening state is currently persisted as geometry data; a dedicated authorized door-control API and interaction events remain future work.

**Rollout:** apply migrations 034, 035 and 036 before deploying the matching movement code. Existing worlds remain unchanged until wall rows are authored. No migration application, build, TypeScript check, unit test, database integration test, or runtime validation is claimed.
### RB-04.59 — Rooms and spatial topology

Migration `037_spatial_rooms_and_topology.sql` introduces:
- `rb_spatial_rooms`: instance-scoped convex floor footprints with floor/ceiling elevations. A room is a navigable volume, not a solid collision polygon.
- `rb_spatial_room_portals`: explicit room-to-room links bound to a wall and opening index. Composite foreign keys enforce that both rooms and the wall belong to the same world runtime instance.
- `rb_spatial_room_connections`: a database view that exposes only active portal links whose referenced wall opening currently has state `open`.

`src/engines/spatial/rooms.ts` provides bounded room validation, point-to-room lookup, ambiguity rejection for overlapping room volumes, bidirectional graph construction and shortest-path traversal through open portals. The room geometry is intentionally convex and bounded in this first slice.

**Current boundary:** this stage adds persistence and pure topology primitives, not a public room-management API, room editor, automatic room generation, navigation mesh, obstacle-aware pathfinding, or client-side room streaming. Runtime movement still uses the wall collision model; this room graph is not yet used to authorize movement between rooms. A room portal is traversable in the graph only when the referenced wall opening is open. The SQL view and new tables require migration 037 before use.

**Rollout:** migrations 034–037 must be applied in order before deploying the corresponding spatial code. No migration application, build, TypeScript check, unit test, database integration test, or runtime validation is claimed.

### RB-04.60 — Room-aware topological navigation

Adds `src/engines/spatial/navigation.ts` with `planSpatialNavigation`. The planner resolves the origin and destination positions against the bounded room volumes, rejects ambiguous room geometry through the existing room lookup, and builds a route only from portals whose current state is `open`.

A successful result contains the ordered room IDs and the exact portal transition for each edge (portal ID, wall ID and opening index). It distinguishes same-room requests, endpoints outside room volumes, and disconnected rooms. The graph traversal is bounded to 512 rooms and 2,048 portal definitions and uses deterministic tie-breaking for equal-length routes.

The planner is a pure, topological service. It does **not** calculate door-center waypoints, steering vectors, navmeshes, obstacle-aware geometric paths, movement commands, access permissions, or live door subscriptions. A caller must reload current portal state and replan after a door changes; this function does not cache routes or guarantee that a portal remains open after planning.

**Validation status:** implementation and focused tests are committed to `main` and fetched back for content verification. Build, typecheck, automated tests and runtime/database validation have not been executed in this session.


### RB-04.61 — Geometric portal waypoints

Adds `src/engines/spatial/navigation-geometry.ts` with `planSpatialNavigationGeometry`. It takes the RB-04.60 topological route plus the current instance-scoped wall geometry and resolves each traversed opening into three ordered points: approach, threshold and exit. The approach/exit side is selected from the source and destination room centroids, not from a client-provided direction.

The planner checks that the referenced wall and opening exist, that the wall opening is currently open, and that its width can fit the configured body diameter plus clearance. The default horizontal body radius is 0.38 m with 0.10 m clearance on each side; a narrower portal returns `portal_too_narrow`. Wall geometry and options are bounded and validated. The crossing elevation must fall inside the wall's vertical interval.

**Boundary:** these are portal waypoints, not a complete path through a room. This slice does not run A*, navmesh search, obstacle avoidance between the avatar and approach point, dynamic steering, collision simulation, door interaction/authorization, or movement execution. The caller must fetch current active wall geometry and replan when a portal changes. No database query, API endpoint, migration or client integration is added.

**Validation status:** implementation and focused tests are committed to `main` and fetched back for content verification. Build, typecheck, automated tests and runtime/database validation have not been executed in this session.



### RB-04.62 — Bounded intra-room obstacle pathfinding

Adds `src/engines/spatial/navigation-path.ts` with `planSpatialRoomPath`. It computes a shortest polyline inside one convex room using a bounded visibility graph and deterministic Dijkstra search. Convex polygon obstacle footprints are inflated by the avatar radius plus clearance before candidate paths are evaluated; the planner rejects blocked endpoints and segments that cross inflated footprints.

Limits are explicit: at most 32 obstacle polygons, 128 total obstacle vertices and 130 graph nodes. Obstacles are filtered by the vertical span of the requested movement. The default horizontal body radius is 0.38 m and clearance is 0.10 m. The result reports route status, ordered XY points, path length and expanded-node count.

**Boundary:** this is a pure, single-room path primitive. It does not yet combine room-local paths across RB-04.61 portal waypoints, consume persisted obstacle rows from the repository, route around cylindrical obstacles or wall segments, build a navmesh, steer an avatar, or execute movement. The caller must supply current room and obstacle geometry. It is not a replacement for authoritative collision checks during movement.

**Validation status:** implementation and focused test cases are committed to `main` and fetched back for source verification. Build, TypeScript check, automated tests, database integration and runtime validation have not been executed in this environment.


### RB-04.63 — Composed room-to-room navigation routes

Adds `src/engines/spatial/navigation-route.ts` with `planSpatialNavigationRoute`. It composes the RB-04.61 portal approach/threshold/exit geometry with the RB-04.62 single-room pathfinder. For each room in the topological route, it calculates an interior path from the current position to that room's outgoing portal approach point; after the portal transition, the next room segment begins at the corresponding exit point. The final segment terminates at the requested destination.

Callers supply current room, portal, wall and per-room convex obstacle geometry through `obstaclesByRoom`. The result includes ordered room segments, portal transitions, per-segment distance and expanded-node counts, and total interior path distance. A blocked endpoint or unavailable intra-room path fails closed instead of returning a fabricated route. Same-room requests use the same interior pathfinder without requiring portals.

**Boundary:** this remains a pure planning composition. It does not load obstacle records from PostgreSQL, subscribe to door or obstacle changes, automatically replan, execute movement, or replace server-authoritative collision validation. The caller must refresh geometry and request a new plan after relevant world changes. Portal threshold crossing distance is not included in `totalDistanceM`; that value sums the room-local path segments only.

**Validation status:** implementation and focused route-composition tests are committed to `main` and fetched back for source verification. Build, TypeScript check, automated tests, database integration and runtime validation have not been executed in this environment.

### RB-04.64 — Persisted spatial navigation geometry loader

Adds `src/engines/spatial/navigation-repository.ts` with `loadPersistedSpatialNavigationGeometry(worldId, instanceId)`. It opens a read-only repeatable-read transaction, confirms that the requested runtime instance belongs to the supplied world, and loads one consistent snapshot of active rooms, walls, room portals, convex static polygons and static collision cylinders. Every geometry query is constrained by both `world_id` and `instance_id`; cross-instance geometry is not merged.

The loader enforces hard row limits before returning a snapshot: 512 rooms, 2,048 portals, 256 walls and 32 combined static obstacles, plus 128 total obstacle vertices. Overflow, malformed JSON geometry, invalid opening states, missing portal references or invalid room topology fail closed. Closed openings remain represented in the portal records so the route planner can report a closed portal rather than silently treating it as traversable.

Persisted cylinders are conservatively converted to circumscribed 16-sided convex footprints, so their planned clearance does not understate the stored radius. Instance-wide obstacles are supplied to each room-local path request; the pathfinder's vertical-span filter excludes obstacles outside the movement elevation.

**Boundary:** this is a database snapshot loader, not a public route endpoint or movement executor. The caller still has to invoke `planSpatialNavigationRoute` with the returned geometry, authorize access to the world/instance, and re-fetch/replan after geometry changes. Obstacles are currently instance-scoped rather than room-owned, so each room receives the same bounded obstacle set. No migration is introduced.

**Validation status:** source was committed to `main` and fetched back from GitHub for content verification. Build, TypeScript check, automated tests, database integration and runtime validation have not been executed in this session.

### RB-04.65 — Authenticated read-only navigation route service

Adds `src/engines/spatial/navigation-service.ts` and exposes `POST /v1/worlds/:worldId/navigation/route`. The request supplies an `instanceId`, an origin and a destination, each with finite bounded `x`, `y` and `z` coordinates. The route is planned from the persisted geometry snapshot and returned with `readOnly: true`; this endpoint does not mutate membership, presence, movement state or world geometry.

Authorization is checked inside the same repeatable-read database transaction that loads the geometry. The requested instance must belong to the requested world and be running; the caller must have an active membership in that exact world and instance, and the identity must remain active in the transaction snapshot. A world-level membership in a different instance is insufficient. The snapshot still scopes every geometry table by both world and instance IDs.

Malformed request coordinates return HTTP 400, missing instances return 404, inactive or mismatched instance membership returns 409, and unavailable or invalid persisted geometry returns a generic 503 without exposing database details. Route-planning outcomes such as no open path remain normal route results (HTTP 200 with the planner status).

**Boundary:** this is authenticated route computation only. It does not execute movement, reserve portals, guarantee a route remains valid after geometry changes, or authorize crossing when the avatar later moves. The authoritative movement/collision system remains responsible for actual traversal; clients must request a fresh route after relevant geometry changes.

**Validation status:** the service, endpoint and documentation were committed to `main` and fetched back for source verification. Build, TypeScript check, automated tests, API requests and database integration have not been executed in this session.


### RB-04.66 — Revisión de geometría y rutas condicionadas a snapshot

El loader de navegación calcula una revisión SHA-256 del snapshot normalizado que leyó dentro de su transacción REPEATABLE READ READ ONLY. La huella incluye el mundo y la instancia, habitaciones activas, portales y estados de apertura, paredes y obstáculos poligonales/cilíndricos normalizados. Las colecciones se ordenan por identificador antes de serializarse, para que el orden de retorno de PostgreSQL no cambie la revisión. Los obstáculos se incluyen incluso cuando la instancia todavía no tiene habitaciones.

POST /v1/worlds/:worldId/navigation/route devuelve geometryRevision junto con la ruta. El cliente puede enviar esa misma revisión en expectedGeometryRevision al solicitar una nueva ruta. Si la geometría actual ya no coincide, el servidor responde HTTP 409 con spatial_navigation_geometry_changed y la revisión actual; no entrega una ruta calculada como si correspondiera al snapshot esperado. El campo debe ser una cadena hexadecimal SHA-256 de 64 caracteres.

La comparación y el cálculo se realizan sobre el mismo snapshot de geometría que alimenta el planificador. No se añade una migración: la revisión es derivada y no se almacena. La huella identifica el contenido geométrico normalizado cargado, no sustituye la autorización de movimiento ni bloquea cambios posteriores a la respuesta. El motor de movimiento debe seguir validando colisiones, portales y permisos al ejecutar cada desplazamiento.

**Validación:** archivos actualizados en main y recuperados desde GitHub para verificar el contenido. No se ejecutaron build, TypeScript, pruebas unitarias, llamadas API ni integración PostgreSQL en este entorno.


### RB-04.67 — Prevalidación de vigencia antes de recorrer una ruta

Se incorpora `POST /v1/worlds/:worldId/navigation/validate`, autenticado por sesión. Recibe `instanceId` y `expectedGeometryRevision`, vuelve a cargar el snapshot persistido con autorización de pertenencia activa a esa instancia y compara su SHA-256 con la revisión de la ruta.

- HTTP 200: `{ valid: true, geometryRevision, readOnly: true }`; la revisión sigue vigente en el snapshot consultado.
- HTTP 409: `spatial_navigation_geometry_changed` y la revisión actual cuando cambió la geometría, o `active_instance_membership_required` si la identidad ya no pertenece activamente a esa instancia.
- HTTP 400: parámetros inválidos; HTTP 404: instancia inexistente/no disponible; HTTP 503: fallo de lectura.

El cliente debe ejecutar esta prevalidación inmediatamente antes de iniciar un tramo y solicitar una ruta nueva ante un 409. Es una comprobación de preejecución, no una reserva ni un bloqueo de geometría: puede existir una modificación después de la respuesta. Por eso no autoriza por sí sola movimiento ni sustituye las colisiones, límites y permisos que `updateSpatialPresence` aplica dentro de su propia transacción para cada desplazamiento. La ruta continúa siendo un plan de solo lectura.

**Validación:** código y documentación escritos en `main` y recuperados desde GitHub para inspección de contenido. No se ejecutaron compilación, typecheck, pruebas automatizadas, llamadas HTTP ni integración PostgreSQL.


### RB-04.68 — Evaluación acotada del progreso de navegación

Se añade `evaluateSpatialNavigationProgress`, un evaluador puro que convierte una ruta estática ya calculada en una secuencia ordenada de puntos de control. La secuencia conserva los puntos de cada tramo interior y añade, en orden, los tres puntos geométricos de cada portal (aproximación, umbral y salida), eliminando duplicados consecutivos. El cliente comunica su posición observada y el índice del siguiente waypoint; el evaluador devuelve `segment_in_progress`, `waypoint_reached`, `route_completed` u `off_route`, junto con distancia al objetivo y desviación transversal.

Los límites son explícitos: máximo 512 waypoints, coordenadas acotadas a ±1,000,000 m, radio de llegada configurable entre >0 y 3 m y corredor de desviación entre el radio de llegada y 10 m. Los valores predeterminados son 0.45 m y 2 m. La evaluación es horizontal (x/y), porque el planificador de tramos interiores actual no conserva altura por waypoint. El índice de progreso lo propone el cliente y debe mantenerse ligado a una ruta y revisión geométrica concretas.

**No ejecuta movimiento ni autoriza presencia:** no hay persistencia del progreso, seguimiento automático, steering, replanteo automático, token de ruta firmado ni integración en el renderer. La posición observada sigue necesitando pasar por las validaciones autoritativas de movimiento; un cliente no puede usar este resultado como permiso para teletransportarse ni para saltarse colisiones. Las pruebas unitarias están añadidas pero no ejecutadas en este entorno.


### RB-04.69 — Servicio autenticado de progreso sobre geometría vigente

Se añade `POST /v1/worlds/:id/navigation/progress`, protegido por la sesión bearer existente. El servicio exige la membresía activa exacta en la instancia solicitada, carga la geometría persistida mediante el snapshot `REPEATABLE READ READ ONLY`, compara `expectedGeometryRevision` y vuelve a calcular la ruta desde origen y destino antes de evaluar el progreso. Si la geometría cambió, responde HTTP 409 con la revisión actual; si no existe membresía activa, responde 409. La ruta devuelta siempre corresponde al snapshot recién cargado, no a una ruta arbitraria enviada por el cliente.

Contrato del cuerpo: `instanceId`, `origin`, `destination`, `position:{x,y}`, `nextWaypointIndex` y `expectedGeometryRevision`. Una ruta no disponible devuelve su estado de planificación y `progress:null`; una ruta válida devuelve el resultado del evaluador RB-04.68. El endpoint limita y valida coordenadas, índice y revisión.

**Límites de confianza:** `position` y `nextWaypointIndex` siguen siendo datos comunicados por el cliente. La respuesta lleva `advisory:true`; no certifica la ubicación física, no autoriza movimiento, no registra finalización ni concede recompensas. El índice tampoco es un cursor firmado ni persistido, por lo que no debe usarse para decisiones económicas, permisos o cumplimiento. La posición autoritativa continúa siendo la presencia validada por `POST /move`; una siguiente etapa debe enlazar progreso a esa presencia en servidor y mantener estado de ruta con control de versión antes de permitir automatización o consecuencias.
