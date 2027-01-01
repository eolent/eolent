// The little of PNG that the public images category needs: writing a picture (with metadata chunks to be removed) and
// reading its chunks back. Eight bits per channel, RGB or RGBA, not interlaced.

import { deflateSync, inflateSync, crc32 } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}

// pixels: width * height * channels bytes, row by row. extra: [type, data] chunks put before the picture data.
export function writePng(width, height, channels, pixels, extra = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = channels === 4 ? 6 : 2;
  const stride = width * channels;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), ...extra.map(([t, d]) => chunk(t, d)), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

// The size and the chunk types of a PNG, or undefined when the bytes are not one.
export function pngInfo(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(SIGNATURE)) return undefined;
  const chunks = [];
  for (let i = 8; i + 8 <= bytes.length; i += 12 + bytes.readUInt32BE(i)) chunks.push({ type: bytes.toString("latin1", i + 4, i + 8), data: bytes.subarray(i + 8, i + 8 + bytes.readUInt32BE(i)) });
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), channels: bytes[25] === 6 ? 4 : 3, chunks };
}

// The pixels of a PNG that writePng wrote (filter 0 on every row).
export function pngPixels(bytes) {
  const info = pngInfo(bytes);
  const rows = inflateSync(Buffer.concat(info.chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const stride = info.width * info.channels;
  const pixels = Buffer.alloc(stride * info.height);
  for (let y = 0; y < info.height; y++) rows.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
  return pixels;
}
