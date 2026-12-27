<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/starport-lounge.webp" width="100%" alt="Orange seats and a ticket terminal in the passenger lounge at Bestine.">
</div>

[Field guide](README.md)  /  Getting started

# Playing and settings

[Game files](#game-files) · [Server and sign-in](#server-and-sign-in) · [Controls and settings](#controls-and-settings) · [4K](#set-up-4k) · [Saved profiles](#saved-profiles) · [Troubleshooting](#troubleshooting)

## Start Classic

[Build Classic from source](../native/README.md) once. Each time you play, start the local gateway from the folder containing `server.js`.

```sh
npm run classic
```

In Chrome or Edge, open the link beside **SWG Web Client**, usually `http://127.0.0.1:8787/`. Leave the terminal open.

On your first visit, [choose your game folder](#game-files) to reveal the account fields. Already see **Game files ready**? Check the path underneath and [sign in](#server-and-sign-in).

**To stop**, log out in the game. Once logout finishes, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal.

## Game files

Patch your SWG installation with your server’s launcher, then close it. Keep different patch sets in separate folders.

![First launch in the browser. Choose client folder sits under Locate your game files, below the address and port.](assets/launcher.webp)

Select **Choose client folder**. Find the folder containing `client.cfg` and the game archives.

| Where the gateway runs | **Folder path** example |
| --- | --- |
| Windows | Browse from **This PC** or paste `C:\Games\SWG` |
| WSL2 | In your Linux terminal, run `wslpath -u 'C:\Games\SWG'` and paste the result |
| Linux or macOS | An absolute path such as `/Games/SWG` |

Press <kbd>Enter</kbd> to browse. Select **Use folder** to check the archives. Verify the path under **Game files ready**. A failed change can leave the previous folder active.

The gateway normally saves this choice in `game-folders.json`. Use **Change folder** to switch without rebuilding.

<details>
<summary><strong>Which files does Classic read?</strong></summary>

Classic follows `client.cfg`, its local `.cfg` and `.inc` includes, and the `.tre` and `.toc` archives they name. Keep your server’s filenames. Changing the address won’t install patches.

</details>

## Server and sign-in

Check **Server address** and **Login port** before entering your account details. The port in the browser’s address bar belongs to the gateway.

- **Public server.** Enter its hostname or IPv4 address and UDP login port. Select **Use server for play** to see the chosen IP and port, or let **Sign in** apply them. Enter both fields even if your files name that server.
- **Local server.** On a fresh gateway, leave both fields blank to read the settings included by `client.cfg`, usually `login.cfg`. The [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go) apply.

> [!IMPORTANT]
> **Clearing the fields keeps the previous server active.** All tabs on this gateway share that choice. [Restart the gateway](#switch-servers) to return to the server in your game files.

| Sign-in method | **Account name** | **Password** |
| --- | --- | --- |
| Start page | Your account name | Your password |
| Password-free server | Your account name | Leave blank |
| Inside the game | Leave blank | Leave blank |

Select **Sign in**. Classic opens at `/native/`. Finish signing in if prompted, then choose your character.

### Switch servers

Log out and return to the start page. If the next server uses different patches, choose **Change folder** first.

- **New address** — Enter the new address and login port, then sign in.
- **Installation settings** — Press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal and run `npm run classic` again. Reopen the start page, clear both server fields and sign in. Your `login.cfg` stays unchanged.

## Controls and settings

Click inside the game to give it keyboard focus. Press <kbd>Esc</kbd> to release the pointer. Click again to resume.

Open **Options** or type `/ui action options` in chat. Classic uses the key bindings from your installation and profile.

| In Options | What you can change |
| --- | --- |
| **Keymap** | Movement, inventory and chat shortcuts |
| **Controls** | Mouse sensitivity, inverted look and zoom speed |
| **Graphics** | View distance, field of view and character detail |
| **Terrain** | Grass and shrub distance |
| **Sound** | Music and effects volume |

To change a shortcut, double-click the action in **Keymap** and press the new key. Choose **OK** to save or **Cancel** to undo your changes.

If busy scenes feel slow, try lowering view distance in **Graphics** first.

### Set up 4K

Resizing the browser scales the picture. To render at **3840 × 2160**, log out, close the game and back up your display settings.

<picture>
  <source media="(max-width: 650px)" srcset="assets/render-size-compact.svg">
  <img src="assets/render-size.svg" alt="The same landscape appears at 3840 × 2160 and in a browser area of 1920 × 1080 CSS pixels. The window scales the image to half the width and height while the game still renders at 4K.">
</picture>

Open a file that `client.cfg` already includes, such as `user.cfg`. Update these values in the matching sections.

```ini
[ClientGraphics]
screenWidth=3840
screenHeight=2160

[ClientUserInterface]
uiScalingFactor=2.0
```

Relaunch Classic. A scale of `2.0` keeps menus roughly the same relative size as `1.0` at 1920 × 1080. If nothing changes, check for overrides in later files.

**Choose the resolution before arranging windows.** Changing it can reset window positions. To revert, restore your backup and relaunch.

## Saved profiles

**Missing your layout?** Check the browser profile, gateway address and port, and game folder. Each installation has its own saves. Check the account, galaxy and character too.

### Back up or import settings

Log out and leave the gateway running. Open `/native/#files` in a new tab on the same gateway, for example `http://127.0.0.1:8787/native/#files`. Look for **Profile & user files**.

**Back up before clearing browser site data.** Look under **Other** for character layouts (`.uis`). Select a file, note its path and choose **Download**. The download saves the file alone.

If the list shows `profiles/player/galaxy/123.uis`, save `123.uis` under `profiles/player/galaxy/` in your backup. Match your own path exactly.

**To restore settings**, choose **Import profile folder**.

| What to bring over | Folder to select |
| --- | --- |
| Character settings | `profiles` |
| Machine options too | The parent of `profiles/` containing `local_machine_options.iff` or its `.bak` backup |

If **Ready to import** shows zero, [check the folder and skipped files](NATIVE.md#profile-layout-and-launch-arguments). Otherwise choose **Import selected folder** and wait for the **Imported** count. Classic keeps newer browser copies.

Choose **Continue to game** when you’re done. Startup settings still come from the selected installation.

## Troubleshooting

### Game files are missing or sign-in is disabled

- **Locate your game files** — Reconnect the drive or [choose the installation](#game-files).
- **Game files missing** — Repair the listed files with the launcher, close it and select **Check again**.
- **Game files ready** — If the game stops, [check the launch message](NATIVE.md).

### The server doesn’t respond

Enter the server address and login port. At the top of the page, select **Check server** or **No response**, then **Check connection**. The check sends no account details.

**Server online** means the login service replied. The galaxy may still be starting.

### The gateway blocked a game server address

1. Keep the game open. Visit the start page in a second tab.
2. Verify the **Blocked game server address** with the operator before selecting **Allow game server**.
3. Reconnect in the game tab. Selecting the login server again clears the approval.

No approval button? [Check the connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go) with the operator.

### Classic asks you to sign in again

After a reload or failed sign-in, enter your credentials on the game’s own screen. The gateway passes them to Classic once. Unused sign-ins expire after five minutes.

### A window is off screen

If you just changed resolution, try the previous setting first. To reset your character’s **window positions and sizes**, enter `/ui hudReset` in chat. Disconnect and reconnect to apply the reset.

### The browser reports a Memory64 or isolation error

Use an up-to-date Chrome or Edge browser. Open the exact address printed by the gateway.

### The browser lost the graphics card

If the game says it’s waiting, give it a few seconds. After a disconnect, your character may stay in the world for a few minutes.

| What appears | What to do |
| --- | --- |
| **Restart the game** | Select it, sign in again and choose your character. |
| **Go to the start page** after a second loss | Close other graphics-heavy tabs and programs. Try a [lower rendering resolution](#set-up-4k). |
| The browser has switched off its graphics | Close every browser window and restart the browser. If it recurs, check graphics acceleration. |

## Legacy JavaScript client

A disabled **Password** field with a blank-password hint identifies the JavaScript client. It opens if you run `node server.js` without a configured native app. For Classic, stop the gateway and run `npm run classic`.

### Web client controls

The JavaScript client requires `sku0_client.toc`, its archives and a password-free account. Select a character, choose **Enter world** and use **Leave world** before closing the tab.

| Key | Action |
| --- | --- |
| <kbd>WASD</kbd> | Move |
| <kbd>Alt</kbd> | Switch between mouse look and the cursor |
| <kbd>I</kbd> | Open inventory |
| <kbd>R</kbd> | Open the target menu |
| <kbd>Enter</kbd> | Chat |

See [JavaScript gameplay support](PARITY.md) for current limits.

---

[← Build Classic](../native/README.md)  ·  [Contents](README.md)  ·  [Game files →](NATIVE.md)
