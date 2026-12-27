# Input and camera movement

[Performance guide](README.md) · [Documentation](../README.md)

Click a chat field and type before the next frame. The click must move focus before the character arrives. In Classic at `/native/`, the two events take different routes through the C++ client.

## Follow one frame

The desktop client reads physical controls through DirectInput and text through Win32 window messages. The browser supplies both interfaces. The [DirectInput wrapper](../../native/platform/engine/client/library/clientDirectInput/src/linux/DirectInput.cpp#L1-L3) and [window wrapper](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp#L1-L5) compile the Windows implementations into the WebAssembly client.

```mermaid
flowchart TD
    E["Browser events on the main thread"] --> D["DirectInput bridge"]
    E --> W["Win32 bridge"]
    D --> R["Per-device buffers"]
    W --> T["Typed characters"]
    W --> P["Virtual cursor"]
    R --> M["Game thread merges events by sequence"]
    T --> M
    M --> U["UI input"]
    P --> U
    U -->|Handled| C["Widget or menu"]
    U -->|Passed on| G["Ground scene"]
    G --> A["Chase camera"]
```

- **Key position.** [The DirectInput listener](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L448-L467) maps `KeyboardEvent.code` to a scan code. [The mapping table](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L49-L97) maps `KeyW` to `0x11`. The active keymap decides what that position does.
- **Mouse buttons.** Browser buttons 0, 1 and 2 become DirectInput buttons 0, 2 and 1. That keeps a right-click distinct from a middle-click.
- **Typed text.** [The Win32 listener](../../native/platform/wasm/win32/js/library_swg_win32.js#L619-L641) carries layout-dependent characters separately. The [dead-key fixture](../../native/app/tests/input_lane_test.cpp#L419-L428) checks that a French circumflex followed by `e` produces `ê`.
- **Order.** [The game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1125-L1267) pumps window messages before polling devices. The [character queue](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L317-L348) holds text until [DirectInput drains events in sequence](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L2068-L2104). A click that happened first can reach the new field before the letter.

The [device buffers](../../native/platform/engine/client/library/clientDirectInput/src/linux/dinput_web.cpp#L5-L20) live in shared memory. Browser events enter them directly. If a buffer fills during a long frame, it drops incoming reports and signals `DI_BUFFEROVERFLOW` on the next read. Ordering preserves the events that fit.

## Match the pointer to the display

With a free pointer, [Win32 maps the cursor](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L3976-L3996) from the canvas rectangle to client coordinates. Under pointer lock it [scales relative motion](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L4011-L4047). [DirectInput uses the same scale](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L470-L492) for relative counts. The [UI cursor](../../native/source/engine/client/library/clientObject/src/shared/graphics/MouseCursor.cpp#L112-L152) uses system coordinates, so it does not add those counts a second time.

```text
counts per movement unit = client width / canvas CSS width / page zoom
```

For a 3,840-pixel client displayed across 1,920 CSS pixels at 100% page zoom, 12 horizontal movement units yield 24 counts. At sensitivity 1, [GroundScene](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1842-L1866) calculates `180° × 24 / 3840 = 1.125°` of yaw before inertia or UI capture. Pitch uses viewport height and a factor of 0.4.

[Display scaling (DPI) and page zoom](../../native/platform/wasm/win32/js/library_swg_win32.js#L527-L586) can both affect device pixel ratio. The bridge estimates page zoom separately. [Fractional motion](../../native/app/tests/input_lane_test.cpp#L350-L355) carries between reports, so two half-counts move one count.

A fast frame can fall between mouse reports. [GroundScene](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1857-L1889) remembers the previous turn for [up to 50 ms of short frames](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L72-L82) without repeating it. If a widget captures one axis, the client clears the smoothing history for that axis.

## Release and regain focus

- **At a screen edge**, pointer lock keeps relative motion arriving while the virtual cursor stays inside the clip rectangle. The [lock fixture](../../native/app/tests/input_lane_test.cpp#L162-L191) checks that the game keeps the operating system’s pointer acceleration and skips a second pass.
- **On Escape**, the browser may release the pointer without delivering a key. [The bridge](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L335-L368) restores the missing press. Losing focus or releasing the pointer from game code does not trigger Escape. A click or an eligible key can request lock again while the game still wants it.
- **On focus loss**, [foreground devices lose acquisition](../../native/platform/engine/client/library/clientDirectInput/src/linux/dinput_web.cpp#L1544-L1559). After reacquisition, [DirectInput queues a reset](../../native/source/engine/client/library/clientDirectInput/src/win32/DirectInput.cpp#L2056-L2066) before the next batch. [CuiIoWin](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L985-L998) releases mouse look and UI capture. [UIManager](../../native/source/external/3rd/library/ui/src/win32/UIManager.cpp#L2186-L2199) cancels drags and pending menus without clicking.

## Keep repeated input distinct

The DirectInput listener skips browser key repeats. [InputMap](../../native/source/engine/shared/library/sharedInputMap/src/shared/InputMap.cpp#L1018-L1044) generates repeats from held bindings. [CuiIoWin](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L1086-L1111) drains the whole batch and restores the original event state for each command.

The [UI regression test](../../native/app/tests/cui_input_test.cpp#L130-L180) sends Left and Up together. Both must arrive in order. It also checks that a double-click flag cannot carry into the next press and that a held alternate menu releases at its own coordinates.

## Route wheel travel

[Wheel conversion](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L285-L296) prefers a nonzero `wheelDeltaY`. Otherwise it negates `deltaY` and converts one line to 40 units, one page to 120 or 100 pixels to 120.

| Incoming units | Report sent to DirectInput | Remainder |
| --- | --- | --- |
| +30 three times | None | +90 |
| Another +30 | +120 | 0 |
| −300 | −240 | −60 |
| +60 | None | 0 |

[The accumulator](../../native/platform/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L508-L536) sends whole notches in one report. A focus or pointer-lock change clears partial travel. This avoids losing small movements, at the cost of waiting for the first full notch.

A [scrolling widget](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L754-L768) can consume the report. Otherwise [normal ground input](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1758-L1795) routes Ctrl-wheel to radar zoom and ordinary wheel to the camera. From stop 4, [a +240 wheel report](../../native/app/tests/input_lane_test.cpp#L465-L509) selects stop 2. A [zoom command](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraZoom.h#L6-L18) with the same value moves just one stop, to 3.

## Ease the chase camera

**Zoom speed** in [Options → Controls](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptControls.cpp#L103-L107) sets the fraction of the remaining distance covered in one normal step. [FrameRule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L39-L62) splits that step for frames shorter than 1/66 second when frame rules are enabled.

At a setting of 0.2, a 60 Hz frame leaves 80% of the gap. Each 120 Hz frame leaves `√0.8`, so two leave the same 80%. Longer frames keep one ordinary step. This calculation describes the [interpolation](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L606-L627) before collision. [Compare 100 ms of zoom at four update rates](desktop-and-web.md#keep-the-same-zoom-at-240-hz).

<picture>
  <source media="(max-width: 650px)" srcset="../assets/zoom-compact.svg">
  <img src="../assets/zoom.svg" alt="At 16.67 ms the camera has 80% of the zoom gap left at both 60 and 120 Hz. Two unadjusted steps would leave only 64%.">
</picture>

[Quick turn and glide](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L142-L154) default off in `[ClientGame/FreeChaseCamera]`. When enabled, `quickTurn` eases increasing turn speed in the same direction and `quickGlide` eases the camera offset. [CameraEase](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraEase.h#L17-L26) uses `1 − exp(−rate × seconds)` with rates of 12 and 8 respectively. It caps the interval at 0.1 seconds to limit the jump after a stall.

## Keep walls out of view

[Collision checks](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L679-L739) use the distance this frame will draw. Zooming out from 2 toward 10 should never jump to a wall at 7.

| Camera test | Result at distance 8 |
| --- | --- |
| Simple, one center ray | A hit at 7 leaves 6.75 after clearance. |
| Four rays in a diamond | Hits at 6, 2, 3 and 4 leave 2 on foot. |
| Four rays with a ship target | The hit registers and distance stays 8. |

[Simple camera collision](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.cpp#L268-L269) uses fewer rays. The default four-ray check samples off-center obstacles. A separate shoulder check can still run in either mode.

When leaving chase mode, [the transition code](../../native/source/engine/client/library/clientGame/src/shared/camera/CameraTransition.h#L6-L35) folds the orbit offset into the base angle once. With 1 radian of base yaw and 0.75 radians of offset, the first free view and the next both show 1.75 radians.

## Reproduce the checks

Run these commands from the checkout root with Python 3 and a C++ compiler. They need no game files or server.

```sh
out=$(mktemp -d)
c++ -std=c++14 native/app/tests/camera_transition_test.cpp -o "$out/camera"
"$out/camera"
bash native/app/tests/cui_input_test.sh
```

Expect `Camera transition checks passed 25` from the [zoom, yaw and collision test](../../native/app/tests/camera_transition_test.cpp) and three `PASS` lines from the [UI fixture](../../native/app/tests/cui_input_test.sh). The latter compiles the input handlers with a simulated page and command queue.

After a [Classic source build](../../native/README.md), run the [Memory64 input suite](../../native/app/tests/input_lane_test.sh) with `EMSDK` set to the activated SDK directory. It uses Node and a simulated browser event source.

```sh
export SWG_PORT_ROOT="$PWD/native"
export SWG_SRC_TREE=$(awk '/ frozen: / {print $1}' native/build64/classic-freeze.log)
bash native/app/tests/input_lane_test.sh
```

Look for `0 failures` in the final line. For a live check in the ground scene, try these actions.

1. Scroll a list with room to move. The list should scroll while the camera stays put. Move over the world and scroll again to zoom.
2. Press **Esc** with the pointer locked. Check that it releases and the game responds once.
3. Switch tabs during a drag. On return, check that the drag ended and no menu opened from the old press.
