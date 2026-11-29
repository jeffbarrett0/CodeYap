#!/usr/bin/env bash
# Kullanim: ./make-post.sh   (LOOPS=2 ile klip tekrar ettirilir)   -> sablon render + klibi yuvarlak kose maskeyle yerlestir -> post.mp4
set -euo pipefail
cd "$(dirname "$0")"
# klibin en-boy orani: video alani buna gore sekillenir
AR=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 clip.mp4 | awk -F, '{printf "%.4f", $1/$2}')
VIDEO_AR=$AR node render.js
read -r VX VY VW VH < <(python3 -c "import json;v=json.load(open('layout.json'))['video'];print(v['x'],v['y'],v['w'],v['h'])")
LOOPS=${LOOPS:-1}   # klip kac kez oynasin (gonderiye ozel, istege bagli: LOOPS=2 ./build.sh)
ffmpeg -y -v error -loop 1 -i .build/base.png -stream_loop $((LOOPS-1)) -i clip.mp4 -loop 1 -i .build/mask.png -filter_complex \
"[2:v]scale=${VW}:${VH},format=gray[m];\
[1:v]scale=${VW}:${VH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${VW}:${VH},fps=30,format=yuva420p[vv];\
[vv][m]alphamerge[va];[0:v][va]overlay=${VX}:${VY}:shortest=1,format=yuv420p[o]" \
  -map "[o]" -map 1:a -c:v libx264 -preset medium -crf 18 -c:a aac -b:a 160k -shortest -movflags +faststart post.mp4
