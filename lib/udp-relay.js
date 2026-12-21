// Raw UDP datagram relay over WebSocket for the native client compiled to WebAssembly.
//
// The native client carries its own SOE UDP protocol stack (udplibrary UdpManager). A browser
// cannot open UDP sockets, so UdpManager's socket seam (sendto/recvfrom) is bridged here:
// one WebSocket = one UDP socket; each binary frame is exactly one datagram, in both directions.
// The gateway does not parse or alter the payload, so the wire bytes are the native client's own.
//
// Frames from the browser carry a 6-byte header: IPv4 (4 bytes) + port (uint16 BE), then the payload.
// Frames to the browser carry the same header naming the datagram's source, then the payload.
// This mirrors sendto/recvfrom addressing, so one UdpManager can talk to the login server and
// later to a game server, as it does natively.
//
// Only loopback and private (RFC 1918) destinations are relayed: this is a local lab gateway,
// not an open proxy.
import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_DATAGRAM = 65507;

export function relayAllowed(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return p[0] === 127 || p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
}

export function encodeFrame(payload, opcode = 2) {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n])
    : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
    : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, payload]);
}

// Incremental RFC 6455 parser for client frames (always masked). Returns complete messages.
export class FrameReader {
  #buf = Buffer.alloc(0);
  #parts = [];
  push(chunk) {
    this.#buf = Buffer.concat([this.#buf, chunk]);
    const out = [];
    for (;;) {
      const b = this.#buf;
      if (b.length < 2) break;
      const fin = b[0] & 0x80, opcode = b[0] & 0x0f, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) break; const big = b.readBigUInt64BE(2); if (big > BigInt(MAX_DATAGRAM + 6)) throw new Error('frame'); len = Number(big); off = 10; }
      if (!masked) throw new Error('unmasked');
      if (b.length < off + 4 + len) break;
      const mask = b.subarray(off, off + 4);
      const data = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      this.#buf = b.subarray(off + 4 + len);
      if (opcode >= 8) { out.push({ opcode, data }); continue; }
      this.#parts.push(data);
      if (this.#parts.reduce((s, p) => s + p.length, 0) > MAX_DATAGRAM + 6) throw new Error('frame');
      if (fin) { out.push({ opcode: opcode || 2, data: Buffer.concat(this.#parts) }); this.#parts = []; }
    }
    return out;
  }
}

export function attachUdpRelay(server, { path = '/udp', allow = relayAllowed } = {}) {
  server.on('upgrade', (req, socket) => {
    const local = '127.0.0.1:' + server.address().port;
    const reject = code => { socket.end(`HTTP/1.1 ${code} Forbidden\r\nConnection: close\r\n\r\n`); };
    if (new URL(req.url, 'http://' + local).pathname !== path) return reject(404);
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== local || req.headers.origin !== 'http://' + local) return reject(403);
    const key = req.headers['sec-websocket-key'];
    if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') return reject(400);
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    const udp = createSocket('udp4');
    const reader = new FrameReader();
    let closed = false;
    const close = () => { if (closed) return; closed = true; try { udp.close(); } catch {} socket.destroy(); };
    udp.on('message', (msg, rinfo) => {
      if (closed || socket.writableLength > 4 * 1024 * 1024) return;
      const head = Buffer.alloc(6);
      rinfo.address.split('.').forEach((n, i) => { head[i] = Number(n); });
      head.writeUInt16BE(rinfo.port, 4);
      socket.write(encodeFrame(Buffer.concat([head, msg])));
    });
    udp.on('error', close);
    udp.bind(0, '0.0.0.0');
    socket.on('data', chunk => {
      let frames;
      try { frames = reader.push(chunk); } catch { return close(); }
      for (const { opcode, data } of frames) {
        if (opcode === 8) return close();
        if (opcode === 9) { socket.write(encodeFrame(data, 10)); continue; }
        if (opcode !== 2 || data.length < 6) continue;
        const ip = `${data[0]}.${data[1]}.${data[2]}.${data[3]}`, port = data.readUInt16BE(4);
        if (!allow(ip) || port === 0) continue;
        udp.send(data.subarray(6), port, ip);
      }
    });
    socket.on('close', close);
    socket.on('error', close);
  });
}
