#!/usr/bin/env bash
# Kullanim: ./add-cover.sh [video] [kapak-gorseli | takim-adi] [cikti]
# Kapak gorselini videonun ILK karesine koyar (platformlar kapak olarak ilk kareyi alir).
# Video suresi, ses ve zamanlama degismez: sadece ilk COVER_FRAMES kare gorselle degisir.
set -euo pipefail
cd "$(dirname "$0")"
IN="${1:-post-nocover.mp4}"
IMG="${2:-cover.webp}"
# Takim adi verilirse covers/ klasorunden alinir: galatasaray | besiktas | fenerbahce | trabzonspor
if [ ! -f "$IMG" ]; then IMG=$(ls covers/"$IMG".* 2>/dev/null | head -1); fi
[ -f "$IMG" ] || { echo "Kapak bulunamadi: ${2:-}" >&2; exit 1; }
OUT="${3:-post-final.mp4}"
COVER_FRAMES=${COVER_FRAMES:-1}     # 30 fps'de 1 kare ~ 33 ms
ffmpeg -y -v error -i "$IN" -loop 1 -i "$IMG" -filter_complex \
"[1:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p[c];\
[0:v][c]overlay=0:0:enable='lt(n,${COVER_FRAMES})':eof_action=pass:shortest=1,format=yuv420p[v]" \
-map "[v]" -map 0:a -c:v libx264 -preset medium -crf 18 -c:a copy -movflags +faststart "$OUT"
