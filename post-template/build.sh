#!/usr/bin/env bash
# Kullanim: ./build.sh                       -> kapaksiz
#           COVER=fenerbahce ./build.sh      -> ilk kareye takim kapagi koyar (covers/: galatasaray besiktas fenerbahce trabzonspor) veya COVER=dosya.webp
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

# POST=konu-adi ./build.sh  -> bitmis videoyu posts/ klasorune tarihli adla da kaydeder (kalici arsiv)
if [ -n "${POST:-}" ]; then
  mkdir -p posts
  cp post-final.mp4 "posts/$(date +%F)-$POST.mp4"
  echo "Arsivlendi: posts/$(date +%F)-$POST.mp4" >&2
fi
