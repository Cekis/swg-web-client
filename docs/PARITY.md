# Native x64 client parity

This page is about the WebGL 2 client on `/`. The native client compiled to WebAssembly on `/native/` is separate; see [NATIVE.md](NATIVE.md).

Goal: everything the native x64 SWG client does works in the browser client, with the Akilleez HD remaster edition, against a real server. The reference is the native source: no stand-ins, no approximations. A row counts as **Done** only after a live server test in the browser, using the same packets and rules as the native code it cites.

Measured 2026-12-21 from the native source tree (engine/client + game/client):

| Surface | Native | Browser (handled) | Coverage |
|---|---:|---:|---:|
| Network messages registered by name (connectToMessage) | 138 | 18 | 13% |
| Object controller message types handled (case CM_*) | 218 | ~10 | ~5% |
| Game UI mediators (SwgCui*) | 259 | ~8 | ~3% |

Status key: **Done**: live-tested. **Partial**: some packets or paths are missing. **Missing**: none yet.

## Tier 0: the world
| Feature | Native source | Status |
|---|---|---|
| Procedural terrain heights | sharedTerrain generator, ClientProceduralTerrainAppearance | Partial: heights match native (≤3 mm); far LOD, stitching and exclusion maps missing |
| Terrain rendering (chunk fans, shader families, blend, LOD) | clientTerrain | Partial: nearby ground tiles with blended surfaces are drawn in live play (`public/world-landscape.js`); not verified live |
| Baked water map, water surfaces | ProceduralTerrainAppearanceTemplate WMAP, water tables | Partial: WMAP lots only |
| World snapshot statics | WorldSnapshotReaderWriter, ClientWorld | Partial: nearby objects are drawn outdoors in live play (`public/world-landscape.js`); not verified live |
| Client buildout areas | ClientBuildoutAreaManager, buildout tables | Missing |
| Flora (radial, far, collidable) | ClientProceduralTerrainAppearance flora | Missing |
| Sky, sun, moons, time of day | ServerTimeMessage, ClientWorld environment | Partial: server time drives the outdoor light and sky (`public/world-sky.js`); not verified live |
| Weather | ServerWeatherMessage | Partial: the message changes the outdoor light and sky; no rain or other effects; not verified live |
| Outdoor movement (UpdateTransform 113) | PlayerCreatureController | Partial: walking on the terrain is implemented (`Scene.setTerrain`); not verified live |
| Interior cells, portals, doors | PortalProperty, CellObject | Partial: walkable cells only |
| Client effects (object, location, transform, stop) | PlayClientEffect*, StopClientEffectObjectByLabel | Missing |
| Music and sound | PlayMusicMessage, clientAudio | Missing |
| Cut scenes | PlayCutSceneMessage | Missing |

## Tier 1: HUD and core loop
Hud, HudGround, StatusGround (HAM bars partial), Toolbar, ButtonBar, Actions, CommandBrowser, NewMacro, GroundRadar, Targets, AllTargets, Reticle, CombatState, BuffDisplay, SystemMessage (chat partial), LocationDisplay, WaypointMonitor, Incap, ExpMonitor, NetStatus, ServerDisconnected, GameMenu. Packets: UpdatePostureMessage, UpdatePvpStatusMessage, SetCommandCooldown, SetDefaultAction, ClientMfdStatusUpdateMessage, ServerNowEpochTime, ServerTimeMessage.
Status: slash commands **Partial**: generic command queue, server result shown. Everything else **Missing**.

## Tier 2: interaction
Radial menus on every object type (**Partial**: examine, converse, use, carried items), Examine/OpenExamineWindow (**Partial**: attributes only), ContainerProvider* plus ClientOpenContainerMessage (**Missing**), Trade plus Begin/Abort/Accept/Verify/TradeComplete/AddItem/RemoveItem/GiveMoney (**Missing**), LootBox, GroupLootLottery, PermissionList plus PermissionListCreateMessage, ConsentRequestMessage, DroidCommand, SUI (**Partial**: messagebox, listbox, inputbox), StructurePlacement (**Partial**: browser lot map; not yet placed live), ClientNotificationBoxMessage.

