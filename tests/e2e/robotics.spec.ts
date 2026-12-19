import { expect, test } from '@playwright/test';

// The four robotics instruments: each recomputes its run when a control
// changes, and its readouts and C++ block follow.

test('the quadrotor flies a new scenario and its gains follow the sliders', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/projects/quadrotor/');
  const fig = page.locator('#quad');
  await expect(fig.locator('#qd-advice')).toHaveText('All three requirements pass.');
  const kx = await fig.locator('#qd-c-kx').innerText();
  await fig.getByLabel('Flight', { exact: true }).selectOption('flip');
  await expect(fig.locator('#qd-drop .lim')).toContainText('limit 60.0');
  // a slow attitude loop does not recover from the upset
  await fig.locator('#qd-att').fill('2');
  await expect(fig.locator('#qd-drop')).toHaveClass(/fail/);
  await expect(fig.locator('#qd-advice')).toContainText('attitude bandwidth');
  await fig.locator('#qd-pos').fill('1');
  await expect(fig.locator('#qd-c-kx')).not.toHaveText(kx);
  await fig.getByRole('button', { name: 'Reset' }).click();
  await expect(fig.locator('#qd-advice')).toHaveText('All three requirements pass.');
  expect(errors).toEqual([]);
});

test('the arm takes a new drop point from a click on the table, and joint-space moves fail', async ({ page }) => {
  await page.goto('/projects/arm-ik/');
  const fig = page.locator('#arm');
  await expect(fig.locator('#arm-advice')).toHaveText('Both requirements pass.');
  const place = await fig.locator('#arm-c-place').innerText();
  await fig.getByLabel('the drop point').check();
  const canvas = fig.locator('#arm-view');
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * 0.42, y: box.height * 0.72 } });
  await expect(fig.locator('#arm-c-place')).not.toHaveText(place);
  await fig.getByRole('button', { name: 'Reset' }).click();
  await fig.getByLabel('Straight-line moves').uncheck();
  await expect(fig.locator('#arm-dev')).toHaveClass(/fail/);
  await expect(fig.locator('#arm-advice')).toContainText('straight-line');
});

test('the balancing robot redesigns LQR gains and compares with the PID', async ({ page }) => {
  await page.goto('/projects/balance-lqr/');
  const fig = page.locator('#balance');
  await expect(fig.locator('#bl-advice')).toHaveText('All three requirements pass.');
  const gains = await fig.locator('#bl-c-k').innerText();
  await fig.locator('#bl-qx').fill('3');
  await expect(fig.locator('#bl-c-k')).not.toHaveText(gains);
  await fig.getByRole('button', { name: 'Reset' }).click();
  await fig.getByLabel('Controller', { exact: true }).selectOption('pid');
  await expect(fig.locator('#bl-settle')).toHaveClass(/fail/);
  await expect(fig.locator('#bl-qx')).toBeDisabled();
  await expect(fig.locator('#bl-c-k')).toContainText('kp');
});

test('the SLAM rover starts new runs, and an overconfident filter maps posts twice', async ({ page }) => {
  await page.goto('/projects/ekf-slam/');
  const fig = page.locator('#slam');
  await expect(fig.locator('#sl-advice')).toHaveText('All three requirements pass.');
  await expect(fig.locator('#sl-mistakes .num')).toHaveText('0');
  await fig.getByRole('button', { name: 'New run' }).click();
  await expect(fig.locator('#sl-seed')).toHaveText('Run 2');
  await fig.locator('#sl-assumed').fill('0.4');
  await expect(fig.locator('#sl-mistakes')).toHaveClass(/fail/);
  await expect(fig.locator('#sl-advice')).toContainText('Raise the noise it assumes');
});

// One pixel from the top-left corner of the view, as #rrggbb. The corner is
// background in both the WebGL view and the line-drawing fallback.
async function cornerColor(page: import('@playwright/test').Page, sel: string): Promise<string> {
  const view = page.locator(sel);
  await view.scrollIntoViewIfNeeded();
  const b = (await view.boundingBox())!;
  const png = await page.screenshot({ clip: { x: b.x + 6, y: b.y + 6, width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    return `#${Array.from(x.getImageData(0, 0, 1, 1).data.slice(0, 3), (n) => n.toString(16).padStart(2, '0')).join('')}`;
  }, png.toString('base64'));
}

for (const path of ['quadrotor', 'arm-ik', 'balance-lqr', 'ekf-slam']) {
  test(`the ${path} view repaints in the new display color when the theme changes`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto(`/projects/${path}/`);
    const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--scr-bg').trim());
    await expect.poll(() => cornerColor(page, '.robot .view')).toBe(await bg());
    await page.locator('#theme-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => cornerColor(page, '.robot .view')).toBe(await bg());
  });
}

test('the 3D view comes back after the browser drops its GPU context', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/projects/quadrotor/');
  const hasGl = await page.evaluate(() => !!document.querySelector<HTMLCanvasElement>('#quad canvas.gl')?.getContext('webgl2'));
  test.skip(!hasGl, 'no WebGL 2 here');
  const view = page.locator('#quad .view');
  await view.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const before = (await view.screenshot()).toString('base64');
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('#quad canvas.gl')!.getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lose: WEBGL_lose_context }).__lose = ext;
    ext.loseContext();
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext());
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLCanvasElement>('#quad canvas.gl')!.getContext('webgl2')!.isContextLost())).toBe(false);
  await page.waitForTimeout(300);
  const after = (await view.screenshot()).toString('base64');
  // the share of pixels that changed: the restored frame should match the first
  const changed = await page.evaluate(async ([a, b]) => {
    const load = async (b64: string) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0);
      return x.getImageData(0, 0, c.width, c.height).data;
    };
    const [p, q] = [await load(a!), await load(b!)];
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i]! - q[i]!) + Math.abs(p[i + 1]! - q[i + 1]!) + Math.abs(p[i + 2]! - q[i + 2]!) > 24) n++;
    return n / (p.length / 4);
  }, [before, after]);
  expect(changed).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});

test('the arm\'s block and drop point move from the keyboard and stay on the table', async ({ page }) => {
  await page.goto('/projects/arm-ik/');
  const fig = page.locator('#arm');
  const pick = fig.locator('#arm-c-pick');
  const before = (await pick.innerText()).split(',').map(Number);
  await fig.locator('#arm-view').focus();
  await page.keyboard.press('ArrowRight');
  await expect(pick).toHaveText(`${before[0]! + 10}, ${before[1]}`);
  await page.keyboard.press('Shift+ArrowUp');
  await expect(pick).toHaveText(`${before[0]! + 10}, ${before[1]! + 2}`);
  await fig.getByLabel('the drop point').check();
  await fig.locator('#arm-view').focus();
  for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowDown');
  await expect(fig.locator('#arm-c-place')).toContainText(', -320');
  await expect(pick).toHaveText(`${before[0]! + 10}, ${before[1]! + 2}`);
});
