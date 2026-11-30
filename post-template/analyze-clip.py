#!/usr/bin/env python3
"""Klipteki sponsor/reklam ve skor tabelasi gibi yayin grafiklerini bulur.
Kullanim: python3 analyze-clip.py klip.mov [cikti_klasoru]
- Klip boyunca ~40 kare ornekler (tum sure taranir).
- SABIT GRAFIKLER (logo, skor tabelasi, 'R' isareti): kosede/kenarda zamanla degismeyen, kenarli bolgeler.
- ALT BANNER: alt kisimda yatay uzun sert kenar (reklam seridi). En yukaridaki kenar tum kareler icin birlestirilir.
Sonuc: oneriler (JSON) + kontrol gorseli (analysis.png). Oneriler MUTLAKA kareler uzerinde gozle dogrulanir."""
import subprocess, sys, json, os
import numpy as np

src = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else ".build"
os.makedirs(out, exist_ok=True)
def probe(k):
    return subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_entries",f"stream={k}","-of","csv=p=0",src]).decode().strip().split(",")[0]
W0, H0 = int(probe("width")), int(probe("height"))
dur = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",src]).decode())
N = 40; SW = 640; SH = int(round(SW*H0/W0)); S = W0/SW
frames = []
for i in range(N):
    t = dur*(i+0.5)/N
    raw = subprocess.run(["ffmpeg","-v","error","-ss",f"{t:.3f}","-i",src,"-frames:v","1","-vf",f"scale={SW}:{SH}","-f","rawvideo","-pix_fmt","rgb24","-"],capture_output=True).stdout
    if len(raw) == SW*SH*3: frames.append(np.frombuffer(raw,np.uint8).reshape(SH,SW,3))
F = np.stack(frames).astype(np.float32); G = F.mean(axis=3)       # (n,H,W)
n = len(F)

# --- 1) sabit grafikler: 0,25 sn arayla kare ciftleri; overlay pikselleri ayni kalir, goruntu hareket eder.
def grab(t):
    raw = subprocess.run(["ffmpeg","-v","error","-ss",f"{t:.3f}","-i",src,"-frames:v","1","-vf",f"scale={SW}:{SH}","-f","rawvideo","-pix_fmt","gray","-"],capture_output=True).stdout
    return np.frombuffer(raw,np.uint8).reshape(SH,SW).astype(np.float32) if len(raw)==SW*SH else None
