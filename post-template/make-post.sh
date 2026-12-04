#!/usr/bin/env bash
# Kullanim: ./make-post.sh -> sablon render + klibi yuvarlak kose maskeyle yerlestir -> post.mp4
# Istege bagli (gonderiye ozel, ortam degiskeni):
#   LOOPS=2        klip 2 kez oynasin
#   MUSIC=tension  klibin sesi yerine kullanicinin verdigi gerilim muzigi (tension-music.mp3, orijinalin 10. saniyesinden baslar)
#   MUSIC=synth    sentezlenmis gerilim muzigi (yedek)   |   MUSIC=dosya.mp3  baska bir muzik
#   CLIP_AUDIO_DB=12  (MUSIC ile birlikte) klibin kendi sesi SILINMEZ, muzigin 12 dB altinda (kisik) karisir ('sesi kis' denince)
#   MUSIC=none     klibin sesi tamamen silinir (sessiz video; buton/gecis sesleri yine calar)
set -euo pipefail
cd "$(dirname "$0")"
# klibin en-boy orani: video alani buna gore sekillenir
AR=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 clip.mp4 | awk -F, '{printf "%.4f", $1/$2}')
VIDEO_AR=$AR node render.js
read -r VX VY VW VH < <(python3 -c "import json;v=json.load(open('layout.json'))['video'];print(v['x'],v['y'],v['w'],v['h'])")

LOOPS=${LOOPS:-1}
# Klibe HER gonderide uygulanan gorsel ayar (editor olceginde +8 / +8). Yazi ve profil alani etkilenmez.
CONTRAST=${CONTRAST:-8}; SHARPNESS=${SHARPNESS:-8}
CONTRAST_F=$(python3 -c "print(round(1+$CONTRAST/100,3))")      # +8 -> x1.08
SHARP_AMT=$(python3 -c "print(round($SHARPNESS*0.05,2))")      # +8 -> unsharp miktari 0.40 (5x5)
CD=$(ffprobe -v error -show_entries format=duration -of csv=p=0 clip.mp4)
DURV=$(python3 -c "print(round($CD*$LOOPS,3))")

lufs() { ffmpeg -hide_banner -nostats -i "$1" -vn -af ebur128=framelog=quiet -f null - 2>&1 | awk '/^ *I:/{v=$2} END{print v}'; }
INPUTS=(-loop 1 -i .build/base.png -stream_loop $((LOOPS-1)) -i clip.mp4 -loop 1 -i .build/mask.png)
AFILTER=""; AMAP="1:a"
if [ "${MUSIC:-}" = "none" ]; then
  INPUTS+=(-f lavfi -i anullsrc=r=48000:cl=stereo)
  AFILTER=";[3:a]atrim=0:${DURV},asetpts=PTS-STARTPTS[am]"
  AMAP="[am]"
  echo "Ses: tamamen sessiz" >&2
elif [ -n "${MUSIC:-}" ]; then
  if [ "$MUSIC" = "tension" ]; then MFILE=tension-music.mp3
  elif [ "$MUSIC" = "synth" ]; then ./make-music.sh "$DURV" .build/music.wav; MFILE=.build/music.wav
  else MFILE="$MUSIC"; fi
  TARGET=-16                                   # muzik, ortalama bu ses seviyesine (LUFS) getirilir
  G=$(python3 -c "print(round($TARGET-float('$(lufs "$MFILE")'),2))")
  echo "Muzik: ${MFILE} | kazanc ${G} dB (hedef ${TARGET} LUFS)" >&2
  INPUTS+=(-i "$MFILE")
  AFILTER=";[3:a]apad,atrim=0:${DURV},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.1,volume=${G}dB,alimiter=limit=0.89,afade=t=out:st=$(python3 -c "print(max(0,$DURV-0.3))"):d=0.3[am]"
  AMAP="[am]"
  if [ -n "${CLIP_AUDIO_DB:-}" ]; then      # klibin kendi sesi: once -16 LUFS'a esitlenir, sonra CLIP_AUDIO_DB kadar kisilir, muzige karistirilir
    GC=$(python3 -c "
l=float('$(lufs clip.mp4)'); print(round(($TARGET-l if l>-60 else 0)-$CLIP_AUDIO_DB,2))")
    echo "Klip sesi: ${GC} dB (muzigin ${CLIP_AUDIO_DB} dB altinda)" >&2
    AFILTER+=";[1:a]aresample=48000,volume=${GC}dB[ca];[am][ca]amix=inputs=2:normalize=0:duration=first:dropout_transition=0,alimiter=limit=0.89[amx]"
    AMAP="[amx]"
  fi
fi

ffmpeg -y -v error "${INPUTS[@]}" -filter_complex \
"[2:v]scale=${VW}:${VH},format=gray[m];\
[1:v]scale=${VW}:${VH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${VW}:${VH},eq=contrast=${CONTRAST_F},unsharp=5:5:${SHARP_AMT}:5:5:0,fps=30,format=yuva420p[vv];\
[vv][m]alphamerge[va];[0:v][va]overlay=${VX}:${VY}:shortest=1,format=yuv420p[o]${AFILTER}" \
  -map "[o]" -map "${AMAP}" -t "$DURV" -c:v libx264 -preset medium -crf 18 -c:a aac -b:a 160k -movflags +faststart post.mp4
