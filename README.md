# SWG web client

This **proof of concept** renders Star Wars Galaxies in a WebGL 2 browser. A gateway on your computer reads files from your installed game and handles communication with a compatible test server.

Start with **Explore in 3D**. You can walk through an interior, talk to a character, use a terminal and try on clothing offline. Connected play supports indoor movement, chat and mail. Live inventory is read-only. Outdoor travel, combat and quests are incomplete.

See the [implementation plan](IMPLEMENTATION-PLAN.md) for upcoming features and acceptance tests.

## Start the client

Use a WebGL 2 browser and an installed copy of the game. Keep the browser and gateway on the same computer. Keep the gateway private.

**Windows package** — Extract the entire archive to a writable folder. Run [Start Web Client.cmd](Start%20Web%20Client.cmd) to open the client in your browser. The package includes Node.js and Three.js. You supply the game files.

**From source** — Install Node.js 24 or newer. From the project directory, run the following commands.

```sh
npm ci --ignore-scripts
node server.js
```

Open the local link printed by the gateway. Keep the terminal open while playing. Press Ctrl+C to stop the gateway after signing out.

### Choose and check game files

1. On Windows, select **Choose client folder**. Find the installation containing `sku0_client.toc` and the `.tre` archives. You can browse from **This PC** or paste the full folder path.
2. Select **Use folder** and wait for **Game files ready**. The client checks the archives and samples models, textures and floor data. It keeps the last working folder if a replacement fails.
3. Select **Explore in 3D** for the offline walkthrough. Choose **End preview** to return to sign-in.

Use **Change folder** to switch installations. If a drive disconnects or files are missing, restore access and select **Check again**. The downloaded web client and extracted data alone do not include the game archives.

If the picker is unavailable, set `SWG_CLIENT` to the absolute installation folder before starting the gateway. You can also set `client` in the local `game-folders.json` file. For optional extracted data, use `SWG_CLIENT_DATA` or the `clientdata` field. Saved paths take precedence. Restart the gateway after editing the file.

## Server selection and sign-in

Use a trusted test server. The prototype relies on the server to restrict access and cannot verify a player's identity. Ask the operator to confirm compatibility before signing in. Keep sensitive information out of the form.

1. Ask the operator for the current connection settings. If you run the server, start its login and world services and use the settings from your deployment.
2. Review the settings on the sign-in screen. Enter the supplied values or correct any prefilled ones.
3. Select the server indicator and choose **Check connection**. You can run this check before choosing game files. A successful check confirms that the login service responded. The galaxy may still be starting.
4. Once your game files are ready, choose **Sign in** using the test account assigned to you. Select an available character on an online galaxy and choose **Enter world**. This can interrupt an existing session. Movement during live play changes the character’s saved position.
5. To finish, choose **Leave world** and keep the tab open until logout completes. Choose **Sign out** at the roster before switching servers. If you used the Windows launcher, run [Stop Web Client.cmd](Stop%20Web%20Client.cmd) to stop the gateway.

### Troubleshooting

- **No reply** — Check the values with the operator, confirm the login service is running and try **Check connection** again.
- **Login responds but world entry fails** — Check galaxy status and ask the operator to confirm that both services are reachable on the same host. A successful login check does not test world entry.
- **Session interrupted** — Confirm that your character has logged out before trying again. Closing the tab during play can interrupt logout.

### Local settings and packaging

You can enter the settings each time you start the client. To reuse them, run `node check.js --setup` in the project folder and follow the prompts. In the Windows package, run `runtime\node.exe check.js --setup` instead. Restart the gateway after changing saved settings.

| Setting | Where to manage it |
| --- | --- |
| Default server | The setup command creates `server-address.json`. Move that file aside to choose a new default. A saved server takes precedence over deployment detection. |
| Game files | The folder picker saves your choice in `game-folders.json`. Use **Change folder** to switch installations. |
| Optional local deployment | Set `SWG_DEPLOYMENT` to the folder containing the generated server configuration before launch. |
| Browser link already in use | Set `SWG_WEB_PORT` before launch and follow the link printed by the gateway. |

Git ignores the local server, game folder and HD library settings. Keep them private and leave them out of shared packages.

To build a Windows package, install the source dependencies on Windows x64 and run [PackageClient.ps1](host/PackageClient.ps1) with a new output filename. By default, the package contains no server settings. Only include a preset when preparing a private package for a specific group.

## Choose a visual edition

Use the selector on the game folder screen, before opening a scene. Leave the world to switch editions. The gateway validates the new reader before replacing the current one. Restart the gateway after changing installed archives.

