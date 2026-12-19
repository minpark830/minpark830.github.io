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

test('AI systems projects are reachable from the home page and replay recorded inference trials', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'AI systems projects', exact: true }).click();
  await expect(page.getByRole('radio', { name: /AI systems/ })).toBeChecked();
  const cards = page.locator('#proj-grid > article:visible');
  const expected = ['answer-abstention', 'attention-patching', 'exact-decoding', 'scratch-transformer', 'service'];
  await expect.poll(() => cards.evaluateAll(nodes => nodes.map(el => el.id).sort()))
    .toEqual(expected.map(id => 'project-' + id));
  await page.getByRole('link', { name: 'Replay the inference benchmark' }).click();
  await expect(page).toHaveURL(/\/ml\/exact-decoding\/$/);
  await page.getByRole('combobox', { name: 'Benchmark prompt', exact: true }).selectOption('6');
  const panel = page.locator('[data-replay-panel]:visible');
  await expect(panel).toContainText('When the museum reopened');
  await expect(panel.locator('tbody > tr')).toHaveCount(6);
});

test('attention patching compares all controls on different held-out prompts', async ({ page }) => {
  await page.goto('/ml/attention-patching/');
  const casePicker = page.getByRole('combobox', { name: 'Held-out prompt', exact: true });
  await expect(casePicker.locator('option')).toHaveCount(32);
  const visible = page.locator('[data-replay-panel]:visible');
  const original = await visible.innerText();
  await casePicker.selectOption('12');
  await expect(visible).not.toHaveText(original);
  await expect(visible.locator('.ml-chart-row')).toHaveCount(5);
  await expect(page.locator('.head-grid td')).toHaveCount(48);
});

test('abstention policy changes both coverage and the decision for an unanswerable case', async ({ page }) => {
  await page.goto('/ml/answer-abstention/');
  await page.getByLabel('Held-out example').selectOption({ label: 'Unanswerable question declined' });
  const visible = page.locator('[data-replay-panel]:visible');
  await expect(visible.locator('[data-qa-decision]')).toHaveText('Abstain');
  await page.getByLabel('Abstention policy').selectOption('all');
  await expect(visible.locator('[data-qa-decision]')).toHaveText('Return the span');
  await expect(page.locator('[data-qa-metrics]:visible')).toContainText('Always answer');
  await visible.getByText('Read passage with the proposed span highlighted').click();
  await expect(visible.locator('mark')).toBeVisible();
  await expect(visible.locator('mark')).toHaveText(await visible.locator('.ml-example-grid p').first().innerText());
});
