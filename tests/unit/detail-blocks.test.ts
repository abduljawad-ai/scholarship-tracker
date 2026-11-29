import { expect, test } from 'vitest'
import { isRenderable } from '../../src/lib/details'

test('known types render, unknown skipped', () => {
  expect(isRenderable({ type: 'heading', heading: 'x' })).toBe(true)
  expect(isRenderable({ type: 'bullets', items: ['a'] })).toBe(true)
  expect(isRenderable({ type: 'chart' } as never)).toBe(false)
})

test('empty or null details render nothing', () => {
  expect(isRenderable(null)).toBe(false)
  expect(isRenderable(undefined)).toBe(false)
})