* **Historical Preservation** is the default. It reads the original SKU catalogs. It ignores loose artwork, project overlays and HD-only rendering settings. Stock water, clouds, vegetation and actor materials can still be detailed. Use a clean installation with all four original catalogs for a stock comparison. The reader cannot authenticate a custom repack under an original filename.
* **Akilleez HD Remaster** uses the selected HD library. Originals fill the gaps. Without a managed library, the reader can also use an existing project installation. Explicit project entries in `custom.cfg` take precedence over auto-discovery in that case.
* The browser renders its own WebGL scene. The desktop client's native renderer, saved preset, drivers and post-processing do not transfer in a TRE. Keep the menu and scene tests separate from the results of a connected game.

### Install Akilleez HD

Use [Releases](https://github.com/Akilleez-QA/swg-web-client/releases) for the portable Windows client and the optional HD packs. Choose the **Starter** release to try the riverbank first. GitHub's automatic source archives omit the art and Windows runtime. You still need your own installed game for every edition.

1. Stop the gateway. On Windows, extract the portable client to a writable folder and open **Install HD.cmd**. Select a pack and press Enter to download. Choose a **separate folder** for the HD archives. Keep your game folder unchanged.
2. Run **Preview Offline.cmd**, follow the local link and select your game folder. For a regular gateway you can also use **Start Web Client.cmd**. Wait for **Game files ready**.
3. Pick **Akilleez HD Remaster**, then **Rori riverbank** to visit the outdoor sample or **Explore in 3D** for the interior. No sign-in is needed. End the preview to switch editions or change quality.

| Pack | TREs | Virtual files | Archive size | What it adds |
| --- | ---: | ---: | ---: | --- |
| Starter | 1 | 378 | 376.17 MiB | A small selection of remastered surfaces, models and materials for the previews |
| Core | 30 | 56,190 | 52.88 GiB | The larger texture, shader metadata and qualified geometry library |
| Full | 40 | 74,810 | 72.44 GiB | Core and ten additional material archives |

Each pack can also download the optional 1.27 MiB riverbank layout. Availability follows the published release assets. Only download one pack to begin. Starter is self-contained as an overlay and is separate from Core. Selecting Full in the same library folder as Core reuses its 30 verified archives. The client loads particular maps only where it supports their material and geometry. Starter includes 18 selected material maps. Core focuses on textures and models and omits those maps. Full covers both and adds the remaining material archives. All three tiers contain web artwork only. Keep them separate from native game clients.

**From source** — After `npm ci --ignore-scripts`, use the following from the project directory.

```sh
npm run hd -- starter
npm run hd -- status
npm run preview
```

Replace `starter` with `core` or `full` for the larger releases. Use `--to "path/to/HD"` to choose a folder on a different drive. The default lives in `.swg-web-client` under your user profile. The small `hd-library.json` file beside the gateway stores this selection. To use separate client installations, set `SWG_HD_LIBRARY` to the same absolute settings filename for the installer and gateway.

**Upgrading an existing library?** Close the gateway. Choose the new pack in **Install HD.cmd** and press A to keep using the current folder. On the command line, pass the same folder with `--to`. The installer verifies existing archives and downloads only missing ones. Core to Full adds 19.56 GiB. Starter is a separate 376 MiB sampler with selected material maps, so it cannot replace a Core archive. Changing tiers leaves earlier files in place. On drives without hard links, allow up to 2 GiB extra for temporary copies. If the download stops, rerun the same choice. Your previous selection stays active until verification succeeds.

**Already downloaded the files?** Put every TRE for your selection in one directory. For the outdoor sample, put `rori-riverbank-v1.bin.gz` alongside them, still compressed. In **Install HD.cmd** choose the tier, then **U**. Alternatively, run `npm run hd -- starter --use "path/to/HD"`. This verifies existing files without downloading, extracting or copying them.

**Changing or repairing the library**

* Close the gateway and any open client tabs first. Repeating the install resumes partial downloads where supported, validates each archive with SHA-256 and activates the selection only after all required files pass. Move a damaged archive aside before retrying. Retained `.bad-*` files are diagnostic copies.
* `npm run hd -- verify` rereads every selected archive and updates the local settings. Use **V** on Windows. Restart the gateway and open a fresh browser tab after changing the pack. For a moved folder, use **U** or `--use` again. If the riverbank is missing, check the layout with **I** or `npm run hd -- status` and run the download again.
* `npm run hd -- detach` or **D** removes the selection and keeps the archives. Historical Preservation ignores the HD library. To reclaim space, detach and remove only your dedicated download folder.
* Operators may supply `--mirror https://example.org/packs/` or `--links private.json` containing filename-to-HTTPS-URL pairs. Keep signed links private. The pinned sizes and digests are identical for all sources.

#### Choose a preview preset

**Starter, Core and Full** choose which artwork is installed. **High, Balanced and Economy** control the graphics workload for the next HD preview. You can switch presets with any of the three packs without downloading anything.

| Preset | Default 16∶9 resolution limit | Shadow map | Water reflection limit | Filtering limit |
|---|---:|---:|---:|---:|
| High | 3840 × 2160 | 2048 | 1440 | 16× |
| Balanced | 2560 × 1440 | 1536 | 1024 | 8× |
| Economy | 1920 × 1080 | 1024 | 768 | 4× |

For a 4K display, choose High and maximize the browser or enter full screen. The **Resolution limit** slider adjusts the 3D view from 720p to 2160p independently of texture detail, shadows and the interface. The window size, display scale and aspect ratio determine the actual dimensions shown below it. Choosing a preset resets the slider. End the preview to make a different selection.

Inside supported rooms, High and Balanced use depth to shade nearby corners and project stationary props onto flat floors. High samples eight directions and uses a floor mask up to 768 pixels wide. Balanced samples five directions and caps that mask at 512. Economy skips both passes. If a browser cannot allocate the extra depth buffers, it draws the room directly.

Balanced and Economy keep antialiasing and water. They use smaller material maps where possible. With compatible WebGL 2 hardware, selected foliage stays compressed on the GPU, preserving more leaf detail. High and Balanced also cast the player's moving shadow onto the Rori riverbank. Historical Preservation and connected play ignore these preview controls.

**Rori riverbank** uses a fixed sample of terrain, vegetation and lighting. On High, eligible distant tree cards use a lower-detail 3D tree when the corresponding mesh and materials are present. The distance readout marks the 64 m near-grass survey. You can keep walking beyond it or select **Return to start**. Use the camera button for the canopy and waterline, the time button to change light, and the wheel for zoom. Press Esc to release the pointer. **Tree lab** uses generated terrain. Both are offline scenes.

### Operator comparisons with recorded Rori studies

For a local preview with no game-server connection, run the gateway in preview mode. These variables are optional for the normal indoor preview. Use an absolute game folder and a dedicated settings file outside the installation. Point the two lab folders at complete approved runs. Each contains the camera receipts, a study folder and the matching logs. All paths are local to the gateway.

```sh
SWG_CLIENT="$GAME_FOLDER" \
SWG_PREVIEW_SETTINGS="$LAB_DIR/browser-settings.json" \
SWG_RORI_STUDY="$STOCK_RUN/study" \
SWG_RORI_FIXTURES="$STOCK_RUN" \
SWG_RORI_HD_STUDY="$HD_RUN/study" \
SWG_RORI_HD_FIXTURES="$HD_RUN" \
node server.js --preview-only
```

Open the loopback link, choose an edition, then select **Rori riverbank** or **Rori material lab** when available. The material lab has measured views of the canopy, bank, house, marsh, grove and river. Cycle the camera back to **Free view** to resume movement. Compare the same subject and time of day. The generated tree trail is a separate HD exercise.

When the records are missing, mixed or unrecognized, the corresponding measured preview stays unavailable. Check the launch messages and the run manifests. Choose **Explore in 3D** to use the standard local scene without those files. The gateway and its source patch do not distribute game data.

Keep the original bytes of each capture file, including line endings. The gateway checks the study, placement, camera and light records for each edition. Set `SWG_RORI_MARSH=1` for the measured marsh survey and `SWG_RORI_V29_FIXTURES=1` for the corresponding v2.9 HD fixtures. Two optional comparisons enable surveyed dragonflies with `SWG_RORI_DRAGONFLIES=1` and vary HD reed orientation with `SWG_HD_REED_YAW=1`. Leave those variables unset for the baseline.

### Optional HD rock materials

The source checkout and the Windows package include an offline verifier for a specific ten-archive companion package. Run it on the same computer that hosts the gateway. It streams the archives once and records their local file identities. It also tests the four eligible mossy rock maps through the gateway reader. It requires the four matching JSON manifests and about 20 GiB of archive reads. No download occurs. Use the real absolute paths to the archives and a new private file outside the game and source folders.

```sh
node tools/seal-rock-trees.mjs "$COMPANION_DIR" "$LAB_DIR/rocks.json"
```

After a successful check, set `SWG_HD_ROCK_ORM_TRE_ROOT` to `$COMPANION_DIR` and `SWG_HD_ROCK_ORM_TRE_SEAL` to `$LAB_DIR/rocks.json` on the gateway. Generate a fresh receipt after moving or replacing files. Keep the receipt local. For a loose comparison, unset both variables and point `SWG_HD_ROCK_ORM_ROOT` at the directory containing `texture/pbr/orm`. Mixed inputs, mismatched geometry and missing media leave the ordinary material in place. Historical ignores these options. The companion stays separate from the general asset search path.

## Explore the scene

| Control | Action |
| --- | --- |
| W / A / S / D | Run forward, left, backward or right relative to the camera. Combine keys to move diagonally. The first direction key activates mouse look. |
| Move the mouse | Turn the camera and guide the character. The view stops turning as soon as the mouse stops. No mouse button is needed. |
| Alt | Switch between mouse look and a free cursor for the interface. Press Alt from the scene to look around while standing still. |
| Hold Shift while moving | Walk |
| Release the last direction, click Stop or press Esc | Stop immediately. Esc also releases the cursor. |
| Left-drag in cursor mode | Orbit your character in third person or look around in first person |
| Right-drag in cursor mode | Turn with the camera. The browser context menu stays available in text fields. |
| V or the camera button | Switch between the default third-person camera and first person |
| Scroll wheel in third person | Adjust camera distance |
| Click / tap | Select under the center reticle while the mouse is captured, or under the pointer in cursor mode. Click empty floor to clear. |
| Right-click / R / Menu | Open the target’s radial menu. Use arrow keys and Enter, or click an action. |
| Tab / Shift+Tab | Cycle visible targets while the 3D view has focus |
| E / Examine | Inspect the selected target |
| I / Inventory | Show your character, worn equipment and bags. Press I or Esc to close. |
| N / eye button | Show or hide nearby names |
| Enter | Open nearby chat |
| Esc | Back out of a submenu, close the open panel or chat, then clear the target |

On touch screens, tap a target and use its Menu or Examine button. The crosshair button under the radar cycles targets. Hold the directional buttons and drag the scene to look around. Starting a conversation, typing, losing focus or hiding the tab stops movement. The keyboard has a two-second safety timeout that renews on key repeat. With repeat disabled, a long hold may need a fresh press. The map shows nearby floor triangles, your heading and nearby actors. The live coordinates are in world X/Y/Z order. The preview uses coordinates relative to the building.

Walking requires an indoor cell with a matching portal layout and walkable floor. The gateway checks connected rooms, slopes and floor boundaries. Furniture and moving actors have no separate collision model here. The server can correct a move. Outdoor terrain, interactive doors, specialized terminal screens, combat and live item changes remain unfinished.

## Targeting, radial menus and Examine

When the browser allows mouse capture, you can keep turning without reaching the screen edge. If capture is unavailable, move over the scene to turn or use Alt and right-drag.

Select a guard and watch the gold ring, distance and radar marker follow the displayed pose. **Center view** points the camera at the selection once. **Track** keeps it in view until you move, drag the camera, switch targets or choose **Stop tracking**. These are local camera controls. They never start movement or combat.

**Examine** shows the available name, description, type, level or condition, location and current range. The client requests extra attributes from the game server. An empty list is a valid response. **Refresh** requests a fresh list and **Retry** is available when the server does not respond. Object names and labels use English strings from the local installation when available.

A **Live menu** shows the server’s combined actions. A lock marks an unsupported, disabled or out-of-range action. Hover or focus it to see why. A timeout falls back to Examine. Static scenery and interactive objects can look alike. Only the latter supply a target and menu.

### Conversations and terminals

- Approach within six metres. Right-click a speaker and choose **Converse**, or choose **Use** on a terminal. The menu must offer that action. Some guards only allow Examine.
- The speech bubble follows the speaker’s head. Available replies appear beside the speaker or stack on small screens. Click or tap a reply, press **1–9**, or use **↑** and **↓** followed by **Enter**. If the speaker offers no replies, only the speech bubble appears. Closing lines linger briefly.
- You can move with **WASD** and turn the camera while talking. The bubbles hide when the speaker is out of view. Press **Esc**, click **×** or move beyond six metres to end the conversation.
- Standard scripted messages, confirmations, lists and text entry are supported. Check the prompt before submitting. **Live choices and even Use itself can change game state.** Some terminals respond through game messages. Unsupported windows can be dismissed locally without submitting a choice. Custom interfaces such as banking and transfers are outside this release.
- In **Explore in 3D**, talk to Kara Sen. Use the Station Terminal, choose **Request a visitor pass**, then **Continue**. Enter a callsign, choose **Review**, **Issue pass** and **Done**. Talk to Kara again. That sample pass lasts only for the preview.


Selection works on rendered character and object geometry. Walls and closed surfaces block clicks where their meshes are present. Static furnishings without an interactive object ID are scenery. Unloaded models, missing surfaces, unsupported template types and some special appearances can affect picking.

## Inventory, equipment and status

Open **Inventory** with **I** or the backpack button. Drag the character to rotate it, or use the arrow buttons. Choose **Equipped** to inspect worn items. Search and sort within a bag, open a container and use the path above the list to return. The up and down arrows navigate items.

**During live play**, this panel is read only. It uses the current character’s replicated inventory, worn items, names, condition and counts. The client reads slots and volume limits from local shared templates. A capacity is a template limit. Contents and volume totals reflect only items received so far. Unreported values appear as a dash or are omitted. A bag with no reported items might still contain items that require a server open request. This version sends no such request. Live coverage has not been checked on a character.

**In Explore in 3D**, choose **Long Formal Jacket** and **Equip**. Inspect the model, then choose **Restore outfit**. The **Field Pack** holds a second jacket and a **Supply Pouch**. Try moving the rations between bags, splitting or combining stacks, and reading the **Transit Datacard**. The sample trousers and boots stay equipped. The preview uses sample balances, status, item descriptions and counts. All changes stay in that preview session.

## Character appearance and movement

The gateway reads the actor template, directly equipped clothing and hair, and supported appearance values from the game stream. It combines those with local body shapes, clothing layers and dyes. NPC outfits can also come from their client data files. Missing outfits and unsupported appearances fall back to fitted clothing or another model from the installation. Some specialized shaders, facial details, accessories and live appearance changes are still approximate. The client does not edit the saved appearance.

Each actor has a separate skeleton. Idle, walk and run animations blend according to rendered speed when matching clips are available. Nearby actors and their radar dots follow buffered server positions. This adds a small visual delay to smooth uneven packets. Long gaps can still cause a pause or correction. Only the server determines where a live NPC goes.

## Communication

- **Chat** sends nearby speech and displays incoming speech, room messages and plain-text system notices. The server echoes your speech. The browser does not run slash commands.
- **Tells** uses a single character’s first name on this galaxy. Select a sender to address a reply. A server acknowledgment confirms acceptance, not that the recipient read it.
- **Mail** lists headers as the server sends them. Opening a letter requests its contents and may mark it read in game. Write or reply to a single character by first name. Attachments, mass mail and deletion are outside this version.
- If a message times out, check before resending. The client does not automatically resubmit it. Chat history and mail are held in memory for the session.

To try these controls without entering the game, choose **Sample roster**, pick a sample character and choose **Preview session**. Preview messages stay in the tab.

## Checks

Run `npm test` from the source directory. The suite uses synthetic game files and simulated services for automated checks. It also covers movement, targeting, inventory, conversations and session cleanup.

Use **Check Server.cmd** or `node check.js` to test a configured default. Use **Check connection** in the browser to test the current form values. Neither check signs you in.

## Protocol notes

The gateway uses version 2 SOE transport. The browser uses `POST /api/enter` for a newline-delimited JSON event stream. Actions use `POST /api/action` with a temporary session key from that stream's response header. The key stops working when the stream closes.

The game channel handles reliable sequences, acknowledgments, packet retries, fragments, clock replies and idle traffic. The client waits for the matching scene, the character's baseline data and the server's ready response before enabling chat. An explicit `LogoutMessage` is required for a successful logout notice.

The gateway reads scene transforms, containment and cell baselines. The browser supplies direction, heading and the run modifier. The gateway computes each step on the matching floor and uses the synchronized game clock for movement updates. It sends a stop when input expires and acknowledges server repositioning. A negative resynchronization sequence is acknowledged without moving the camera to the origin.

The entity index retains signed network IDs and assigns each creation a unique lifetime across scenes. The gateway checks the requested lifetime, readiness, containment and current authoritative range against the visible set. Menu requests and replies use controller messages 326 and 327. The server returns the combined menu. Attribute requests use the fixed `getattributesbatch` command and `AttributeListMessage` replies. The gateway coalesces requests per object, keeps short-lived revisioned results and clears outstanding work on scene reset or logout. The browser discards replies for superseded panels.

NPC controller messages 221–224 supply the speaker, closing line, dialogue and choices. A response belongs to a single revision of the current conversation. For a server-notified menu selection the gateway returns only the approved item type and target. Standard scripted pages use the server’s ordered event subscriptions. The gateway validates the current page, distance, text bounds and row, then assembles the requested properties itself. The client never evaluates a script or automatically retries a choice.

The roster reader supports two galaxy status layouts. One ends with player limits and the other includes two extra flags. Unknown species keep their numeric identifiers.
