import { expect, test } from 'vitest'
import { z } from 'zod'
import { TURN_RESPONSE_SCHEMA } from '../../scripts/pipeline/agent/prompt'
import { toJsonSchema } from '../../scripts/pipeline/json-schema'

test('closes every object and requires every declared property', () => {
  const schema = toJsonSchema(
    z
      .object({
        title: z.string(),
        optional: z.string().optional(),
        nested: z.object({ value: z.number().optional() }).strict(),
      })
      .strict(),
  )

  expect(schema.$schema).toBeUndefined()
  expect(schema).toMatchObject({
    type: 'object',
    additionalProperties: false,
    required: ['title', 'optional', 'nested'],
    properties: {
      nested: {
        type: 'object',
        additionalProperties: false,
        required: ['value'],
      },
    },
  })
})

test('a discriminated union becomes anyOf with closed branches', () => {
  const schema = toJsonSchema(
    z
      .object({
        next: z.discriminatedUnion('action', [
          z.object({ action: z.literal('fetch'), url: z.string() }).strict(),
          z.object({ action: z.literal('finish') }).strict(),
        ]),
      })
      .strict(),
  )

  const next = (schema.properties as Record<string, Record<string, unknown>>).next!
  expect(next.oneOf).toBeUndefined()
  expect(next.anyOf).toHaveLength(2)
  for (const branch of next.anyOf as Array<Record<string, unknown>>) {
    expect(branch.additionalProperties).toBe(false)
  }
})

test('the research schema covers a finish reply with a draft and support', () => {
  const properties = TURN_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>
  expect(TURN_RESPONSE_SCHEMA.required).toEqual(['notes', 'next', 'draft', 'support'])
  expect(properties.draft).toBeDefined()
  expect(properties.support).toBeDefined()
  expect(JSON.stringify(properties.next)).toContain('"finish"')
})
