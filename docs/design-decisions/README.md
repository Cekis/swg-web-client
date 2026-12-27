<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/decisions.webp" width="100%" alt="A lamp illuminates a maker’s model of a city with a domed building.">
</div>

[Field guide](../README.md)  /  Reference

# Design decisions

Why does an old texture survive a patch, or a cooldown vanish right after a click? Follow these examples from what you see in Classic to the code that decides what happens.

[Game files and text](#game-files-and-text) · [Server messages](#server-messages) · [Saved settings](#saved-settings)

## Game files and text

### Which copy of a texture wins?

Suppose two mounted archives contain `texture/sample.dds`. The [game’s file reader](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile.cpp#L469-L499) checks the archive with the higher priority first. A loose copy in the installation’s `texture/` folder takes precedence over both.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/texture-priority-compact.svg">
  <img src="../assets/texture-priority.svg" alt="A loose copy of texture/sample.dds in the installation wins. Without it, the priority 8 archive beats priority 4. The gateway skips a priority 5 search folder because it ranks below the top archive.">
</picture>

If the top archive has priority 8, the [gateway skips a `searchPath` at priority 5](../../lib/player-archives.js#L194-L214). Mounting that folder as loose files would let it override the patch. Check [loose resources](../SECURITY-ISOLATION.md#loose-game-resources) before changing the archive order.

### Where does a command error get its wording?

The server can return an error code and a detail such as a character state. The client looks up the [message template in `cmd_err`](../../native/source/engine/shared/library/sharedGame/src/shared/command/Command.cpp#L158-L180) and the [command name in `cmd_n`](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSkillManager.cpp#L171-L175).

The [command queue](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L880-L895) passes those pieces to a [formatter](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiStringVariablesManager.cpp#L349-L381) so each language can put the names in its own order. If only the ability name is wrong, check its entry in `cmd_n` first.

## Server messages

### Why can sign-in work while world entry fails?

The login server supplies a [host and port for each available galaxy](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLoginManager.cpp#L428-L474). Joining the galaxy opens a [separate connection](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLoginManager.cpp#L1042-L1047) that can use another address.

If you select a public login server, the gateway [rejects private addresses in its replies](../../lib/server-named.js#L38-L49). If the start page reports a blocked address, verify it with the server operator and review [where game traffic can go](../SECURITY-ISOLATION.md#where-game-traffic-can-go).

### Why does movement include a room ID?

Two characters can occupy the same local coordinates in different rooms. [Movement messages](../../native/source/engine/client/library/clientGame/src/shared/controller/ClientController.cpp#L362-L395) carry a parent ID when the position is relative to another object.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/room-position-compact.svg">
  <img src="../assets/room-position.svg" alt="In metres along X and Z, the same local point (2, 1) becomes (12, 21) in room 41 and (32, 21) in room 42. Both rooms face the same way. The receiver skips the update if it cannot find the room.">
</picture>

The [receiving controller](../../native/source/engine/client/library/clientGame/src/shared/controller/ClientController.cpp#L501-L529) skips a position update if it cannot find the destination room. If a character jumps at a doorway, compare the parent ID and position before and after the crossing.

### Why can a cooldown disappear?

The client can [start a combat timer](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L1034-L1058) while it waits for the server. This gives immediate feedback, even for an action the server later rejects.

A [failure reply](../../native/source/engine/client/library/clientGame/src/shared/command/ClientCommandQueue.cpp#L838-L862) tells the interface to reset the timer. The queue clears the group’s stored cooldown only if the failed command still has the latest sequence ID. That protects a newer action in the same group from a late rejection.

## Saved settings

### Which settings follow a character?

Within one browser profile and gateway address, Classic [groups saved data by installation path](../../lib/native-app.js#L886-L913). Changing only the login address keeps those files available. Moving the installation can make them appear missing.

The [interface stores each layout](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L197-L215) by login, galaxy and character ID. Check the folder and character before [importing a backup](../PLAYING.md#back-up-or-import-settings).

### Why do some window settings reset?

Classic reads [versions 0003 through 0006](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L643-L675) of the `.uis` layout file. The [readers for versions 0003 to 0005](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L371-L425) discard chat tab settings because the channel IDs changed.

Even with a current file, the [resolution check](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L328-L366) ignores saved window sizes and positions if the stored dimensions differ from the game’s render resolution. Set the in-game resolution before arranging windows.

### Why save during play?

A tab can disappear before the usual shutdown code runs. The browser [requests a save](../../native/platform/wasm/win32/js/library_swg_win32.js#L773-L809) once a minute, when the page becomes hidden and before the leave prompt.

The game [checks that the character and interface are ready](../../native/app/src/SaveCheckpoint.cpp#L49-L93) before collecting settings. During loading, the interface can be empty or still hold another character’s windows. Skipping that save protects the current character’s layout.

---

[← Measurements](../performance/measurements.md)  ·  [Contents](../README.md)  ·  [Architecture →](../ARCHITECTURE-64BIT.md)
