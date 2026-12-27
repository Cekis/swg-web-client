<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/cantina.webp" width="100%" alt="The curved bar in a Tatooine cantina, with a ring of tables in the shadows.">
</div>

[Inside the port](README.md)  /  **07** of 08

# Network and audio performance

A player runs past you outside a cantina. The picture pauses as a model loads, but the music can keep playing. Even the next movement update may already be in the browser.

[Trace a packet](#trace-a-packet) · [Check loading delays](#check-loading-delays) · [Trace a sound](#trace-a-sound) · [Check silent playback](#check-silent-playback) · [Run the checks](#run-the-checks)

The game, the network and the audio mixer each run on a different schedule. A pause in one can leave the others working.

## Trace a packet

On Windows the C++ client sends a datagram straight to a UDP socket. In the browser the same call puts the datagram in shared memory and wakes a network worker. The worker sends it over a WebSocket to the local gateway, which owns the UDP socket.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/packet-route-compact.svg">
  <img src="../assets/packet-route.svg" alt="The C++ UDP manager and a network worker exchange packets through one shared send ring and a receive ring per socket. WebSockets run over loopback to the local gateway. UDP connects the gateway to the game server. Replies follow the reverse route.">
</picture>

A reply travels back to a queue for that socket. **The game decides when to act on it.** A packet can be waiting there even if the server answered promptly.

<details>
<summary><strong>How Classic keeps the Windows socket calls</strong></summary>

The [UDP library](../../native/source/external/3rd/library/udplibrary/UdpLibrary.cpp) calls `sendto` and `recvfrom` on nonblocking sockets. [WasmWinsock](../../native/platform/wasm/winsock/WasmWinsock.cpp) implements those calls with circular queues, also called rings, in shared memory.

By default, the [network worker](../../native/platform/wasm/winsock/library_swg_winsock.js) manages one WebSocket per game socket. It handles socket opens and closes in order. Sends share one ring. The worker writes incoming datagrams directly into the receiving socket’s own ring.

</details>

### Count the bytes

Start with **496 bytes** of game data. The gateway needs a destination, so the worker sends an address and port along with the payload. In a single WebSocket frame, the browser sends **510 bytes** to the gateway. The gateway forwards the original **496 bytes** to the server as UDP payload.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/relay-compact.svg">
  <img src="../assets/relay.svg" alt="A 496-byte UDP payload becomes a 502-byte message. One WebSocket frame takes 510 bytes outbound or 506 inbound. The send ring uses 528 bytes in memory.">
</picture>

<details>
<summary><strong>Check the packet arithmetic</strong></summary>

The [client defaults](../../native/source/engine/shared/library/sharedNetwork/src/shared/ConfigSharedNetwork.cpp) set `maxRawPacketSize` and `fragmentSize` to 496 bytes. A connection can negotiate a smaller size. These counts assume one unfragmented [WebSocket frame](../../lib/udp-relay.js) in each direction with the same payload size.

| Location | Calculation | Bytes |
| --- | --- | ---: |
| WebSocket message | 496 + 4 for IPv4 + 2 for port | 502 |
| Browser to gateway | 502 + 4 for header + 4 for mask | 510 |
| Gateway to browser | 502 + 4 for header | 506 |
| UDP payload beyond the gateway | Original game data | 496 |

The [browser frame](../../test/native-udp-relay-bounds.test.js) carries a four-byte masking key. The gateway sends replies without a mask. These totals exclude TCP, IP and UDP headers.

In memory, the shared send ring adds 16 bytes of bookkeeping to the 502-byte message. The resulting 518 bytes need 10 bytes of padding to reach a 16-byte boundary. The **528-byte record** stays in memory. Only the message goes into the WebSocket frame.

</details>

### Find the source of a delay

One busy socket can slow another. If the oldest message in the shared send ring won’t fit in its WebSocket buffer, the worker leaves it in place. Everything behind it waits.

By default the worker requests another try after **5 ms**. Browser scheduling can stretch that interval. If the ring fills in the meantime, a nonblocking send can fail.

<details>
<summary><strong>Queue limits, retries and dropped packets</strong></summary>

The worker normally sleeps on `Atomics.waitAsync` until a send wakes it. When the oldest message stalls, it asks for the 5 ms retry. Without `waitAsync` the worker polls every 4 ms.

| Queue | Default limit | At capacity |
| --- | --- | --- |
| Shared send ring | 4 MiB across sockets | Nonblocking send returns `WSAEWOULDBLOCK` |
| Receive queue | 4 MiB requested per socket | The worker can drop incoming packets |
| WebSocket send or pre-open buffer | 4 MiB per socket | Message stays in the ring |
| Gateway to UDP | 4,096 pending datagrams or 4 MiB | The gateway drops further packets |
| Gateway to browser | 4 MiB write buffer | The gateway drops further replies |

The gateway pauses WebSocket reads when pending and in-flight sends total 64. It can resume at 32 or fewer. It also asks the operating system for a 4 MiB UDP receive buffer. The granted size can differ. None of these queue limits predicts round-trip time.

</details>

## Check loading delays

The browser worker can receive packets during a long file read. The C++ game still has to acknowledge them so the server can keep sending.

After **250 ms** without a regular network update, the file reader can give the UDP manager a turn. During a long wait it checks again at **50 ms** intervals. That lets the server hear back even while the player on screen stands still.

<details>
<summary><strong>When the file reader helps the network</strong></summary>

[Game startup](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp) enables `pumpTransportWhileLoading` by default. [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) schedules the extra calls. [NetworkHandler](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp) services the UDP managers and defers callbacks until normal game dispatch.

It skips this extra work when queued input exceeds 64 MiB or when the engine’s own network thread is enabled. That thread defaults to off and runs separately from the browser’s network worker.

If the WebSocket closes unexpectedly, retries start at 100 ms and double up to 8 seconds. [Classic boot](../../public/native/boot.mjs) enables socket resumption. The relay can hold the UDP port for two seconds after an abnormal disconnect. A later attempt may need a new connection.

</details>

Compare `GET /native/udp-stats.json` before and after the same action.

- A rise in `packetsOut` means the gateway forwarded replies toward the browser. The counter can’t tell you when a player moved on screen.
- A rise in `droppedPackets` can mean a full queue, a policy rejection or an unknown peer. Check [server selection](../SECURITY-ISOLATION.md#where-game-traffic-can-go) before attributing drops to load.

## Trace a sound

The game thread chooses which sounds get to play. The browser’s audio thread can mix the next slice of music without waiting for another picture.

Classic keeps the original **22,050 Hz** mix rate for voices and reverb. Once it combines those sounds, it converts the mixed channels to **48,000 Hz** for Web Audio.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/audio-mix-compact.svg">
  <img src="../assets/audio-mix.svg" alt="The game thread reads files and picks voices. An AudioWorklet mixes voices, reverb and queued movie audio at 22,050 Hz. The mixer resamples the combined channels to 48,000 Hz for Web Audio. The same millisecond contains more output samples.">
</picture>

<details>
<summary><strong>From the original sound driver to the browser’s audio thread</strong></summary>

The [original client](../../native/source/engine/client/library/clientAudio/src/win32/Audio.cpp) opens a 16-bit Miles driver at 22,050 Hz. Classic preserves the game’s sample selection and priorities and uses miniaudio to decode samples.

The [browser build](../../native/app/build-app.sh) runs the game on a pthread. The browser’s main thread creates the audio context and an AudioWorklet. The game thread handles file access and game callbacks during playback.

On the audio rendering thread, the worklet runs the [GameAudio mixer](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp) in WebAssembly. It copies the interleaved output into separate channel buffers for Web Audio. Waiting for the mixer lock can still delay a callback.

</details>

### Separate block size from playback time

At 48,000 Hz, a request for 128 audio frames covers **2.67 ms** of sound. That tells you how much audio the browser needs this time. The decoder can read 512 source frames at once without setting the pace of playback.

<details>
<summary><strong>Decoder blocks, filter lookahead and latency estimates</strong></summary>

An audio frame contains one sample for each channel. The mixer generates enough frames at 22,050 Hz for the output filter, then resamples the mix.

| Stage | Default or limit |
| --- | --- |
| Playing sounds | `maxSampleCount` starts at 32 and accepts 16–64 |
| Voice decoder | 512 source frames plus one for interpolation across blocks |
| Movie audio | Up to 128 × 4,096 interleaved 16-bit samples per stream |
| Output filter | 48 taps with 24 input frames of lookahead |
| Worklet | Requested frame count, scratch space for up to 4,096 frames per channel |

The output request spans `128 / 48000 × 1000 ≈ 2.67 ms`. The filter looks ahead `24 / 22050 × 1000 ≈ 1.09 ms` at the mix rate.

The device estimate adds one 128-frame interval to the audio context’s `baseLatency` and rounds to milliseconds. Measuring the delay from a click to an audible sound also requires the time to the next mix and the hardware output delay.

</details>

## Check silent playback

1. **Click the game or press a key.** The browser can suspend playback until a user gesture. Classic also listens for gestures if playback stops again.
2. **Check the selected audio device** and the [page isolation headers](../SECURITY-ISOLATION.md#verify-isolation-headers). The worklet needs a 48 kHz context. If the selected speaker layout fails, Classic tries stereo before disabling sound.
3. **Trigger the sound again.** A short effect can finish while the speakers are silent.

<details>
<summary><strong>How the game keeps time during silence</strong></summary>

After 200 ms without rendering progress on an open device, the game thread can advance the mixer silently. It discards the output and advances up to one second per service call. Playback positions and completion events keep moving, so old effects don’t pile up for the moment sound returns.

</details>

## Run the checks

The offline checks cover packet handling and the sound clock. Live server latency and the time it takes sound to reach your speakers require separate measurements.

<details>
<summary><strong>Check the relay, counters and audio response headers</strong></summary>

From the repository root, use Node.js to check queue handling, counter direction and worklet response headers with synthetic inputs.

```sh
node --test test/udp-relay-hotpath-fixes.test.js \
  test/native-udp-stats.test.js test/native-audioworklet-headers.test.js
```

</details>

<details>
<summary><strong>Check the sound clock without a sound device</strong></summary>

After [building Classic](../../native/README.md) on Linux, activate the Emscripten environment. Run the [offline clock test](../../native/app/tests/audio_suspended_clock_test.sh) from the repository root. It checks suspended playback in a host build and in Memory64 under Node.js.

```sh
export SWG_PORT_ROOT="$PWD/native"
export SWG_SRC_TREE="$SWG_PORT_ROOT/source"
bash native/app/tests/audio_suspended_clock_test.sh
```

</details>

---

[← Frame pacing](frame-pacing.md)  ·  [The tour](README.md)  ·  [Measurements →](measurements.md)
