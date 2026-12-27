<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/landspeeder.webp" width="100%" alt="A landspeeder in profile, with mesh lines on the left engine fading toward the cockpit.">
</div>

[Inside the port](README.md)  /  **02** of 08

# Input and camera movement

Click a chat field and type a letter in the same frame. The game can read the letter before the click. **Classic puts the click back in front** so the letter reaches the right field.

## Follow one frame

The desktop client reads physical controls through DirectInput and text through Win32 window messages. In Classic at `/native/`, the browser supplies both interfaces to the C++ client.

The game processes window messages before it polls devices. A queue holds the letters until DirectInput can merge them with clicks and keystrokes in their original order.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/input-order-compact.svg">
  <img src="../assets/input-order.svg" alt="The game thread merges DirectInput clicks and Win32 text in sequence. Chat gains focus before the letter e arrives. Unhandled input continues to the ground scene and chase camera.">
</picture>

- **Key position.** The browser reports `KeyW`. DirectInput sees scan code `0x11`. Your keymap decides what that position does.
- **Typed text.** Win32 follows the keyboard layout. On a French keyboard, the circumflex dead key followed by `e` produces `ê`.
- **Mouse buttons.** Browser buttons 0, 1 and 2 become DirectInput buttons 0, 2 and 1 to preserve right-click and middle-click.

<details>
<summary><strong>Trace a click and a letter through the two queues</strong></summary>

