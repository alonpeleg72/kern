// build/logo.svg -> the app's icons: `node tools/make-icons.ts`. Needed only when the logo changes.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { _electron } from 'playwright-core';

const root = resolve(import.meta.dirname, '..');
const svg = `data:image/svg+xml;base64,${readFileSync(join(root, 'build/logo.svg')).toString('base64')}`;
const folder = mkdtempSync(join(tmpdir(), 'kern-icons-'));
writeFileSync(join(folder, 'main.cjs'), "const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => new BrowserWindow({ show: false }).loadURL('about:blank'));");
const app = await _electron.launch({ executablePath: electron as unknown as string, args: [join(folder, 'main.cjs')] });
const page = await app.firstWindow();
const png = async (size: number) => Buffer.from(await page.evaluate(async ([src, px]) => {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: px, height: px });
  canvas.getContext('2d')!.drawImage(image, 0, 0, px, px);
  return canvas.toDataURL('image/png').split(',')[1]!;
}, [svg, size] as const), 'base64');

writeFileSync(join(root, 'build/icon.png'), await png(1024));
writeFileSync(join(root, 'frontend/public/logo.png'), await png(128));
// An .ico file is a list of pictures: a header, an entry for each, then the pictures.
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(size % 256, at);
  header.writeUInt8(size % 256, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(images[i]!.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += images[i]!.length;
});
writeFileSync(join(root, 'build/icon.ico'), Buffer.concat([header, ...images]));
await app.close();
rmSync(folder, { recursive: true, force: true });
