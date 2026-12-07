import { expect, test } from '@playwright/test';

test('hardware cards link to both interactive circuit studies', async ({ page }) => {
  await page.goto('/?for=hardware#projects');
  await expect(page.locator('#project-current-monitor')).toBeVisible();
  await expect(page.locator('#project-rs485-interface')).toBeVisible();
  await page.getByRole('link', { name: 'Explore current sensing' }).click();
  await expect(page).toHaveURL(/\/hardware\/circuit-lab\/#current-monitor$/);

  await page.getByRole('slider', { name: 'Load current' }).press('End');
  await expect(page.locator('#monitor-output')).toHaveText('2.500 V');
  await expect(page.locator('#monitor-shunt')).toHaveText('50.0 mV · 25.0 mW');

  await page.getByRole('navigation', { name: 'Circuit projects' }).getByRole('link', { name: 'Half-duplex RS-485 interface' }).click();
  await expect(page).toHaveURL(/#rs485-interface$/);
  await page.getByRole('combobox', { name: 'Far-end load' }).selectOption('open');
  await expect(page.locator('#line-first')).toHaveText('3.20 V');
  await expect(page.locator('#line-gamma')).toHaveText('1.00');
  await page.getByRole('slider', { name: 'Cable length' }).press('End');
  await expect(page.locator('#line-delay')).toHaveText('150 ns');
  await expect(page.getByRole('link', { name: 'Download design package' })).toHaveCount(2);
});
