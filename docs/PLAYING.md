# Playing and settings

The short version is in the [README](../README.md). This page has the details: game files, servers, settings, and the controls of the web client.

**On this page:** [Game files](#game-files) · [Server and sign-in](#server-and-sign-in) · [Troubleshooting](#troubleshooting) · [Settings and packaging](#settings-and-packaging) · [Original client](#original-client-in-the-browser) · [Web client controls](#web-client-controls) · [Checks](#checks) · [Protocol notes](#protocol-notes)

For Classic, [build from source](../native/README.md) once with `npm run build:classic`. Run `npm run classic` to start the gateway. Both clients share the start page. With `--native-app` configured, **Sign in** opens Classic. Otherwise it opens the separate JavaScript client.

## Game files

1. Select **Choose client folder**. On Windows you can browse from **This PC** or paste the full path. On Mac or Linux, paste the full path, such as `/Games/SWG`. In Finder, select the folder and press Option+Command+C to copy its path.
2. Select **Use folder** and wait for **Game files ready**. If a new folder does not work, the last working one stays in use.

Use **Change folder** to switch installations. If a drive was disconnected or files were missing, restore access and select **Check again**.

**Classic** reads the installation you choose. Start with a complete client patched by your server's launcher.

- Select the folder containing `client.cfg`. Local `.cfg` and `.inc` includes determine the archive list. Server patches can use their own `.tre` and `.toc` filenames.
- The game skips a missing optional mount. A missing archive required by a mounted table of contents, or a missing table with the startup files, can prevent sign-in. Use **Check again** after repairing the installation.
- The client reads supported game resources in subfolders such as `texture/` and `string/`. Keep loose overrides in a separate installation if you want a clean comparison.
- On Windows, a shared folder (`\\computer\share\SWG`) or a network drive can supply the installation. A link to the game folder also works.
- The browser stores settings per installation. Recheck the graphics and interface settings the first time you open the new profile. Classic keeps the 3840 × 2160 layout and in-game graphics controls.

See [local settings and archive resolution](NATIVE.md) for file limits. Servers that change the archive format or network protocol may require a separate client build.

**The JavaScript client** uses `sku0_client.toc` and its referenced game data.

If you cannot use the folder window, set `SWG_CLIENT` to the full path before starting the gateway, or write it in `game-folders.json` next to `server.js`:

```json
{ "client": "/Games/SWG" }
```

On Windows, double each backslash: `"C:\\Games\\SWG"`. Saved paths take precedence. Restart the gateway after editing the file.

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
- **Voice and Card Game do nothing in the original client** — With an unchanged game folder the options can show **Voice** and the menu can show **Card Game**. They come from your own game files. The game's source has both switched off, on the desktop too.

## Settings and packaging

You can enter the settings each time you start the client. To reuse them, run `node check.js --setup` in the project folder and follow the prompts. In the Windows package, run `runtime\node.exe check.js --setup` instead. Restart the gateway after changing saved settings.

| Setting | Where to manage it |
| --- | --- |
| Default server | The setup command creates `server-address.json`. Move that file aside to choose a new default. A saved server takes precedence over deployment detection. |
| Game files | The folder picker saves your choice in `game-folders.json`. Use **Change folder** to switch installations. |
| Optional local deployment | Set `SWG_DEPLOYMENT` to the folder containing the generated server configuration before launch. |
| Browser link already in use | Set `SWG_WEB_PORT` before launch and follow the link printed by the gateway. |

Git ignores the local server and game folder settings. Keep them private and leave them out of shared packages.

To build a Windows package, install the source dependencies on Windows x64 and run [PackageClient.ps1](../host/PackageClient.ps1) with a new output filename. By default, the package contains no server settings. Only include a preset when preparing a private package for a specific group.

## Original client in the browser

The [guide to the original client](NATIVE.md) covers its setup, settings import (`/native/#files`) and diagnostics.

- **Built files:** `SwgClient.mjs` and `SwgClient.wasm`, in a folder named `native-app` next to `server.js`. The build writes both files there. [Start Web Client.cmd](../Start%20Web%20Client.cmd) and [Start Web Client Direct.cmd](../Start%20Web%20Client%20Direct.cmd) find the folder by themselves. Use `npm run classic`, `node server.js --native-app native-app` or set `SWG_NATIVE_APP`.
- **`indices.json`** in the same folder is optional. With it the page can name the game files that differ from the ones this client was tested with, if the game stops.
- **Browser:** the client needs shared 64-bit WebAssembly memory (`memory64`). Use Chrome or Edge 133 or newer; 137 or newer is recommended. Safari cannot run it. Firefox is untested.
- **Server:** the server you choose on the start page is used instead of the one in `login.cfg`; the file on disk is not changed. Reload `/native/` after changing the server or editing `login.cfg`.
- **Allowed addresses:** once you choose a server, the gateway connects only to that server and to the game server addresses that server names. If it blocks an address, the start page shows it and lets you allow that one address. A public name that points at a private address is refused; enter the number instead.
- **`SWG_UDP_ALLOW`** is an optional limit for operators, not needed for normal play. It takes IPv4 addresses or `/16` to `/32` ranges, up to 32, separated by commas or spaces. An invalid entry stops the gateway at the start:

```sh
SWG_UDP_ALLOW="203.0.113.10,203.0.113.11" node server.js --native-app native-app
```

See also the [HTTP and WebSocket reference](NATIVE-HTTP-API.md).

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
