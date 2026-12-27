# Playing and settings

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

Classic runs your SWG installation in the browser. Your server’s launcher supplies the game files and patches. The local gateway reads them from the folder you choose.

[Game files](#game-files) · [Server and sign-in](#server-and-sign-in) · [Controls and settings](#controls-and-settings) · [4K](#set-up-4k) · [Saved profiles](#saved-profiles) · [Troubleshooting](#troubleshooting)

## Start Classic

[Build Classic from source](../native/README.md) once. For each play session, run this command from the checkout root.

```sh
npm run classic
```

Use Chrome or Edge to open the address the terminal prints. It’s usually `http://127.0.0.1:8787/`. Keep the terminal open while you play.

**Returning player?** Check the folder and server, then [sign in](#server-and-sign-in). To stop, log out in the game, wait for logout to finish and press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal.

## Game files

![First launch in the browser. Choose client folder sits under Locate your game files, below the address and port.](assets/launcher.webp)

*Classic start page before you choose an installation. The server fields can stay empty if your folder supplies the settings.*

1. Select **Choose client folder**. Choose the installation folder containing `client.cfg` and the game archives.
2. On Windows, browse from **This PC** or paste the full path into **Folder path**. On Linux or macOS, paste an absolute path such as `/Games/SWG`.
3. Select **Use folder**. Wait for **Game files ready** and check the path shown underneath.

The gateway remembers your choice in `game-folders.json`. Use **Change folder** to switch without rebuilding. If the new folder fails the check, verify which path is still selected.

Keep separate folders for servers with different patches. Classic follows `client.cfg`, its local `.cfg` and `.inc` includes, and the `.tre` and `.toc` archives they name. Keep the filenames your server supplied. Changing the server address won’t install its patches.

## Server and sign-in

If the installation already supplies the login settings, start a fresh gateway and leave **Server address** and **Login port** empty. Clear any prefilled values. Classic reads the settings included by `client.cfg`, usually `login.cfg`.

To choose a server yourself, enter its hostname or IPv4 address in **Server address** and its UDP login port in **Login port**. The port in the browser address bar belongs to the local gateway. Select **Use server for play** to confirm the address now, or let **Sign in** do it for you.

1. Enter **Account name** and **Password**. Leave the password blank if your server doesn’t use one. To sign in inside the game, leave both account fields empty.
2. Select **Sign in**. Classic opens at `/native/`.
3. Choose your character on the game’s character selection screen.

### Switch servers

Log out and return to the start page. Check the game folder, enter the new address and port, then sign in again.

> [!IMPORTANT]
> **Clearing the fields keeps an earlier selection active.** To return to the installation’s login settings, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal, run `npm run classic` again, reopen the start page and clear both server fields before signing in. Your `login.cfg` stays unchanged.

## Controls and settings

Click inside the game to give it keyboard focus. If the browser captures the pointer, press <kbd>Esc</kbd> to release it. Click the game again to resume.

Classic uses the key bindings from your installation and profile. To find or change a shortcut, open **Options** in the game or enter `/ui action options` in chat.

| To change | Where to look in Options |
| --- | --- |
| Movement, inventory or chat shortcuts | **Keymap** |
| Mouse sensitivity and inverted look | **Controls** |
| View distance, field of view and character detail | **Graphics** |
| Grass and shrub distance | **Terrain** |
| Music and effects volume | **Sound** |

To rebind a key, double-click the action in **Keymap** and press the new key. Choose **OK** to save changes or **Cancel** to undo them. If busy scenes feel slow, try lowering view distance first.

### Set up 4K

Resizing the browser scales the picture. To render at **3840 × 2160**, close the game and back up your installation’s display settings. In an existing file that `client.cfg` includes, such as `user.cfg`, set the following values under their matching sections.

```ini
[ClientGraphics]
screenWidth=3840
screenHeight=2160

[ClientUserInterface]
uiScalingFactor=2.0
```

Launch Classic again. A scale of `2.0` gives menus roughly the same relative size as `1.0` at 1920 × 1080. If the picture is unchanged, check whether a later settings file overrides those values.

## Saved profiles

Classic saves options and character layouts in your browser, separately for each installation. If settings seem to have disappeared, check the browser profile, gateway address and port, and game folder before changing anything.

### Back up or import settings

1. Log out. On the same gateway, open `/native/#files` in a fresh tab, for example `http://127.0.0.1:8787/native/#files`.
2. In **Profile & user files**, select a saved file and choose **Download**. Do this before clearing browser site data.
3. To bring in an existing profile, use **Import profile folder**, select the `profiles` folder and review the counts. Choose **Import selected folder** and wait for the result.
4. Choose **Continue to game** when you’re finished.

The importer skips newer browser copies. To include machine options, select a folder containing `profiles/` and `local_machine_options.iff` or its `.bak` backup. Startup settings still come from the selected game installation.

## Troubleshooting

### Game files are missing or sign-in is disabled

Check the displayed path. Reconnect the drive or repair the installation with your server’s launcher, then choose **Check again**. See [how Classic finds game files](NATIVE.md) for more detail.

### The server doesn’t respond

Enter the server address and login port. Select **Check server** or **No response** at the top of the page, then **Check connection**. The check sends no account details. **Server online** confirms a reply from the login service. The galaxy may still be starting.

### The gateway blocked a game server address

Open the start page in another tab. Verify the displayed address with your server operator before choosing **Allow game server**, then reconnect.

### Classic asks you to sign in again

The gateway passes your credentials to Classic once. Unused sign-ins expire after five minutes. After a reload or failed sign-in, enter them on the game’s own screen.

### A window is off screen

If you’re willing to reset your character’s window positions and sizes, enter `/ui hudReset` in chat. Disconnect and reconnect to apply the reset.

### The browser reports a Memory64 or isolation error

Open the exact address printed by the gateway in an up-to-date Chrome or Edge window.

### The browser lost the graphics card

Choose **Restart the game** and sign in again. If it happens again, close other graphics-heavy tabs or programs and try a lower rendering resolution.

## Legacy JavaScript client

Running `node server.js` without a configured native app opens the separate JavaScript client. A disabled **Password** field with a blank-password hint is a sign you’re on this path. For Classic, stop the gateway and run `npm run classic`.

### Web client controls

The JavaScript client requires `sku0_client.toc`, its archives and a password-free account. Select a character, choose **Enter world** and use **Leave world** before closing the tab.

Use **WASD** to move, **Alt** to switch between mouse look and the cursor, **I** for inventory, **R** for the target menu and **Enter** for chat. See [JavaScript gameplay support](PARITY.md) for current limits.
