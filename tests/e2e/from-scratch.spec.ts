import { expect, test } from '@playwright/test';

test('published model weights run both demos in the browser', async ({ page }) => {
  await page.goto('/?for=ai-systems#projects');
  await page.getByRole('link', { name: 'Generate with the Transformer' }).click();
  await expect(page).toHaveURL(/\/ml\/from-scratch\/#transformer$/);
  const input = page.getByRole('textbox', { name: 'Prompt' });
  await input.fill('Enter the king. ');
  await page.getByRole('button', { name: 'Generate text' }).click();
  await expect(page.locator('#language-status')).toHaveText('Generated 72 characters', { timeout: 15_000 });
  const output = (await page.locator('#language-output').textContent()) ?? '';
  expect(output.startsWith('Enter the king. ')).toBe(true);
  expect(output).toHaveLength('Enter the king. '.length + 72);

  await page.getByRole('combobox', { name: 'MNIST example' }).selectOption('1');
  await page.getByRole('button', { name: 'Classify digit' }).click();
  await expect(page.locator('#digit-prediction')).toHaveText('Deep network 5 · Linear baseline 6');
  await expect(page.locator('#digit-confidence > li')).toHaveCount(3);
  await page.getByRole('button', { name: 'Clear pad' }).click();
  await page.getByRole('button', { name: 'Classify digit' }).click();
  await expect(page.locator('#digit-status')).toHaveText('The pad is empty');
});
