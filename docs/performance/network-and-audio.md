<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/cantina.webp" width="100%" alt="The curved bar in a Tatooine cantina, with a ring of tables in the shadows.">
</div>

[Inside the port](README.md)  /  **07** of 08

# Network and audio performance

A player runs past the cantina. The picture pauses as a model loads, yet the music carries on. The next movement update may already be in the browser.

[Trace a packet](#trace-a-packet) · [Check loading delays](#check-loading-delays) · [Trace a sound](#trace-a-sound) · [Check silent playback](#check-silent-playback) · [Run the checks](#run-the-checks)

The game, network worker and audio mixer keep different schedules. To trace a pause, follow a packet to the game and a sound to the speakers.

## Trace a packet

On Windows, C++ sends a datagram straight to a UDP socket. In the browser, the same call writes to shared memory and wakes a worker. A WebSocket carries the datagram to the local gateway, which owns the UDP socket.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/packet-route-compact.svg">
  <img src="../assets/packet-route.svg" alt="The C++ UDP manager and a network worker exchange packets through one shared send ring and a receive ring per socket. WebSockets run over loopback to the local gateway. UDP connects the gateway to the game server. Replies follow the reverse route.">
</picture>

A reply lands in that socket’s queue. **The game decides when to act on it.** Even a prompt reply can sit there while the game finishes a frame.

<details>
<summary><strong>How Classic keeps the Windows socket calls</strong></summary>

The [UDP library](../../native/source/external/3rd/library/udplibrary/UdpLibrary.cpp) calls `sendto` and `recvfrom` on nonblocking sockets. [WasmWinsock](../../native/platform/wasm/winsock/WasmWinsock.cpp) implements both through circular queues, or rings, in shared memory.

By default, the [network worker](../../native/platform/wasm/winsock/library_swg_winsock.js) manages one WebSocket per game socket. It opens and closes sockets in order. Sends share one ring. Each receiving socket gets its own ring for incoming datagrams.

</details>

### Count the bytes

Send **496 bytes** of game data. Add a destination address, a port and WebSocket framing, and the browser sends **510 bytes** to the gateway. The gateway forwards the original **496 bytes** as UDP payload to the server.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/relay-compact.svg">
  <img src="../assets/relay.svg" alt="A 496-byte UDP payload becomes a 502-byte message. One WebSocket frame takes 510 bytes outbound or 506 inbound. The send ring uses 528 bytes in memory.">
</picture>

<details>
<summary><strong>Check the packet arithmetic</strong></summary>

The [client defaults](../../native/source/engine/shared/library/sharedNetwork/src/shared/ConfigSharedNetwork.cpp) set `maxRawPacketSize` and `fragmentSize` to 496 bytes. A connection can negotiate a smaller size. These figures assume one unfragmented [WebSocket frame](../../lib/udp-relay.js) each way with equal payloads.

| Location | Calculation | Bytes |
| --- | --- | ---: |
| WebSocket message | 496 + 4 for IPv4 + 2 for port | 502 |
| Browser to gateway | 502 + 4 for header + 4 for mask | 510 |
| Gateway to browser | 502 + 4 for header | 506 |
| UDP payload beyond the gateway | Original game data | 496 |

The [browser frame](../../test/native-udp-relay-bounds.test.js) carries a four-byte masking key. Gateway replies travel without a mask. These totals exclude TCP, IP and UDP headers.

In memory, 16 bytes of bookkeeping bring the 502-byte message to 518 bytes. Another 10 bytes align it to a 16-byte boundary. Only the message inside that **528-byte record** enters the WebSocket frame.

</details>

### Find the source of a delay

One busy socket can delay the others. If the oldest message won’t fit in its WebSocket buffer, it stays at the front of the shared send ring. Everything behind it waits.

The worker normally asks to retry after **5 ms**. Browser scheduling can stretch that interval. If the ring fills first, a nonblocking send can fail.

<details>
<summary><strong>Queue limits, retries and dropped packets</strong></summary>

The worker normally sleeps on `Atomics.waitAsync` until a send wakes it. A stalled message triggers the 5 ms retry. Without `waitAsync`, the worker polls every 4 ms.

| Queue | Default limit | At capacity |
| --- | --- | --- |
| Shared send ring | 4 MiB across sockets | Nonblocking send returns `WSAEWOULDBLOCK` |
| Receive queue | 4 MiB requested per socket | The worker can drop incoming packets |
| WebSocket send or pre-open buffer | 4 MiB per socket | Message stays in the ring |
| Gateway to UDP | 4,096 pending datagrams or 4 MiB | The gateway drops further packets |
| Gateway to browser | 4 MiB write buffer | The gateway drops further replies |

The gateway pauses WebSocket reads at 64 pending and in-flight sends combined. It can resume at 32 or fewer. It also requests a 4 MiB UDP receive buffer from the operating system. The granted size can vary. Queue limits alone cannot predict round-trip time.

</details>

## Check loading delays

The network worker can receive packets while the game reads a file. The server still needs acknowledgements from C++ to keep sending.

After **250 ms** without a regular network update, the file reader can give the UDP manager a turn. During a long wait it checks again at **50 ms** intervals. The server can hear back even while the player stands still on screen.

<details>
<summary><strong>When the file reader helps the network</strong></summary>

[Game startup](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp) enables `pumpTransportWhileLoading` by default. [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) schedules the extra calls. [NetworkHandler](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp) services the UDP managers and defers callbacks until normal game dispatch.

By default, the engine skips this work when queued input exceeds 64 MiB. It also skips it when its own network thread is active. That thread runs separately from the browser worker and defaults to off.

An unexpected WebSocket closure starts retries at 100 ms. The interval doubles up to 8 seconds. [Classic boot](../../public/native/boot.mjs) enables socket resumption. The relay can hold the UDP port for two seconds after an abnormal disconnect. Later attempts may need a new connection.

</details>

To check where the delay begins, compare `GET /native/udp-stats.json` before and after the same action.

- `packetsOut` rises when the gateway forwards replies toward the browser. It can’t tell you when the player moved on screen.
- `droppedPackets` can rise after a full queue, a policy rejection or an unknown peer. Check [server selection](../SECURITY-ISOLATION.md#where-game-traffic-can-go) before attributing drops to load.

## Trace a sound

The game thread chooses which sounds play. The browser’s audio thread can mix the next stretch of music without waiting for a new picture.

Classic mixes voices and reverb at the original **22,050 Hz**. It then converts the combined channels to **48,000 Hz** for Web Audio.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/audio-mix-compact.svg">
  <img src="../assets/audio-mix.svg" alt="The game thread reads files and picks voices. An AudioWorklet mixes voices, reverb and queued movie audio at 22,050 Hz. The mixer resamples the combined channels to 48,000 Hz for Web Audio. The same millisecond contains more output samples.">
</picture>

<details>
<summary><strong>From the original sound driver to the browser’s audio thread</strong></summary>

The [original client](../../native/source/engine/client/library/clientAudio/src/win32/Audio.cpp) opens a 16-bit Miles driver at 22,050 Hz. Classic keeps the game’s sample selection and priorities and uses miniaudio to decode samples.

The [browser build](../../native/app/build-app.sh) runs the game on a pthread. The browser’s main thread creates the audio context and an AudioWorklet. The game thread handles files and game callbacks during playback.

The worklet runs the [GameAudio mixer](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp) in WebAssembly on the audio rendering thread. It copies interleaved samples into separate Web Audio channel buffers. A callback can still wait for the mixer lock.

</details>

### Separate block size from playback time

A request for 128 frames at 48,000 Hz covers **2.67 ms** of sound. The decoder can read 512 source frames at a time, but the browser’s request sets how much audio plays in this interval.

<details>
<summary><strong>Decoder blocks, filter lookahead and latency estimates</strong></summary>

An audio frame holds one sample per channel. The mixer generates enough 22,050 Hz frames for the output filter, then resamples the mix.

| Stage | Default or limit |
| --- | --- |
| Playing sounds | `maxSampleCount` starts at 32 and accepts 16–64 |
| Voice decoder | 512 source frames plus one for interpolation across blocks |
| Movie audio | Up to 128 × 4,096 interleaved 16-bit samples per stream |
| Output filter | 48 taps with 24 input frames of lookahead |
| Worklet | Requested frame count, scratch space for up to 4,096 frames per channel |

The output request spans `128 / 48000 × 1000 ≈ 2.67 ms`. At the mix rate, the filter looks ahead `24 / 22050 × 1000 ≈ 1.09 ms`.

The device estimate adds one 128-frame interval to the audio context’s `baseLatency` and rounds to milliseconds. A click-to-sound measurement must also account for the wait until the next mix and the hardware output delay.

</details>

## Check silent playback

1. **Click the game or press a key.** The browser can suspend playback until you interact. Classic listens for another gesture if playback stops again.
2. **Check the selected audio device** and the [page isolation headers](../SECURITY-ISOLATION.md#verify-isolation-headers). The worklet needs a 48 kHz context. If the requested speaker layout fails, Classic tries stereo before disabling sound.
3. **Trigger the sound again.** A short effect can finish while the speakers are silent.

<details>
<summary><strong>How the game keeps time during silence</strong></summary>

After 200 ms without audio rendering on an open device, the game thread can mix silently. It discards the output and advances up to one second per service call. Playback positions advance and completion events fire, so old effects don’t pile up and play together when sound returns.

</details>

## Run the checks

These offline checks cover packet handling and the sound clock. Measure live server latency and the delay to your speakers separately.

<details>
<summary><strong>Check the relay, counters and audio response headers</strong></summary>

From the repository root, use Node.js 24 or later to check queue handling, counter direction and worklet response headers with synthetic inputs.

```sh
node --test test/udp-relay-hotpath-fixes.test.js \
  test/native-udp-stats.test.js test/native-audioworklet-headers.test.js
```

</details>

<details>
<summary><strong>Check the sound clock without a sound device</strong></summary>

After [building Classic](../../native/README.md) on Linux, activate Emscripten and set `EMSDK` to its SDK directory. Run the [offline clock test](../../native/app/tests/audio_suspended_clock_test.sh) from the repository root. It checks suspended playback on the host and in Memory64 under Node.js.

```sh
export SWG_PORT_ROOT="$PWD/native"
export SWG_SRC_TREE="$SWG_PORT_ROOT/source"
bash native/app/tests/audio_suspended_clock_test.sh
```

</details>

---

[← Frame pacing](frame-pacing.md)  ·  [The tour](README.md)  ·  [Measurements →](measurements.md)
