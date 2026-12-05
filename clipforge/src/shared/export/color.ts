import type { SourceColor } from '../types'

/**
 * Kaynak renk bilgisi → dışa aktarmada BT.709 SDR'ye doğru dönüşüm.
 * Çıktı her zaman BT.709/sınırlı aralık etiketlendiği için, kaynağı farklı (BT.601, BT.2020, HDR, tam aralık)
 * olan videolar dönüştürülmezse renkleri solar/değişir. Standart BT.709 kaynaklara dokunulmaz ('' döner).
 */
const MATRIX: Record<string, string> = { bt709: '709', smpte170m: '170m', bt470bg: '470bg', bt2020nc: '2020_ncl', bt2020c: '2020_cl', smpte240m: '240m' }
const PRIMARIES: Record<string, string> = { bt709: '709', smpte170m: '170m', bt470bg: '470bg', bt470m: '470m', bt2020: '2020', smpte240m: '240m', smpte431: 'smpte431', smpte432: 'smpte432' }
const TRC: Record<string, string> = { bt709: '709', smpte170m: '601', 'bt2020-10': '2020_10', 'bt2020-12': '2020_12', 'smpte2084': '2084', 'arib-std-b67': 'arib-std-b67', 'iec61966-2-1': 'iec61966-2-1', linear: 'linear', gamma22: '470m', gamma28: '470bg' }

export function isHdr(c: SourceColor | undefined): boolean {
  return !!c && (c.transfer === 'smpte2084' || c.transfer === 'arib-std-b67')
}

export function isFullRange(c: SourceColor | undefined, pixelFormat?: string): boolean {
  return c?.range === 'pc' || !!pixelFormat?.startsWith('yuvj')
}

/** Dönüştürme gerekir mi? (renk bilgisi bilinmiyorsa ve tam aralık değilse hayır) */
export function needsColorFix(c: SourceColor | undefined, pixelFormat?: string): boolean {
  if (isHdr(c) || isFullRange(c, pixelFormat)) return true
  if (!c) return false
  const m = c.space && c.space !== 'unknown' && c.space !== 'bt709' && c.space !== 'gbr' && c.space !== 'rgb'
  const p = c.primaries && c.primaries !== 'unknown' && c.primaries !== 'bt709'
  return !!(m || p)
}

/**
 * `[N:v]` ile `[cnN]` arasına konacak filtre zinciri ('' = dönüşüm yok).
 * zscale (libzimg) varsa tam kalite (HDR dahil); yoksa yerel `colorspace` filtresi (HDR hariç).
 */
export function colorFixFilter(c: SourceColor | undefined, pixelFormat: string | undefined, hasZscale: boolean): string {
  if (!needsColorFix(c, pixelFormat)) return ""
  const full = isFullRange(c, pixelFormat)
  const m = c?.space ? MATRIX[c.space] : undefined
  const p = c?.primaries ? PRIMARIES[c.primaries] : undefined
  const t = c?.transfer ? TRC[c.transfer] : undefined
  const rin = full ? 'full' : 'limited'
  if (hasZscale) {
    const inArgs = [m ? `min=${m}` : '', p ? `pin=${p}` : '', t ? `tin=${t}` : '', `rin=${rin}`].filter(Boolean).join(':')
    if (isHdr(c)) {
      // HDR (PQ/HLG) → doğrusal ışık → BT.709 gamut → ton eşleme → SDR BT.709
      return `zscale=${inArgs}:t=linear:npl=100,format=gbrpf32le,zscale=p=709,tonemap=tonemap=hable:desat=0,zscale=t=709:m=709:r=limited,format=yuv420p`
    }
    return `zscale=${inArgs}:t=709:p=709:m=709:r=limited,format=yuv420p`
  }
  // yerel colorspace: yalnızca SDR; giriş özellikleri açıkça verilir
  const cm = (v?: string): string | undefined => ({ '709': 'bt709', '170m': 'smpte170m', '470bg': 'bt470bg', '2020_ncl': 'bt2020', '2020_cl': 'bt2020', '240m': 'smpte240m' } as Record<string, string>)[v ?? '']
  const cp = (v?: string): string | undefined => ({ '709': 'bt709', '170m': 'smpte170m', '470bg': 'bt470bg', '470m': 'bt470m', '2020': 'bt2020', '240m': 'smpte240m' } as Record<string, string>)[v ?? '']
  const ct = (v?: string): string | undefined => ({ '709': 'bt709', '601': 'smpte170m', '2020_10': 'bt2020-10', '2020_12': 'bt2020-12', 'iec61966-2-1': 'srgb' } as Record<string, string>)[v ?? '']
  const ins = [
    `ispace=${cm(m) ?? 'bt709'}`,
    `iprimaries=${cp(p) ?? 'bt709'}`,
    `itrc=${ct(t) ?? 'bt709'}`,
    `irange=${full ? 'pc' : 'tv'}`
  ].join(':')
  return `format=yuv420p,colorspace=space=bt709:primaries=bt709:trc=bt709:range=tv:${ins},format=yuv420p`
}
