import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Session, makeService, waitTask } from '../../src/cli/session'
import { optionsFromPreset } from '../../src/shared/export/presets'
import { cmd } from '../../src/shared/timeline/commands'
import { clipForTrack } from '../../src/shared/timeline/create'
import { timelineDuration } from '../../src/shared/timeline/model'

const ffm = require('ffmpeg-static') as string
const tmp = mkdtempSync(join(tmpdir(), 'cf-addaudio-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('Ses ekle: eklenen ses dışa aktarılan videoda DUYULUR', () => {
  it('sessiz video + eklenen 880 Hz ses katmanı → çıktıda ses var; geri alma tek adım', async () => {
    const vid = join(tmp, 'sessiz.mp4')
    const wav = join(tmp, 'muzik.wav')
    execFileSync(ffm, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vid])
    execFileSync(ffm, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=4', '-ar', '48000', wav])
    const env = { userDataDir: join(tmp, 'ud') }
    const svc = await makeService(env)
    const s = await Session.create(join(tmp, 'p.clipforge'), 'p', svc)
    for (const id of svc.importMedia([vid, wav])) await waitTask(svc, id, 'içe aktarma')
    const assets = [...svc.assets.values()]
    const v = assets.find((a) => a.path === vid)!
    const m = assets.find((a) => a.path === wav)!
    s.project = { ...s.project, assets: [v, m] }
    const { clipsForVideoWithAudio } = await import('../../src/shared/timeline/create')
    const r = clipsForVideoWithAudio(v, s.timeline.tracks.find((t) => t.id === 'V1')!, s.timeline.tracks, { at: 0 })
    if ('error' in r) throw new Error(r.error)
    s.apply(cmd.addClips(r.items, 'v'))
    const c = clipForTrack(m, { id: 'AM', kind: 'audio', role: 'mix' }, { at: 1, duration: m.durationSec })
    if ('error' in c) throw new Error(c.error)
    s.apply(cmd.addAudioClip({ id: 'AM', name: 'Eklenen ses' }, c.clip))
    expect(s.timeline.tracks.some((t) => t.id === 'AM' && t.clips.length === 1)).toBe(true)
    const out = join(tmp, 'cikti.mp4')
    const options = optionsFromPreset('youtube')
    const id = svc.exportStart({ fast: true, name: 'ses', timeline: { ...s.timeline, aspect: options.aspect }, assets: s.project.assets, options, range: { start: 0, end: timelineDuration(s.timeline) }, outputPath: out })
    await waitTask(svc, id, 'dışa aktarma')
    expect(existsSync(out)).toBe(true)
    // eklenen sesin çaldığı bölüm (1–5 sn) duyulur; ilk saniye sessiz
    const mean = (ss: number, t: number) => {
      const r2 = spawnSync(ffm, ['-v', 'info', '-ss', String(ss), '-t', String(t), '-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' })
      return Number(/mean_volume: (-?[\d.]+) dB/.exec(r2.stderr)?.[1])
    }
    expect(mean(1.5, 2)).toBeGreaterThan(-40)
    expect(mean(0, 0.8)).toBeLessThan(-60)
  }, 180_000)

  it('Fade in / fade out: eklenen sesin başı yumuşak açılır, sonu yumuşak kısılır (dışa aktarmada)', async () => {
    const vid = join(tmp, 'sessiz.mp4')
    const wav = join(tmp, 'muzik.wav')
    const env = { userDataDir: join(tmp, 'ud') }
    const svc = await makeService(env)
    const s = await Session.create(join(tmp, 'fade.clipforge'), 'fade', svc)
    for (const id of svc.importMedia([vid, wav])) await waitTask(svc, id, 'içe aktarma')
    const assets = [...svc.assets.values()]
    const v = assets.find((a) => a.path === vid)!
    const m = assets.find((a) => a.path === wav)!
    s.project = { ...s.project, assets: [v, m] }
    const { clipsForVideoWithAudio } = await import('../../src/shared/timeline/create')
    const r = clipsForVideoWithAudio(v, s.timeline.tracks.find((t) => t.id === 'V1')!, s.timeline.tracks, { at: 0 })
    if ('error' in r) throw new Error(r.error)
    s.apply(cmd.addClips(r.items, 'v'))
    const c = clipForTrack(m, { id: 'AM', kind: 'audio', role: 'mix' }, { at: 1, duration: m.durationSec })
    if ('error' in c) throw new Error(c.error)
    s.apply(cmd.addAudioClip({ id: 'AM', name: 'Eklenen ses' }, c.clip))
    s.apply(cmd.batchUpdate([{ id: c.clip.id, patch: { fx: { fadeIn: 2, fadeOut: 1.5 } } }]))
    const out = join(tmp, 'fade.mp4')
    const options = optionsFromPreset('youtube')
    const id = svc.exportStart({ fast: true, name: 'fade', timeline: { ...s.timeline, aspect: options.aspect }, assets: s.project.assets, options, range: { start: 0, end: timelineDuration(s.timeline) }, outputPath: out })
    await waitTask(svc, id, 'dışa aktarma')
    const mean = (ss: number, t: number) => Number(/mean_volume: (-?[\d.]+) dB/.exec(spawnSync(ffm, ['-v', 'info', '-ss', String(ss), '-t', String(t), '-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)?.[1])
    const start = mean(1, 0.4) // fade in başı: çok kısık
    const mid = mean(2.8, 1) // ortası: tam ses
    const end = mean(4.6, 0.4) // fade out sonu: kısık
    expect(mid - start).toBeGreaterThan(10)
    expect(mid - end).toBeGreaterThan(8)
  }, 180_000)
})
