# Post sablonu: kalici kurallar

Kullanici (berkalog) Twitter'da paylastigi seyleri Instagram Reels, TikTok ve YouTube Shorts icin 9:16 videoya cevirir.
Her gonderi icin kullanici metin + video verir; sen sablonla birlestirip MP4 uretirsin.

## Akis
1. `index.html` icindeki `CONFIG` (text, video) guncellenir. Profil foto: `avatar.webp`, isim `berk`, kullanici adi `@berkalog`.
2. `./build.sh` hepsini yapar: `make-post.sh` (sablon render + klip -> `post.mp4`), `add-button.sh` (YouTube butonu -> `post-btn.mp4`), `add-outro.sh` (outro -> `post-final.mp4`).
   Konumlar `render.js` ile `layout.json`'a yazilir; buton ve video yeri elle hesaplanmaz.

## Not
- **Kapak (takim kapaklari, OTOMATIK):** Dort takimin kapagi `covers/` altinda kayitli: `galatasaray`, `besiktas`, `fenerbahce`, `trabzonspor` (9:16; trabzonspor 3:4 oldugu icin yanlardan hafif kirpilir, logo icerde kalir).
  Gonderi bu takimlardan HANGISI HAKKINDAYSA (metne ve klibe bak; gonderinin konusu/hedefi o takimdir) ilgili kapak otomatik olarak videonun ILK karesine konur: `COVER=fenerbahce ./build.sh` (`add-cover.sh`, 1 kare ~33 ms; sure ve ses degismez). Kullanici her seferinde kapak gondermez.
  Belirsiz durumlar: gonderi iki takim hakkinda esit derecede ise (ornegin derbi) kullaniciya SOR. Dort takimdan hicbiri degilse (ornegin sadece Erzurumspor) kapak koyma.
  Kapak secimi (kullanici onayiyla): Galatasaray da gonderide/klipte geciyorsa (ornegin Galatasaray maci, Galatasaray oyuncusu) ve kullanici istediyse Galatasaray kapagi; Galatasaray hic gecmeyen ve sadece Fenerbahce'yi hedef alan gonderilerde (ornegin Basaksehir klibi) kullanici FENERBAHCE kapagi istedi. Emin degilsen sor.
  Kullanici ozel bir kapak gorseli verirse onu kullan (`COVER=dosya.webp`).
- Video alani klibin kendi en-boy oranina uyar (`make-post.sh` -> `?ar=`), kirpma olmaz. Video yuksekligi guvenli alanda kalan bosluga gore OTOMATIK hesaplanir (`index.html` icindeki script): kisa metinde dikey klip buyuk olur, uzun metinde kuculur.
- Efekt sesleri (buton, gecis) once kendi basina sinirlanir (`alimiter`), sonra karisir: yuksek sesli kliplerde ana ses ezilmez.

- **Tekrar:** Kullanici klibin tekrar etmesini isterse `LOOPS=2 ./build.sh` (klip 2 kez oynar; kapakla birlikte: `LOOPS=2 COVER=cover.webp ./build.sh`). Gonderiye ozeldir, sormadan kullanma.

