// Index compressed patches once. The browser can decode each as a normal PNG
// without a video conversion, a native codec, or an extra request per frame.
import { crc32 } from 'node:zlib';

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const end = Buffer.from('0000000049454e44ae426082', 'hex');

export function pngInfo(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(signature)) return null;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height) return null;
  const info = { width, height };
  const globals = [], poster = [], frames = [];
  let count = 0, frame;
  for (let p = 33; p + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(p);
    const type = bytes.toString('latin1', p + 4, p + 8);
    const d = p + 8;
    if (d + length + 4 > bytes.length) return info;
    if (type === 'acTL' && length === 8) {
      count = bytes.readUInt32BE(d);
    } else if (type === 'fcTL') {
      if (!count || length !== 26) return info;
      const w = bytes.readUInt32BE(d + 4), h = bytes.readUInt32BE(d + 8);
      const x = bytes.readUInt32BE(d + 12), y = bytes.readUInt32BE(d + 16);
      const delay = 1000 * bytes.readUInt16BE(d + 20) / (bytes.readUInt16BE(d + 22) || 100);
      const dispose = bytes[d + 24], blend = bytes[d + 25];
      if (!w || !h || x + w > width || y + h > height || dispose > 2 || blend > 1) return info;
      frame = { w, h, x, y, delay: delay || 10, dispose, blend, parts: [] };
      frames.push(frame);
    } else if (type === 'IDAT') {
      if (!count) return info;
      // IDAT belongs to the animation only when the first fcTL precedes it.
      poster.push([d, length]);
      frame?.parts.push([d, length]);
    } else if (type === 'fdAT') {
      if (!frame || length < 4) return info;
      frame.parts.push([d + 4, length - 4]); // drop the APNG sequence number
    } else if (type === 'IEND') {
      if (poster.length && count > 1 && frames.length === count && frames.every(f => f.parts.length))
        info.animation = { globals, poster, frames };
      break;
    } else if (['PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP'].includes(type)) {
      globals.push([p, length + 12]);
    }
    p += 12 + length;
  }
  return info;
}

function patch(bytes, globals, parts, w, h) {
  const head = Buffer.from(bytes.subarray(0, 33));
  head.writeUInt32BE(w, 16);
  head.writeUInt32BE(h, 20);
  head.writeUInt32BE(crc32(head.subarray(12, 29)), 29);
  const pixels = Buffer.concat(parts.map(([p, n]) => bytes.subarray(p, p + n)));
  const chunk = Buffer.alloc(8);
  chunk.writeUInt32BE(pixels.length);
  chunk.write('IDAT', 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(pixels, crc32(chunk.subarray(4))));
  return Buffer.concat([head, ...globals, chunk, pixels, crc, end]);
}

export function pngResponse(bytes, info, motion) {
  const { globals, poster, frames } = info.animation;
  const shared = globals.map(([p, n]) => bytes.subarray(p, p + n));
  if (!motion) return patch(bytes, shared, poster, info.width, info.height);

  // A short JSON index followed by the concatenated patch PNGs. Keep this
  // out of /api/state so unopened animations cost only a static thumbnail.
  const images = [];
  const index = frames.map(({ parts, ...frame }) => {
    const image = patch(bytes, shared, parts, frame.w, frame.h);
    images.push(image);
    return { ...frame, size: image.length };
  });
  return Buffer.concat([Buffer.from(JSON.stringify(index) + '\n'), ...images]);
}