## Tier 3: combat
Combat actions and queue feedback, projectiles (CreateProjectile*, CreateClientProjectile*), combat spam, DpsMeter, KillMeter, Incap and death, cloning and insurance SUI, cooldowns. Status: **Missing**.

## Tier 4: character
AvatarCreation, AvatarCustomize2, ProfessionTemplateSelect, DeleteAvatarConfirmation (**Missing**: the roster selects existing characters only), CharacterSheet plus CharacterSheetResponseMessage, Expertise, Roadmap, Collections plus CollectionServerFirstListResponse, Faction plus FactionResponseMessage, BiographyEdit, Customize/EditAppearanceMessage, ImageDesigner*, Cybernetics, BuffBuilder*, Inventory (**Partial**: read and server actions; equip, move and drop missing), InventoryEquipment, DataStorage, Incubator.

## Tier 5: economy and crafting
Auction*/Bazaar (AuctionQuery*, CreateAuction*, BidAuction*, Retrieve*, GetAuctionDetails, Commodities*), Vendor, VendorSetPrice, IsVendorOwnerResponseMessage, Survey plus SurveyMessage plus ResourceListForSurveyMessage, ResourceExtraction* plus ResourceHarvesterActivatePageMessage, Craft* (draft, assembly, experiment, customize, summary), ResourceSplitter, PlayerMoneyResponse. Status: **Missing**.

## Tier 6: galaxy systems
PlanetMap plus GetMapLocationsResponseMessage, Locations, MissionBrowser/Details plus PopulateMissionBrowserMessage, TicketPurchase plus EnterTicketPurchaseModeMessage plus PlanetTravelPointListResponse, QuestJournal, QuestHelper, QuestAcceptance, Group, Lfg, Community (friends, ignore, search, history), ChatRooms*, guilds (GuildResponseMessage), GalacticCivilWar plus GcwRegionsRsp/GcwGroupsRsp, WhoListMessage, PersistentMessage browser/composer (**Partial**: mail), Mahjong, Tcg*, Rating, Service* tickets, HarassmentReport, News, Credits, Opt* settings, Notifications, Highlight, NewbieTutorial*, VoiceChat* (no voice server in the lab). Status: **Missing**, except mail.

## Tier 7: space (Jump to Lightspeed)
ShipView, ShipChoose, ShipComponentManagement/Detail, Space HUD, radars, MFD, WeaponGroupAssignment, SpaceGroup/Launch, SpaceMiningSale, HyperspaceMap plus HyperspaceMessage, ShipUpdateTransform*, missiles, nebula lightning, DestroyShip*. Status: **Missing**.

## Offline wire & state-model parity (`lib/parity/`)

Pure, zero-host-path ESM codecs and state models live in `lib/parity/` (59 JS files, unified dispatcher `lib/parity/index.js`) with 66 corresponding unit test suites (`test/parity-*.test.js`), plus 8 live runtime modules and the orchestrator that feeds them (`lib/parity/live-*.js`), 8 pure-DOM panel modules (`public/parity-*.js` excl. shell/shortcuts/mount), the tabbed ARIA shell (`public/parity-shell.js`), and the keyboard/mount glue (`public/parity-shortcuts.js`, `public/parity-mount.js`). `lib/status.js` exposes all 41 `States.def` bits and `lib/world.js` feeds incoming packets through `ParityWorldSession`. These remain unverified end-to-end against a live server in the browser client, so **no row above has been promoted to Done**.

Measured directly from `lib/parity/index.js` and `lib/parity/*.js`:

