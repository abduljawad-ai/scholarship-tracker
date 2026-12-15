import { describe, expect, test } from 'vitest'
import { signalsOf, textOf, titleOf } from '../../scripts/source-health'

describe('source health reading', () => {
  test('textOf drops scripts, styles and tags', () => {
    const html = `<html><head><style>.a{color:red}</style><script>var x = 1</script></head>
      <body><h1>Rahmat&nbsp;Card</h1><p>Rs 100,000 for a widow</p></body></html>`
    expect(textOf(html)).toBe('Rahmat Card Rs 100,000 for a widow')
  })

  test('titleOf trims and decodes the page title', () => {
    expect(titleOf('<title> Rahmat Card Program &#8211; Punjab Portal </title>')).toBe(
      'Rahmat Card Program – Punjab Portal',
    )
    expect(titleOf('<html><body>no title</body></html>')).toBeNull()
  })

  test('signalsOf names the three rules a source must state', () => {
    expect(signalsOf('An interest-free loan of PKR 500,000 for a permanent resident of Punjab. Apply at the portal.')).toEqual(['M', 'E', 'A'])
  })

  test('a page with only a benefit states only the benefit', () => {
    expect(signalsOf('The government announced a cash grant of Rs 10,000 per family.')).toEqual(['M'])
  })

  test('a page with no rule words has no signals', () => {
    expect(signalsOf('Contact the office for details.')).toEqual([])
  })
})
