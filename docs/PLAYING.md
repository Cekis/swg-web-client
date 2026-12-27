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

[Build Classic from source](../native/README.md) once. Each time you play, start the local gateway from the checkout root.

```sh
npm run classic
```

In **Chrome or Edge**, open the address the terminal prints, usually `http://127.0.0.1:8787/`. Leave the terminal open.

**Returning player?** Check the path under **Game files ready**, confirm the server and [sign in](#server-and-sign-in).

**To stop**, log out in the game. Once logout finishes, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal.

## Game files

Classic reads your local SWG installation. Use your server’s launcher to install patches. Keep separate folders for servers with different patches.

![First launch in the browser. Choose client folder sits under Locate your game files, below the address and port.](assets/launcher.webp)

1. Select **Choose client folder**. Look for `client.cfg` and the game archives in the same folder.
2. On Windows, browse from **This PC** or paste the full path into **Folder path**. On Linux or macOS, paste an absolute path such as `/Games/SWG`.
3. Select **Use folder**. When **Game files ready** appears, check the path underneath.

The gateway remembers the folder in `game-folders.json`. Use **Change folder** to switch without rebuilding. If a check fails, verify which folder is still selected.

<details>
<summary><strong>Which files does Classic read?</strong></summary>

Classic follows `client.cfg`, its local `.cfg` and `.inc` includes, and the `.tre` and `.toc` archives they name. Keep your server’s filenames. Changing the address won’t install patches.

</details>

## Server and sign-in

Check **Server address** and **Login port** before entering your account details. The port in the browser’s address bar belongs to the gateway.

- **Use your game files.** On a fresh gateway, clear both fields. Classic reads the settings included by `client.cfg`, usually `login.cfg`.
- **Choose a server.** Enter its hostname or IPv4 address and UDP login port. Select **Use server for play** to apply it now or let **Sign in** do it.

> [!IMPORTANT]
> **Clearing the fields keeps the previous server active.** If you already chose a server, [restart the gateway](#switch-servers) to use the one in your game files.

| Sign-in method | **Account name** | **Password** |
| --- | --- | --- |
| Start page | Your account name | Your password |
| Password-free server | Your account name | Leave blank |
| Inside the game | Leave blank | Leave blank |

Select **Sign in**. Classic opens at `/native/`. Finish signing in if prompted, then choose your character.

### Switch servers

Log out and return to the start page. Check the path under **Game files ready**. If the next server uses different patches, choose **Change folder** first.

- **To switch by address**, enter the new address and login port, then sign in.
- **To return to your installation’s settings**, stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> and run `npm run classic` again. Reopen the start page, clear both server fields and sign in. Your `login.cfg` stays unchanged.

## Controls and settings

Click inside the game to give it keyboard focus. Press <kbd>Esc</kbd> to release the pointer. Click again to resume.

Open **Options** or type `/ui action options` in chat. Classic uses the key bindings from your installation and profile.

| In Options | What you can change |
| --- | --- |
| **Keymap** | Movement, inventory and chat shortcuts |
| **Controls** | Mouse sensitivity and inverted look |
| **Graphics** | View distance, field of view and character detail |
| **Terrain** | Grass and shrub distance |
| **Sound** | Music and effects volume |

To change a shortcut, double-click the action in **Keymap** and press the new key. Choose **OK** to save or **Cancel** to undo your changes.

If busy scenes feel slow, try lowering view distance in **Graphics** first.

### Set up 4K

Resizing the browser scales the picture. To render at **3840 × 2160**, close the game and back up your display settings.

<picture>
  <source media="(max-width: 650px)" srcset="assets/render-size-compact.svg">
  <img src="assets/render-size.svg" alt="The same landscape appears at 3840 × 2160 and in a browser area of 1920 × 1080 CSS pixels. The window scales the image to half the width and height while the game still renders at 4K.">
</picture>

Open a file that `client.cfg` already includes, such as `user.cfg`. Set these values in the matching sections.

```ini
[ClientGraphics]
screenWidth=3840
screenHeight=2160

[ClientUserInterface]
uiScalingFactor=2.0
```

Relaunch Classic. A scale of `2.0` gives menus roughly the same relative size as `1.0` at 1920 × 1080. If nothing changes, check for overrides in later settings files.

## Saved profiles

**Missing a toolbar after switching folders?** Classic keeps separate options and character layouts for each installation. Before importing a backup, check the browser profile, gateway address and port, and game folder.

### Back up or import settings

Log out and leave the gateway running. Open `/native/#files` in a new tab on the same gateway, for example `http://127.0.0.1:8787/native/#files`. Look for **Profile & user files**.

**To back up a file**, select it and choose **Download** before clearing browser site data.

**To restore settings**, choose **Import profile folder**.

| What to bring over | Folder to select |
| --- | --- |
| Character settings | `profiles` |
| Machine options too | The folder containing both `profiles/` and `local_machine_options.iff` or its `.bak` backup |

Check the **Ready to import** count. If it’s above zero, choose **Import selected folder** and wait for the **Imported** count. Classic keeps newer browser copies.

Choose **Continue to game** when you’re done. Startup settings still come from the selected installation.

## Troubleshooting

### Game files are missing or sign-in is disabled

Check the displayed path. Reconnect the drive or repair the installation with your server’s launcher, then choose **Check again**. See [how Classic finds game files](NATIVE.md).

### The server doesn’t respond

Enter the server address and login port. At the top of the page, select **Check server** or **No response**, then **Check connection**. The check sends no account details.

**Server online** means the login service replied. The galaxy may still be starting.

### The gateway blocked a game server address

Open the start page in another tab. Verify the displayed address with your server operator before choosing **Allow game server**, then reconnect.

### Classic asks you to sign in again

After a reload or failed sign-in, enter your credentials on the game’s own screen. The gateway passes them to Classic once. Unused sign-ins expire after five minutes.

### A window is off screen

To reset your character’s **window positions and sizes**, enter `/ui hudReset` in chat. Disconnect and reconnect to apply the reset.

### The browser reports a Memory64 or isolation error

Use an up-to-date Chrome or Edge browser. Open the exact address printed by the gateway.

### The browser lost the graphics card

Choose **Restart the game** and sign in again. If it happens again within a few minutes, choose **Go to the start page**. Close other graphics-heavy tabs or programs and try a lower rendering resolution.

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
