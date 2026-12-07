// Official provider marks, hand-reviewed and stored locally.
//
// The manifest is the only source of truth: a provider without an entry keeps
// the initials badge. Nothing is fetched at runtime.
import manifestData from '../data/provider-logos.json'

export type ProviderLogoFormat = 'svg' | 'png' | 'jpeg' | 'webp'

export interface ProviderLogo {
  id: string
  file: string
  format: ProviderLogoFormat
  sourcePage: string
  sourceAsset: string
  checked: string
}

export interface ProviderLogosManifest {
  logos: Record<string, Omit<ProviderLogo, 'id'>>
  providers: Record<string, string>
}

const manifest = manifestData as ProviderLogosManifest

export function loadProviderLogos(): ProviderLogosManifest {
  return manifest
}

export function getProviderLogo(provider: string): ProviderLogo | null {
  const id = manifest.providers[provider]
  if (!id) return null
  const logo = manifest.logos[id]
  if (!logo) return null
  return { id, ...logo }
}
