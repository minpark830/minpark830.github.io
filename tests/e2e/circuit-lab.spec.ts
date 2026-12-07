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
  await expect(page.getByRole('link', { name: 'Download design package' })).toHaveCount(5);
});


test('new PCB cards link to independent assembly and exploded views', async ({ page }) => {
  await page.goto('/?for=hardware#projects');
  await expect(page.locator('#project-adc-input-filter')).toBeVisible();
  await expect(page.locator('#project-i2c-level-shifter')).toBeVisible();
  await page.getByRole('link', { name: 'Explore the ADC filter' }).click();
  await expect(page).toHaveURL(/#adc-input-filter$/);

  const adc = page.getByRole('group', { name: 'Two-pole ADC input filter render view' });
  const i2c = page.getByRole('group', { name: 'Bidirectional I²C level shifter render view' });
  await expect(adc.getByRole('radio', { name: 'Assembly' })).toBeChecked();
  await adc.getByRole('radio', { name: 'Exploded' }).check();
  const exploded = adc.getByRole('img', { name: /Exploded ADC filter PCB/ });
  await expect(exploded).toBeVisible();
  await expect.poll(() => exploded.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(i2c.getByRole('radio', { name: 'Assembly' })).toBeChecked();

  await page.getByRole('navigation', { name: 'Circuit projects' }).getByRole('link', { name: 'Bidirectional I²C level shifter' }).click();
  await expect(page).toHaveURL(/#i2c-level-shifter$/);
  await i2c.getByRole('radio', { name: 'Exploded' }).check();
  await expect(i2c.getByRole('img', { name: /Exploded I²C level shifter/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Pull-up rise-time estimate' })).toContainText('398 ns');
});

test('the DAC card links to the ladder analysis and editable design package', async ({ page }) => {
  await page.goto('/?for=hardware#projects');
  await page.getByRole('link', { name: 'Explore the 4-bit DAC' }).click();
  await expect(page).toHaveURL(/#r2r-dac$/);
  const dac = page.getByRole('region', { name: '4-bit R–2R DAC' });
  await expect(dac.getByRole('table', { name: 'Calculated output staircase' })).toContainText('3.094 V');
  await expect(dac.getByRole('link', { name: 'Download design package' })).toHaveAttribute('href', '/assets/hardware/r2r-dac.zip');
});
