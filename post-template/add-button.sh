#!/usr/bin/env bash
# Kullanim: ./add-button.sh [ana-video] [cikti]
# YouTube butonunu 3. saniyede ve sonra her 30 saniyede bir ekler (5 sn'lik animasyon sigarsa).
# Butonun sesi, videonun kendi ses seviyesinin (LUFS) QUIETER_DB dB altina otomatik ayarlanir.
set -euo pipefail
cd "$(dirname "$0")"
IN="${1:-post.mp4}"
OUT="${2:-post-btn.mp4}"
BTN=youtube-button.mov
START=1; EVERY=30; BTN_DUR=5
QUIETER_DB=10          # buton sesi videonun ortalama sesinden bu kadar dB KISIK olsun
# Buton, videonun ALTINDaki yuvaya yerlesir (konum layout.json'dan; kirpma alaninda butonun ust boslugu 8px)
read -r X Y < <(python3 -c "import json;b=json.load(open('layout.json'))['btn'];print(b['x'],b['y']-8)")

[ -f "$BTN" ] || ./prep-button.sh

DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$IN")

# Ortalama (entegre) ses seviyesi, LUFS
lufs() { ffmpeg -hide_banner -nostats -i "$1" -vn -af ebur128=framelog=quiet -f null - 2>&1 | awk '/^ *I:/{v=$2} END{print v}'; }
L_MAIN=$(lufs "$IN"); L_BTN=$(lufs "$BTN")
# Butonun sesini videonun seviyesinin QUIETER_DB altina getir (ses cok kisik/yok ise dokunma)
GAIN=$(python3 - "$L_MAIN" "$L_BTN" "$QUIETER_DB" <<'PY'
import sys
m,b,q=float(sys.argv[1]),float(sys.argv[2]),float(sys.argv[3])
m=-16.0 if m<-60 else m          # video sessizse referans seviye: -16 LUFS
g=0.0 if b<-60 else max(-30.0,min(30.0,m-b-q))
print(f"{g:.2f}")
PY
)
echo "Video: ${L_MAIN} LUFS | Buton: ${L_BTN} LUFS | Buton kazanci: ${GAIN} dB" >&2

# Buton zamanlari: "baslangic kullanilabilir_sure" satirlari.
# Tam animasyon (BTN_DUR sn) sigiyorsa tam oynar. Video cok kisaysa ILK buton kisaltilir
# (en az MIN_PARTIAL sn varsa) ve sonunda yumusakca kaybolur; boylece her gonderide buton gorunur.
MIN_PARTIAL=2.5
FADE=0.25
python3 - "$DUR" "$START" "$EVERY" "$BTN_DUR" "$MIN_PARTIAL" > /tmp/btn_times.$$ <<'PY'
import sys
d,s,e,b,mp=map(float,sys.argv[1:])
t=s; first=True
while True:
    avail=d-t
    if avail>=b-0.01: print(int(t), f"{b:.3f}")
    elif first and avail>=mp: print(int(t), f"{avail:.3f}")
    else: break
    first=False; t+=e
PY
TIMES=(); AVAILS=()
while read -r t av; do TIMES+=("$t"); AVAILS+=("$av"); done < /tmp/btn_times.$$; rm -f /tmp/btn_times.$$
N=${#TIMES[@]}
if [ "$N" -eq 0 ]; then cp "$IN" "$OUT"; echo "Video cok kisa, buton eklenmedi" >&2; exit 0; fi

INPUTS=(-i "$IN"); FC=""; V="[0:v]"; AMIX="[0:a]"
for i in $(seq 0 $((N-1))); do
  t=${TIMES[$i]}; av=${AVAILS[$i]}; n=$((i+1)); ms=$((t*1000))
  INPUTS+=(-i "$BTN")
  VF=""; AF=""
  if python3 -c "import sys;sys.exit(0 if float('$av')<$BTN_DUR-0.01 else 1)"; then   # kisaltilmis buton: sona dogru kaybol
    ST=$(python3 -c "print(round(float('$av')-$FADE,3))")
    VF="fade=t=out:st=${ST}:d=${FADE}:alpha=1,"
    AF="afade=t=out:st=${ST}:d=${FADE},"
  fi
  FC+="[$n:v]${VF}setpts=PTS-STARTPTS+${t}/TB[b$n];"
  FC+="${V}[b$n]overlay=${X}:${Y}:eof_action=pass:repeatlast=0[v$n];"
  FC+="[$n:a]${AF}volume=${GAIN}dB,alimiter=limit=0.8:attack=3:release=40,adelay=${ms}|${ms}[a$n];"
  V="[v$n]"; AMIX+="[a$n]"
done
FC+="${AMIX}amix=inputs=$((N+1)):normalize=0:duration=first:dropout_transition=0,alimiter=limit=0.89[aout]"
ffmpeg -y -v error "${INPUTS[@]}" -filter_complex "$FC" -map "${V}" -map "[aout]" -t "$DUR" \
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart "$OUT"
echo "Buton ${N} kez eklendi (saniye: ${TIMES[*]}; sureler: ${AVAILS[*]})" >&2
