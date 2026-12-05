import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cmd } from '@shared/timeline/commands'
import { localizeCaption } from '@shared/timeline/captions'
import { clipDuration, clipEnd, groupMembers, timelineDuration } from '@shared/timeline/model'
import { audioCarriersOf, clipIsMuted, denoiseLevel, mutedState, snapDropTime, snapPoints } from '@shared/timeline/ops'
import { ClipWave } from './ClipWave'
import type { Clip, Track } from '@shared/types'
import { useStore } from '../store'
import { fmt } from './ui'

const ROLE_CLASS: Record<string, string> = { screen: 'screen', webcam: 'webcam', game: 'game', voice: 'voice', mix: 'mix', image: 'image', text: 'text' }

function tickStep(zoom: number): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
  return steps.find((s) => s * zoom >= 72) ?? 600
}

interface DragState {
  mode: 'move' | 'trimL' | 'trimR'
  clip: Clip
  x0: number
  moved: boolean
}

const FADE_STEPS = [0, 0.5, 1, 2, 3, 5]

export function Timeline() {
  const { project, selection, select, playhead, setPlayhead, zoom, setZoom, exec, undo, redo, historyVersion, splitAtPlayhead, deleteSelection, playing, setPlaying, viewMode, setViewMode } = useStore()
  const tl = project.timeline
  const selectedCaptionId = useStore((s) => s.selectedCaptionId)
  const selectedCaptionIds = useStore((s) => s.selectedCaptionIds)
  const activeLane = useStore((s) => s.activeLane)
  const setActiveLane = useStore((s) => s.setActiveLane)
  const [laneMenu, setLaneMenu] = useState<{ x: number; y: number; lane: string } | null>(null)
  const [clipMenu, setClipMenu] = useState<{ x: number; y: number; clipId: string } | null>(null)
  const showAudioLanes = useStore((s) => s.showAudioLanes)
  const ensureWaveform = useStore((s) => s.ensureWaveform)
  // Sol tuşla boş alana basılı tutup sürükleyince kutu içindeki klip/altyazılar toplu seçilir (Shift: mevcut seçime ekle)
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const marqueeRef = useRef<{ x0: number; y0: number; lane: string; additive: boolean; moved: boolean; clickT: number } | null>(null)
  const startMarquee = (e: React.PointerEvent, lane: string) => {
    marqueeRef.current = { x0: e.clientX, y0: e.clientY, lane, additive: e.shiftKey, moved: false, clickT: timeFromEvent(e.clientX) }
    setActiveLane(lane)
    const onMove = (ev: PointerEvent) => {
      const m = marqueeRef.current
      if (!m) return
      if (ev.buttons === 0) return end(ev) // düğme dışarıda bırakıldıysa takılı kalmasın
      if (!m.moved && Math.hypot(ev.clientX - m.x0, ev.clientY - m.y0) < 4) return
      m.moved = true
      setMarquee({ x0: m.x0, y0: m.y0, x1: ev.clientX, y1: ev.clientY })
    }
    const end = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      const m = marqueeRef.current
      marqueeRef.current = null
      setMarquee(null)
      if (!m) return
      const st = useStore.getState()
      if (!m.moved) {
        // tek tıklama: seçimi bırak, oynatma başlığını taşı
        st.select([])
        st.selectCaption(null)
        if (st.viewMode !== 'timeline') st.setViewMode('timeline')
        st.setPlayhead(m.clickT)
        return
      }
      const box = { l: Math.min(m.x0, ev.clientX), r: Math.max(m.x0, ev.clientX), t: Math.min(m.y0, ev.clientY), b: Math.max(m.y0, ev.clientY) }
      const hit = (el: Element) => {
        const r = el.getBoundingClientRect()
        return r.right >= box.l && r.left <= box.r && r.bottom >= box.t && r.top <= box.b
      }
      const clipIds = [...document.querySelectorAll<HTMLElement>('.tl-clip[data-clip-id]')].filter((el) => !el.classList.contains('locked') && hit(el)).map((el) => el.dataset.clipId!)
      const capIds = [...document.querySelectorAll<HTMLElement>('.tl-clip.cap[data-cap-id]')].filter(hit).map((el) => el.dataset.capId!)
      const keep = m.additive ? st.selection : []
      st.select([...new Set([...keep, ...clipIds])])
      useStore.setState({ selectedCaptionId: null, selectedCaptionIds: m.additive ? [...new Set([...st.selectedCaptionIds, ...capIds])] : capIds })
      if (clipIds.length + capIds.length === 0) st.toast('info', 'Kutuda seçilecek öğe yok.')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const openLaneMenu = (e: React.MouseEvent, lane: string) => {
    if ((e.target as HTMLElement).closest('.tl-clip')) return
    e.preventDefault()
    setActiveLane(lane)
    setLaneMenu({ x: e.clientX, y: e.clientY, lane })
  }
  const scrollRef = useRef<HTMLDivElement>(null)
  const focusTrack = useStore((st) => st.focusTrack)
  // yeni eklenen ses katmanı ekranın dışında kalmasın: etiketi görünür alana kaydırılır
  useEffect(() => {
    if (!focusTrack) return
    const t = setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-testid="label-${focusTrack}"]`)?.scrollIntoView({ block: 'nearest' })
      useStore.getState().clearFocusTrack()
    }, 50)
    return () => clearTimeout(t)
  }, [focusTrack])
  const drag = useRef<DragState | null>(null)
  const total = timelineDuration(tl)
  const width = Math.max((total + 20) * zoom, 800)
  const step = tickStep(zoom)
  void historyVersion

  // Satırların (iz) sırası: görünür sıra tl.tracks sırasıdır (V2 üstte)
  // Ses katmanları (A1/A2…) varsayılan GİZLİ: görüntü klibine bağlı ses, klibin üzerinde dalga olarak görünür. Bağımsız ses klipleri olan katman görünür kalır.
  const isHiddenAudio = (t: Track) =>
    t.kind === 'audio' && !showAudioLanes && (t.clips.length === 0 || t.clips.every((c) => !!c.groupId && tl.tracks.some((x) => x.kind !== 'audio' && x.clips.some((v) => v.groupId === c.groupId))))
  const tracks = tl.tracks.filter((t) => !isHiddenAudio(t))
  const selGroups = useMemo(() => {
    const ids = new Set<string>()
    for (const id of selection) for (const m of groupMembers(tl, id)) ids.add(m.id)
    return ids
  }, [selection, tl])

  // görünen kliplerin ses dalgalarını (bir kez) iste
  useEffect(() => {
    for (const t of tl.tracks) for (const c of t.clips) for (const k of audioCarriersOf(tl, [c.id])) ensureWaveform(k.assetId, k.audioStream ?? 0)
  }, [tl, ensureWaveform])

  const timeFromEvent = useCallback((clientX: number) => {
    const el = scrollRef.current!
    const r = el.getBoundingClientRect()
    return Math.max(0, (clientX - r.left + el.scrollLeft) / zoom)
  }, [zoom])

  const snap = (t: number, exclude: string[]): number => {
    const pts = [...snapPoints(tl, exclude), playhead]
    const thr = 8 / zoom
    let best = t
    let bd = thr
    for (const p of pts) {
      const d = Math.abs(p - t)
      if (d < bd) {
        bd = d
        best = p
      }
    }
    return best
  }

  const onClipDown = (e: React.PointerEvent, clip: Clip, track: Track) => {
    e.stopPropagation()
    useStore.getState().setActiveLane(track.id)
    if (track.locked) return select([clip.id])
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const off = e.clientX - rect.left
    const mode: DragState['mode'] = off < 8 ? 'trimL' : off > rect.width - 8 ? 'trimR' : 'move'
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { mode, clip, x0: e.clientX, moved: false }
    if (e.shiftKey) select(selection.includes(clip.id) ? selection.filter((x) => x !== clip.id) : [...selection, clip.id])
    else if (!selection.includes(clip.id)) select([clip.id])
  }

  const onClipMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x0) / zoom
    if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return
    d.moved = true
    const ids = groupMembers(tl, d.clip.id).map((c) => c.id)
    if (d.mode === 'move') {
      let s = d.clip.start + dx
      // başlangıç ya da bitiş kenarı yapışsın
      const a = snap(s, ids)
      const b = snap(s + clipDuration(d.clip), ids) - clipDuration(d.clip)
      s = Math.abs(a - s) <= Math.abs(b - s) ? a : b
      // dikey: aynı türden başka ize bırak
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as HTMLElement).dataset?.laneId) as HTMLElement | undefined
      exec(cmd.move(d.clip.id, Math.max(0, s), under?.dataset.laneId))
    } else if (d.mode === 'trimL') {
      exec(cmd.trimStart(d.clip.id, snap(d.clip.start + dx, ids)))
    } else {
      const assets = useStore.getState().project.assets
      exec(cmd.trimEnd(d.clip.id, snap(clipEnd(d.clip) + dx, ids), (c) => { const a = assets.find((x) => x.id === c.assetId); return !a || a.kind === 'image' ? Infinity : a.durationSec }))
    }
  }

  const onClipUp = () => {
    drag.current = null
  }

  // Cetvel: tıkla / sürükle ile oynatma başlığı
  const scrubFrom = (e: React.PointerEvent) => {
    if (viewMode !== 'timeline') setViewMode('timeline')
    setPlayhead(timeFromEvent(e.clientX))
  }

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))
    }
  }

  // Oynatma başlığı görünür kalsın
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !playing) return
    const x = playhead * zoom
    if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 80)
  }, [playhead, zoom, playing])

  const ticks = useMemo(() => {
    const out: number[] = []
    for (let t = 0; t <= (width / zoom); t += step) out.push(t)
    return out
  }, [width, zoom, step])

  return (
    <section className="timeline" aria-label="Zaman çizelgesi" data-testid="timeline">
      <div className="tl-toolbar">
        <button className="btn sm icon" onClick={undo} disabled={!useStore.getState().canUndo()} title="Geri al (Ctrl+Z)" aria-label="Geri al" data-testid="undo">↶</button>
        <button className="btn sm icon" onClick={redo} disabled={!useStore.getState().canRedo()} title="Yinele (Ctrl+Shift+Z)" aria-label="Yinele" data-testid="redo">↷</button>
        <span className="tl-sep" />
        <button className="btn sm" onClick={splitAtPlayhead} title="Oynatma başlığında böl (S)" data-testid="split">✂ Böl</button>
        <button className="btn sm danger" onClick={(e) => deleteSelection(e.shiftKey)} disabled={selection.length === 0} title="Seçili klibi BAĞLI sesiyle/görüntüsüyle birlikte siler (Delete). Yalnızca seçili klibi silmek için: Shift+Delete" data-testid="delete">Sil</button>
        <button className="btn sm" onClick={() => useStore.getState().selectAllClips()} title="Tüm klipleri seç (Ctrl+A)" data-testid="select-all-clips">Tümünü seç</button>
        <button className="btn sm danger" onClick={() => useStore.getState().clearClips()} title="Tüm katmanlardaki bütün klipleri siler (kilitli izler hariç; Ctrl+Z geri alır)" data-testid="clear-clips">Tümünü sil</button>
        <button className="btn sm" onClick={() => useStore.getState().joinSelected()} title="Seçili klibi hemen sonraki, kaynakta kesintisiz devam eden klibiyle birleştirir" data-testid="join">⇄ Birleştir</button>
        <span className="tl-sep" />
        <button className="btn sm" onClick={() => useStore.getState().cutSilence()} title="Konuşma olmayan sessizlikleri ve ııı/eee gibi dolgu seslerini tek tıkla keser" data-testid="cut-silence-tb">✂ Sessizleri kes</button>
        <button className="btn sm" onClick={() => useStore.getState().closeGaps()} title="Hiçbir izde içerik olmayan boşlukları siler" data-testid="close-gaps">Boşlukları kapat</button>
        <span className="tl-sep" />
        <button className={`btn sm${showAudioLanes ? ' active' : ''}`} onClick={() => useStore.getState().toggleAudioLanes()} title="Ses katmanlarını (A1/A2…) aşağıda ayrı satır olarak göster/gizle. Gizliyken ses, görüntü klibinin üzerinde dalga olarak görünür; seviyesini çizgiyi sürükleyerek ayarlarsınız" data-testid="toggle-audio-lanes">♪ Ses katmanları</button>
        <button className="btn sm" onClick={() => useStore.getState().toggleMuteSelection()} disabled={selection.length === 0} title="Seçili klibin sesini kapatır/açar (M). Video klibi seçiliyse bağlı sesi kapanır; görüntü kalır. Ctrl+Z geri alır" data-testid="mute-clip">{mutedState(tl, selection) === true ? '🔊 Sesi aç' : '🔇 Sesi kapat'}</button>
        <button className="btn sm" onClick={() => useStore.getState().exec(cmd.setFrontLast(!tl.frontLast))} title={tl.frontLast ? 'Şu an: alttaki katman ÖNDE (Video 2, Video 1\'in önünde). Tıklayınca üstteki katman öne geçer' : 'Şu an: üstteki katman ÖNDE (Video 1, Video 2\'nin önünde). Tıklayınca alttaki katman (Video 2) öne geçer'} data-testid="front-order">{tl.frontLast ? '⬇ Alttaki önde' : '⬆ Üstteki önde'}</button>
        {(['in', 'out'] as const).map((w) => {
          const c0 = audioCarriersOf(tl, selection)[0]
          const cur = (w === 'in' ? c0?.fx?.fadeIn : c0?.fx?.fadeOut) ?? 0
          return (
            <select key={w} className="tl-select" disabled={!c0} value={FADE_STEPS.includes(cur) ? cur : -1} onChange={(e) => useStore.getState().setAudioFade(w, Number(e.target.value))} aria-label={w === 'in' ? 'Ses girişi (fade in)' : 'Ses çıkışı (fade out)'} title={w === 'in' ? 'Seçili sesin başını yumuşak açar (fade in)' : 'Seçili sesin sonunu yumuşak kısar (fade out)'} data-testid={`fade-${w}`}>
              <option value={0}>{w === 'in' ? '🔈 Fade in: yok' : '🔉 Fade out: yok'}</option>
              {FADE_STEPS.filter((x) => x > 0).map((x) => <option key={x} value={x}>{w === 'in' ? '🔈 Fade in' : '🔉 Fade out'}: {x} sn</option>)}
              {!FADE_STEPS.includes(cur) && <option value={-1} disabled>{w === 'in' ? 'Fade in' : 'Fade out'}: {cur.toFixed(1)} sn (özel)</option>}
            </select>
          )
        })}
        <button className="btn sm" onClick={() => void useStore.getState().addAudioFile()} title="Bilgisayardan bir ses dosyası (müzik, efekt, anlatım) seçip oynatma başlığının olduğu yere ekler. Ayrı bir ses katmanına girer; sesini klip ayarlarından kısıp açabilirsiniz" data-testid="add-audio">＋ Ses ekle</button>
        <select className="tl-select" title="Çağrı butonunu (abone ol / takip et) oynatma başlığının olduğu yere ekler: yeşil perde şeffaflaşır, buton alttan yükselir ve sesi gelir" value="" onChange={(e) => { const v = e.target.value; e.target.value = ''; if (v) void useStore.getState().addCtaButton(v) }} aria-label="Çağrı butonu ekle" data-testid="cta-add">
          <option value="">＋ Çağrı butonu</option>
          <option value="youtube">YouTube: abone ol</option>
          <option value="tiktok">TikTok: takip et</option>
          <option value="twitter">X (Twitter): takip et</option>
          <option value="instagram">Instagram: takip et</option>
        </select>
        <select className="tl-select" title="Arka plandaki araba, rüzgâr, uğultu gibi sesleri azaltır, sizin sesinize odaklanır. Önizlemede de duyulur (temizlenmiş ses önce arka planda hazırlanır) ve dışa aktarılan videoda uygulanır" value={denoiseLevel(tl) ?? 'off'} onChange={(e) => { const v = e.target.value; exec(cmd.denoise(v === 'off' ? null : (v as 'light' | 'medium' | 'strong'))); if (v === 'off') useStore.getState().toast('success', 'Arka plan sesi geri getirildi.'); else void useStore.getState().prepareDenoise() }} aria-label="Arka plan sesini azalt" data-testid="denoise">
          <option value="off">🔇 Arka ses: kapalı</option>
          <option value="light">🔇 Arka ses: hafif</option>
          <option value="medium">🔇 Arka ses: orta</option>
          <option value="strong">🔇 Arka ses: güçlü</option>
        </select>
        <span className="tl-sep" />
        <button className="btn sm" onClick={() => { setViewMode('timeline'); setPlaying(!playing) }} aria-label="Oynat/duraklat (Space)">{playing ? '⏸' : '▶'} <kbd>Space</kbd></button>
        <span className="tc" style={{ marginLeft: 6 }}>{fmt(playhead, true)}</span>
        <span className="spacer" />
        <label className="row" style={{ gap: 4, marginLeft: 6 }}>
          <span className="hint">🔍</span>
          <input style={{ width: 70 }} type="range" min={Math.log(4)} max={Math.log(400)} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(Number(e.target.value)))} aria-label="Yakınlaştırma" />
        </label>
      </div>
      <div className="tl-body">
        <div className="tl-labels">
          <div style={{ height: 26, borderBottom: '1px solid var(--border)' }} />
          {tracks.map((t) => (
            <div key={t.id} className={`tl-label${activeLane === t.id ? ' active' : ''}`} data-testid={`label-${t.id}`} onPointerDown={() => setActiveLane(t.id)} onContextMenu={(e) => openLaneMenu(e, t.id)}>
              <div className="tn">
                <span>{t.name}</span>
                <span className="row" style={{ gap: 3 }}>
                  {t.placement ? (
                    <button className={t.placement.visible ? '' : 'on'} title={t.placement.visible ? 'Gizle' : 'Göster'} aria-label={`${t.name} ${t.placement.visible ? 'gizle' : 'göster'}`} onClick={() => useStore.getState().toggleLayerVisible(t.id)} data-testid={`vis-${t.id}`}>{t.placement.visible ? 'G' : '⊘'}</button>
                  ) : (
                    <button className={t.muted ? 'on' : ''} title="Sustur" aria-label={`${t.name} sustur`} onClick={() => exec(cmd.track(t.id, { muted: !t.muted }))}>M</button>
                  )}
                  <button className={t.locked ? 'on' : ''} title="Kilitle" aria-label={`${t.name} kilitle`} onClick={() => exec(cmd.track(t.id, { locked: !t.locked }))}>K</button>
                </span>
              </div>
              <span className="hint">{t.id}</span>
            </div>
          ))}
          <div className={`tl-label${activeLane === 'CC' ? ' active' : ''}`} data-testid="label-CC" onPointerDown={() => setActiveLane('CC')} onContextMenu={(e) => openLaneMenu(e, 'CC')}><div className="tn"><span>Altyazı</span></div><span className="hint">CC</span></div>
        </div>
        <div className="tl-scroll" ref={scrollRef} onWheel={onWheel} onPointerDown={(e) => e.target === e.currentTarget && select([])}>
          <div className="tl-content" style={{ width }} onPointerDown={(e) => { if ((e.target as HTMLElement).dataset.laneId || (e.target as HTMLElement).classList.contains('tl-content')) select([]); if ((e.target as HTMLElement).classList.contains('tl-content')) setActiveLane(null) }}>
            <div
              className="tl-ruler"
              data-testid="ruler"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrubFrom(e) }}
              onPointerMove={(e) => e.buttons === 1 && scrubFrom(e)}
            >
              {ticks.map((t) => (
                <div key={t} className="tl-tick" style={{ left: t * zoom }}>{fmt(t)}</div>
              ))}
            </div>
            {tracks.map((t) => (
              <div
                key={t.id}
                className={`tl-lane${activeLane === t.id ? ' active' : ''}`}
                data-lane-id={t.id}
                onContextMenu={(e) => openLaneMenu(e, t.id)}
                data-testid={`lane-${t.id}`}
                onPointerDown={(e) => { if (e.target === e.currentTarget && e.button === 0) startMarquee(e, t.id) }}
                onDragOver={(e) => e.dataTransfer.types.includes('application/x-clipforge-asset') && (e.preventDefault(), e.currentTarget.classList.add('drop'))}
                onDragLeave={(e) => e.currentTarget.classList.remove('drop')}
                onDrop={(e) => {
                  e.currentTarget.classList.remove('drop')
                  const id = e.dataTransfer.getData('application/x-clipforge-asset')
                  if (!id) return
                  e.preventDefault()
                  e.stopPropagation()
                  useStore.getState().addAssetToTrack(id, t.id, { at: snapDropTime(t, timeFromEvent(e.clientX)), withAudio: !e.altKey }) // Alt: videonun sesini ekleme
                }}
              >
                {t.clips.map((c) => (
                  <div
                    key={c.id}
                    data-lane={t.id}
                    className={`tl-clip ${ROLE_CLASS[t.role] ?? ''}${selection.includes(c.id) ? ' sel' : ''}${selGroups.has(c.id) && !selection.includes(c.id) ? ' grp' : ''}${t.locked ? ' locked' : ''}${clipIsMuted(tl, c) ? ' muted' : ''}`}
                    style={{ left: c.start * zoom, width: Math.max(4, clipDuration(c) * zoom) }}
                    title={`${c.label}\nKaynak: ${fmt(c.srcIn)}–${fmt(c.srcOut)}`}
                    data-testid="clip"
                    data-clip-id={c.id}
                    onPointerDown={(e) => onClipDown(e, c, t)}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!selection.includes(c.id)) select([c.id]); setClipMenu({ x: e.clientX, y: e.clientY, clipId: c.id }) }}
                    onPointerMove={onClipMove}
                    onPointerUp={onClipUp}
                    onPointerCancel={onClipUp}
                  >
                    <span className="h l" />
                    <div className="tl-head">
                      <span className="tl-title">{clipIsMuted(tl, c) && <span title="Sesi kapalı" aria-label="Sesi kapalı">🔇 </span>}{c.label}</span>
                      {clipDuration(c) * zoom > 150 && <span className="tl-dur">{fmt(clipDuration(c))}</span>}
                    </div>
                    {(t.kind === 'video' || t.kind === 'audio') && audioCarriersOf(tl, [c.id]).length > 0 && clipDuration(c) * zoom > 24 && <ClipWave clip={c} tl={tl} widthPx={clipDuration(c) * zoom} heightPx={30} />}
                    <span className="h r" />
                  </div>
                ))}
              </div>
            ))}
            <div className={`tl-lane${activeLane === 'CC' ? ' active' : ''}`} data-testid="lane-CC" onContextMenu={(e) => openLaneMenu(e, 'CC')} onPointerDown={(e) => { if (e.target === e.currentTarget && e.button === 0) startMarquee(e, 'CC') }}>
              {tl.captions.map((c) => (
                <div key={c.id} className={`tl-clip cap${selectedCaptionId === c.id || selectedCaptionIds.includes(c.id) ? ' sel' : ''}`} style={{ left: c.start * zoom, width: Math.max(4, (c.end - c.start) * zoom), cursor: 'pointer' }} title={`${localizeCaption(c, tl.captionLang).text}\n(tıkla: seç ve önizlemede göster)`} onPointerDown={(e) => { e.stopPropagation(); useStore.getState().selectCaption(c.id, true); useStore.getState().setActiveLane('CC') }} data-cap-id={c.id} data-testid="cap-clip">{localizeCaption(c, tl.captionLang).text}</div>
              ))}
            </div>
            <div className="tl-playhead" style={{ left: playhead * zoom }} data-testid="playhead" />
          </div>
        </div>
      </div>
      {marquee && <div className="marquee" style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} data-testid="marquee" />}
      {laneMenu && <LaneMenu menu={laneMenu} onClose={() => setLaneMenu(null)} />}
      {clipMenu && <ClipMenu menu={clipMenu} onClose={() => setClipMenu(null)} />}
    </section>
  )
}

/** Katman bağlam menüsü: yalnızca o katmandaki öğeleri seçer / siler (geri alınabilir) */
function LaneMenu({ menu, onClose }: { menu: { x: number; y: number; lane: string }; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const tl = useStore((s) => s.project.timeline)
  const track = tl.tracks.find((t) => t.id === menu.lane)
  const name = menu.lane === 'CC' ? 'Altyazı' : (track?.name ?? menu.lane)
  const count = menu.lane === 'CC' ? tl.captions.length : (track?.clips.length ?? 0)
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close)
    }
  }, [onClose])
  return (
    <div className="ctx-menu" ref={ref} style={{ left: menu.x, top: menu.y }} role="menu" data-testid="lane-menu">
      <div className="hint" style={{ padding: '4px 10px' }}>{name} katmanı · {count} öğe</div>
      <button role="menuitem" data-testid="lane-select-all" disabled={count === 0} onClick={() => { onClose(); useStore.getState().selectLane(menu.lane) }}>Bu katmandaki tümünü seç <kbd>Ctrl+A</kbd></button>
      <button role="menuitem" data-testid="lane-delete-all" disabled={count === 0} onClick={() => { onClose(); useStore.getState().deleteLane(menu.lane) }}>Bu katmandaki hepsini sil</button>
    </div>
  )
}

/** Klibe sağ tık menüsü: sesi kapat/aç, sesi görüntüden ayır, sesi sil (görüntü kalır), klibi sil */
function ClipMenu({ menu, onClose }: { menu: { x: number; y: number; clipId: string }; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const tl = useStore((s) => s.project.timeline)
  const exec = useStore((s) => s.exec)
  const toast = useStore((s) => s.toast)
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close)
    }
  }, [onClose])
  const clip = tl.tracks.flatMap((t) => t.clips).find((c) => c.id === menu.clipId)
  const track = tl.tracks.find((t) => t.id === clip?.trackId)
  if (!clip || !track) return null
  const carriers = audioCarriersOf(tl, [clip.id])
  const isVideo = track.kind === 'video'
  const linked = carriers.filter((c) => c.groupId && c.id !== clip.id)
  const ms = mutedState(tl, [clip.id])
  return (
    <div className="ctx-menu" ref={ref} style={{ left: menu.x, top: menu.y }} role="menu" data-testid="clip-menu">
      <div className="hint" style={{ padding: '4px 10px', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>{clip.label}</div>
      <button role="menuitem" data-testid="cm-mute" disabled={ms === 'none'} onClick={() => { onClose(); exec(cmd.mute([clip.id])) }}>{ms === true ? '🔊 Sesi aç' : '🔇 Sesi kapat'} <kbd>M</kbd></button>
      <button role="menuitem" data-testid="cm-detach" disabled={!isVideo || linked.length === 0} title="Ses, görüntüden ayrı bir ses katmanına geçer; ikisi artık bağımsız taşınır/silinir" onClick={() => { onClose(); exec(cmd.detachAudio(clip.id)); toast('success', 'Ses görüntüden ayrıldı: aşağıdaki ses katmanında kendi başına duruyor.') }}>Sesi görüntüden ayır</button>
      <button role="menuitem" data-testid="cm-remove-audio" disabled={carriers.length === 0} title="Sesi siler, görüntü kalır (Ctrl+Z geri alır)" onClick={() => { onClose(); exec(cmd.removeAudio(clip.id)); toast('success', isVideo ? 'Ses silindi, görüntü kaldı.' : 'Ses klibi silindi.') }}>Sesi sil (görüntü kalır)</button>
      <button role="menuitem" data-testid="cm-delete" className="danger" onClick={() => { onClose(); useStore.getState().select([clip.id]); useStore.getState().deleteSelection() }}>Klibi sil</button>
    </div>
  )
}
