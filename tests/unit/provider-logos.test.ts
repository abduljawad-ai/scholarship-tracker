import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { getProviderLogo, loadProviderLogos } from '../../src/lib/provider-logos'

const root = process.cwd()
const manifest = loadProviderLogos()

function magic(file: string): string {
  const bytes = readFileSync(join(root, 'public', file))
  const head = bytes.subarray(0, 1024).toString('latin1')
  if (head.includes('<svg')) return 'svg'
  if (head.startsWith('\x89PNG')) return 'png'
  if (head.startsWith('\xFF\xD8')) return 'jpeg'
  if (head.startsWith('RIFF')) return 'webp'
  return 'unknown'
}

function pngOrJpegSize(file: string): { width: number; height: number } | null {
  const bytes = readFileSync(join(root, 'public', file))
  if (bytes.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1
        continue
      }
      const marker = bytes[offset + 1]!
      const length = bytes.readUInt16BE(offset + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) }
      }
      offset += 2 + length
    }
  }
  return null
}

describe('provider logos manifest', () => {
  test('has at least one logo and one provider mapping', () => {
    expect(Object.keys(manifest.logos).length).toBeGreaterThan(0)
    expect(Object.keys(manifest.providers).length).toBeGreaterThan(0)
  })

  test('every file exists, is non-empty and matches its declared format', () => {
    for (const [id, logo] of Object.entries(manifest.logos)) {
      expect(logo.file, id).toMatch(/^\/logos\/providers\/[a-z0-9-]+\.(svg|png|jpe?g|webp)$/)
      expect(statSync(join(root, 'public', logo.file)).size, id).toBeGreaterThan(0)
      expect(magic(logo.file), id).toBe(logo.format)
    }
  })

  test('raster logos are not tiny favicons (at least 32px on the short side)', () => {
    for (const [id, logo] of Object.entries(manifest.logos)) {
      if (logo.format === 'svg' || logo.format === 'webp') continue
      const size = pngOrJpegSize(logo.file)
      expect(size, id).not.toBeNull()
      expect(Math.min(size!.width, size!.height), id).toBeGreaterThanOrEqual(32)
    }
  })

  test('every entry records an https source page, asset and checked date', () => {
    for (const [id, logo] of Object.entries(manifest.logos)) {
      expect(logo.sourcePage, id).toMatch(/^https:\/\//)
      expect(logo.sourceAsset, id).toMatch(/^https:\/\//)
      expect(logo.checked, id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  test('a logo tone, when set, is light or dark', () => {
    for (const [id, logo] of Object.entries(manifest.logos)) {
      if ('tone' in logo) expect(['light', 'dark'], id).toContain(logo.tone)
    }
  })

  test('every provider key resolves to a defined logo id', () => {
    for (const [provider, id] of Object.entries(manifest.providers)) {
      expect(manifest.logos[id], provider).toBeDefined()
      expect(getProviderLogo(provider)?.id).toBe(id)
    }
  })

  test('an unknown provider resolves to null', () => {
    expect(getProviderLogo('Not A Real Provider')).toBeNull()
  })
})
