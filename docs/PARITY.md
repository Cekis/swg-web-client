# Native x64 client parity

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
| Terrain rendering (chunk fans, shader families, blend, LOD) | clientTerrain | Missing (Codex in progress: leaf chunks) |
| Baked water map, water surfaces | ProceduralTerrainAppearanceTemplate WMAP, water tables | Partial: WMAP lots only |
| World snapshot statics | WorldSnapshotReaderWriter, ClientWorld | Partial: parsed and served; rendering missing |
| Client buildout areas | ClientBuildoutAreaManager, buildout tables | Missing |
| Flora (radial, far, collidable) | ClientProceduralTerrainAppearance flora | Missing for live; offline Rori preview only |
| Sky, sun, moons, time of day | ServerTimeMessage, ClientWorld environment | Missing for live |
| Weather | ServerWeatherMessage | Missing |
| Outdoor movement (UpdateTransform 113) | PlayerCreatureController | Missing (Codex in progress: Scene.setTerrain) |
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
- ServerNowEpochTime
- ServerTimeMessage
- ServerWeatherMessage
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
