import { expect, test } from '@playwright/test';

const visibleCards = (page: import('@playwright/test').Page) => page.locator('#proj-grid > article:visible');

test('choosing a role filters the projects and updates the address', async ({ page }) => {
  await page.goto('/');
  const filter = page.getByRole('group', { name: 'Show projects for' });
  await expect(filter).toBeVisible();
  await expect(visibleCards(page)).toHaveCount(9);

  await filter.getByRole('radio', { name: /Controls/ }).check();
  await expect(page).toHaveURL(/\?for=controls$/);
  await expect(visibleCards(page)).toHaveCount(3);
  await expect(page.locator('#role-note')).toContainText('Showing 3 projects for controls roles.');
  await expect(page.locator('#more-projects')).toBeHidden();

  await filter.getByRole('radio', { name: /All roles/ }).check();
  await expect(page).toHaveURL(/\/$/);
  await expect(visibleCards(page)).toHaveCount(9);
});

test('a link with ?for= opens the page already filtered', async ({ page }) => {
  await page.goto('/?for=electrical');
  await expect(page.getByRole('radio', { name: /Electrical/ })).toBeChecked();
  await expect(visibleCards(page)).toHaveCount(4);
  await expect(page.locator('#more-projects')).toBeVisible();
});

test('a video loads the YouTube player only when asked', async ({ page }) => {
  // Keep the test offline: answer the player request with an empty page.
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ body: '' }));
  await page.goto('/');
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play video: Crazyflie swarm controller demo' }).click();
  const player = page.locator('iframe[title="Crazyflie swarm controller demo"]');
  await expect(player).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/4RDGtc2B57w/);
});

test('the pump project opens a working replay on the portfolio', async ({ page }) => {
  await page.goto('/?for=software');
  await page.getByRole('link', { name: 'Replay pump cycles' }).click();
  await expect(page).toHaveURL(/\/pump-leakage\/$/);
  await expect(page.locator('#cycle')).toHaveValue('987');
  await expect(page.locator('#tree')).toContainText('No leakage');
  await expect(page.locator('#cnn')).toContainText('Weak leakage');
  await page.getByRole('button', { name: 'Reveal test label' }).click();
  await expect(page.locator('#truth')).toHaveText('Weak leakage');
  await page.getByRole('link', { name: 'Minwoo Park · Projects' }).click();
  await expect(page.locator('#project-pump-leakage')).toBeInViewport();
});
