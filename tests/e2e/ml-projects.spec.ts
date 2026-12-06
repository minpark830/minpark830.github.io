import { expect, test } from '@playwright/test';

test('forecast explorer switches test weeks and exposes interval values', async ({ page }) => {
  await page.goto('/ml/demand-forecast/');
  await expect(page.locator('#forecast-value')).toContainText('interval');
  await page.getByLabel('Test week').selectOption('2');
  await page.getByLabel('Prediction interval').selectOption('none');
  await expect(page.locator('#forecast-value')).toContainText('actual');
  await expect(page.locator('#forecast-value')).not.toContainText('interval');
  await page.getByRole('slider', { name: 'Inspect an hour' }).fill('30');
  await expect(page.locator('#forecast-value')).toContainText('Tue 06:00');
});

test('retrieval explorer exposes ranked matches and a fusion failure', async ({ page }) => {
  await page.goto('/ml/evidence-search/');
  await expect(page.locator('#retrieval-list > li')).toHaveCount(5);
  await page.getByLabel('Test query').selectOption('2');
  await expect(page.locator('#retrieval-readout')).toContainText('rank 20');
  await page.getByRole('combobox', { name: /^Ranker\b/ }).selectOption('dense');
  await expect(page.locator('#retrieval-readout')).toContainText('rank 3');
  await expect(page.locator('#retrieval-list .judged').first()).toBeVisible();
});
