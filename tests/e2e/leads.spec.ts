import { expect, test } from '@playwright/test'

test('a lead is a pointer, not a scored listing', async ({ page }) => {
  await page.goto('/leads/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText(/Trust score/i)).toHaveCount(0)
  await expect(page.getByText(/Trust breakdown/i)).toHaveCount(0)

  // A lead carries no deadline and no Apply button.
  await expect(page.locator('time')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Apply/i })).toHaveCount(0)
})

test('leads still live on their own page', async ({ page }) => {
  await page.goto('/leads/')
  await expect(page.locator('[data-testid="lead-card"]').first()).toBeVisible()
})
