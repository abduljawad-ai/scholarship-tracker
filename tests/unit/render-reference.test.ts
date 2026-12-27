import { expect, test } from 'vitest'
import {
  RENDER_REFERENCE,
  matchRenderLevel,
  renderReferenceText,
  roleClass,
} from '../../src/lib/render-reference'

test('the shared reference names roles, patterns, levels and fallbacks', () => {
  expect(RENDER_REFERENCE.id).toBe('scholarship-render-reference')
  expect(RENDER_REFERENCE.version).toBe(1)
  for (const role of [
    'heroTitle',
    'sectionHeading',
    'subheading',
    'body',
    'muted',
    'label',
    'list',
    'keyValues',
    'table',
    'status',
    'empty',
    'link',
  ]) {
    expect(RENDER_REFERENCE.roles).toHaveProperty(role)
    expect(roleClass(role as keyof typeof RENDER_REFERENCE.roles)).toBe(
      RENDER_REFERENCE.roles[role as keyof typeof RENDER_REFERENCE.roles].class,
    )
  }
  expect(RENDER_REFERENCE.levels.needed.tone).toBe('open')
  expect(RENDER_REFERENCE.levels['less-needed'].tone).toBe('soon')
  expect(RENDER_REFERENCE.levels['not-needed'].tone).toBe('shut')
  expect(RENDER_REFERENCE.blockPatterns.map((pattern) => pattern.id)).toEqual([
    'heading',
    'paragraph',
    'bullets',
    'levels',
    'key-values',
    'table',
    'fallback',
  ])
  expect(JSON.parse(renderReferenceText())).toEqual(RENDER_REFERENCE)
})

test('matchRenderLevel resolves natural status and priority words', () => {
  expect(matchRenderLevel('needed')).toEqual({ id: 'needed', label: 'Needed', tone: 'open' })
  expect(matchRenderLevel('Less needed')).toEqual({
    id: 'less-needed',
    label: 'Less needed',
    tone: 'soon',
  })
  expect(matchRenderLevel('optional')).toMatchObject({ id: 'less-needed', tone: 'soon' })
  expect(matchRenderLevel('not-required')).toMatchObject({ id: 'not-needed', tone: 'shut' })
  expect(matchRenderLevel('Not confirmed')).toMatchObject({
    id: 'not-confirmed',
    tone: 'soon',
  })
  expect(matchRenderLevel('verified')).toMatchObject({ id: 'confirmed', tone: 'open' })
})

test('longer phrases win so negated status words are not read as positive', () => {
  expect(matchRenderLevel('not required')).toMatchObject({ id: 'not-needed', tone: 'shut' })
  expect(matchRenderLevel('not needed')).toMatchObject({ id: 'not-needed', tone: 'shut' })
  expect(matchRenderLevel('not confirmed')).toMatchObject({ id: 'not-confirmed', tone: 'soon' })
  expect(matchRenderLevel('This is not optional')).toMatchObject({ id: 'less-needed' })
  expect(matchRenderLevel('')).toBeNull()
  expect(matchRenderLevel('something unrelated')).toBeNull()
  expect(matchRenderLevel(42)).toBeNull()
})
