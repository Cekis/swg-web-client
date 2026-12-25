# Playing and settings

The short version is in the [README](../README.md). This page has the details: game files, servers, settings, HD packs, and the controls of the web client.

**On this page:** [Game files](#game-files) · [Server and sign-in](#server-and-sign-in) · [Troubleshooting](#troubleshooting) · [Settings and packaging](#settings-and-packaging) · [Original client](#original-client-in-the-browser) · [HD packs](#hd-packs) · [Web client controls](#web-client-controls) · [Checks](#checks) · [Protocol notes](#protocol-notes)

Two clients share the start page. If the gateway runs with the original client (`--native-app`), **Sign in** opens that one. Without it, **Sign in** opens the web client.

## Game files

1. Select **Choose client folder**. On Windows you can browse from **This PC** or paste the full path. On Mac or Linux, paste the full path, such as `/Games/SWG`. In Finder, select the folder and press Option+Command+C to copy its path.
2. Select **Use folder** and wait for **Game files ready**. If a new folder does not work, the last working one stays in use.

Use **Change folder** to switch installations. If a drive was disconnected or files were missing, restore access and select **Check again**.

**With the original client,** any folder it can start from is accepted:

- It reads `client.cfg` and the settings files it includes, and uses the archives they name. No archive is required by name, and an archive that is named but absent is skipped. An archive that a `.toc` file needs must be there; the page names it if it is not.
- Separate game files in subfolders, such as `texture/` or `string/`, are used and win over the archives.
- The folder may be a link, or one level above or below the real game folder.
- On Windows, a shared folder (`\\computer\share\SWG`) or a network drive is accepted.
- A folder without a usable `client.cfg` is refused, and the page names the missing files.

**The web client** needs a complete installation: `sku0_client.toc` and the archives it names.

**Servers with their own files:** some servers add archives, such as `swgsource_3.0.tre`. Without your server's own archives, its added texts, objects and tables are missing. Without `disable_wayfar_dearic_snow.tre`, Wayfar and Dearic show snow instead of their normal ground. Neither file is part of the HD packs.

If you cannot use the folder window, set `SWG_CLIENT` to the full path before starting the gateway, or write it in `game-folders.json` next to `server.js`:

```json
{ "client": "/Games/SWG" }
```

On Windows, double each backslash: `"C:\\Games\\SWG"`. For optional extracted data, use `SWG_CLIENT_DATA` or the `clientdata` field. Saved paths take precedence. Restart the gateway after editing the file.

## Server and sign-in

Use a test server you trust, and ask its operator whether this client may be used there.

Enter the server's address and login port. The address can be a number, a host name, or the plain name of a computer in your own network. The server may run on your own computer or in your home network. Select **Check server** and then **Check connection** to see whether the login service answers. The galaxy may still be starting.

**Original client:** enter your account name and password and select **Sign in**. The gateway keeps both in memory only, hands them to the game once and drops them after five minutes. If the sign-in fails, the game shows its own sign-in screen. If you leave the server fields empty, the game uses `login.cfg` from your game folder.

**Web client:** enter your account name. Only accounts that need no password work, because this client never sends one. Choose a character on an online galaxy and select **Enter world**. This can end another session of that character, and walking changes its saved position. To finish, choose **Leave world** and keep the tab open until the logout completes. Choose **Sign out** at the roster before you switch servers.

## Troubleshooting

- **Server name not found** — Check the spelling and your network connection, or enter the server's IPv4 address.
- **No reply** — Check the values with the operator, confirm the login service is running and try **Check connection** again.
- **Login responds but world entry fails** — Check galaxy status and ask the operator to confirm that both services are reachable on the same host. A successful login check does not test world entry.
- **Session interrupted** — Confirm that your character has logged out before trying again. Closing the tab during play can interrupt logout.

## Settings and packaging

You can enter the settings each time you start the client. To reuse them, run `node check.js --setup` in the project folder and follow the prompts. In the Windows package, run `runtime\node.exe check.js --setup` instead. Restart the gateway after changing saved settings.

| Setting | Where to manage it |
| --- | --- |
| Default server | The setup command creates `server-address.json`. Move that file aside to choose a new default. A saved server takes precedence over deployment detection. |
| Game files | The folder picker saves your choice in `game-folders.json`. Use **Change folder** to switch installations. |
| Optional local deployment | Set `SWG_DEPLOYMENT` to the folder containing the generated server configuration before launch. |
| Browser link already in use | Set `SWG_WEB_PORT` before launch and follow the link printed by the gateway. |

Git ignores the local server, game folder and HD library settings. Keep them private and leave them out of shared packages.

To build a Windows package, install the source dependencies on Windows x64 and run [PackageClient.ps1](../host/PackageClient.ps1) with a new output filename. By default, the package contains no server settings. Only include a preset when preparing a private package for a specific group.

## Original client in the browser

The [guide to the original client](NATIVE.md) covers its setup, graphics profiles (`/native/#graphics`), settings import (`/native/#files`) and diagnostics.

- **Built files:** `SwgClient.mjs` and `SwgClient.wasm`, in a folder named `native-app` next to `server.js`. No release contains them yet. [Start Web Client.cmd](../Start%20Web%20Client.cmd) and [Start Web Client Direct.cmd](../Start%20Web%20Client%20Direct.cmd) find the folder by themselves. From source, use `node server.js --native-app native-app` or set `SWG_NATIVE_APP`.
- **`indices.json`** in the same folder is needed only for HD packs.
- **Browser:** the client needs shared 64-bit WebAssembly memory (`memory64`). Use Chrome or Edge 133 or newer; 137 or newer is recommended. Safari cannot run it. Firefox is untested.
- **Server:** the server you choose on the start page is used instead of the one in `login.cfg`; the file on disk is not changed. Reload `/native/` after changing the server or editing `login.cfg`.
- **Allowed addresses:** once you choose a server, the gateway connects only to that server and to the game server addresses that server names. If it blocks an address, the start page shows it and lets you allow that one address. A public name that points at a private address is refused; enter the number instead.
- **`SWG_UDP_ALLOW`** is an optional limit for operators, not needed for normal play. It takes IPv4 addresses or `/16` to `/32` ranges, up to 32, separated by commas or spaces. An invalid entry stops the gateway at the start:

```sh
SWG_UDP_ALLOW="203.0.113.10,203.0.113.11" node server.js --native-app native-app
```

See also the [HTTP and WebSocket reference](NATIVE-HTTP-API.md).

## HD packs

The start page cannot turn HD on. Both clients start with the original artwork until you choose HD. HD files that are already on the computer do not change that, and without complete, checked files the artwork stays original. In the original client the option below decides. For the first browser client, set `"edition"` to `"historical"` or `"hd"` in `game-folders.json` while the gateway is stopped; the option in the original client saves the same choice. When HD is saved and complete, the start page also has **Start in Classic**, for a computer where HD does not get as far as those options. It saves the original artwork as your choice and opens the game. It deletes no HD file, and you can turn HD on again in the original client. The same button stands beside the message when the graphics card is lost twice within a few minutes in HD. HD presets and settings are in the game's own graphics options. Restart the gateway after changing installed archives.

* **Historical Preservation** reads the original SKU catalogs. It ignores loose artwork, project overlays and HD-only rendering settings. Stock water, clouds, vegetation and actor materials can still be detailed. Use a clean installation with all four original catalogs for a stock comparison. The reader cannot authenticate a custom repack under an original filename.
* **Akilleez HD Remaster** uses the selected HD library. Originals fill the gaps. Without a managed library, the reader can also use an existing project installation. Explicit project entries in `custom.cfg` take precedence over auto-discovery in that case.
* The web client draws its own scene. It does not use the desktop client's renderer or saved graphics presets.

### Turn on HD in the game

Open the game's graphics options and turn on **HD models and textures**.

| | |
| --- | ---: |
| Download | 62.1 GB |
| On your disk when it is finished | 67.9 GB |
| Free disk space needed to begin | 90 GB |

- The files come from this project's GitHub release and are checked by SHA-256. You can go on playing, and you can pause the download.
- Eight of the 35 packs, most of them models, are made on your computer from the download and your own game files. If one of your game files is missing or changed, only the HD files that need it stay original. Everything else is HD.
- The free space is what is still to be downloaded and made, and 10 GB more. The game's options say so if there is too little.
- HD is used **from the next start after everything is complete**. An interrupted download continues at the next start.
- Turning the option off stops the download, keeps the files that are finished, and brings back the original artwork at the next start.
- A change between the original artwork and HD counts **from the next start**. Changing while you play is off by default. It is a test setting (`SWG_EDITION_BUTTON=1` for the gateway, with complete HD files) with a known fault: the game can hang on a planet change.
- The files go to `runtime/hd-files/` next to `server.js`, or to the folder in `SWG_HD_CACHE`. Your game folder is only read.
- Operators can turn the download off with `SWG_HD_STREAM=0`.

**HD needs a lot of memory.** In Mos Eisley the browser used nearly 10 GB with a picture of 2788 x 1746 (measured on a Mac with build 27). If your computer has 16 GB, close other programs or choose a smaller picture. Classic, the original artwork, needs far less: about 2 GB in the cantina there. In HD the first visit to a city can take over a minute to load.

### If you already have HD files

- **A download from an earlier version of this client**, finished or not, goes on where it was; a paused one when you resume it. If you put the new version in another folder, move `runtime/hd-files/` there first. After a finished one, 7.7 GB are still missing, and 31 GB of free disk space are needed. Until they are there the game uses the original artwork. Files of the earlier version that this one does not use stay in the folder; the client does not delete them.
- **Packs from the installer** (`Install HD.cmd`): turn on HD in the game as above. The client copies what fits from your packs and downloads only the rest. It looks for complete `akilleez_hd_*.tre` files in your game folder and in the installer's folder: the one named in `hd-library.json` next to `server.js` (copy that file if you put the new version in another folder), otherwise the usual `.swg-web-client` folder in your user profile. The copies need the same free disk space as a download. When HD is complete, you can delete the installer's folder, unless you use the first browser client, which reads its packs from there.

### Install HD packs for the first browser client

This client does not have the download in the game. It uses packs from its installer. You still need your own game folder. If a pack is no longer online as a whole, the installer says so before it downloads anything; files you already have can still be used.

1. Stop the gateway. On Windows, extract the portable client to a writable folder and open **Install HD.cmd**. Select Core and press Enter to download. Choose a **separate folder** for the HD archives. Keep your game folder unchanged.
2. Choose HD: write `"edition": "hd"` into `game-folders.json` (see [HD packs](#hd-packs)), or turn HD on in the original client.
3. Start the client again with **Start Web Client.cmd** and wait for **Game files ready**.

Both clients then take the packs from the HD library folder. In the original client, a matching copy in your game folder wins, only packs listed in its `indices.json` are used, and your settings stay as they are. If your game folder has its own `custom.cfg`, nothing is added to it, so that file has to name the packs.

| Pack | TREs | Virtual files | Archive size | What it adds |
| --- | ---: | ---: | ---: | --- |
| Starter | 1 | 378 | 376.17 MiB | A small selection of remastered surfaces, models and materials |
| Core | 30 | 56,187 | 52.88 GiB | The larger texture, shader metadata and qualified geometry library |
| Full | 40 | 74,807 | 72.44 GiB | Core and ten additional material archives |

Starter is self-contained as an overlay and is separate from Core. Selecting Full in the same library folder as Core reuses its 30 verified archives. The client loads particular maps only where it supports their material and geometry. Starter includes 18 selected material maps. Core focuses on textures and models and omits those maps. Full covers both and adds the remaining material archives. The packs are made for the browser. Keep them out of the game folder you use on the desktop.

**From source** — After `npm ci --ignore-scripts`, use the following from the project directory.

```sh
npm run hd -- core
npm run hd -- status
node server.js
```

Use `--to "path/to/HD"` to choose a folder on a different drive. The default lives in `.swg-web-client` under your user profile. The small `hd-library.json` file beside the gateway stores this selection. To use separate client installations, set `SWG_HD_LIBRARY` to the same absolute settings filename for the installer and gateway.

**Continuing with an existing library?** Close the gateway. Choose the pack in **Install HD.cmd** and press A to keep using the current folder. On the command line, pass the same folder with `--to`. The installer verifies existing archives and downloads only missing ones. A Core folder from before two packs were replaced stays valid. Starter is a separate 376 MiB sampler with selected material maps, so it cannot replace a Core archive. Changing tiers leaves earlier files in place. On drives without hard links, allow up to 2 GiB extra for temporary copies. If the download stops, rerun the same choice. Your previous selection stays active until verification succeeds.

**Already downloaded the files?** Put every TRE for your selection in one directory. In **Install HD.cmd** choose the tier, then **U**. Alternatively, run `npm run hd -- core --use "path/to/HD"`. This verifies existing files without downloading, extracting or copying them.

**Changing or repairing the library**

* Close the gateway and any open client tabs first. Repeating the install resumes partial downloads where supported, validates each archive with SHA-256 and activates the selection only after all required files pass. Move a damaged archive aside before retrying. Retained `.bad-*` files are diagnostic copies.
* `npm run hd -- verify` rereads every selected archive and updates the local settings. Use **V** on Windows. Restart the gateway and open a fresh browser tab after changing the pack. For a moved folder, use **U** or `--use` again.
* `npm run hd -- detach` or **D** removes the selection and keeps the archives. Historical Preservation ignores the HD library. To reclaim space, detach and remove only your dedicated download folder.
* Operators may supply `--mirror https://example.org/packs/` or `--links private.json` containing filename-to-HTTPS-URL pairs. Keep signed links private. The pinned sizes and digests are identical for all sources.

### Graphics settings with HD

The client comes with the remaster's graphics settings (`hd/remaster_gfx.cfg`) and uses
them whenever the game runs with HD and your game folder has no `remaster_gfx.cfg` of its own. Later in this list wins:
the game's built-in values, our file, your own settings files (`client.cfg`, `custom.cfg` and the files they include),
what you saved in the options. **Default** in the options gives the values of the settings files, so ours unless your
files say otherwise. The original edition does not use our file, also after you switch back. The game folder is not
written to. Without screen size settings the window size
is fitted against the remaster's 3840x2160 at interface scale 2.0.

**How the older page checks a pack** (`SWG_HD_RECIPES=1`). A complete pack must match the released archive's SHA-256 byte for byte. If an original
game file is missing or modified in your game folder, only the files that need it are left out; the rest of the pack is
built. Such a pack cannot match the released checksum, so it is checked instead file by file: every file in it matches
its own SHA-256 from the recipe, and the list of files left out (and of the originals they need) is written to
`<pack>.partial.json` beside the pack, with the pack's own SHA-256. The page names up to five of them. After you repair
your game folder, press **Try again**: the kept recipe is used again, and the pack is rebuilt only when one of the
originals it lacked has appeared or changed. With the right originals it becomes the complete, released pack.

## Web client controls

This section is about the web client only. The original client has the controls of the desktop game.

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

On touch screens, tap a target and use its Menu or Examine button. The crosshair button under the radar cycles targets. Hold the directional buttons and drag the scene to look around. Starting a conversation, typing, losing focus or hiding the tab stops movement. The keyboard has a two-second safety timeout that renews on key repeat. With repeat disabled, a long hold may need a fresh press. The map shows nearby floor triangles, your heading and nearby actors. The coordinates are in world X/Y/Z order.

Indoors, walking requires a cell with a matching portal layout and walkable floor. The gateway checks connected rooms, slopes and floor boundaries. Outdoors, it uses the planet's terrain file, and you cannot walk where that data is missing. Furniture and moving actors have no separate collision model here. The server can correct a move. Outdoor play, interactive doors, specialized terminal screens and combat are unfinished.

### Targeting, radial menus and Examine

When the browser allows mouse capture, you can keep turning without reaching the screen edge. If capture is unavailable, move over the scene to turn or use Alt and right-drag.

Select a guard and watch the gold ring, distance and radar marker follow the displayed pose. **Center view** points the camera at the selection once. **Track** keeps it in view until you move, drag the camera, switch targets or choose **Stop tracking**. These are local camera controls. They never start movement or combat.

**Examine** shows the available name, description, type, level or condition, location and current range. The client requests extra attributes from the game server. An empty list is a valid response. **Refresh** requests a fresh list and **Retry** is available when the server does not respond. Object names and labels use English strings from the local installation when available.

A **Live menu** shows the server’s combined actions. A lock marks an unsupported, disabled or out-of-range action. Hover or focus it to see why. A timeout falls back to Examine. Static scenery and interactive objects can look alike. Only the latter supply a target and menu.

#### Conversations and terminals

- Approach within six metres. Right-click a speaker and choose **Converse**, or choose **Use** on a terminal. The menu must offer that action. Some guards only allow Examine.
- The speech bubble follows the speaker’s head. Available replies appear beside the speaker or stack on small screens. Click or tap a reply, press **1–9**, or use **↑** and **↓** followed by **Enter**. If the speaker offers no replies, only the speech bubble appears. Closing lines linger briefly.
- You can move with **WASD** and turn the camera while talking. The bubbles hide when the speaker is out of view. Press **Esc**, click **×** or move beyond six metres to end the conversation.
- Standard scripted messages, confirmations, lists and text entry are supported. Check the prompt before submitting. **Live choices and even Use itself can change game state.** Some terminals respond through game messages. Unsupported windows can be dismissed locally without submitting a choice. Custom interfaces such as banking and transfers are outside this release.

Selection works on rendered character and object geometry. Walls and closed surfaces block clicks where their meshes are present. Static furnishings without an interactive object ID are scenery. Unloaded models, missing surfaces, unsupported template types and some special appearances can affect picking.

### Inventory, equipment and status

Open **Inventory** with **I** or the backpack button. Drag the character to rotate it, or use the arrow buttons. Choose **Equipped** to inspect worn items. Search and sort within a bag, open a container and use the path above the list to return. The up and down arrows navigate items.

Select an item and choose **Actions** to see the server's own menu for it. Choosing an entry there can change the item. The panel cannot equip, move, split or combine items yet.

The panel uses the current character’s replicated inventory, worn items, names, condition and counts. The client reads slots and volume limits from local shared templates. A capacity is a template limit. Contents and volume totals reflect only items received so far. Unreported values appear as a dash or are omitted. A bag with no reported items might still contain items that the server sends only after the bag is opened. Live coverage has not been checked on a character.

### Character appearance and movement

The gateway reads the actor template, directly equipped clothing and hair, and supported appearance values from the game stream. It combines those with local body shapes, clothing layers and dyes. NPC outfits can also come from their client data files. Missing outfits and unsupported appearances fall back to fitted clothing or another model from the installation. Some specialized shaders, facial details, accessories and live appearance changes are still approximate. The client does not edit the saved appearance.

Each actor has a separate skeleton. Idle, walk and run animations blend according to rendered speed when matching clips are available. Nearby actors and their radar dots follow buffered server positions. This adds a small visual delay to smooth uneven packets. Long gaps can still cause a pause or correction. Only the server determines where a live NPC goes.

### Communication

- **Chat** sends nearby speech and displays incoming speech, room messages and plain-text system notices. The server echoes your speech. A line that starts with `/` in nearby chat is sent to the server as a command, and the server decides whether it is allowed. `/logout` leaves the world.
- **Tells** uses a single character’s first name on this galaxy. Select a sender to address a reply. A server acknowledgment confirms acceptance, not that the recipient read it.
- **Mail** lists headers as the server sends them. Opening a letter requests its contents and may mark it read in game. Write or reply to a single character by first name. Attachments, mass mail and deletion are outside this version.
- If a message times out, check before resending. The client does not automatically resubmit it. Chat history and mail are held in memory for the session.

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