| Layer | Files | Coverage | Details |
|---|---:|---:|---|
| Unified dispatcher (`index.js`) | 1 | — | Collision-free `parseParityMessage`, `parseParityControllerPayload`, `parseParityObjectMessage`, `getParityCoverageSummary` |
| Wire `GameNetworkMessage` codecs | 20 | 250 unique opcodes | 22 resolved module overlaps; covers `hud-messages`, `trade-messages`, `combat-messages`, `character-messages`, `economy-messages`, `galaxy-messages`, `space-messages`, `environment-messages`, `core-world-messages`, `tutorial-holocron-messages`, `login-session-messages`, `login-central-messages`, `chat-room-messages`, `chat-social-messages`, `mail-misc-messages`, `group-quest-messages`, `client-request-messages`, `crafting-buff-messages`, `chat-voice-messages`, `client-misc-messages` |
| `ObjControllerMessage` (`CM_*`) codecs | 7 | 174 unique `CM_*` codes | `CM_CODES` defines 838 enum entries (`controller-messages.js`); 7 waves cover `controller-wave2` (22), `controller-wave3` (22), `controller-wave4` (22), `controller-wave5` (24), `controller-wave6` (24), `controller-wave7` (36), and base `controller-messages` (27); 3 resolved overlaps (`277`, `1089`, `1114`) |
| `BaselinesMessage` / `DeltasMessage` schemas | 3 | 17 object tags | Base 5 (`object-baselines.js`): `CREO` (`OERC`), `TANO` (`ONAT`), `PLAY` (`YALP`), `SCLT` (`TLCS`), `GRUP` (`PURG`); extended 7 (`object-baselines-ext.js`): `BUIO` (`OIUB`), `GILD` (`DLIG`), `WAYP` (`PYAW`), `WEAO` (`OAEW`), `MISO` (`OSIM`), `INSO` (`OSNI`), `MSCO` (`OCSM`); ship/vehicle/static 5 (`object-baselines-ship.js`): `SHIP` (`PIHS`), `RCNO` (`ONCR`), `FCYT` (`TYCF`), `VEHO` (`OHEV`), `STAO` (`OATS`) |
| Pure `SwgCui*`-style UI mediator state models | 4 | 30 models | `ui-mediators.js` (6): `HudCooldownTracker`, `BuffDisplayModel`, `GroundRadarModel`, `CombatTargetModel`, `InventoryActionBuilder`, `ToolbarSlotModel`; `ui-mediators-wave2.js` (8): `AuctionBazaarModel`, `CraftingSessionModel`, `SurveyToolModel`, `QuestJournalModel`, `MissionBrowserModel`, `GuildRosterModel`, `GroupPartyModel`, `PlanetMapModel`; `ui-mediators-space-custom.js` (8): `ShipComponentModel`, `SpaceRadarModel`, `WeaponGroupModel`, `HyperspaceMapModel`, `ImageDesignerModel`, `CyberneticsModel`, `ExpertiseRoadmapModel`, `BiographyCollectionsModel`; `ui-mediators-tier6.js` (8): `VendorHarvesterModel`, `TicketTravelModel`, `CommunitySocialModel`, `GcwStatusModel`, `ChatTabWindowModel`, `PersistentMailModel`, `DroidCommandModel`, `LootLotteryModel` |
| Subsystem stores, domain helpers & Tier-0 math | 24 | — | `_bytes.js`, `combat-state-rules.js`, `gameplay-workflows.js`, `ground-kinematics.js`, `iff-format-helpers.js`, `live-bridge-orchestrator.js`, `live-character.js`, `live-combat.js`, `live-economy.js`, `live-galaxy.js`, `live-hud.js`, `live-interaction.js`, `live-space.js`, `live-world-env.js`, `protocol-simulator.js`, `radial-examine-models.js`, `space-flight-math.js`, `sui-page-model.js`, `swg-archive-codecs.js`, `terrain-flora-water.js`, `terrain-math.js`, `world-bridge.js`, `world-entity-store.js`, `world-tier0.js` |

### Accounting for the 116-item list below

