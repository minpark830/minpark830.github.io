import { expect, test } from '@playwright/test';

const visibleCards = (page: import('@playwright/test').Page) => page.locator('#proj-grid > article:visible');

test('choosing a role filters the projects and updates the address', async ({ page }) => {
  await page.goto('/');
  const filter = page.getByRole('group', { name: 'Show projects for' });
  await expect(filter).toBeVisible();
  await expect(visibleCards(page)).toHaveCount(25);

  await filter.getByRole('radio', { name: /Controls/ }).check();
  await expect(page).toHaveURL(/\?for=controls$/);
  await expect(visibleCards(page)).toHaveCount(6);
  await expect(page.locator('#role-note')).toContainText('Showing 6 projects for controls roles.');
  await expect(page.locator('#more-projects')).toBeHidden();

  await filter.getByRole('radio', { name: /All roles/ }).check();
  await expect(page).toHaveURL(/\/$/);
  await expect(visibleCards(page)).toHaveCount(25);
});

test('a link with ?for= opens the page already filtered', async ({ page }) => {
  await page.goto('/?for=electrical');
  await expect(page.getByRole('radio', { name: /Electrical/ })).toBeChecked();
  await expect(visibleCards(page)).toHaveCount(10);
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

test('Model Atlas opens all nine lessons and recalculates the GPT-2 example', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Explore Model Atlas' }).click();
  await expect(page).toHaveURL(/\/ml-field-guide\/$/);
  await expect(page.locator('#nav .chapter')).toHaveCount(9);
  for (const lesson of [
    'Linear regression', 'Logistic classification', 'Gradient descent', 'Generalization',
    'Neural networks', 'Backpropagation', 'Tokenization', 'Causal self-attention', 'Next-token prediction',
  ]) {
    if (lesson !== 'Linear regression') await page.locator('#next').click();
    await expect(page.locator('#title')).toHaveText(lesson);
    await expect(page.locator('#arithmetic li').first()).toBeVisible();
    await expect(page.locator('#derivation math').first()).toBeVisible();
  }
  const startingProbability = await page.locator('#metric').innerText();
  await page.getByRole('slider', { name: 'Temperature' }).press('End');
  await expect(page.locator('#metric')).not.toHaveText(startingProbability);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#metric')).toHaveText(startingProbability);
});

test('hardware and machine learning links open the relevant evidence', async ({ page }) => {
  await page.goto('/?for=hardware#project-digital-design-lab');
  await expect(page.getByRole('radio', { name: /Hardware/ })).toBeChecked();
  await expect(page.locator('#project-pcb-design')).toBeVisible();
  await expect(page.locator('#project-digital-design-lab')).toBeVisible();
  await expect(page.locator('#project-pump-leakage')).toBeHidden();

  await page.goto('/?for=ml#projects');
  await expect(page.getByRole('radio', { name: /Machine learning/ })).toBeChecked();
  await expect(page.locator('#project-pump-leakage')).toBeVisible();
  await expect(page.locator('#project-model-atlas')).toBeVisible();
  await expect(page.locator('#project-demand-forecast')).toBeVisible();
  await expect(page.locator('#project-evidence-search')).toBeVisible();
  await expect(page.locator('#project-pcb-design')).toBeHidden();
});

test('the PCB showcase switches renders with the keyboard and links to the board', async ({ page }) => {
  await page.goto('/');
  const viewer = page.getByRole('group', { name: 'PCB render view' });
  const assembly = viewer.getByRole('radio', { name: 'Assembly' });
  const exploded = viewer.getByRole('radio', { name: 'Exploded' });

  await expect(assembly).toBeChecked();
  await expect(viewer.getByRole('img', { name: /assembly render/ })).toBeVisible();
  await assembly.focus();
  await assembly.press('ArrowRight');
  await expect(exploded).toBeChecked();
  const layers = viewer.getByRole('img', { name: /exploded rendering/i });
  await expect(layers).toBeVisible();
  await expect(layers).toHaveJSProperty('complete', true);
  await expect.poll(() => layers.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await viewer.getByRole('link', { name: 'View PCB design' }).click();
  await expect(page).toHaveURL(/\/hardware\/circuit-lab\/#current-monitor$/);
});
