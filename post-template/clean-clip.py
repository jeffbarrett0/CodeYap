#!/usr/bin/env python3
"""Klipteki sponsor/reklam grafiklerini keser, skor tabelasini blurlar (telif riskini dusurmek icin).
Kullanim:
  python3 clean-clip.py KAYNAK [--sponsors] [--blur-scoreboard] [--blur-logos] [--logo-crop right|top] [-o clip.mp4]
                              [--crop W:H:X:Y] [--blur X:Y:W:H ...]      (elle mudahale / duzeltme)
--sponsors          alt banner + kosedeki sponsor logolarini kes (otomatik algilanir: analyze-clip.py)
--blur-scoreboard   skor tabelasini (ve altindaki 'R' gibi yayin isaretlerini) gaussian blurla
--blur-logos        sponsor/yayin logolarini (beIN gibi) KESMEZ, gaussian blurlar ('sansurle' denince)
--logo-crop         ust-sag logo icin: 'right' (varsayilan) sagdan kes, 'top' ustten kes
Her zaman .build/analysis.png ve .build/clean_check.png uretir: sonucu kareler uzerinde gozle dogrula."""
import argparse, json, os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(here)
ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("-o", "--out", default="clip.mp4")
ap.add_argument("--sponsors", action="store_true"); ap.add_argument("--blur-scoreboard", action="store_true")
ap.add_argument("--blur-logos", action="store_true")
ap.add_argument("--logo-crop", choices=["right","top"], default="right")
ap.add_argument("--crop"); ap.add_argument("--blur", action="append", default=[])
a = ap.parse_args()

subprocess.run([sys.executable, "analyze-clip.py", a.src, ".build"], check=True, stdout=subprocess.DEVNULL)
an = json.load(open(".build/analysis.json")); W, H = an["boyut"]
even = lambda v: int(v)//2*2
cx0, cy0, cw, ch = 0, 0, W, H
notes = []
if a.sponsors:
    b = an["alt_banner"]
    if b:
        ch = min(ch, even(b["en_ust_kenar_y"]-8)); notes.append(f"alt banner: yukseklik {ch}'e kirpildi (kenar y={b['en_ust_kenar_y']})")
    for s in an["sabit_grafikler"]:
        x, y, w, h = s["kutu"]
        if s["tur"] == "sponsor/logo" and s["bolge"].startswith("alt") and y+h >= H*0.9 and y > H*0.6:
            ch = min(ch, even(y-8)); notes.append(f"{s['bolge']} sponsor seridi: yukseklik {ch}'e kirpildi (y={y})")   # alt kenardaki kucuk sponsor logosu
        elif s["tur"] == "sponsor/logo" and y < ch:                    # kirpmadan sonra kalan logolar
            if a.logo_crop == "right" and x > W*0.5:
                cw = min(cw, even(x-8)); notes.append(f"{s['bolge']} logo: genislik {cw}'e kirpildi")
            elif a.logo_crop == "top":
                cy0 = max(cy0, even(y+h+8)); notes.append(f"{s['bolge']} logo: ustten {cy0} px kirpildi")
if a.crop:
    cw, ch, cx0, cy0 = [int(v) for v in a.crop.split(":")]; notes.append(f"elle kirpma {a.crop}")
ch = even(ch-cy0) if cy0 else ch

blurs = []
if a.blur_scoreboard:
    for s in an["sabit_grafikler"]:
        if s["tur"].startswith("skor"):
            x, y, w, h = s["kutu"]; m = 24
            x0 = 0 if x-m < 110 else x-m                      # kenara yakin tabelalar: soldaki 'R' gibi isaretler de kapansin
            blurs.append((x0, max(0,y-m), min(W,x+w+m)-x0, min(H,y+h+m)-max(0,y-m)))
if a.blur_logos:
    for s in an["sabit_grafikler"]:
        if s["tur"] == "sponsor/logo":
            x, y, w, h = s["kutu"]; m = 16
            x0, y0 = max(0,x-m), max(0,y-m)
            blurs.append((x0, y0, min(W,x+w+m)-x0, min(H,y+h+m)-y0))
    if not any(s["tur"] == "sponsor/logo" for s in an["sabit_grafikler"]): notes.append("UYARI: logo otomatik bulunamadi, --blur X:Y:W:H ile elle ver")
for b in a.blur:
    x, y, w, h = [int(v) for v in b.split(":")]; blurs.append((x,y,w,h)); notes.append(f"elle blur {b}")
if a.blur_scoreboard and not blurs: notes.append("UYARI: skor tabelasi otomatik bulunamadi, --blur X:Y:W:H ile elle ver")
for (x,y,w,h) in blurs: notes.append(f"blur: x={x} y={y} w={w} h={h}")

fc = "[0:v]"; label = "v0"
if blurs:
    fc += f"split={len(blurs)+1}[{label}]" + "".join(f"[b{i}]" for i in range(len(blurs))) + ";"
    for i,(x,y,w,h) in enumerate(blurs):
        fc += f"[b{i}]crop={w}:{h}:{x}:{y},gblur=sigma=22:steps=3[p{i}];"
    cur = label
    for i,(x,y,w,h) in enumerate(blurs):
        nxt = f"o{i}"; fc += f"[{cur}][p{i}]overlay={x}:{y}[{nxt}];"; cur = nxt
    fc += f"[{cur}]"
else:
    fc = "[0:v]"
fc += f"crop={cw}:{ch}:{cx0}:{cy0}[v]"
subprocess.run(["ffmpeg","-y","-v","error","-i",a.src,"-filter_complex",fc,"-map","[v]","-map","0:a?","-c:v","libx264","-crf","14","-preset","slow","-c:a","aac","-b:a","160k",a.out], check=True)
print("\n".join(notes) if notes else "degisiklik yok"); print(f"cikti: {a.out} ({cw}x{ch})")

# kontrol gorseli (sonuc kareleri)
from PIL import Image
dur = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",a.out]).decode())
ims = []
for i in range(9):
    subprocess.run(["ffmpeg","-y","-v","error","-ss",f"{dur*(i+.5)/9:.2f}","-i",a.out,"-frames:v","1","-update","1",".build/_f.png"], check=True)
    ims.append(Image.open(".build/_f.png").convert("RGB"))
tw = 480; th = int(tw*ims[0].height/ims[0].width); sh = Image.new("RGB",(tw*3,th*3))
for k,im in enumerate(ims): sh.paste(im.resize((tw,th)),((k%3)*tw,(k//3)*th))
sh.save(".build/clean_check.png")
