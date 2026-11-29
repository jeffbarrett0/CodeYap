#!/usr/bin/env python3
"""Gerilim muzigi uretir (telifsiz, sentezlenmis): alcak drone + uyumsuz pad + hizlanan kalp atisi + yukselen riser.
Kullanim: python3 make-tension.py SURE_SN CIKTI.wav
Kendi muzigini kullanmak istersen: MUSIC=dosya.mp3 ./build.sh"""
import sys, wave
import numpy as np

T = float(sys.argv[1]); out = sys.argv[2]
SR = 48000
n = int(T * SR); t = np.arange(n) / SR
rng = np.random.default_rng(7)
prog = t / T                      # 0..1
ramp = prog ** 1.6                # gerilim artisi

def sine(f, ph=0.0): return np.sin(2 * np.pi * np.cumsum(np.broadcast_to(f, t.shape)) / SR + ph)

# 1) Drone: A1 + hafif detune + alt oktav, yavas LFO
lfo = 0.5 + 0.5 * np.sin(2 * np.pi * 0.11 * t)
drone = 0.55 * sine(55.0) + 0.35 * sine(55.9) + 0.25 * sine(27.5) + 0.12 * np.sin(2 * np.pi * 110.0 * t) * lfo
drone *= (0.55 + 0.45 * prog)

# 2) Uyumsuz pad: A3 - Bb3 (kucuk ikili) + E4, vibrato + tremolo; ilerledikce yukselen
vib = 1 + 0.004 * np.sin(2 * np.pi * 5.2 * t)
pad_l = sine(220.0 * vib) + 0.9 * sine(233.1 * vib) + 0.5 * sine(329.6 * vib)
pad_r = sine(220.6 * vib, 0.7) + 0.9 * sine(232.5 * vib, 0.3) + 0.5 * sine(330.2 * vib, 1.1)
trem = 0.6 + 0.4 * np.sin(2 * np.pi * (3 + 4 * prog) * t)
pad_env = 0.04 + 0.22 * ramp
pad_l *= pad_env * trem; pad_r *= pad_env * trem

# 3) Kalp atisi: BPM 66 -> 128, "lub-dub"
def thump(t0, amp):
    i0 = int(t0 * SR); L = int(0.34 * SR)
    if i0 >= n: return
    L = min(L, n - i0); tt = np.arange(L) / SR
    f = 42 + 70 * np.exp(-tt * 22)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 11) * amp
    heart[i0:i0 + L] += s
heart = np.zeros(n)
tb = 0.4
while tb < T:
    bpm = 66 + 62 * (tb / T) ** 1.3
    period = 60 / bpm
    a = 0.55 + 0.45 * (tb / T)
    thump(tb, a); thump(tb + 0.27 * period / 0.9 if period > 0.5 else tb + 0.2, a * 0.62)
    tb += period

# 4) Riser: gurultu + yukselen ton (ses 0 -> tepe)
noise = rng.standard_normal((2, n))
k = np.maximum(prog - 0.30, 0) / 0.70
riser_env = k ** 2.2
# basit yukselen "parlaklik": hareketli ortalama farki yerine, iki bantli karisim (ffmpeg'de ayrica filtrelenir)
tone = sine(180 + 2200 * prog ** 2.4) * 0.5 + sine(363 + 4400 * prog ** 2.4) * 0.18
riser = noise * (0.30 * riser_env) + tone * (0.34 * riser_env)

L = drone * 0.55 + pad_l + heart * 0.95 + riser[0]
R = drone * 0.55 + pad_r + heart * 0.95 + riser[1]
mix = np.stack([L, R], axis=1)
mix /= np.max(np.abs(mix)) + 1e-9
mix *= 0.9
# girisi/cikisi yumusat
fi = int(0.5 * SR); mix[:fi] *= np.linspace(0, 1, fi)[:, None]
fo = int(0.08 * SR); mix[-fo:] *= np.linspace(1, 0, fo)[:, None]
pcm = (mix * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
