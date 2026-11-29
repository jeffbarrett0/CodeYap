#!/usr/bin/env bash
# Kullanim: ./make-music.sh SURE_SN CIKTI.wav   -> sentezlenmis gerilim muzigi (make-tension.py + yumusatma/yanki)
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p .build
python3 make-tension.py "$1" .build/tension_raw.wav
ffmpeg -y -v error -i .build/tension_raw.wav -af "highpass=f=30,lowpass=f=9000,aecho=0.8:0.6:60|120:0.25|0.15" "$2"
