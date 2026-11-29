#!/usr/bin/env bash
# Kullanim: ./build.sh                       -> kapaksiz
#           COVER=cover.webp ./build.sh      -> ilk kareye kapak gorseli koyar (gonderiye ozel, istege bagli)
# sablon render + klip -> post.mp4 -> YouTube butonu -> outro + gecis sesleri -> post-final.mp4
set -euo pipefail
cd "$(dirname "$0")"
./make-post.sh
./add-button.sh post.mp4 post-btn.mp4
if [ -n "${COVER:-}" ]; then
  REF=post.mp4 ./add-outro.sh post-btn.mp4 post-nocover.mp4
  ./add-cover.sh post-nocover.mp4 "$COVER" post-final.mp4
else
  REF=post.mp4 ./add-outro.sh post-btn.mp4 post-final.mp4
fi
