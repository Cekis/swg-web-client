# Network and audio performance

[Performance guide](README.md) · [Documentation](../README.md)

Classic keeps the game’s UDP protocol and sound priorities in C++. The browser changes how packets reach a socket and how mixed samples reach the speakers. The examples use source defaults to account for bytes and audio frames. Timing depends on load, scheduling and the device.

[Trace a packet](#trace-a-packet) · [Check loading delays](#check-loading-delays) · [Trace a sound](#trace-a-sound) · [Check silent playback](#check-silent-playback) · [Run the checks](#run-the-checks)

![Illustration of an orbital relay dish catching sunrise over a blue planet](../assets/orbital-relay.webp)

*The dish illustrates a relay. In Classic, the relay runs on your computer. The server still receives a game datagram.*

## Trace a packet

On Windows the [UDP library](../../native/source/external/3rd/library/udplibrary/UdpLibrary.cpp) uses nonblocking sockets. It calls `sendto` and `recvfrom` directly. In the browser, [WasmWinsock](../../native/platform/wasm/winsock/WasmWinsock.cpp) implements those calls over shared memory. The local gateway owns the real UDP sockets.

```mermaid
flowchart TD
    Game["C++ game and UDP manager"] <--> Rings["Shared send and receive queues"]
    Rings <--> Worker["Network worker"]
    Worker <-->|"WebSocket over loopback"| Relay["Local gateway"]
    Relay <-->|"UDP"| Server["Game server"]
```

The [network worker](../../native/platform/wasm/winsock/library_swg_winsock.js) owns one WebSocket per game socket by default. The worker processes socket opens and closes in order. Sending a packet appends a record to a shared ring and wakes the worker. Replies go straight into a receive ring for that socket. The game still decides when to process them.

### Count the bytes

The [client defaults](../../native/source/engine/shared/library/sharedNetwork/src/shared/ConfigSharedNetwork.cpp) set `maxRawPacketSize` and `fragmentSize` to 496 bytes. A connection can negotiate a smaller packet. This example counts one 496-byte UDP payload carried in one unfragmented [WebSocket frame](../../lib/udp-relay.js).

<picture>
  <source media="(max-width: 650px)" srcset="../assets/relay-compact.svg">
  <img src="../assets/relay.svg" alt="A 496-byte UDP payload becomes a 502-byte message. One WebSocket frame takes 510 bytes outbound or 506 inbound. The send ring uses 528 bytes in memory.">
</picture>

**Only 496 bytes reach the server as game data.** The extra bytes get the packet to the local gateway.

<details>
<summary><strong>Check the packet arithmetic</strong></summary>

| Location | Calculation | Bytes |
| --- | --- | --- |
| WebSocket message | 496 + 4 for IPv4 + 2 for port | 502 |
| Browser to gateway | 502 + 4 frame header + 4 mask | 510 |
| Gateway to browser | 502 + 4 frame header | 506 |
| UDP payload beyond the gateway | Original datagram | 496 |

The [browser frame](../../test/native-udp-relay-bounds.test.js) has a four-byte masking key. The totals exclude TCP, IP and UDP headers. The shared send ring uses 16 more bytes for bookkeeping and rounds each record up to a 16-byte boundary. The 518-byte record rounds up to 528 bytes. That padding stays in memory.

</details>

### Find the source of a delay

The worker normally sleeps on `Atomics.waitAsync` until a send wakes it. If the oldest message cannot fit in the WebSocket buffer, later messages wait behind it. The worker requests a retry after 5 ms when stalled. Without `waitAsync` it polls every 4 ms. Browser scheduling can extend those intervals.

| Queue | Default limit | At capacity |
| --- | --- | --- |
| Shared send ring | 4 MiB across sockets | Nonblocking send returns `WSAEWOULDBLOCK` |
| Per-socket receive queue | 4 MiB requested by the client | Additional arrivals can be dropped |
| WebSocket send or pre-open buffer | 4 MiB per socket | The worker leaves the record in the ring |
| Gateway to UDP | 4,096 pending datagrams or 4 MiB | Further packets are dropped |
| Gateway to browser | 4 MiB write buffer | Further replies are dropped |

The gateway pauses WebSocket reads when pending and in-flight sends total 64. It can resume at 32 or fewer. It also requests a 4 MiB UDP receive buffer from the operating system. The granted size can differ. These limits describe separate queues and do not predict round-trip time.

## Check loading delays

The worker can receive packets while the game waits for files. The C++ UDP manager still needs time to acknowledge data and maintain its connection. By default, [game startup](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp) enables `pumpTransportWhileLoading`.

- [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) allows the first extra service call 250 ms after the last regular network update. During a long wait it checks again at 50 ms intervals.
- [NetworkHandler](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp) services the UDP managers and defers callbacks to normal game dispatch. It skips this extra work when queued input exceeds 64 MiB or the engine’s own network thread is enabled. That engine thread defaults to off and is separate from the browser worker.
- After a WebSocket interruption, reconnect attempts start at 100 ms and double up to 8 seconds. [Classic boot](../../public/native/boot.mjs) enables socket resumption. After an abnormal disconnect, the relay can retain the UDP port for two seconds. A later retry may need a new connection.

Compare `GET /native/udp-stats.json` before and after the same action. Rising `packetsOut` means the gateway forwarded replies toward the browser. Rising `droppedPackets` can mean policy rejection, an unknown peer or a full queue. Check [server selection](../SECURITY-ISOLATION.md#where-game-traffic-can-go) before attributing drops to load. These counters cannot show when the game displayed a reply.

## Trace a sound

The [original audio path](../../native/source/engine/client/library/clientAudio/src/win32/Audio.cpp) opens a Miles driver at 22,050 Hz and 16 bits. Classic keeps the game’s sample selection and uses miniaudio for decoding. The [browser build](../../native/app/build-app.sh) puts the game on a pthread and lets an AudioWorklet run the WebAssembly mixer on the browser’s audio rendering thread.

```mermaid
flowchart TD
    Game["Game thread reads files and chooses voices"] --> Mix["AudioWorklet mixes voices and reverb at 22,050 Hz"]
    Movie["Movie audio queue"] --> Mix
    Mix --> Rate["Resample the mixed channels to 48,000 Hz"]
    Rate --> Device["Web Audio output"]
```

The browser main thread creates the audio context and worklet. During playback, the game thread handles file access and game callbacks. The worklet runs [GameAudio](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp) under the mixer lock and copies interleaved output into Web Audio’s per-channel buffers. Contention for that lock can still delay a callback.

### Separate block size from playback time

| Stage | What the limit means |
| --- | --- |
| Playing sounds | `maxSampleCount` starts at 32 and accepts 16–64 |
| Voice decoder | 512 source frames plus one for interpolation across block edges |
| Movie stream | Up to 128 × 4,096 interleaved 16-bit samples per stream |
| Output resampler | 48 filter taps with 24 input frames of lookahead |
| Worklet | Uses the requested frame count with scratch space for up to 4,096 frames per channel |

The mixer generates the bus frames the output filter needs, then resamples the mix. For a 128-frame callback at 48,000 Hz, the output spans `128 / 48000 × 1000 ≈ 2.67 ms`. The filter looks ahead `24 / 22050 × 1000 ≈ 1.09 ms` on the mix bus. The 512-frame decoder block does not set the callback interval.

The device estimate rounds one 128-frame interval plus the context’s `baseLatency` to milliseconds. It omits hardware output delay and the time between a game action and the next mix. Measure those separately before making a claim about audible latency.

## Check silent playback

1. Click the game or press a key. The browser can suspend playback until a user gesture. The client also listens for gestures after a later suspension.
2. Check the [page isolation headers](../SECURITY-ISOLATION.md#verify-isolation-headers) and the selected audio device. The worklet requires a 48 kHz context. If opening the chosen layout fails, the game retries stereo before disabling sound.
3. If a short effect has already ended when sound returns, trigger it again. After 200 ms without render progress on an open device, the game can advance the mixer silently, up to one second per service call. This keeps playback cursors and sound completion events moving.

## Run the checks

From the repository root, use Node.js to check relay queue handling, counter direction and worklet response headers.

```sh
node --test test/udp-relay-hotpath-fixes.test.js \
  test/native-udp-stats.test.js test/native-audioworklet-headers.test.js
```

After [building Classic](../../native/README.md) on Linux, activate the Emscripten environment and run the [offline clock test](../../native/app/tests/audio_suspended_clock_test.sh). It checks suspended playback in a host build and Memory64 under Node.js without opening a sound device.

```sh
export SWG_PORT_ROOT="$PWD/native"
export SWG_SRC_TREE="$SWG_PORT_ROOT/source"
bash native/app/tests/audio_suspended_clock_test.sh
```

These checks use synthetic inputs. Live server latency and speaker output require separate measurements.
