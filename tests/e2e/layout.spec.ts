import { expect, test } from '@playwright/test'

test('home renders header and footer', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('contentinfo')).toBeVisible()
})

test('the shared menu carries theme choices on every page', async ({ page }) => {
  for (const path of ['/', '/about/', '/my-applications/']) {
    await page.goto(path)
    const menu = page.locator('.lp-menu')
    const trigger = menu.locator('summary')
    await expect(trigger).toBeVisible()
    await trigger.click()
    await expect(menu).toHaveAttribute('open', '')
    await expect(menu.getByRole('button', { name: 'System' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Light mode' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Dark mode' })).toBeVisible()

    await menu.getByRole('button', { name: 'Dark mode' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')
  }
})

test('new visitors start in light mode even when the OS is dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/about/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('system theme follows the operating system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => localStorage.setItem('theme', 'system'))
  await page.goto('/about/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('home has no horizontal scroll at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
})

test('skip link moves keyboard focus to main', async ({ page }) => {
  await page.goto('/')
  const skipLink = page.getByRole('link', { name: 'Skip to main content' })
  await page.keyboard.press('Tab')
  await expect(skipLink).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
})

test('cross-document view transitions are enabled', async ({ page }) => {
  await page.goto('/')
  const hasRule = await page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules]
        } catch {
          return []
        }
      })
      .some((rule) => rule.cssText.includes('@view-transition')),
  )
  expect(hasRule).toBe(true)
})

test('tapping an internal link prefetches its document', async ({ page }) => {
  await page.goto('/')
  const link = page.locator('a[href="/about/"]').first()
  await link.dispatchEvent('mousedown')
  await expect
    .poll(() => page.locator('link[rel="prefetch"][href*="/about"]').count())
    .toBeGreaterThan(0)
})
