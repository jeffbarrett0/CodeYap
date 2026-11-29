# Post sablonu: kalici kurallar

Kullanici (berkalog) Twitter'da paylastigi seyleri Instagram Reels, TikTok ve YouTube Shorts icin 9:16 videoya cevirir.
Her gonderi icin kullanici metin + video verir; sen sablonla birlestirip MP4 uretirsin.

## Akis
1. `index.html` icindeki `CONFIG` (text, video) guncellenir. Profil foto: `avatar.webp`, isim `berk`, kullanici adi `@berkalog`.
2. `./build.sh` hepsini yapar: `make-post.sh` (sablon render + klip -> `post.mp4`), `add-button.sh` (YouTube butonu -> `post-btn.mp4`), `add-outro.sh` (outro -> `post-final.mp4`).
   Konumlar `render.js` ile `layout.json`'a yazilir; buton ve video yeri elle hesaplanmaz.

## Not
- **Kapak:** Kullanici bir kapak gorseli verirse `COVER=cover.webp ./build.sh` ile videonun ILK karesine konur (`add-cover.sh`, 1 kare ~33 ms; sure ve ses degismez).
  Kapak gonderiye ozeldir: yeni gonderide kullanici yeni kapak vermediyse `COVER` kullanma (eski `cover.webp`'yi tekrar koyma).
- Video alani klibin kendi en-boy oranina uyar (`make-post.sh` -> `?ar=`), kirpma olmaz; cok dikey kliplerde yukseklik 640px ile sinirlanir.
- Efekt sesleri (buton, gecis) once kendi basina sinirlanir (`alimiter`), sonra karisir: yuksek sesli kliplerde ana ses ezilmez.

- **Tekrar:** Kullanici klibin tekrar etmesini isterse `LOOPS=2 ./build.sh` (klip 2 kez oynar; kapakla birlikte: `LOOPS=2 COVER=cover.webp ./build.sh`). Gonderiye ozeldir, sormadan kullanma.

- **Baslik:** Kullanici "baslik" verirse `CONFIG.title` (metnin ustunde, diger paragraflar gibi NORMAL yazi; kalin/buyuk yapma, kullanici istemedi). Vermediyse `title: ""` birak (onceki gonderinin basligi kalmasin).
- **Sessiz video:** `MUSIC=none ./build.sh` klibin sesini tamamen siler. Video sessizken buton ve gecis sesleri -16 LUFS referans seviyesine gore ayarlanir. Gecis sesi seviyesi butonsuz ana videodan (`REF=post.mp4`) olculur.
- **Muzik:** Kullanici klibin sesini muzikle degistirmek isterse `MUSIC=tension ./build.sh` (sentezlenmis gerilim muzigi, `make-tension.py`) ya da `MUSIC=dosya.mp3`. Muzik ortalama -16 LUFS'a getirilir, klip suresine kirpilir. Gonderiye ozel.
- **Filigran/reklam kirpma:** Klipteki logo ve bahis bannerlari ffmpeg `crop` ile kesilip `clip.mp4` olarak kaydedilir (orijinal `.build/` altinda). Kesim sinirlarini birkac kareye bakarak dogrula. Ayni klibi iki kez yuklerse (ayni goruntu) tek kullan.
  Skor tabelasi "sansurle" denirse ffmpeg ile mozaik (`scale=iw/14:ih/14:flags=area` sonra `flags=neighbor` ile buyut, `overlay`) uygulanir; bolgeyi kare kare dogrula.

## Degismez kurallar
- **Guvenli alan:** ust 230px, alt 430px, sag/sol 130px bos. Reels/TikTok/Shorts arayuzu bu bolgeleri kapatir. Icerik ortada, kucuk yazi (32px).
- **Outro:** `outro.mp4` HER gonderinin en sonuna eklenir (kullanici istedi).
- **Gecis sesi:** `transition.mp4` (sadece ses kullanilir) HER gonderide iki yerde calar: video bitip outro'ya gecerken VE outro biterken (ses tam videonun bitisinde biter). Sesin vurgu ani (0,55. sn) kesim anina hizalanir (`PEAK`),
  ses seviyesi videonun ortalama seviyesine (LUFS) gore otomatik esitlenir. Hepsi `add-outro.sh` icinde.
- **YouTube butonu:** `youtube-button.mp4` (yesil perde, 4K) -> `prep-button.sh` ile yesili silinip `youtube-button.mov` (640px genislik) yapilir.
  Video basladiktan **1. saniyede** oynar, sonra **her 30 saniyede** bir (1, 31, 61...). Video cok kisaysa (5 sn'lik animasyon sigmiyorsa) ILK buton kisaltilir (en az 2,5 sn varsa) ve sonunda 0,25 sn'lik fade ile kaybolur; sonraki tekrarlar sadece tam sigiyorsa eklenir.
  Buton videonun **ustune degil ALTINA** gelir (`.btn-slot`), videoyu kapatmaz. Boyutu `--btn-w` ile ayarlanir (su an 640px).
  Butonun sesi videonun ortalama ses seviyesinden (LUFS) **10 dB KISIK** olacak sekilde otomatik ayarlanir (`QUIETER_DB`); sabit ses seviyesi KULLANMA.
  Buton outro'da calmaz (outro eklenmeden once uygulanir).
- Cikti dosyasi kullaniciya `SendUserFile` ile gonderilir, sonra commit + push edilir.
