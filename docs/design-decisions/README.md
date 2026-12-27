<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/shuttle.webp" width="100%" alt="A Lambda shuttle banks above Corellia with its wings folded.">
</div>

[Field guide](../README.md)  /  Reference

# Design decisions

Trace a stale texture to the file Classic opened, a failed connection to the address it received, or a missing window to the layout it read.

[Game files and text](#game-files-and-text) · [Server messages](#server-messages) · [Saved settings](#saved-settings)

## Game files and text

### Which copy of a texture wins?

**Check the installation folder first.** A loose `texture/sample.dds` there overrides the same path in every mounted archive. If the file exists only in archives, the [game’s file reader](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile.cpp#L469-L499) takes the first match in priority order.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/texture-priority-compact.svg">
  <img src="../assets/texture-priority.svg" alt="A loose copy of texture/sample.dds in the installation wins. Without it, the priority 8 archive beats priority 4. The gateway skips a priority 5 search folder because it ranks below the top archive.">
</picture>

Priority 8 beats priority 4. A folder at priority 5 belongs between those archives. Mounting it as loose files would let it override the patch, so the [gateway skips that `searchPath`](../../lib/player-archives.js#L194-L214). Check [loose resources](../SECURITY-ISOLATION.md#loose-game-resources) before changing the archive order.

### Where does a command error get its wording?

**Wrong ability name?** Check the [command name in `cmd_n`](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSkillManager.cpp#L171-L175). For a sentence that describes the wrong failure, compare the server’s error code with the [message template in `cmd_err`](../../native/source/engine/shared/library/sharedGame/src/shared/command/Command.cpp#L158-L180).

The [command queue](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L880-L895) also looks up details such as the character’s movement or state. It passes the translated detail and command name to a [formatter](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiStringVariablesManager.cpp#L349-L381) so each language can place them in the right order.

## Server messages

### Why can sign-in work while world entry fails?

The login server supplies a [host and port for each available galaxy](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLoginManager.cpp#L428-L474). Choosing one opens a [separate connection](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLoginManager.cpp#L1042-L1047) to the advertised address. A successful sign-in tells you only that the first connection worked.

**Check the address the galaxy advertises.** For a public login server, the gateway [rejects private and loopback addresses in its replies](../../lib/server-named.js#L38-L49). Confirm the advertised host and port with the operator and review [where game traffic can go](../SECURITY-ISOLATION.md#where-game-traffic-can-go).

### Why does movement include a room ID?

A character at `(2, 1)` in room 41 can be 20 metres from a character at `(2, 1)` in room 42. [Movement messages](../../native/source/engine/client/library/clientGame/src/shared/controller/ClientController.cpp#L362-L395) include the parent ID when the sender uses local coordinates.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/room-position-compact.svg">
  <img src="../assets/room-position.svg" alt="In metres along X and Z, the same local point (2, 1) becomes (12, 21) in room 41 and (32, 21) in room 42. Both rooms face the same way. The receiver skips the update if it cannot find the room.">
</picture>

At a doorway, compare the parent ID and local position on each side. The [receiving controller](../../native/source/engine/client/library/clientGame/src/shared/controller/ClientController.cpp#L501-L529) must resolve the new room before it applies the position. If the room is missing, it skips that update.

### Why can a cooldown disappear?

The client can [start a combat timer](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L1034-L1058) as soon as you act. The timer gives you immediate feedback while the server decides whether the action succeeds.

A [failure reply](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L838-L862) resets the timer in the interface. The queue also checks the sequence ID before clearing the stored cooldown. If actions A and B share a group and the rejection for A arrives after B starts, B keeps its cooldown.

## Saved settings

### Which settings follow a character?

**Check the installation, then the character.** Within one browser profile and gateway address, Classic [groups saved data by installation path](../../lib/native-app.js#L886-L913). Changing only the login address keeps that storage available. Moving the installation selects a different set of files.

The [interface stores each layout](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L197-L215) at `profiles/<login>/<galaxy>/<character ID>.uis`. Look for that ID before [importing a backup](../PLAYING.md#back-up-or-import-settings). Two characters on the same account can have different window arrangements.

### Why do some window settings reset?

For a **missing chat tab**, check the layout version. Classic reads [versions 0003 through 0006](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L643-L675) of the `.uis` file. The [readers for versions 0003 to 0005](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L371-L425) discard old chat tab settings because the channel IDs changed.

For **windows that moved or changed size**, check the game’s render resolution. The [resolution check](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L328-L366) ignores saved sizes and positions when the stored dimensions differ. Set the resolution before rearranging windows.

The [browser adjusts the toolbar and pet bar](../../public/native/boot.mjs#L784-L799) separately. When you return to a known size, it can restore those two positions while keeping the latest toolbar slots and chat settings.

### Why save during play?

**Log out before closing the tab.** A desktop client can write its files while the window closes. A browser can discard a page sooner. If you have just rearranged the interface, [export the layout](../PLAYING.md#back-up-or-import-settings) before clearing site data.

The game [checks for changed settings](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L935-L955) as you play. Its regular save depends on automatic saving being enabled and the configured interval having elapsed.

<details>
<summary><strong>Does the one-minute timer guarantee a save?</strong></summary>

No. The [browser timer](../../native/platform/wasm/win32/js/library_swg_win32.js#L773-L809) requests a checkpoint every minute, when the page becomes hidden and before the leave prompt. The [standard build](../../native/build-classic.sh#L43-L72) clears extra sources. Its [link list](../../native/app/build-app.sh#L36-L42) omits [the checkpoint handler](../../native/app/src/SaveCheckpoint.cpp#L49-L93), so the [request returns zero](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L4746-L4754). Files the game has already written can still reach browser storage.

</details>

---

[← Measurements](../performance/measurements.md)  ·  [Contents](../README.md)  ·  [Architecture →](../ARCHITECTURE-64BIT.md)
