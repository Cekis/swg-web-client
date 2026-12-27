# Playing and settings

[Game files](#game-files) · [Server and sign-in](#server-and-sign-in) · [Controls and settings](#controls-and-settings) · [4K](#set-up-4k) · [Saved profiles](#saved-profiles) · [Troubleshooting](#troubleshooting)

## Start Classic

[Build Classic from source](../native/README.md) once. To play, start the local gateway from the folder containing `server.js`.

```sh
npm run classic
```

Leave the terminal open. In Chrome or Edge, open the link beside **SWG Web Client**, usually `http://127.0.0.1:8787/`.

On your first visit, [choose an installation](#game-files) to reveal the account fields. If you see **Game files ready**, check the path and [sign in](#server-and-sign-in).

Log out in the game before stopping the gateway. Once logout finishes, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal.

## Game files

Run your server’s launcher to patch SWG, then close it. Keep different patch sets in separate folders.

![The start page shows Choose client folder under Locate your game files, below the server address and login port.](assets/launcher.webp)

Select **Choose client folder** and find the folder containing `client.cfg` and the game archives. To browse by path, paste the address into **Folder path** and press <kbd>Enter</kbd>.

| Where the gateway runs | How to find the folder |
| --- | --- |
| Windows | Browse from **This PC** or paste a path such as `C:\Games\SWG`. |
| WSL2 | Run `wslpath -u 'C:\Games\SWG'` in WSL2 with your Windows path. Paste the result. |
| Linux or macOS | Paste a path such as `/Games/SWG`. |

Select **Use folder** and verify the path under **Game files ready**. A failed switch can leave the previous folder active.

The gateway normally saves the path in `game-folders.json`. Use **Change folder** to switch without rebuilding.

<details>
<summary><strong>Which files does Classic read?</strong></summary>

Classic starts with `client.cfg`, follows its local `.cfg` and `.inc` includes and opens the `.tre` and `.toc` archives they name. Keep the filenames your server supplies. Changing the address won’t install patches.

</details>

## Server and sign-in

Get the **Server address** and **Login port** from the operator. The port in the browser’s address bar belongs to the gateway.

- **Public server** — Enter the hostname or IPv4 address and UDP login port, even if your installation already lists them. Select **Use server for play** to check the IP and port, or let **Sign in** apply them.
- **Local server** — On a fresh gateway, leave both fields blank to use the settings in `client.cfg` and its includes, usually `login.cfg`. The [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go) apply.

> [!IMPORTANT]
> **Clearing the fields keeps the previous server active.** All tabs on the gateway share that selection. [Restart the gateway](#switch-servers) to use the installation’s settings again.

Enter your **Account name** and **Password**. For a password-free server, enter only your account name. To use the game’s login screen, leave both fields blank.

Select **Sign in** to open Classic at `/native/`. Complete any sign-in prompt, then choose your character.

### Switch servers

Log out and return to the start page. For a different patch set, choose **Change folder** first.

- For a **new server**, enter its address and login port, then sign in.
- For the **installation’s settings**, stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> and run `npm run classic` again. Reopen the start page, clear both server fields and sign in. The gateway leaves your `login.cfg` file unchanged.

## Controls and settings

Click in the game for keyboard focus. Press <kbd>Esc</kbd> to release the pointer. Click again to resume.

Open **Options** or type `/ui action options` in chat. Classic uses the key bindings from your installation and profile.

| Options page | Settings |
| --- | --- |
| **Keymap** | Movement, inventory and chat shortcuts |
| **Controls** | Mouse sensitivity, inverted look, camera inertia and zoom speed |
| **Graphics** | View distance, field of view and character detail |
| **Terrain** | Grass and shrub distance |
| **Sound** | Master volume, music, ambient sounds and effects |

In **Keymap**, double-click an action, press the new key and select **OK**. If a conflict appears, check which shortcut you’d replace.

Choose **OK** in **Options** to save or **Cancel** to undo your changes. If crowded areas feel slow, try lowering view distance in **Graphics**.

### Set up 4K

Resizing the browser scales the picture. Set the rendering resolution in your installation.

![A 3840 × 2160 game image scales to half its width and height in a 1920 × 1080 browser area. The game still renders at 4K.](assets/render-size.svg)

Log out and close the game tab. Back up a file that `client.cfg` already includes, such as `user.cfg`. Update these values in the matching sections.

```ini
[ClientGraphics]
screenWidth=3840
screenHeight=2160

[ClientUserInterface]
uiScalingFactor=2.0
```

Save the file and relaunch Classic. If nothing changes, check for overrides in later files.

At **3840 × 2160**, a scale of `2.0` keeps menus roughly the same relative size as `1.0` at 1920 × 1080. Changing resolution can reset window positions. To revert, restore the backup and relaunch.

## Saved profiles

Each installation has its own browser saves. If a layout is missing, check your browser profile, gateway address and port, game folder, account, galaxy and character.

### Back up or import settings

Log out and leave the gateway running. Check the selected installation, then open `/native/#files` in a new tab on the same gateway, for example `http://127.0.0.1:8787/native/#files`. Look for **Profile & user files**.

**Before clearing site data**, find each character’s layout (`.uis`) under **Other**. Select a file, note its path and choose **Download**.

Recreate the path in your backup. For example, `profiles/player/galaxy/123.uis` downloads as `123.uis`. Save it under `profiles/player/galaxy/`, using your own folder names.

**To restore a backup**, choose **Import profile folder**.

| To restore | Select |
| --- | --- |
| Character settings | The `profiles` folder |
| Character and machine settings | The folder containing both `profiles/` and `local_machine_options.iff` or its `.bak` backup |

If **Ready to import** shows zero, [check the folder and skipped files](NATIVE.md#profile-layout-and-launch-arguments). Otherwise, choose **Import selected folder** and check the **Imported** count. Classic keeps newer browser copies.

Select **Continue to game** when you’re done. Classic reads startup settings from the selected installation.

## Troubleshooting

### Game files are missing or sign-in is disabled

| Start page message | Next step |
| --- | --- |
| **Locate your game files** | Reconnect the drive or [choose the installation](#game-files). |
| **Game files missing** | Repair the listed files with the launcher, close it and select **Check again**. |
| **Game files ready** | If launch stops, [look up the message](NATIVE.md#troubleshooting). |

### The server doesn’t respond

Enter the server address and UDP login port. Select **Check server** or **No response** at the top of the page, then **Check connection**. The check sends no account details.

**Server online** means the login service replied. The galaxy may still be starting.

### The gateway blocked a game server address

1. Leave the game open and visit the start page in a second tab.
2. Confirm the **Blocked game server address** with the server operator. If it matches, select **Allow game server**.
3. Reconnect in the game tab. Selecting the login server again clears the approval.

If the approval button is missing, [check the connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go) with the operator.

### Classic asks you to sign in again

The gateway passes your credentials to Classic once, within five minutes. Use the game’s login screen after a reload or failed attempt, or if your name or password contains a double quote or non-ASCII character.

### A window is off screen

Try the previous resolution first. To reset window positions and sizes, enter `/ui hudReset` in chat, then disconnect and reconnect. This clears the character’s saved layout, so [back it up](#back-up-or-import-settings) first.

### The browser reports a Memory64 or isolation error

Open the exact address printed by the gateway in an up-to-date version of Chrome or Edge.

### The browser lost the graphics card

If the game says it’s waiting, give it a few seconds to recover. After a disconnect, your character may stay in the world for a few minutes.

| What appears | What to do |
| --- | --- |
| **Restart the game** | Select it, sign in again and choose your character. |
| **Go to the start page** after a second loss | Close other graphics-heavy tabs and programs. Try a [lower rendering resolution](#set-up-4k). |
| The browser has switched off its graphics | Close every browser window and restart the browser. If it happens again, check graphics acceleration. |

## Legacy JavaScript client

A disabled **Password** field with a blank-password hint identifies the JavaScript client. It opens when you run `node server.js` without a configured native app. To return to Classic, stop the gateway and run `npm run classic`.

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

[← Build Classic](../native/README.md) · [Contents](README.md) · [Game files →](NATIVE.md)
