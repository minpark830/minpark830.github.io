/**
 * Saves the still images shown before the live board loads, and in browsers
 * without WebGL, by photographing the live renderer itself, so the two match.
 *
 *   npm run build && npm run preview -- --port 4321   (in another shell)
 *   node design-assets/board-stills.mjs [http://localhost:4321/]
 *
 * Needs Playwright's Chromium (npx playwright install chromium) and Python
 * with Pillow for the WebP encoding.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'assets', 'showcase');
const url = process.argv[2] ?? 'http://localhost:4321/';
const work = mkdtempSync(join(tmpdir(), 'board-stills-'));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// a 600 x 420 stage at twice the pixel density gives 1200 x 840 images
const page = await browser.newPage({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
page.on('console', msg => {
  if (msg.type()==='warning' || msg.type()==='error') console.warn(msg.text());
});
await page.goto(url, { waitUntil: 'networkidle' });
await page.addStyleTag({ content: 'html, body { background: transparent !important; } .stage {background:none !important;aspect-ratio:10/7 !important;} .stage::after,.stage::before,.reset,.hint,.rail { visibility: hidden !important; } .board { width: 600px !important; max-width: none !important; }' });
await page.locator('.board').hover();
await page.waitForSelector('.board[data-live], .board[data-unavailable]');
if (await page.locator('.board[data-unavailable]').count()) {
  throw new Error('Spectra could not start WebGL. Check the browser warnings above.');
}
const stage = page.locator('.stage');

const shots = [];
for (const [view, name] of [['Case','spectra-case'], ['Open','spectra-open'], ['PCB', 'spectra-assembled'], ['Explode', 'spectra-stack']]) {
  await page.getByRole('radio', { name: view }).check();
  await page.waitForTimeout(600);
  const png = join(work, `${name}.png`);
  await stage.screenshot({ path: png, omitBackground: true });
  shots.push([png, name]);
}
await browser.close();

const py = `
import sys
from PIL import Image
src, out, small = sys.argv[1], sys.argv[2], sys.argv[3] == '1'
im = Image.open(src).convert('RGBA')
w, h = im.size
im = im.crop(((w - 1200) // 2, (h - 840) // 2, (w - 1200) // 2 + 1200, (h - 840) // 2 + 840))
im.save(out + '.webp', 'WEBP', quality=88, method=6)
if small:
    im.resize((640, round(640 * im.height / im.width)), Image.LANCZOS).save(out + '-small.webp', 'WEBP', quality=78, method=6)
print(out, im.size)
`;
for (const [png, name] of shots) {
  process.stdout.write(execFileSync('python3', ['-c', py, png, join(OUT, name), ['spectra-assembled','spectra-case'].includes(name) ? '1' : '0']));
}