Of the 116 names listed under **Network messages the browser does not handle yet** (still un-wired for live browser handling):
- **100** match `PARITY_WIRE_MESSAGE_NAMES` verbatim in `lib/parity/index.js`.
- **4** match wire opcodes registered with their literal `::MESSAGE_TYPE` suffix: `AINodeInfo::MESSAGE_TYPE`, `AIPathInfo::MESSAGE_TYPE`, `ResourceHarvesterActivatePageMessage::MESSAGE_TYPE`, `WhoListMessage::MESSAGE_TYPE`.
- **12** are **not** standalone wire `GameNetworkMessage` classes in native source:
  - 5 internal connection-layer callbacks modeled in `login-session-messages.js`: `LoginConnectionOpened`, `LoginConnectionClosed`, `ConnectionServerConnectionOpened`, `ConnectionServerConnectionClosed`, `GameConnectionClosed`.
  - 1 `ObjControllerMessage` payload: `CommPlayerMessage` (`CM_commPlayer` / `1015`, via `parseCommPlayerPayload` in `hud-messages.js`).
  - 2 local client methods: `SetCommandCooldown` (wire equivalent `CM_commandTimer` / `1096`, via `parseCommandTimerPayload` in `hud-messages.js`) and `SetDefaultAction` (`SwgCuiToolbar::setDefaultAction`).
  - 4 absent/debug-only names noted in `tutorial-holocron-messages.js`: `AiDebugString` (`#ifdef _DEBUG` helper), `IsFlattenedTheaterMessage`, `LaunchBrowserMessage` (only `Os::launchBrowser`), `SaveTextOnClient`.

Additional non-wire / absent items explicitly documented in `lib/parity/`:
- `BuffBuilderStartMessage` and `BuffBuilderChangeMessage` are excluded via `NON_WIRE_SKIP` in `lib/parity/index.js` because they are `ObjControllerMessage` payloads (`CM_buffBuilderStart` / `604`, `CM_buffBuilderChange` / `602`), not standalone `GameNetworkMessage` packets.
- `PingMessage` (`login-central-messages.js`) and `GetSpecificMapLocationsMessage` (`client-request-messages.js`) are absent from `sharedNetworkMessages` / native source.
- `HINO` (`ONIH`) has no `HarvesterInstallationObject` in `clientGame/src/shared/object/` (`object-baselines-ext.js`). `FactoryCrate` and `UniverseObject` (`UNIO`/`OINU`) have no `add*Variable` baseline registrations in `clientGame/src/shared/object/` (`object-baselines-ship.js`).

### Observed differences vs legacy runtime modules (`85c9bac0`)

- `lib/world-messages.js` vs `lib/parity/`:
  - `ChatSystemMessage`: `lib/world-messages.js` ignores `flags`, omits `outOfBand`, and does not check `memberCount === 4`; `mail-misc-messages.js` decodes `flags` (`BROADCAST`, `F_chatBoxOnly`, `F_quest`), `message`, and `outOfBand` with `memberCount === 4` and exact-end checks.
  - `ChatPersistentMessageToClient`: `lib/world-messages.js` discards `fromGameCode`, `fromServerCode`, and `outOfBand` without checking `memberCount === 2`; `mail-misc-messages.js` preserves all fields and asserts exact end.
  - `ErrorMessage`: `lib/world-messages.js` throws `LoginError('gameRejected')` immediately without reading the 3 payload fields; `core-world-messages.js` parses the full `memberCount === 4` message.
  - `CmdStartScene`: `lib/world-messages.js` accepts both truncated 5-field legacy packets and 8-field packets without checking `memberCount === 9`; `core-world-messages.js` enforces `memberCount === 9` and exact end.
- `lib/status.js` vs `lib/parity/combat-state-rules.js`: `lib/status.js` delegates all 41 `States.def` bits (`0..40`) from `combat-state-rules.js` via `ALL_CREATURE_STATES` / `decodeAllStates` (while preserving legacy `effects` labels for existing `statusOf()` callers). Posture names (`0..14`) agree; legacy `statusOf()` still emits `Health`/`Action`/`Mind` indices (`0`, `2`, `4`), whereas SWG Source NGE uses Health & Action vital pools only.
- `lib/login.js` vs `lib/parity/login-central-messages.js`: `LoginSnapshot` throws `LoginError('rejected')` on `ErrorMessage` without decoding payload fields, and `readStatuses` probes both base and extended (+2 boolean) `LoginClusterStatus` records while withholding `ConnectionServer` addresses on the gateway; `login-central-messages.js` provides typed codecs for 16 login/cluster/character-creation messages including the 14-field `ClusterData` layout.

