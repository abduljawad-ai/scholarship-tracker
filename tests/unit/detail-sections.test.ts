import { describe, expect, test } from 'vitest'
import {
  buildEligibilityRows,
  fieldLabel,
  hasGuideContent,
  nationalityLabel,
  summarizeFields,
} from '../../src/lib/detail'

describe('buildEligibilityRows', () => {
  test('keeps only the requirement facts that exist, in reading order', () => {
    expect(
      buildEligibilityRows({
        nationalities: ['PK'],
        ageMax: 30,
        minDegree: 'bachelor',
        minMarks: null,
        englishTest: 'IELTS',
        experienceYears: null,
        other: [],
      }),
    ).toEqual([
      { label: 'Maximum age', value: '30 or under' },
      { label: 'Minimum degree', value: "Bachelor's" },
      { label: 'English test', value: 'IELTS' },
    ])
  })

  test('returns every requirement fact when all are present', () => {
    expect(
      buildEligibilityRows({
        nationalities: [],
        ageMax: 25,
        minDegree: 'master',
        minMarks: '60%',
        englishTest: 'IELTS 6.5',
        experienceYears: 2,
        other: [],
      }),
    ).toEqual([
      { label: 'Maximum age', value: '25 or under' },
      { label: 'Minimum degree', value: "Master's" },
      { label: 'Minimum marks', value: '60%' },
      { label: 'English test', value: 'IELTS 6.5' },
      { label: 'Experience', value: '2 years' },
    ])
  })

  test('returns an empty list when no requirement facts exist', () => {
    expect(
      buildEligibilityRows({
        nationalities: [],
        ageMax: null,
        minDegree: null,
        minMarks: null,
        englishTest: null,
        experienceYears: null,
        other: [],
      }),
    ).toEqual([])
  })
})

describe('nationalityLabel', () => {
  test('turns an ISO code into the country a student recognises', () => {
    expect(nationalityLabel('PK')).toBe('Pakistan')
    expect(nationalityLabel('us')).toBe('United States')
  })

  test('keeps a written label and names the open-to-any case', () => {
    expect(nationalityLabel('Pakistan')).toBe('Pakistan')
    expect(nationalityLabel('any')).toBe('Any nationality')
  })
})

describe('fieldLabel', () => {
  test('expands the short all/various values into a readable phrase', () => {
    expect(fieldLabel('all')).toBe('All fields')
    expect(fieldLabel('Various')).toBe('Various fields')
    expect(fieldLabel('Engineering')).toBe('Engineering')
  })
})

describe('summarizeFields', () => {
  test('splits a long list at the limit', () => {
    expect(summarizeFields(['A', 'B', 'C', 'D', 'E', 'F', 'G'], 6)).toEqual({
      visible: ['A', 'B', 'C', 'D', 'E', 'F'],
      hidden: ['G'],
    })
  })

  test('uses a six-item default limit and keeps short lists whole', () => {
    expect(summarizeFields(['A', 'B'])).toEqual({ visible: ['A', 'B'], hidden: [] })
    expect(summarizeFields(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toEqual({
      visible: ['A', 'B', 'C', 'D', 'E', 'F'],
      hidden: ['G'],
    })
  })
})

describe('hasGuideContent', () => {
  test('is false only when every guide list is empty', () => {
    expect(hasGuideContent({ steps: [], documents: [], tips: [], timeline: [] })).toBe(false)
  })

  test('is true for any guide list with content', () => {
    expect(hasGuideContent({ steps: [], documents: [], tips: [], timeline: ['Result in June'] })).toBe(true)
    expect(hasGuideContent({ steps: ['Apply'], documents: [], tips: [], timeline: [] })).toBe(true)
    expect(hasGuideContent({ steps: [], documents: ['CNIC'], tips: [], timeline: [] })).toBe(true)
    expect(hasGuideContent({ steps: [], documents: [], tips: ['Ask early'], timeline: [] })).toBe(true)
  })
})
