import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { importMedia } from '../../src/main/media/import'
import { runExport } from '../../src/main/export'
import { createDefaultTimeline, newId, TRACK_IDS } from '@shared/timeline/model'
import * as ops from '@shared/timeline/ops'
import { optionsFromPreset } from '@shared/export/presets'
import { needsColorFix } from '@shared/export/color'
import type { MediaAsset } from '@shared/types'
import { ffmpegAvailable, FFMPEG, tools } from './ffmpeg-fixtures'

const d = ffmpegAvailable() ? describe : describe.skip
let root = ''
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'cf-color-'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Kaynağı düz renk (sRGB) olarak, verilen renk özellikleriyle üretir */
function makeSource(name: string, vf: string, enc: string[]): string {
  const out = join(root, name)
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x4080C0:s=640x360:r=30:d=2,format=rgb24', '-vf', `setparams=colorspace=gbr:color_primaries=bt709:color_trc=bt709:range=pc,${vf}`, ...enc, '-an', out])
  return out
}
/** ortadaki pikselin sRGB/BT.709 değeri (çıktı BT.709 sınırlı etiketli) */
function pixel(file: string): number[] {
  const buf = execFileSync(FFMPEG, ['-v', 'error', '-ss', '0.5', '-i', file, '-frames:v', '1', '-vf', 'crop=2:2:960:540,scale=1:1:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24', '-f', 'rawvideo', '-'])
  return [...buf]
}
async function exportOf(src: string): Promise<{ out: string; asset: MediaAsset }> {
  const asset = await importMedia(src, tools, join(root, 'data'))
  const clip = { id: newId('clip'), trackId: TRACK_IDS.screen, assetId: asset.id, start: 0, srcIn: 0, srcOut: 1.5, volume: 1, label: 'k' }
  const tl = ops.addClip(createDefaultTimeline(), TRACK_IDS.screen, clip)
  const out = join(root, `out-${newId('o')}.mp4`)
  await runExport({ name: 'k', timeline: tl, assets: [asset], options: optionsFromPreset('youtube', { encoderPreset: 'ultrafast', crf: 23 }), range: { start: 0, end: 1.5 }, outputPath: out }, tools)
  return { out, asset }
}
const close = (a: number[], b: number[], tol = 6) => a.every((v, i) => Math.abs(v - b[i]) <= tol)

d('dışa aktarma rengi kaynakla aynı kalır', () => {
  it('BT.709 kaynak: dönüşüm yok, renk aynı', async () => {
    const src = makeSource('709.mp4', 'zscale=m=709:p=709:t=709:r=limited,format=yuv420p', ['-c:v', 'libx264', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'])
    const { out, asset } = await exportOf(src)
    expect(needsColorFix(asset.color, asset.pixelFormat)).toBe(false)
    expect(close(pixel(out), [0x40, 0x80, 0xc0])).toBe(true)
  })
  it('BT.601 kaynak: renk korunur', async () => {
    const src = makeSource('601.mp4', 'zscale=m=170m:p=170m:t=601:r=limited,format=yuv420p', ['-c:v', 'libx264', '-colorspace', 'smpte170m', '-color_primaries', 'smpte170m', '-color_trc', 'smpte170m', '-color_range', 'tv'])
    const { out, asset } = await exportOf(src)
    expect(needsColorFix(asset.color, asset.pixelFormat)).toBe(true)
    expect(close(pixel(out), [0x40, 0x80, 0xc0])).toBe(true)
  })
  it('tam aralık (yuvj) kaynak: renk korunur', async () => {
    const src = makeSource('full.mp4', 'zscale=m=709:p=709:t=709:r=full,format=yuvj420p', ['-c:v', 'libx264', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'pc'])
    const { out } = await exportOf(src)
    expect(close(pixel(out), [0x40, 0x80, 0xc0])).toBe(true)
  })
  it('HDR (HLG, BT.2020, 10 bit) kaynak: SDR\'ye çevrilir', async () => {
    const src = makeSource('hlg.mp4', 'zscale=t=arib-std-b67:m=2020_ncl:p=2020:r=limited,format=yuv420p10le', ['-c:v', 'libx264', '-profile:v', 'high10', '-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-color_range', 'tv'])
    const { out, asset } = await exportOf(src)
    expect(asset.color?.transfer).toBe('arib-std-b67')
    const hdrOut = pixel(out)
    // ton eşleme sonrası renk tonu (oranlar) korunur; dönüşümsüz olsaydı BT.2020 kanalları yanlış okunur (kırmızı fazla)
    expect(Math.abs(hdrOut[0] / hdrOut[2] - 1 / 3)).toBeLessThan(0.08)
    expect(Math.abs(hdrOut[1] / hdrOut[2] - 2 / 3)).toBeLessThan(0.08)
  })
})
