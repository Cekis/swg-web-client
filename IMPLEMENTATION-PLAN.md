# SWG browser client implementation plan

> **Early plan, kept for reference.** Written on 11 December 2026 for the WebGL 2 client on `/`. It does not cover the native WebAssembly client on `/native/`. Work since then, such as outdoor ground and sky, live item menus and slash commands, is not reflected here. The offline walkthrough and preview it describes have been removed. The time estimates were never revised. See the [README](README.md) for how to use the client and [docs/PARITY.md](docs/PARITY.md) for what is missing.

**Baseline** · v0.7.0-preview.1 · 11 December 2026 · Compatible test deployment

**In progress** · v0.7 · Inventory, equipment and character status.

The first playable goal is a complete activity in Dungeon 1. Enter as an existing character, identify a nearby NPC, talk to them, use an object, inspect an item, walk through an allowed doorway, log out and return with the expected state. Use one connected series of rooms to prove the whole experience before expanding it across the galaxy.

**Local 1.0** adds a repeatable outdoor route, a quest, inventory and equipment changes, a ground encounter, recovery, travel and a return to the roster. Keep a local list of supported places and actions. Broader coverage of professions, player economies, social systems and space follows the same acceptance process.

[Milestones](#delivery-map) · [0.6 checks](#06-conversations-and-server-windows) · [Terrain study](#terrain-study) · [Later systems](#coverage-beyond-the-first-ground-release) · [Test and release criteria](#verification-and-release-process)

## Where to start

1. **Verify the read-only inventory against an authorized live character.** Compare the bag, slots, credits and available status with the native client. Keep live item changes gated until the reversible workflow is validated.
2. **Prove terrain early.** Time-box a terrain investigation alongside v0.7. It carries the largest uncertainty and can proceed using local data while interaction work continues.
3. **Finish one indoor activity.** Deliver conversations, item changes, door permissions and movement before attempting every planet. If terrain takes longer, indoor play can still ship.
4. **Expand through real activities.** Each release ends with a player-visible demonstration, a failure case and evidence of the resulting server state. A working preview demonstrates the browser side only.

### Delivery map

These are proposed release boundaries. Read the dependency column as the earliest useful starting point. The release numbers give the preferred delivery order for one developer.

| Release | Player outcome | Depends on | Planning allowance |
| --- | --- | --- | --- |
| [0.5](#05-targeting-and-examine) | Select, inspect and open menus | 0.4 | Delivered locally |
| [Terrain study](#terrain-study) | See a measured patch of Tatooine offline | 0.4 | 1–2 weeks, time-boxed |
| [0.6](#06-conversations-and-server-windows) | Talk to an NPC and operate a terminal | 0.5 | Implemented locally, live choices unverified |
| [0.7](#07-inventory-equipment-and-status) | Inspect a bag, change gear and see status | 0.5, dialog support from 0.6 | 3–6 weeks |
| [0.8](#08-indoor-movement-and-doors) | Complete the indoor activity | 0.5 for doors, 0.6–0.7 for the full route | 4–7 weeks |
| [0.9](#09-outdoor-world) | Explore one outdoor district and enter a building | Terrain study, 0.8 | 8–16+ weeks |
| [0.10](#010-map-travel-and-scene-changes) | Navigate by waypoint and travel between supported areas | 0.6, 0.9 | 4–8 weeks |
| [0.11](#011-quests-and-progression) | Complete a quest and retain the reward | 0.6–0.7, 0.10 for cross-zone objectives | 5–10 weeks |
| [0.12](#012-ground-encounters-and-recovery) | Use abilities, recover and collect loot | 0.5, 0.7–0.8, 0.10 for respawn travel | 6–12 weeks |
| [1.0](#10-local-ground-release) | Repeat the full ground route reliably | All above | 4–8 weeks |

**Planning assumptions.** The ranges assume one full-time developer working on the current JavaScript client, with tests and local validation included, access to matching assets and a working server. The original estimates included 2–4 developer-weeks for 0.5. The remaining allowances total 11–20 developer-weeks through the indoor milestone including the terrain study, and roughly 38–74+ through local 1.0. These are provisional estimates without measured delivery history. The outdoor estimate is open-ended until height accuracy and streaming are demonstrated. Re-estimate after the terrain study, then after each release. Later systems are estimated separately once scoped.

### Work that can overlap

| Track | Can start now | Integration point |
| --- | --- | --- |
| Object interaction | Inventory and equipment views using the entity index and validated menu | Menus and typed actions shared by conversations, items and abilities |
| World rendering | Terrain survey and a small offline sample | Indoor portal transitions and outdoor terrain meet at a building entrance |
| Movement and appearance | Measure frame times, investigate long motion gaps and compare actor details | Recheck the same Hall 7–8 route after every change |
| Server compatibility | Match each message to the deployed source and create a simulator case | Enable a live feature only when its success and failure states are understood |

With one developer, alternate short terrain investigations with player-facing changes. If work is split later, keep one shared event format and one set of acceptance routes. The terrain study can proceed independently of inventory.

## Starting evidence

| Area | What works today | Coverage still needed |
| --- | --- | --- |
| Connection | Loopback Node gateway on each PC, optional deployment discovery, portable Windows package, server selection, roster, one active character, game handshake and confirmed logout | Profile-aware authentication, stronger recovery from stale streams, scene changes and interrupted sessions |
| Presentation | WebGL 2, Three.js, textured rooms, floor triangles, furniture, first and third person, radar, keyboard and touch movement | Outdoor surfaces, more appearance formats, occlusion, interaction feedback, sound and effects |
| Actors | Local skeletons, animations, direct wearables, hair, supported body and color values, NPC outfit files, buffered motion | More poses, live appearance changes, accessories, mounts, facial detail and visibly correct motion through long update gaps |
| World state | Named entity index, supported baselines and deltas, selection, server-backed menus, Examine, NPC replies and standard scripted forms | Broader baseline and delta updates, ownership, stats, permissions, UI events, reliable action outcomes |
| Communication | Nearby chat, tells, single-recipient mail, preview and local protocol simulator | Channels, groups, richer localization and attachments. Opening live mail can mark it read. |

The live checks covered Dungeon 1, Halls 7 and 8, including a dressed human player and nearby NPCs. The asset check covered all 20 local player templates, 12 NPC templates, a dressed player and a fallback case. One tested droid only supplied an idle clip. Run `npm test` to check simulated interactions, model handling and movement. Live coverage is recorded separately below.

The gateway currently tracks up to 50,000 objects and sends at most 80 nearby entries within 85 metres in the current room and linked rooms, or in world space when there is no room. Changed lists can be emitted every 50 ms. Outdoor walking requires a new ground source. The existing renderer keeps model and texture promises for the session. These are the starting constraints for streaming and performance work.

## Architecture to keep

| Responsibility | Current code | Planned change |
| --- | --- | --- |
| Launch and login | [WebClient.ps1](WebClient.ps1), [deployment.js](lib/deployment.js), [exchange.js](lib/exchange.js), [login.js](lib/login.js) | Retain Server Manager ownership of Docker. Show the detected login mode and supported capabilities. |
| Transport | [server.js](server.js), [udp.js](lib/udp.js), [game-peer.js](lib/game-peer.js) | Keep the local JSON event stream and session-bound actions. Add stream sequence numbers, bounded queues, reconnect diagnostics and explicit scene resets. |
| Protocol and state | [world-messages.js](lib/world-messages.js), [world.js](lib/world.js), [scene.js](lib/scene.js), [entities.js](lib/entities.js), [interactions.js](lib/interactions.js), [strings.js](lib/strings.js) | Extend typed requests and session-bound results for conversations and windows. |
| Models and terrain | [assets.js](lib/assets.js), [iff.js](lib/iff.js), [characters.js](lib/characters.js), [visual-assets.js](lib/visual-assets.js) | Extend worker-based conversion, cache accounting and narrowly scoped readers for strings, terrain, snapshots, buildout tables and effects. |
| Browser | [world.js](public/world.js), [viewport.js](public/viewport.js), [navigation.js](public/navigation.js), [motion.js](public/motion.js), [rig.js](public/rig.js), [targeting.js](public/targeting.js), [controls.js](public/controls.js), [radial.js](public/radial.js), [examine.js](public/examine.js) | Keep panels and streaming in separate modules. Share movement geometry with the gateway. Add new browser modules to the explicit file list in `server.js`. |
| Tests | [client](test/client.test.js), [scene](test/scene.test.js), [characters](test/characters.test.js), [world](test/world.test.js), [interactions](test/interactions.test.js) | Extend the simulator and add short, deterministic fixtures per feature. Keep optional installation and live checks separate. |

### Rules for every new feature

- **Object identity.** Keep signed 64-bit network IDs as decimal strings. Pair them with a scene generation and an object lifetime. A destroyed object or previous scene cannot receive a delayed menu, texture, action result or movement update.
- **Authority.** The browser proposes an intent. The gateway resolves the controlled character, current target, allowed action and parameters from the active session. The game server decides the outcome. Rendered interpolation and cursor positions never establish range, permission or ownership.
- **Actions.** Separate a request being sent, a server accepting it and a resulting state change. Track the expected response per action. If the outcome is uncertain, refresh the affected state before offering a retry. Never automatically repeat a purchase, transfer, response, quest reward, mail or other state-changing request.
- **Preview.** Use the same display events and panel code with a deterministic simulator. Keep preview clearly labeled and route its actions locally. Real sessions must never receive synthetic patrols, rewards or responses.
- **Configuration.** Use the configured deployment or the server selected in the browser. Read the supplied game files in place. Only registered resource keys cross the browser boundary. Keep the gateway on loopback and retain same-origin checks. Keep credentials, tokens, chat, mail and raw session traffic out of fixtures and logs.
- **Scope.** All planned client work belongs in this repository. Use the matching server sources as read-only protocol references. Any server rebuild, data regeneration, new authentication service, deployment change or publication is a separate decision.

## 0.5 Targeting and Examine

**Demo.** Click a moving guard, see the correct name and distance, use a short right-click to open its available actions, choose Examine and keep the target selected while the guard walks. Right-drag still turns the camera. A click on empty floor opens no menu.

### 0.5 delivery checklist

**Delivered locally on 11 December 2026.** In the offline Hall 8 walkthrough, both guards shared an appearance but could be targeted independently. A right-click opened a radial menu, Examine followed the moving guard, dragging interrupted camera tracking, and empty floor cleared the selection. The deterministic fixture covers disappearance, replacement and delayed responses.

**Live verification.** From Hall 7, the client selected a level 3 Rak'qua Guardian and the Computer Terminal in the Office. The Guardian returned an enabled Examine and an empty attribute list. The terminal returned Examine and Use, a localized description, condition 100 / 100 and Volume 1. Refresh returned the terminal attributes again. Both camera modes were checked. The game server confirmed logout. No terminal operation or chat was sent.

**Scope at 0.5.** Target selection and camera actions stay local. Ray picking depends on available geometry. See 0.6 for the additional live menu actions.

| Order | Implemented scope | Acceptance check |
| --- | --- | --- |
| 1 | Add `test/fixtures/interactions` and an offline scenario with two visually identical NPCs, a terminal, a static prop, a wall and an actor that disappears. Use the existing simulator in `test/world.test.js`. | Replay from a clean session produces the same event order. Preview cannot emit a live action. |
| 2 | Add `lib/entities.js`. Have `World` and `Scene` share one entity index. Decode the initial supported creature, tangible and cell fields, end-of-baseline readiness and subsequent changes. Index children by parent. | Signed IDs, out-of-order creation, reparenting, replacement, duplicate changes and destruction produce one correct object each. |
| 3 | Add `lib/strings.js` for bounded English string table lookups. Resolve custom names, string table IDs, template labels, radial labels and attribute keys. Show a readable fallback for unknown entries. | Two actors sharing a mesh can display different names. Unknown tables and malformed strings leave the scene usable. |
| 4 | Add `public/targeting.js`. Pick the nearest visible actor or usable object by camera ray. Map each skinned submesh to its owning actor. Account for walls and closed doors. Add a ring, optional nameplates, a compact target panel and keyboard cycling. | Clicking hair, clothing or body selects the same actor. A wall blocks selection. The ring and radar use the same interpolated pose. |
| 5 | Centralize pointer and keyboard handling in `public/controls.js`. Preserve left-drag orbit, right-drag turn, V, wheel zoom, chat focus and normal text editing. Distinguish clicks from drags, cancellation and lost capture. Add touch selection and an accessible menu button. | Movement and selection do not fire while typing. Ending a drag never opens a menu. Escape closes the top panel before clearing the target. |
| 6 | Add `lib/interactions.js` and `public/radial.js`. Reconstruct local menu defaults, request the server’s combined menu where applicable, preserve nested entries and disabled states, and distinguish local actions from selections requiring notification. | Accept a reply only for its current target and request. Exercise late replies, sequence wrap, target changes, unavailable actions, range changes, despawn and zone reset. |
| 7 | Add `public/examine.js`. Request missing attributes, key responses by object and revision, display localized values and show loading, unavailable and retry states. Start with supported read-only actions. | Examine displays the right object even if replies arrive in reverse order. No unsupported action sends a command. |
| 8 | Run regression tests, exercise the interaction preview, then check an eligible target in a permitted live session. Record which steps the server actually confirmed. | The demo passes in both camera modes. End the session with confirmed logout. If the chosen NPC has no menu, use another eligible target and keep that limitation visible. |

**Input contract.** A short left-click selects. A short right-click on a valid target selects it and opens its in-game menu. A short left-click on the ground clears selection. Left-drag orbits in third person and right-drag turns. Give text fields and open dialogs priority over world controls. Handle pointer cancellation, window blur and browser zoom. Reserve double-click actions until their default behavior is verified.

**Proposed data flow.** `parseWorld` decodes the message, the entity index applies it, `Scene` emits a small projection and the viewport associates each visible root with its entity. A request such as `examine` carries only the selected ID and current scene generation. Keep the server’s menu sequence separate from the browser request ID and the command queue sequence. The browser receives the valid choices for a particular target. The gateway rechecks the choice at use time. Ordinarily, purely visual selection can stay local. Mirror a server-side target only where the matching client protocol requires it.

**Reference points.** Start with `BaselinesMessage`, `DeltasMessage`, `ClientObject`, `CreatureObject`, `CuiRadialMenuManager`, `CuiMenuInfoHelper`, `MessageQueueObjectMenuRequest`, `ObjectMenuSelectMessage`, `ObjectAttributeManager` and `AttributeListMessage`. The native menu code combines client defaults with server data and uses an 8-bit sequence. Test wraparound explicitly. The local English string directory contains `ui_radial.stf` and `obj_attr_n.stf`.

## Terrain study

**Decision to make.** Can the existing JavaScript worker produce walkable outdoor ground accurate enough for the game server, with believable scenery and bounded load time?

A read-only structural check found 11 local snapshot files with matching terrain files. The counts below describe the files. Actual rendering and placement still require validation.

| Scene | Terrain layers | Snapshot nodes | Why test it |
| --- | ---: | ---: | --- |
| Dungeon 1 | 2 | 3,216 | Compare known indoor transforms with snapshot placement |
| Tatooine | 274 | 15,823 | Pilot a populated district and test streaming pressure |
| Corellia | 395 | 7,150 | Its terrain reaches nesting depth 27 and the current IFF reader rejects it |
| Naboo | 404 | 6,532 | Exercise a second terrain composition after the pilot |

An earlier buildout check (its report is not in this repository) found no missing template references across 793 tables and 89,379 rows. That check covers the server catalog and file presence. It does not prove that browser geometry, object placement or terrain height is correct.

- [ ] Add a read-only asset survey with counts, format versions, unsupported records and a reproducible report. Use a bounded iterative traversal for deep terrain with limits on nesting, lengths, record counts and expansion. Preserve malformed-file tests for the existing reader.
- [ ] Trace `TerrainGenerator`, `ProceduralTerrainAppearance`, `ClientProceduralTerrainAppearance`, `WorldSnapshot` and `SharedBuildoutAreaManager` in the matching checkout. Inventory the boundaries, height effects, filters, noise, roads, water and terrain modifications used by the pilot.
- [ ] Choose a Tatooine landmark and a small tile grid around it. Mos Eisley is the preferred candidate if its placement and a suitable comparison route can be verified. Include a slope, a structure entrance and at least one tile boundary.
- [ ] Generate a height grid, normals, textured ground and a collision query from the same calculation. Compare fixed sample points against a trusted local reference. Record height errors, seams, generation time, memory and any server corrections separately.
- [ ] Load a sample of snapshot nodes and buildout records. Check transforms, parent cells, event conditions and stable IDs against the reference. Reconcile duplicates when live objects arrive.
- [ ] Record the decision. Continue with JavaScript if it meets the accuracy and timing targets. If accurate but slow, try precomputed local tiles or more worker scheduling. If inaccurate, isolate missing rules and keep the area preview-only. Consider a native or WebAssembly helper only after measuring the gap and agreeing on the extra build work.

**Exit test.** Provide a repeatable offline tile demonstration and an error report with a go or hold decision. Never send movement on guessed elevations. A blocked terrain study must leave indoor development usable.

## 0.6 Conversations and server windows

**Local delivery.** The HTTP and UDP simulator exercises a menu, a conversation with a reply and stop, and a terminal list with an incremental update and submission. The browser preview adds a visitor pass, text entry, confirmation and guard follow-up. Movement defaults to running. WASD controls movement and holding Shift walks. Release, Stop, Esc and focus loss cancel movement.

**Live scope.** The Hall 7 menu check found Examine on nearby NPCs and a server-notified Use on the office computer. Logout was confirmed. Choice and Use testing stays in simulation to protect quest progress. Live conversation and terminal submissions remain unverified. Specialized scripted controls are unsupported.

**Demo.** Talk to an eligible NPC, choose a response, close the conversation and use a terminal that presents a server-created window.

- [x] Build a typed action dispatcher on `World.action`. Validate permitted commands and arguments, correlate command results and wait times, expose rejection reasons and expire stale actions on scene changes.
- [x] Implement NPC conversation start, message, response list, selection and stop events. Bind each response list to the current speaker and conversation. Handle replacement, walking away, interruption and NPC removal.
- [x] Anchor speech to the speaking NPC in both camera modes. Show numbered replies only when available, keep movement and camera controls active and leave the closing line visible briefly.
- [x] Add a bounded renderer for the server’s scripted UI, often called SUI. Support text, buttons, lists, input, confirmation and incremental updates first. Return only the event and properties requested for that page. Treat labels as text and reject unsupported scripts, URLs or widgets.
- [x] Add a panel manager for focus, Escape, keyboard navigation, touch targets, screen edges and HUD stacking. Keep chat drafts and camera input isolated from active forms.

**Exit test.** An outdated choice cannot answer a new conversation. Duplicate clicks submit once. A page update replaces the intended controls. An unsupported page can be dismissed without sending a fabricated answer. Reference `CuiConversationManager`, the NPC conversation messages, `SuiCreatePageMessage`, `SuiUpdatePageMessage` and `SuiEventNotification`.

## 0.7 Inventory, equipment and status

**Preview delivery.** Press I for a rotatable character, status, credits, worn slots, inventory, nested bags, search and sorting. The simulator covers the player’s inventory tree and a zero cash balance over HTTP and UDP. The browser preview supports jacket swaps, unequipping, restoring the original outfit, moving items, splitting and combining stacks and reading a datacard. Mouse look applies relative motion directly to the camera. WASD sets the travel direction relative to that view. Alt switches to the cursor for interface actions.

**Remaining work.** Live display uses only existing replication. Verify it on a designated character, handle authorized container opens for missing contents, broaden equipment and appearance coverage, and verify server-confirmed changes and recovery before enabling live item actions. Live writes are unavailable.

**Demo.** Open the character panel and a nested container, inspect an item, equip a reversible clothing item, see the model change, then restore the original outfit.

- [ ] Decode inventory, equipped slots, nested containers, ownership, quantities, condition, capacity, credits and the character’s available status pools from initial state and later changes. Distinguish unavailable fields from real zeroes.
- [x] Deliver read-only inventory and paper doll with category icons, item descriptions, stack counts, sorting, search, accessible selection and empty states.
- [ ] Request container contents only when permitted and distinguish confirmed empty bags from unreported contents.
- [ ] Add equip, unequip, move, split, combine and use one action type at a time. Enforce slot, container, quantity and session rules in the gateway. Show pending state until the expected server changes arrive. Keep irreversible actions out of the initial test.
- [ ] Update worn items, customization, attachments and the rendered model from confirmed state. Keep the last valid model visible while a replacement loads. Track unsupported appearance slots and fallback reasons.
- [ ] Display posture, relevant status effects and player or target vitals only where the server provides them. Use `CuiInventoryManager`, `ClientOpenContainerMessage`, `CreatureObject` and `ClientCommandQueue` as references.

**Exit test.** Moving an item between bags cannot duplicate it or make it appear equipped. A full bag or denied transfer leaves the original item intact. Re-entering the world reproduces the confirmed equipment state. Verify restoration on a designated test character before declaring live write support.

## 0.8 Indoor movement and doors

**Demo.** Walk the connected Dungeon 1 route, operate an allowed door or lift, encounter a restricted entrance, interact with a nearby object, return and log out.

- [ ] Replace room connectivity alone with portal boundaries, transforms, cell permissions and dynamic door state. Handle late arrivals of cells and permissions. Keep the rendered door and movement boundary synchronized.
- [ ] Add collision shapes for solid props, wall clearance, stairs, slopes and slippery corners. Match the server’s treatment of other actors. Prevent camera clipping with a swept camera path and a close-up fallback.
- [ ] Separate input, facing and movement reconciliation. Handle walk, run, reverse, strafe, turn-in-place, sit and stand. Stop on focus loss. Smooth small corrections and immediately honor an authoritative relocation.
- [ ] Add supported posture and directional clips, better foot placement, a visible fallback for unsupported animations and an audit of missing assets. Improve skin, hair, accessory and material fidelity where comparison reveals a mismatch.
- [ ] Add volume controls, footstep and door sounds, ambient loops and selected interaction effects from the local installation. Clean up sounds and effects when a room unloads. Respect browser audio activation and mute.

**Exit test.** Repeat the route both ways, including a closed door, a permission change, a blocked corner and a slow-loading room. The avatar, camera, radar, parent cell and saved position remain consistent. Use `UpdateCellPermissionMessage`, `PlayerCreatureController`, `RemoteCreatureController` and the portal and collision readers as references.

**Indoor milestone.** Demonstrate selection, a real interaction, an inventory view, a reversible equipment change, legal traversal, a denied action, confirmed logout and re-entry in one run. If the starting hall lacks a suitable terminal or NPC, identify a reachable supported room and record the exact route.

## 0.9 Outdoor world

**Demo.** Walk from a recognizable outdoor landmark across tile boundaries, enter a building and come back outside without a jump, duplicate building or lost target.

- [ ] Implement the validated terrain rules, height and normal queries, surface materials, blended textures, water, sky, fog, environmental lighting and vegetation. Account for roads, flattened building pads and dynamic terrain changes where present.
- [ ] Stream tiles around the player with multiple levels of detail. Prioritize nearby collision and low-detail surfaces, stitch edges between resolutions, cancel obsolete jobs and bound cache memory. Keep full-resolution geometry close to the player.
- [ ] Reconstruct static placement from the relevant snapshot and buildout tables. Respect local-to-world coordinates, parent chains, deleted objects and event visibility. Resolve live overrides by stable ID. Avoid displaying duplicate props or actors.
- [ ] Replace full-list scans with a spatial index for nearby objects and room membership. Send incremental changes plus a recoverable snapshot. Preserve the selected object independently of renderer visibility limits. Degrade distant detail before delaying movement or input.
- [ ] Add camera and object culling, animation update budgets by distance and measured GPU resource eviction. Use a shared coordinate origin for rendering and convert back to server coordinates at the gateway.
- [ ] Enable outdoor walking only in areas that pass the ground and portal checks. Add a second district with a different terrain composition before presenting the system as reusable.

**Exit test.** Run the pilot route from a cold cache, turn back during loading, cross a seam, enter and exit a building, then re-enter the game at the expected location. There should be no holes, persistent drift, duplicate buildings or repeated correction loop. Missing collision data stops movement and identifies the unavailable section.

## 0.10 Map, travel and scene changes

**Demo.** Place or select a waypoint, reach a travel point, change scenes using a supported route and return.

- [ ] Build a planet map with known locations, zoom, labels, player position, waypoint direction, distance and a distinct indoor floor view. Match map orientation to radar and camera heading. Support create, rename, activate and remove only where confirmed by the server.
- [ ] Implement travel point lists, route availability, fare display and confirmation for supported travel modes. Include an explicit cancellation path. Read actual availability and prices on each transaction.
- [ ] On a new scene, stop movement, cancel pending interaction requests, release old visual and audio objects, clear stale selections and rebuild entity state before enabling input. Preserve session-level state only where valid.
- [ ] Extend scene support using a coverage table per planet, city, dungeon and transport endpoint. Include required assets, walkability, transition checks, re-entry and known exceptions.

**Exit test.** A canceled trip changes neither position nor balance. Successful travel produces exactly one charge where applicable and one authoritative destination. Late events from the old scene cannot alter the new one. A failed transfer offers recovery without silently purchasing again. Trace `PlanetMapManager`, `TravelManager` and the travel point list messages.

## 0.11 Quests and progression

**Demo.** Accept a simple, non-combat objective, track it across a room or zone, advance it, receive a reward and verify progress after relogging.

- [ ] Add quest offers, prerequisites, localized descriptions, player choices, tasks, counters, timers, journal filtering, objective markers and completion events.
- [ ] Support mission terminals separately from scripted quests. Handle list requests, details, acceptance, updates, abandonment confirmation, expiration and shared objectives when supported.
- [ ] Show experience, profession, level, skill or expertise changes using this deployment’s data. Reflect newly available actions in menus and toolbars. Separate display from irreversible choices.
- [ ] Reconcile reward dialogs, item grants, credits and journal state. Cover interrupted hand-ins, full inventory, repeated events, unavailable tasks and logout mid-objective.

**Exit test.** A partially completed objective survives a reconnect. Advancing and claiming it once updates the journal and reward inventory exactly once. Use `QuestJournalManager`, `CuiMissionManager` and the quest task and mission message families.

## 0.12 Ground encounters and recovery

**Demo.** Select a permitted training target, use an available ability, see the result, recover and inspect any authorized loot.

- [ ] Resolve intended and current targets, faction and grouping rules, range indicators, line-of-sight feedback and server restrictions. Ensure an ordinary selection or camera movement cannot initiate an action.
- [ ] Build an accessible, configurable toolbar, key bindings, command queue state, cooldowns, resource costs, targeting feedback and interrupt or cancellation states. Use the server’s command results, timings and status updates.
- [ ] Connect reported outcomes to actor animations, posture, effects, audio, status changes and a filterable combat log. Support friendly and self-targeted abilities where available. Keep displayed damage, healing and rewards tied to server events.
- [ ] Implement incapacitation, revival, cloning or respawn selection, loss of input during transitions, restored control and authorized loot windows. Handle simultaneous claims and disappearance of the source.

**Exit test.** Check success, rejection, unavailable range, interrupted ability, expired target, re-entry during recovery and an already-claimed item. A denied action cannot create a local benefit. Start with `CuiCombatManager`, `GroundCombatActionManager`, `ClientCombatPlaybackManager` and command queue messages.

## 1.0 Local ground release

**Demo.** From a clean launch, sign in, select a character, enter the world, talk to an NPC, change gear, follow a waypoint, travel, complete a ground activity, recover, return, log out and re-enter. Repeat the route with one forced interruption using the simulator.

- [ ] Maintain a supported-route checklist with at least one dungeon, one outdoor district, a second terrain sample, one building transition and one verified travel route. Track each location independently.
- [ ] Add graphics presets, render scale, camera sensitivity, key remapping, text scaling, high contrast, reduced motion, separate audio sliders and reset controls. Persist preferences only. Test keyboard-only interaction and a touch layout.
- [ ] Add loading progress by stage, actionable missing-asset and login errors, safe return to roster, handling of background tabs and WebGL context loss, and an optional diagnostics summary with no raw packets or private content.
- [ ] Test fresh installation, missing or disconnected asset drives, stopped and restarted Docker, port conflicts, stale browser tabs, repeated launch, logout timeout and a second attempted world session.
- [ ] Provide a versioned setup guide, controls reference, supported-scene matrix, known issues, recovery notes and a clean way to revert the client. Keep the existing launcher compatible with the user starting the cluster through SWG Server Manager.

**Release gate.** All earlier acceptance routes pass on the documented local profile, including a multi-hour session and repeated scene changes. No unresolved loss or duplication of state, exposure of credentials, repeatable crashes or stuck-session defects. Document the remaining visual and feature limitations alongside the evidence.

## Coverage beyond the first ground release

These workstreams have distinct entry conditions and demonstrations. An individual feature can move earlier once its dependencies are met. None is implicitly included in the 1.0 estimate.

| Workstream | Start after | Implementation scope and demonstration |
| --- | --- | --- |
| Account and character management | Login profile study, actor preview | Verify supported authentication with a configured local test service. Add species, body, hair, clothing, profession and name previews, validate choices and create one disposable character. Treat deletion as a separate irreversible workflow. |
| Social and communications | 0.6, stable entity state | Friends, ignore lists, presence, channels, groups, party frames, invitations, assists, emotes, guilds, richer mail and attachments. Verify invite, join, message and leave with two designated clients and consenting test accounts. |
| Trade and economy | 0.7, server dialogs | Vendors, banking, credits, secure player trade, auctions, listings, search, purchase, fees and delivery. Reconcile both inventories and balances after success, cancellation and interruption. |
| Gathering and crafting | 0.7, 0.9, progression | Resources, surveying, harvesting, schematics, ingredients, experimentation, customization, manufacturing and factories. Demonstrate one full recipe with correct consumption, final quality and persistence. |
| Professions and collections | 0.11, 0.12 | Profession-specific windows, expertise allocation, collections, achievements, faction standing, titles, appearance changes and respecialization. Verify a permitted unlock, new ability and relog. |
| Housing and cities | 0.7–0.10 | Lots, placement preview, interior decoration, terminals, access lists, maintenance, vendors and municipal services. Verify a permitted placement, denial for a visitor and persistence on re-entry. |
| Pets, mounts and vehicles | 0.8–0.10 | Ownership, summon and store, following, riders, mount points, transport movement, transitions and dismount. Confirm one owner, one active companion or vehicle, correct position and cleanup. |
| Advanced ground activities | 0.11–0.12, groups | Group missions, instancing, boss encounters, shared loot, player competition, faction events and battlefield UI. Check eligibility, routing, group state, scoring and recovery on exit. |
| Space and ships | Scene lifecycle, interactions, inventory | Treat flight as its own client mode. Build ship selection, hangars, loadouts, six-axis movement, camera, navigation, flight instruments, multiplayer interiors, docking and ground return. Verify launch, an authoritative flight route, dock and relog before adding missions. |
| Content coverage and fidelity | Continuous from 0.5 | Cover remaining planets, expansion areas, languages, character variants, clothing, animation states, particle effects, lighting, weather, music and cinematics. Keep a per-scene and per-asset exception list with a visual regression sample for each new family. |

### Authentication decision

The prototype relies on a trusted test server to control access. Never hard-code an exception for a specific account. For a profile that requires credentials, first verify its supported authentication exchange and how credentials or keys are logged. Implement the supported exchange only after that review, keep sensitive values out of browser storage and diagnostics, and test success, rejection, expiry and logout. Until supported, display the incompatibility and refuse sign-in. The browser gateway stays on the playing PC. Hosting that gateway for multiple users would require a separate deployment and security design.

## Verification and release process

### Evidence levels

Record the strongest evidence available for each acceptance check. Mark unverified behavior as open.

| Level | Evidence | What it can establish |
| --- | --- | --- |
| Automated | `npm test` from the repository root with synthetic binary fixtures and the local UDP simulator | Packet layouts, state transitions, rejection paths, geometry math, cleanup and deterministic motion |
| Asset | Read-only checks against both supplied folders | Parsed models, joint weights, textures, clips, terrain data, unsupported formats and coverage counts |
| Browser | **Explore in 3D** plus scenario-specific input tests | Actual drawing, camera behavior, selection, motion, HUD focus, access by keyboard and touch, console errors and visual regressions |
| Live | Authorized action on the matching Docker deployment | A real server response, correct state and confirmed logout. Check re-entry for changes expected to persist. |

**Regression cases to keep in every release**

- [ ] Start with the cluster stopped, use the offline preview, then connect after the user starts Docker. The client never starts or stops the cluster.
- [ ] Enter and leave a known indoor scene. Check the player, NPCs, clothing layers, lighting, camera, walk and run, radar, chat focus and server corrections.
- [ ] Replay repeated, missing, delayed and out-of-order messages, large and negative IDs, malformed lengths, unknown objects, reparenting, despawn during loading and a scene change with pending requests.
- [ ] Try a wrong session, a stale menu, a closed container, an unsupported action, an invalid resource key and a request from another origin. Confirm no unauthorized action reaches the game server.
- [ ] Check window resize, keyboard focus, canceled pointers, background and resume, a lost graphics context and returning to character select. Confirm no stuck movement or duplicate inputs.
- [ ] Exercise a timeout and a disconnection. Only a real logout acknowledgement earns a confirmed-logout message. Keep the simulator responsible for messages to other players and irreversible scenarios unless a specific live test is authorized.

### Proposed performance targets

These are provisional targets for the first measurement run. Record the browser, GPU, resolution, render scale, asset drive, visible actors, warm or cold cache and scene before comparing results.

| Area | Target and measurement |
| --- | --- |
| Responsiveness | On a nominated desktop at 1080p, aim for 60 FPS in the reference hall. Track the 95th percentile frame time, initially targeting at most 20 ms indoors and 33 ms in the outdoor pilot. Record long frames during loading separately. |
| NPC movement | Retain tests at 30, 60 and 144 Hz. For the existing irregular, roughly 2 m/s walking fixture, keep steady-state per-frame displacement below `2.5 / FPS` metres, stay within 1.05 m of the reference path and stop without drift. Measure sparse packets, warps and server corrections separately. |
| Feedback | Show a local selection or pending indication within 100 ms of input on the reference machine. Report network reply time separately. A local pending indicator cannot be mistaken for server success. |
| Loading and memory | Measure time to first room, first dressed actor and playable input. Repeat a fixed route 20 times. Active models, texture counts, worker queue and memory should settle after warm-up. Investigate any continuing growth. |
| Terrain | Record maximum and typical height error, seam error and correction counts for the same fixed coordinates. Derive usable tolerances from reference data, server behavior and doorway clearance in the terrain study. Unsupported points stay unwalkable. |
| Reliability | Run at least 10 simulated enter/leave cycles with interrupted transitions and a two-hour session before 1.0. Check for stale targets, duplicate actions, pending requests, live timers, leaked sockets and unbounded caches. |

### Major risks and responses

| Risk | Earliest warning | Response |
| --- | --- | --- |
| Protocol drift between checkouts | A decoder reads a different field count, size or sequence | Check the matching server source and a minimal fixture. Disable only the unsupported feature and preserve login and logout. |
| Incomplete or delayed entity state | Wrong actor selected, duplicate items or a reply updates an old panel | Enforce object lifetimes, revision checks, a bounded wait for missing parents and a refresh path. |
| Terrain mismatch | Hovering characters, seams, blocked entrances or repeated corrections | Compare native and generated samples, isolate the missing rule and hold live traversal for that region. |
| Missing or incompatible assets | Empty mesh, static pose, wrong palette or unavailable drive | Record the failed format and source. Use a known local substitute, keep collision independent and make missing content visible to the tester. |
| Browser or gateway stalls | Stuttering while loading, rising frame times or delayed movement ticks | Profile worker time, decode cost, draw calls, allocations and queue depth separately. Prioritize active actors and visible ground, then reduce distant detail. |
| Unsupported server actions or scripts | A terminal does nothing or a page asks for an unknown widget | Check the same action on the matching client and server. Report a specific compatibility gap. Never fabricate progression or bypass a restriction. |
| Uncertain action outcome | Lost acknowledgment after submitting an item, travel or reward request | Disable duplicate submissions, reconcile authoritative state and surface an unresolved outcome when evidence is incomplete. |

### How to close a milestone

Maintain a short record beside the tests for each release. Use this template.

| Field | Record |
| --- | --- |
| Build and scope | Client version, deployment profile, supported scenes, enabled actions and fallback behavior |
| Route | Start location, prerequisites, actions, expected result, failure case and cleanup |
| Evidence | Automated result, asset checks, browser observations, live result, persistence check and any unverified steps |
| Performance | Reference environment, frame-time distribution, movement error, load time and memory trend |
| Release decision | Open issues, disabled features, rollback path, next dependency and revised estimate |

A release can move forward with an explicitly documented visual limitation. Hold a feature if it can lose state, target the wrong object, repeat a transaction or strand a session. Keep newly introduced action families independently switchable until their live checks pass. Roll back by disabling that family or restoring the last verified client version. Never roll back a game database to compensate for a browser defect.

## Local references

- [Setup, controls, login behavior and protocol notes](README.md)
- [Account-free connectivity check](check.js) and [explicit live session check](check-world.js). The latter enters a real character into the game.
- See [local setup](README.md) for server settings and game file locations. Keep all deployment and game data outside source control.
- In a matching engine checkout, start with `shared/library/sharedNetworkMessages`, `shared/library/sharedTerrain`, `shared/library/sharedGame`, `client/library/clientGame` and `client/library/clientUserInterface`.
