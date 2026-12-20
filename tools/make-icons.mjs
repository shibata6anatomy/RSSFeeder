// ホーム画面のアイコンを作る（藍の地に、砂色の RSS の印）。`npm run icons`
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const BG = [0x3e, 0x5c, 0x76];
const FG = [0xf4, 0xf1, 0xec];

// 一辺を 100 とした図の上で、(x, y) が印の中か（左下の点と、それを中心にした弧2本）
function inside(x, y) {
  const dx = x - 30;
  const dy = 70 - y;
  const r = Math.hypot(dx, dy);
  if (r <= 8) return true;
  if (dx < 0 || dy < 0) return false;
  return (r >= 20 && r <= 29) || (r >= 38 && r <= 47);
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const N = 4; // 1画素を 4×4 に分けて数え、ふちをなめらかにする
  const stride = 1 + size * 3;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) if (inside(((x + (i + 0.5) / N) * 100) / size, ((y + (j + 0.5) / N) * 100) / size)) hit++;
      }
      const k = hit / (N * N);
      for (let c = 0; c < 3; c++) raw[y * stride + 1 + x * 3 + c] = Math.round(BG[c] + (FG[c] - BG[c]) * k);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8bit
  ihdr[9] = 2; // RGB
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

for (const size of [180, 192, 512]) writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png(size));
console.log('アイコンを作った（public/icon-180・192・512.png）');
