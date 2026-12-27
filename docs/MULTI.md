# Run multiple SWG Web Client sessions

Use **New client** inside a single MULTI page for each alt. That page owns one WebGL 2 context. Separate MULTI pages create separate contexts. Each client connects independently to the same selected server and uses the same installed game folder.

## Build and launch

Start with the [Web Client build prerequisites](../native/README.md). From the project root, build the dedicated client and start its local gateway.

```sh
npm run build:web -- --shared-gpu
npm run web:multi
```

1. Open the **SWG Web Client** link printed by the gateway. Select the game folder and server before starting the first client.
2. Choose **Open multiple clients**, then **Open first client**. Sign in inside that game.
3. Select **New client** to start another login in the same page. Add clients one at a time so you can see how the machine handles them.
4. Switch using the client tabs or **Alt + Shift + Left / Right**. **Alt + Shift + S** opens the list, **Alt + Shift + F** returns focus to the game and **Alt + Shift + Q** asks to close the selected client.

Each login has its own temporary local profile. Restarting or closing a client discards its local settings and layouts. Reloading the host closes every client in it. The single-client profile stays separate. Use the normal game logout before closing a client.

Check prerequisites with `npm run build:web -- --check --shared-gpu`. Use the commands above for MULTI. The Windows packager currently bundles only the regular client.

The build produces `native-app-multi/SwgClient.mjs` and `native-app-multi/SwgClient.wasm`. Keep that pair together and use the matching gateway and browser files. To return to single-client play, stop the dedicated gateway, clear `SWG_NATIVE_SHARED_GPU` if you exported it, and run `npm run web` with the [single-client build](../native/README.md).

## Read the meter

| Reading | What it tells you |
| --- | --- |
| Foreground and FPS | The host’s selected client and its presented frames per second. A selected client can stop drawing when the window loses focus. |
| Drawing | How many clients issued draw calls in the last sample. After startup and loading, switching to another client normally leaves one drawing. Moving focus away normally leaves zero. Open **Switch clients** for individual counts. |
| Shared | Estimated duplicate static texture and mesh bytes avoided across the clients on this page. The counter can grow even when the characters visit different planets. |

The meter samples once a second. A sample spanning a switch can include both clients. A loading client can also draw. Background clients continue processing the game, network and pending uploads while the browser permits it. Keep the default `hiddenPause=1` for [background draw suspension](performance/frame-pacing.md#hidden-tabs).

## What shares memory

The renderer compares the exact upload bytes and the GPU layout of eligible static textures and mesh buffers. Compressed textures uploaded in rows become eligible after all the rows in each mip level arrive. The first physical object stays alive until the last client using it lets go. Writing to a shared object first gives that client a private copy. Changing planets preserves matching static objects in use by other clients.

Each game still owns a WebAssembly heap, worker threads, camera, scene simulation, render surfaces, dynamic geometry and mutable textures. Comparing uploads uses a bounded CPU-side cache. Incomplete or unsupported uploads stay private. The shared figure estimates duplicate payload, excluding driver overhead, transient allocations and that CPU cache. It cannot predict the number of logins that will fit on a machine.

A graphics context reset affects every client in that page. Restart affected clients individually after the device recovers. If startup reports a mismatched build, recompile the dedicated client and restart its gateway.

## Validation

The [asset-free browser fixture](../test/shared-pthread/README.md) runs the native command queue, multiple WebAssembly workers and the host controls with synthetic scenes. It checks exact rendered pixels, reuse across planets, independent edits, focus changes and teardown. Live gameplay capacity and GPU memory usage depend on the installed assets, browser and hardware.