- **Baslik:** Kullanici "baslik" verirse `CONFIG.title` (metnin ustunde, diger paragraflar gibi NORMAL yazi; kalin/buyuk yapma, kullanici istemedi). Vermediyse `title: ""` birak (onceki gonderinin basligi kalmasin).
- **Sessiz video:** `MUSIC=none ./build.sh` klibin sesini tamamen siler. Video sessizken buton ve gecis sesleri -16 LUFS referans seviyesine gore ayarlanir. Gecis sesi seviyesi butonsuz ana videodan (`REF=post.mp4`) olculur.
- **Sesi kis + muzik:** Kullanici "sesi kis, gerilim muzigi koy" derse klibin sesi SILINMEZ, kisilir ve muzikle karisir: `MUSIC=tension CLIP_AUDIO_DB=12 ./build.sh` (klip sesi once -16 LUFS'a esitlenir, sonra muzigin 12 dB altina iner). "Sesi kapat" = tamamen sessiz (`MUSIC=none`), "sesi kis" = kisik (silme).
- **Muzik:** Kullanici "gerilim muzigi ekle" derse HER ZAMAN kullanicinin verdigi muzik kullanilir: `MUSIC=tension ./build.sh` -> `tension-music.mp3` (orijinal "The Dark Night Suspense Background Music", ilk 10 sn kesilip 10. saniyeden baslar, ~87 sn). Klibin sesi yerine gecer, ortalama -16 LUFS'a getirilir, klip suresine kirpilir, 0,1 sn fade-in / 0,3 sn fade-out. Sentez muzik (`MUSIC=synth`) sadece yedek. Gonderiye ozel: istenmedikce ekleme.
- **Sponsor / reklam / skor tabelasi (telif riskini dusurmek icin):** Kullanici "sponsoru kes" derse klipteki TUM sponsorlu grafikleri (alt banner/reklam seridi, ust-sag vb. kosedeki logo ve bahis reklamlari) KENDIN algila ve kes; "skor tabelasini blurla/sansurle" derse skor tabelasini gordugun her yerde blurla. Her seferinde kullanici koordinat vermez.
  Arac: `python3 clean-clip.py KAYNAK.mov --sponsors --blur-scoreboard -o clip.mp4` (`--sponsors` ve `--blur-scoreboard` ayri ayri verilebilir; ust-sag logo varsayilan sagdan kesilir, `--logo-crop top` ustten).
  Alt kenardaki kucuk sponsor seridi (bet reklami vb.) ALTTAN, ust-sag logo SAGDAN kirpilir (`--sponsors` ikisini de yapar).
  Algilama `analyze-clip.py` ile yapilir (klip boyunca ornek kareler: 0,25 sn arayla sabit kalan dokulu pikseller = logo/tabela, klip boyunca ayni yerde tekrar eden sert yatay kenar = alt banner).
  **Mutlaka gozle dogrula:** `.build/analysis.png` (bulunan kutular) ve `.build/clean_check.png` (sonuc kareleri). Kacan sey olursa `--crop W:H:X:Y` / `--blur X:Y:W:H` ile elle duzelt; algilama kacirirsa kareleri kendin incele (animasyonlu logo, farkli zamanlarda cikan bantlar).
  Kullanici bir logoyu (beIN, vb.) KESME degil "sansurle/blurla" derse: `--blur-logos` (sponsor/yayin logolarini kirpmadan gaussian blurlar). Ornek: `python3 clean-clip.py KAYNAK.mp4 --blur-scoreboard --blur-logos -o clip.mp4`.
  Skor tabelasi blur (gaussian) ile kapatilir; kullanici "sansurle" dediyse de blur kullan (mozaik degil). Skor tabelasi sadece "blurla" denirse kapatilir; sponsor kesilirken skor tabelasini kendiliginden kesme (sagdan kirpma ile korunur).
  Ayni klibi iki kez yuklerse (ayni goruntu) tek kullan. Dosya adindaki hash ayniysa ayni klip.

## Degismez kurallar
- **Gorsel ayar:** HER gonderide klibe +8 contrast ve +8 sharpness uygulanir (`make-post.sh`: `CONTRAST=8 SHARPNESS=8` -> `eq=contrast=1.08`, `unsharp` 5x5 miktar 0.40). Sadece klip etkilenir, yazi/profil/buton/outro etkilenmez. Kullanici degistirmek isterse bu iki degeri guncelle.
- **Guvenli alan:** ust 230px, alt 430px, sag/sol 130px bos. Reels/TikTok/Shorts arayuzu bu bolgeleri kapatir. Icerik ortada, kucuk yazi (31px, `--body-size`).
- **Outro:** `outro.mp4` HER gonderinin en sonuna eklenir (kullanici istedi).
- **Gecis sesi:** `transition.mp4` (sadece ses kullanilir) HER gonderide iki yerde calar: video bitip outro'ya gecerken VE outro biterken (ses tam videonun bitisinde biter). Sesin vurgu ani (0,55. sn) kesim anina hizalanir (`PEAK`),
  ses seviyesi videonun ortalama seviyesine (LUFS) gore otomatik esitlenir. Hepsi `add-outro.sh` icinde.
- **YouTube butonu:** `youtube-button.mp4` (yesil perde, 4K) -> `prep-button.sh` ile yesili silinip `youtube-button.mov` (640px genislik) yapilir.
  Video basladiktan **1. saniyede** oynar, sonra **her 30 saniyede** bir (1, 31, 61...). Video cok kisaysa (5 sn'lik animasyon sigmiyorsa) ILK buton kisaltilir (en az 2,5 sn varsa) ve sonunda 0,25 sn'lik fade ile kaybolur; sonraki tekrarlar sadece tam sigiyorsa eklenir.
  Buton videonun **ustune degil ALTINA** gelir (`.btn-slot`), videoyu kapatmaz. Boyutu `--btn-w` ile ayarlanir (su an 640px).
  Butonun sesi videonun ortalama ses seviyesinden (LUFS) **10 dB KISIK** olacak sekilde otomatik ayarlanir (`QUIETER_DB`); sabit ses seviyesi KULLANMA.
  Buton outro'da calmaz (outro eklenmeden once uygulanir).
- Cikti dosyasi kullaniciya `SendUserFile` ile gonderilir, sonra commit + push edilir.
- **Arsiv:** Her gonderi `POST=konu-adi ./build.sh` ile derlenir (ornek `POST=orkun-kokcu-hakeme-kufur`); video `posts/YYYY-MM-DD-konu-adi.mp4` olarak kalici kaydedilir ve `posts/README.md` tablosuna satir eklenir. `post-final.mp4` her seferinde uzerine yazilir, arsiv `posts/` klasorudur. Kullanici "hepsini topla" dedi; bu soruyu tekrar sorma.
