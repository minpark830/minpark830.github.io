/**
 * Saves the preview images for the four robotics cards on the home page by
 * photographing each live demo's view, so the cards show what the demos draw.
 *
 *   npm run build && npm run preview -- --port 4321   (in another shell)
 *   node design-assets/robot-previews.mjs [http://localhost:4321]
 *
 * Needs Playwright's Chromium and Python with Pillow for the WebP encoding.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] ?? 'http://localhost:4321';
const work = mkdtempSync(join(tmpdir(), 'robot-previews-'));
const shots = [
  // page, view, how far into the replay to stop (ms; 0 shows the finished run)
  ['quadrotor', '#quad .view', 0],
  ['arm-ik', '#arm .view', 5600],
  ['balance-lqr', '#balance .view', 650],
  ['ekf-slam', '#slam .view', 0],
];

// software WebGL, so the solids render on machines without a GPU
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [slug, selector, wait] of shots) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: wait ? 'no-preference' : 'reduce' });
  // a fake clock, so the replay stops at exactly the same moment every time
  if (wait) await page.clock.install();
  await page.goto(`${base}/projects/${slug}/`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '.hint3d { display: none !important; }' });
  if (wait) await page.clock.runFor(wait);
  else await page.waitForTimeout(400);
  const png = join(work, `${slug}.png`);
  await page.locator(selector).first().screenshot({ path: png });
  await page.close();
  const py = `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
# fill 800 x 450, cropping the middle
w, h = im.size
s = max(800 / w, 450 / h)
im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
w, h = im.size
im = im.crop(((w - 800) // 2, (h - 450) // 2, (w - 800) // 2 + 800, (h - 450) // 2 + 450))
im.save(sys.argv[2], 'WEBP', quality=82, method=6)
print(sys.argv[2])
`;
  process.stdout.write(execFileSync('python3', ['-c', py, png, join(ROOT, 'public', 'assets', 'robotics', `${slug}.webp`)]));
}
await browser.close();