## Network messages the browser does not handle yet
- AbortTradeMessage
- AcceptAuctionResponseMessage
- AcceptTransactionMessage
- AddItemFailedMessage
- AddItemMessage
- AiDebugString
- AINodeInfo
- AIPathInfo
- AuctionQueryHeadersResponseMessage
- BeginTradeMessage
- BeginVerificationMessage
- BidAuctionResponseMessage
- CancelLiveAuctionResponseMessage
- CharacterChangedNormal
- CharacterChangedUnlocked
- CharacterNameChanged
- CharacterSheetResponseMessage
- CharacterSheetResponseResLoc
- ClientMfdStatusUpdateMessage
- ClientNotificationBoxMessage
- ClientOpenContainerMessage
- CloseHolocronMessage
- CollectionServerFirstListResponse
- CommoditiesItemTypeListResponse
- CommoditiesResourceTypeListResponse
- CommPlayerMessage
- ConGenericMessage
- ConnectionServerConnectionClosed
- ConnectionServerConnectionOpened
- ConsentRequestMessage
- CreateAuctionResponseMessage
- CreateClientPathMessage
- CreateClientProjectileLocationToObjectMessage
- CreateClientProjectileMessage
- CreateClientProjectileObjectToLocationMessage
- CreateClientProjectileObjectToObjectMessage
- CreateMissileMessage
- CreateNebulaLightningMessage
- CreateProjectileMessage
- DebugTransformMessage
- DeleteCharacterReplyMessage
- DenyTradeMessage
- DestroyClientPathMessage
- DestroyShipComponentMessage
- DestroyShipMessage
- EditAppearanceMessage
- EditStatsMessage
- EnterTicketPurchaseModeMessage
- ExecuteConsoleCommand
- FactionResponseMessage
- GalaxyLoopTimesResponse
- GameConnectionClosed
- GcwGroupsRsp
- GcwRegionsRsp
- GetAuctionDetailsResponse
- GetMapLocationsResponseMessage
- GetSpecificMapLocationsResponseMessage
- GiveMoneyMessage
- GodClientSaveBuildoutArea
- GuildResponseMessage
- HyperspaceMessage
- IsFlattenedTheaterMessage
- IsVendorOwnerResponseMessage
- LaunchBrowserMessage
- LoginClientToken
- LoginConnectionClosed
- LoginConnectionOpened
- LoginIncorrectClientId
- MessageRegionListCircleResponse
- MessageRegionListRectResponse
- NewbieTutorialEnableHudElement
- NewbieTutorialHighlightUIElement
- NewbieTutorialRequest
- NewbieTutorialSetToolbarElement
- OpenExamineWindow
- OpenHolocronToPageMessage
- ParametersMessage
- PermissionListCreateMessage
- PlanetTravelPointListResponse
- PlayClientEffectLocMessage
- PlayClientEffectObjectMessage
- PlayClientEffectObjectTransformMessage
- PlayClientEventLocMessage
- PlayClientEventObjectMessage
- PlayCutSceneMessage
- PlayerMoneyResponse
- PlayMusicMessage
- PopulateMissionBrowserMessage
- RemoveItemMessage
- ResourceHarvesterActivatePageMessage
- ResourceListForSurveyMessage
- RetrieveAuctionItemResponseMessage
- SaveTextOnClient
- SetCommandCooldown
- SetDefaultAction
- SetSessionKey
- ShipUpdateTransformCollisionMessage
- ShipUpdateTransformMessage
- SlowDownEffectMessage
- StopClientEffectObjectByLabelMessage
- SurveyMessage
- TradeCompleteMessage
- UnAcceptTransactionMessage
- UpdateCellPermissionMessage
- UpdateMissileMessage
- UpdatePostureMessage
- UpdatePvpStatusMessage
- VCBroadcastMessage
- VerifyTradeMessage
- VoiceChatChannelInfo
- VoiceChatInvite
- VoiceChatKick
- VoiceChatOnGetAccount
- VoiceChatOnGetChannel
- VoiceChatStatus
- WhoListMessage