M = 36; votes = np.zeros((SH,SW),np.float32); used = 0
for i in range(M):
    t = max(0, min(dur-0.4, dur*(i+0.5)/M))
    a_, b_ = grab(t), grab(t+0.25)
    if a_ is None or b_ is None: continue
    gy_, gx_ = np.gradient(a_); tex = np.hypot(gx_,gy_) > 14                   # dokulu/kenarli pikseller
    still = np.abs(a_-b_) < 2.5
    # goruntu gercekten hareket ediyorsa (orta bolge degisiyor) bu cifti kullan
    mid = np.abs(a_-b_)[SH//3:2*SH//3, SW//4:3*SW//4].mean()
    if mid < 3.0: continue
    votes += (tex & still); used += 1
dens = votes/max(used,1)
C = 12; gh, gw = SH//C, SW//C
cells = np.zeros((gh,gw),bool)
for r in range(gh):
    for c in range(gw):
        v = dens[r*C:(r+1)*C, c*C:(c+1)*C].mean()
        zone = (r < gh*0.28) or (c < gw*0.30) or (c >= gw*0.70) or (r >= gh*0.60)
        cells[r,c] = v > (0.10 if (r < gh*0.28 and c >= gw*0.55) else 0.20) and zone
# bosluklari kapat (1 hucre) ve bagli bilesenler
cl = cells.copy()
for r in range(1,gh-1):
    for c in range(1,gw-1):
        if not cells[r,c] and (cells[r,c-1] and cells[r,c+1] or cells[r-1,c] and cells[r+1,c]): cl[r,c] = True
cells = cl
seen = np.zeros_like(cells); comps = []
for r in range(gh):
    for c in range(gw):
        if cells[r,c] and not seen[r,c]:
            q=[(r,c)]; seen[r,c]=True; pts=[]
            while q:
                a,b=q.pop(); pts.append((a,b))
                for da in(-1,0,1):
                    for db in(-1,0,1):
                        x,y=a+da,b+db
                        if 0<=x<gh and 0<=y<gw and cells[x,y] and not seen[x,y]: seen[x,y]=True; q.append((x,y))
            if len(pts) >= 4:
                rs=[p[0] for p in pts]; cs=[p[1] for p in pts]
                comps.append((min(cs)*C, min(rs)*C, (max(cs)+1)*C, (max(rs)+1)*C))
def zone(x0,y0,x1,y1):
    cy,cx=(y0+y1)/2/SH,(x0+x1)/2/SW
    v="ust" if cy<0.3 else ("alt" if cy>0.6 else "orta"); h="sol" if cx<0.4 else ("sag" if cx>0.6 else "orta")
    return f"{v}-{h}"
static = []
for (x0,y0,x1,y1) in comps:
    z = zone(x0,y0,x1,y1)
    kind = "skor tabelasi/yayin grafigi" if z=="ust-sol" else ("sponsor/logo" if z in ("ust-sag","alt-sag","alt-sol") else "sabit grafik")
    static.append({"bolge":z,"tur":kind,"kutu":[int(x0*S),int(y0*S),int((x1-x0)*S),int((y1-y0)*S)]})   # x,y,w,h (kaynak piksel)

# --- 2) alt banner: her karede alt %45'te uzun sert yatay kenarlar; klip boyunca AYNI yerde tekrar edenler banner ustudur
cand = []
for f_ in F:
    ys = []; last = -10
    for y in range(int(SH*0.55), SH-3):
        step = np.linalg.norm(f_[y+2] - f_[y-2], axis=1) > 80      # renk uzakligi (mavi banner / yesil cim ayrimi icin)
        run = best = 0
        for v in step:
            run = run+1 if v else 0; best = max(best, run)
        if best >= SW*0.30 and y-last > 3: ys.append(y)
        if best >= SW*0.30: last = y
    cand.append(ys)
allys = sorted(y for ys in cand for y in ys)
persist = []
for y in sorted(set(allys)):
    cnt = sum(1 for ys in cand if any(abs(y-v) <= 3 for v in ys))
    if cnt >= max(3, n*0.12): persist.append((y,cnt))
banner = None
if persist:
    y = min(p[0] for p in persist)
    cnt = [p[1] for p in persist if p[0]==y][0]
    banner = {"tur":"alt banner/reklam seridi","en_ust_kenar_y":int(y*S),"kare_orani":round(cnt/n,2),"onerilen_kirpma_yuksekligi":max(2,(int(y*S)-6)//2*2)}

res = {"kaynak":src,"boyut":[W0,H0],"sure":round(dur,2),"orneklenen_kare":n,"sabit_grafikler":static,"alt_banner":banner}
json.dump(res, open(os.path.join(out,"analysis.json"),"w"), ensure_ascii=False, indent=2)
print(json.dumps(res, ensure_ascii=False, indent=2))

# --- kontrol gorseli: 12 kare, bulunan kutular kirmizi, kirpma cizgisi sari
from PIL import Image, ImageDraw
idx = np.linspace(0, n-1, 12).astype(int); tw, th = 480, int(480*H0/W0)
sheet = Image.new("RGB",(tw*3, th*4))
for k,i in enumerate(idx):
    im = Image.fromarray(F[i].astype(np.uint8)).resize((tw,th)); d = ImageDraw.Draw(im); f = tw/SW
    for s in static:
        x,y,w,h = [v/S*f for v in s["kutu"]]; d.rectangle((x,y,x+w,y+h),outline=(255,40,40),width=2)
    if banner: d.line((0,banner["en_ust_kenar_y"]/S*f,tw,banner["en_ust_kenar_y"]/S*f),fill=(255,220,0),width=2)
    sheet.paste(im,((k%3)*tw,(k//3)*th))
sheet.save(os.path.join(out,"analysis.png"))
