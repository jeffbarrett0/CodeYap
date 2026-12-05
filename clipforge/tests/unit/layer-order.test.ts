import { describe, expect, it } from 'vitest'
import { deleteClip, moveClip, splitClip } from '../../src/shared/timeline/ops'
import { cmd } from '../../src/shared/timeline/commands'
import { clipForTrack, clipsForVideoWithAudio } from '../../src/shared/timeline/create'
import { createDefaultTimeline, drawOrder } from '../../src/shared/timeline/model'
import type { MediaAsset, Timeline } from '../../src/shared/types'

const asset = { id: 'a1', name: 'v.mp4', path: '/v.mp4', kind: 'video', durationSec: 60, width: 1920, height: 1080, fps: 30, audioStreams: [{ index: 0, label: 'Ses' }], audioMap: { mix: 0 }, role: undefined } as unknown as MediaAsset

function withVideo(tl: Timeline, trackId: string, at = 0): Timeline {
  const r = clipsForVideoWithAudio(asset, tl.tracks.find((t) => t.id === trackId)!, tl.tracks, { at })
  if ('error' in r) throw new Error(r.error)
  return cmd.addClips(r.items, 'x').do(tl)
}

describe('katman sırası ve izler arası taşıma', () => {
  it('SESİ OLAN (bağlı) video Video 1\'den Video 2\'ye dikey taşınır; sesi ses izinde kalır, grup bozulmaz', () => {
    let tl = createDefaultTimeline({ frontLast: true })
    tl = withVideo(tl, 'V1', 5)
    const v = tl.tracks.find((t) => t.id === 'V1')!.clips[0]
    const out = moveClip(tl, v.id, 8, 'V2')
    expect(out.tracks.find((t) => t.id === 'V1')!.clips).toHaveLength(0)
    const moved = out.tracks.find((t) => t.id === 'V2')!.clips[0]
    expect(moved.start).toBeCloseTo(8, 5)
    const audio = out.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips)[0]
    expect(audio.groupId).toBe(moved.groupId)
    expect(audio.start).toBeCloseTo(8, 5) // yatay kayma bağlı sese de uygulanır
    // ses klibi görüntü izine taşınamaz
    expect(moveClip(tl, tl.tracks.flatMap((t) => t.clips).find((c) => c.audioStream !== undefined)!.id, 5, 'V2')).toBe(tl)
  })

  it('Video 2 Video 1\'in ÖNÜNDE (frontLast): çizim sırası alttan üste V1 → V2 → V3; çağrı butonu hep en önde; eski mod tersi', () => {
    const tl = createDefaultTimeline({ frontLast: true })
    const ids = drawOrder(tl).filter((t) => t.kind === 'video').map((t) => t.id)
    expect(ids).toEqual(['V1', 'V2', 'V3']) // son = en önde
    const old = createDefaultTimeline()
    expect(drawOrder(old).filter((t) => t.kind === 'video').map((t) => t.id)).toEqual(['V3', 'V2', 'V1']) // eski: V1 en önde
    const withCta = cmd.addTrack({ id: 'CTAV', name: 'b', kind: 'video', role: 'screen' }).do(tl)
    expect(drawOrder(withCta).filter((t) => t.kind !== 'audio').at(-1)!.id).toBe('CTAV')
  })

  it('yeni görsel katman frontLast modunda en öne (ses katmanlarından önce) eklenir; katman sırası düğmesi bayrağı çevirir', () => {
    const tl = createDefaultTimeline({ frontLast: true })
    const t2 = cmd.addTrack({ id: 'L9', name: 'Yeni', kind: 'video', role: 'screen' }).do(tl)
    expect(drawOrder(t2).filter((t) => t.kind !== 'audio').at(-1)!.id).toBe('L9')
    expect(cmd.setFrontLast(false).do(tl).frontLast).toBe(false)
  })

  it('şarkı senaryosu: video bölünüp ortadaki parça silinince BAĞLI SESİ de gider (ses katmanında artakalmaz)', () => {
    let tl = createDefaultTimeline({ frontLast: true })
    tl = withVideo(tl, 'V2', 0)
    const v = () => tl.tracks.find((t) => t.id === 'V2')!.clips
    tl = splitClip(tl, v()[0].id, 25)
    tl = splitClip(tl, v().find((c) => c.start >= 25)!.id, 50)
    const mid = v().find((c) => Math.abs(c.start - 25) < 1e-6)!
    tl = deleteClip(tl, mid.id) // varsayılan: bağlı grup birlikte
    expect(v().map((c) => Math.round(c.start))).toEqual([0, 50])
    const audio = tl.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).map((c) => Math.round(c.start)).sort((a, b) => a - b)
    expect(audio).toEqual([0, 50]) // 25–50 arası ses YOK
  })
})
