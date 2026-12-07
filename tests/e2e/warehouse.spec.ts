import { expect, test } from '@playwright/test';

test('robotics filter leads to replanning and localization replays', async ({ page }) => {
  await page.goto('/?for=robotics#projects');
  await expect(page.getByRole('radio', { name: /Robotics/ })).toBeChecked();
  await expect(page.locator('#project-swarm')).toBeVisible();
  await page.getByRole('link', { name: 'Try warehouse replanning' }).click();
  await expect(page).toHaveURL(/\/robotics\/warehouse\/#route-planning$/);
  await expect(page.locator('#warehouse-distance')).toHaveText('12.8 m');
  await expect(page.locator('#warehouse-a-count')).toHaveText('63');
  await page.getByRole('combobox', { name: 'Warehouse scenario' }).selectOption('sealed');
  await expect(page.locator('#warehouse-distance')).toHaveText('No route • hold');

  await page.getByRole('slider', { name: 'Replay time' }).fill('15');
  await expect(page.locator('#localization-fix')).toHaveText('Pose-fix outage');
  await page.getByRole('slider', { name: 'Replay time' }).fill('26');
  await expect(page.locator('#localization-fix')).toHaveText('26 s · rejected');
  await page.getByRole('combobox', { name: 'Sensor scenario' }).selectOption('nominal');
  await expect(page.locator('#localization-fix')).toHaveText('26 s · accepted');
});