The [DirectInput wrapper](../../native/platform/engine/client/library/clientDirectInput/src/linux/DirectInput.cpp#L1-L3) and [window wrapper](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp#L1-L5) compile the Windows implementations into WebAssembly. The [keyboard listener](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L448-L467) translates `KeyboardEvent.code` using the [key and button map](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L49-L97). The [Win32 listener](../../native/platform/wasm/win32/js/library_swg_win32.js#L619-L641) handles text separately. The [French keyboard test](../../native/app/tests/input_lane_test.cpp#L419-L428) checks the combined character.

Follow the [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1125-L1267) to the [character queue](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L317-L348) and the [merge in DirectInput](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L2068-L2104).

Browser events enter [per-device buffers in shared memory](../../native/platform/engine/client/library/clientDirectInput/src/linux/dinput_web.cpp#L5-L20) directly. If a long frame fills a buffer, it drops incoming reports and signals `DI_BUFFEROVERFLOW` on the next read. The reports that fit stay in order.

</details>

## Match the pointer to the display

A 3,840-pixel game view spans 1,920 CSS pixels. At 100% page zoom, **12 units of horizontal motion become 24 counts**. At sensitivity 1, that gives `180° × 24 / 3840 = 1.125°` of yaw before inertia or UI capture.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/pointer-scale-compact.svg">
  <img src="../assets/pointer-scale.svg" alt="At 100% page zoom, 12 movement units become 24 game counts across a 3840-pixel view shown at 1920 CSS pixels. At sensitivity 1 that gives 1.125° of yaw before inertia or UI capture.">
</picture>

```text
counts per movement unit = client width / canvas CSS width / page zoom
```

With a free pointer, Win32 maps the canvas to game coordinates. Under pointer lock, Win32 and DirectInput use the same scale for relative motion. The UI reads the system cursor position, so it counts the movement only once.

Display scaling and page zoom can both affect device pixel ratio. Classic estimates page zoom separately. Fractional motion carries between reports, so two half-counts make one count.

A frame can fall between mouse reports. Classic remembers the previous turn for up to 50 ms of short frames without repeating it. If a widget captures one axis, Classic clears that axis’s smoothing history.

<details>
<summary><strong>Check the pointer scale and the 50 ms limit</strong></summary>

- Compare the [free cursor](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L3976-L3996) with [locked motion](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L4011-L4047), [DirectInput counts](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L470-L492) and the [UI cursor](../../native/source/engine/client/library/clientObject/src/shared/graphics/MouseCursor.cpp#L112-L152).
- Inspect the [DPI and page zoom estimate](../../native/platform/wasm/win32/js/library_swg_win32.js#L527-L586) and the [half-count test](../../native/app/tests/input_lane_test.cpp#L350-L355).
- [GroundScene converts motion to angles](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1842-L1866). Pitch uses viewport height and a factor of 0.4. The [smoothing code](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1857-L1889) uses the [short-frame limit](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L72-L82).

</details>

## Release and regain focus

**At the screen edge**, the virtual cursor stops at the clip boundary. Pointer lock still reports motion, so you can keep turning. Only the operating system applies pointer acceleration.

**Press <kbd>Esc</kbd>.** The browser may release the pointer without passing the key to the game. Classic restores the missing press once. If the game still requests pointer lock, a click or an eligible key can restore it.

**Switch tabs mid-drag.** The game loses access to foreground devices. When it regains access, it resets input before the next batch. Mouse look and UI capture end. Classic cancels drags and pending menus without a click.

<details>
<summary><strong>Distinguish Escape from a focus change</strong></summary>

The [pointer lock test](../../native/app/tests/input_lane_test.cpp#L162-L191) checks the acceleration settings. The [Escape handler](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L335-L368) skips the replacement press when focus changes or the game releases the pointer itself.

After [foreground devices lose acquisition](../../native/platform/engine/client/library/clientDirectInput/src/linux/dinput_web.cpp#L1544-L1559), [DirectInput queues a reset](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L2056-L2066) on reacquisition. [CuiIoWin](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L985-L998) releases mouse look and capture. [UIManager](../../native/source/external/3rd/library/ui/src/win32/UIManager.cpp#L2186-L2199) clears the drag and pending menus.

</details>

## Keep repeated input distinct

Hold <kbd>Left</kbd> and <kbd>Up</kbd> together. When the two commands repeat in one frame, **both must arrive in order**.

DirectInput ignores browser repeats. The game generates its own from held bindings. The UI processes the full batch, restoring the original event state before each command. A double-click flag can’t carry into the next press.

<details>
<summary><strong>Check simultaneous repeats and context menus</strong></summary>

[InputMap](../../native/source/engine/shared/library/sharedInputMap/src/shared/InputMap.cpp#L1018-L1044) generates the repeats. [CuiIoWin](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L1086-L1111) processes each command. The [UI regression test](../../native/app/tests/cui_input_test.cpp#L130-L180) checks both keys, isolates double-clicks and verifies that a held alternate menu releases at its own coordinates.

</details>

## Route wheel travel

One wheel notch equals **120 units**. The browser can report a fraction of a notch or several at once. Classic saves the remainder and sends all complete notches in one report.

| Incoming units | DirectInput receives | Left over |
| --- | --- | --- |
| +30 three times | Nothing | +90 |
| Another +30 | +120 | 0 |
| −300 | −240 | −60 |
| +60 | Nothing | 0 |

Small movements add up, but the first scroll waits for a full notch. Changing focus or pointer lock clears the remainder.

A scrolling widget gets the first chance to use the report. In the ground scene, any wheel input it passes on zooms the camera. Hold <kbd>Ctrl</kbd> to zoom the radar instead.

From stop 4, a **+240 wheel report** moves the camera to stop 2. A **zoom command** with the same value moves just one stop, to 3.

<details>
<summary><strong>Follow one wheel report from browser to camera</strong></summary>

The [wheel converter](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L285-L296) prefers a nonzero `wheelDeltaY`. Otherwise it reverses the sign of `deltaY`. One line contributes 40 units. One page or 100 pixels contributes 120.

Trace the [signed remainder](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L508-L536) through [widget scrolling](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L754-L768) and [ground controls](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1758-L1795). Compare the [wheel tests](../../native/app/tests/input_lane_test.cpp#L465-L509) with the [zoom command rule](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraZoom.h#L6-L18).

</details>

## Ease the chase camera

The **Zoom speed** slider in **Options → Controls** sets how much of the remaining distance the camera covers in one normal step.

At 20%, a 60 Hz frame leaves 80% of the gap. Each 120 Hz frame lasts half as long and leaves `√0.8` of the remaining gap. **Two short frames leave the same 80%.**

<picture>
  <source media="(max-width: 650px)" srcset="../assets/zoom-compact.svg">
  <img src="../assets/zoom.svg" alt="At 16.67 ms the camera has 80% of the zoom gap left at both 60 and 120 Hz. Two unadjusted steps would leave only 64%.">
</picture>

With frame rules enabled, only frames shorter than 1/66 second split the step. Longer frames take one ordinary step. Collision can still limit the final distance. [Compare 100 ms of zoom at four update rates](desktop-and-web.md#keep-the-same-zoom-at-240-hz).

<details>
<summary><strong>Check the zoom formula and optional turn and glide settings</strong></summary>

The [zoom slider](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptControls.cpp#L103-L107) supplies the fraction. [FrameRule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L39-L62) calculates the step used for [chase camera interpolation](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L606-L627).

In `[ClientGame/FreeChaseCamera]`, [both optional settings default to off](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L142-L154). `quickTurn` smooths increases in turn speed while you keep turning in the same direction. `quickGlide` smooths changes in camera offset.

[CameraEase](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraEase.h#L17-L26) uses `1 − exp(−rate × seconds)`. The rate is 12 for turning and 8 for gliding. A 0.1-second cap limits the jump after a stall.

</details>

## Keep walls out of view

Zoom out from 2 units toward 10, with a wall at 7. The camera should stop short of the wall without jumping straight to it.

Classic checks the distance **this frame will draw**. The default check casts four rays in a diamond to catch obstacles off center. **Simple camera collision** casts one center ray. Either mode can also check the space beside your shoulder.

| Camera at distance 8 | Hits | Distance after collision |
| --- | --- | --- |
| Simple | 7 | 6.75 after clearance |
| Four rays on foot | 6, 2, 3, 4 | 2 |
| Four rays with a ship target | 6, 2, 3, 4 | 8 despite the hit |

<details>
<summary><strong>Inspect collision and the switch out of chase mode</strong></summary>

The [Graphics option](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.cpp#L268-L269) selects the [collision check](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L679-L739). When you leave chase mode, the [transition code](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraTransition.h#L6-L35) adds the orbit offset to the base angle once. With 1 radian of base yaw and 0.75 radians of offset, the first two free views both show 1.75 radians.

</details>

## Reproduce the checks

Run these commands from the checkout root with Python 3 and a C++ compiler. No game files or server are needed.

```sh
out=$(mktemp -d)
c++ -std=c++14 native/app/tests/camera_transition_test.cpp -o "$out/camera"
"$out/camera"
bash native/app/tests/cui_input_test.sh
```

Expect `Camera transition checks passed 25` and three `PASS` lines. The test sets a fixed target, 20% zoom speed and no collision. At 60, 90, 120 and 240 Hz, the camera covers **73.79%** of the gap in 100 ms. These rates are test inputs.

After a [Classic source build](../../native/README.md), set `EMSDK` to the activated SDK directory and run the Memory64 input suite.

```sh
export SWG_PORT_ROOT="$PWD/native"
export SWG_SRC_TREE=$(awk '/ frozen: / {print $1}' native/build64/classic-freeze.log)
bash native/app/tests/input_lane_test.sh
```

Look for `0 failures` in the final line.

<details>
<summary><strong>See what the three tests simulate</strong></summary>

The [zoom, yaw and collision test](../../native/app/tests/camera_transition_test.cpp) compares frame rates and checks slow frames and disabled adjustment. The [UI fixture](../../native/app/tests/cui_input_test.sh) compiles the input handlers with a simulated page and command queue. The [Memory64 input suite](../../native/app/tests/input_lane_test.sh) runs under Node with a simulated browser event source.

</details>

**Try it in the ground scene**

1. Scroll a list with room to move. The list should scroll while the camera stays put. Move over the world and scroll again to zoom.
2. Press <kbd>Esc</kbd> with the pointer locked. Check that it releases and the game responds once.
3. Switch tabs during a drag. On return, check that the drag ended and no menu opened from the old press.

---

[← Runtime](runtime.md)  ·  [The tour](README.md)  ·  [World →](world-streaming.md)
