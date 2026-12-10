#!/usr/bin/env node
// Marque l'icône du build TestFlight staging : bandeau orange en bas, pour ne jamais la confondre avec la production.
// Sans dépendance : décode le PNG (zlib de Node), peint, ré-encode. Usage : node scripts/icone-staging.js <icone.png>
const fs = require('fs');
const zlib = require('zlib');
const file = process.argv[2];
if (!file) { console.error('usage: icone-staging.js <icone.png>'); process.exit(1); }
const buf = fs.readFileSync(file);
let pos = 8, w, h, ct, idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); if (data[8] !== 8 || data[12] !== 0) throw new Error('PNG 8 bits non entrelacé requis'); ct = data[9]; }
  else if (type === 'IDAT') idat.push(data);
  pos += 12 + len;
}
const bpp = { 2: 3, 6: 4 }[ct];
if (!bpp) throw new Error('type PNG non géré : ' + ct);
const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(h * stride);
for (let y = 0; y < h; y++) {
  const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
  for (let x = 0; x < stride; x++) {
    const a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0;
    let v = row[x];
    if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
    else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    px[o + x] = v & 255;
  }
}
for (let y = Math.floor(h * 0.78); y < h; y++) for (let x = 0; x < w; x++) { const i = y * stride + x * bpp; px[i] = 0xF0; px[i + 1] = 0xAD; px[i + 2] = 0x4E; if (bpp === 4) px[i + 3] = 255; }
const out = Buffer.alloc(h * (stride + 1));
for (let y = 0; y < h; y++) px.copy(out, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ct;
fs.writeFileSync(file, Buffer.concat([buf.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(out)), chunk('IEND', Buffer.alloc(0))]));
console.log('[icone-staging] bandeau posé sur ' + file);
