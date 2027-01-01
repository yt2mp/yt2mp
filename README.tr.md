<div align="center">

<img src=".github/assets/icon.png" alt="yt2mp" width="112" height="112">

# yt2mp

**Linki yapıştır, dosyayı al.**
YouTube, Spotify, Deezer, TikTok, Instagram, X ve Twitch'ten indiren, 34 formata çeviren ve
içinde tarayıcısı olan ücretsiz masaüstü uygulaması. Hesap yok, sunucu yok, reklam yok.

[![sürüm](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=2b2830)](https://github.com/yt2mp/yt2mp/releases/latest)
[![lisans](https://img.shields.io/badge/lisans-GPL--3.0-2b2830?style=flat-square&labelColor=15131a)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/yt2mp/yt2mp/ci.yml?style=flat-square&labelColor=15131a&label=CI)](https://github.com/yt2mp/yt2mp/actions/workflows/ci.yml)

[English](README.md) | **Türkçe** | [Español](README.es.md) | [Português](README.pt-BR.md) | [Русский](README.ru.md)

[Web sitesi](https://yt2mp.albis.dev) | [İndir](https://github.com/yt2mp/yt2mp/releases/latest) | [Hata bildir](https://github.com/yt2mp/yt2mp/issues)

<img src=".github/assets/app-video.webp" alt="yt2mp bir YouTube videosunu çekiyor, MP3 ve video kalite seçenekleri listeleniyor" width="100%">

</div>

## İndir

| Platform | Dosya |
|---|---|
| Windows | `yt2mp_x.y.z_x64-setup.exe` (kullanıcıya özel, kendini günceller) veya `yt2mp_x.y.z_x64_en-US.msi` (tüm bilgisayara) |
| Linux | `yt2mp_x.y.z_amd64.deb` (Debian, Ubuntu, Mint), `yt2mp-x.y.z-1.x86_64.rpm` (Fedora) or `yt2mp_x.y.z_amd64.AppImage` |
| Android | [`yt2mp_0.8.3_android.apk`](https://github.com/yt2mp/yt2mp/releases/tag/v0.8.3) |

Hepsi **[son sürümde](https://github.com/yt2mp/yt2mp/releases/latest)**.

## Ne yapar

- **İndirir.** Video, oynatma listesi, Spotify ya da Deezer şarkısı/albümü/listesi (YouTube Music'ten
  eşleştirilir), TikTok, reel, gönderi veya Twitch yayın kaydı. MP3 (128, 192, 320 kbps) ya da video kalitesini
  seç, başlat. Her kalitenin yanında gerçekten alacağın dosyanın boyutu yazar.
- **H.264 ya da AV1.** H.264 her yerde oynar. AV1 aynı görüntüyü en fazla yarı boyutta
  verir ama eski bilgisayarlar takılır. Tek bir anahtar seçer, boyutlar ona göre değişir.
- **Çevirir.** Herhangi bir video, şarkı ya da resmi 34 formattan birine çevir. Kırp,
  boyutlandır, codec değiştir, sessize al, ses seviyesini eşitle. Hepsi yerelde, içindeki
  ffmpeg ile.
- **Sayfada bul.** Video olmayan bir makale ya da listeleme sayfası ver, indirilebilir
  ne varsa çıkarır.
- **AI arama.** Aradığın şarkıyı veya videoyu anlat, YouTube'da bulur.
- **Yerleşik tarayıcı.** Uygulama içinde sekmeler; İndir düğmesi bulunduğun sayfayı
  indiriciye verir (Windows).
- **Geçmiş.** İndirdiğin her şey, tek tıkla yeniden indirme.
- **Bir de.** Altyazı ve kapak resmi tek başına, bir sayfadaki bütün resimler, her linkten QR kod.

<table>
  <tr>
    <td width="50%"><img src=".github/assets/app-list.webp" alt="Listeler: şarkıları seç, hepsini birden al"><br><sub>Listeler: şarkıları seç, hepsini birden al</sub></td>
    <td width="50%"><img src=".github/assets/app-post.webp" alt="Gönderiler: bütün resim ve videolar tek seferde"><br><sub>Gönderiler: bütün resim ve videolar tek seferde</sub></td>
  </tr>
  <tr>
    <td><img src=".github/assets/app-ai.webp" alt="AI: tarif et, videoyu o bulsun"><br><sub>AI: tarif et, videoyu o bulsun</sub></td>
    <td><img src=".github/assets/app-convert.webp" alt="Çevir: 34 format, kendi bilgisayarında"><br><sub>Çevir: 34 format, kendi bilgisayarında</sub></td>
  </tr>
</table>

<sub>Resimler örnek liste ve gönderilerle çekildi. Film: [Spring](https://studio.blender.org/films/spring/) © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

## Diğer depolar

| Parça | Nerede |
|---|---|
| Tanıtım sayfası (Next.js) | [yt2mp/yt2mp-web](https://github.com/yt2mp/yt2mp-web) |
| Android uygulaması (Kotlin, Compose) | [yt2mp/yt2mp-APK](https://github.com/yt2mp/yt2mp-APK) |

## İçindeki yazılımlar

Yükleyici uygulamanın yanında üç araç taşır. Hiçbiri kapalı kaynak değil.

| Araç | Lisans | Ne için |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense | çıkarma ve indirme |
| [FFmpeg](https://ffmpeg.org/) | GPL | birleştirme, MP3 kodlama, dönüştürme |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs) | MIT | yt-dlp'nin YouTube için ihtiyaç duyduğu JavaScript çalıştırıcısı |
| [Deno](https://github.com/denoland/deno) | MIT | isteğe bağlı: aynı işi daha hızlı yapar (yalnızca Windows) |

Kaynaklar ve FFmpeg kaynak kodu teklifi: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Gizlilik

Hesap, analitik ve takip yok; geliştiricilere hiçbir şey gönderilmez. Uygulama başka
servislerle yalnızca sen istediğinde ve yalnızca isteğin gerektirdiği kadar konuşur:

- Yapıştırdığın link, dosyayı almak için ait olduğu siteye gider.
- **AI arama** yazdığın kelimeleri, Spotify ve Deezer eşleştirme kontrolü de şarkı adı, sanatçı ve
  süreyi bu projenin sunucusuna gönderir; sunucu bunları [Groq](https://groq.com)'a iletir
  ve kopya tutmaz. İkisini de kullanmazsan hiçbir şey gitmez. Kendi Groq anahtarınla
  (Ayarlar, AI) uygulama doğrudan Groq ile konuşur.
- Güncelleme kontrolü GitHub'a yeni sürüm olup olmadığını sorar.
- Bir tarayıcı oturumunu ödünç almasına izin verirsen (Instagram ve TikTok çoğu gönderi
  için ister), çerezler bilgisayarında kalır ve yalnızca ait oldukları siteye gider.

İndirmeler, geçmiş ve ayarlar yalnızca bilgisayarında saklanır. Ortak anahtarlardaki AI
özelliklerinin küçük bir günlük hakkı vardır (24 saatte 5 arama ve 5 şarkı kontrolü);
kendi ücretsiz Groq anahtarın sınırı kaldırır.

## Kod imzalama politikası

Windows yükleyicisi **henüz kod imzalı değil**. Açık kaynak projeler için ücretsiz kod
imzalama veren [SignPath Foundation](https://signpath.org/)'a başvurduk; önce daha fazla
kamusal ilgi istediler, proje büyüdükçe yeniden başvuracağız. Bir sertifika alındığında bu
bölüm bunu söyleyecek ve her sürüm elle onaydan sonra imzalanacak.

- **Roller:** [Albis0](https://github.com/Albis0) her sürümün yazarı, commit sahibi,
  inceleyicisi ve onaylayıcısıdır.
- **Derleme:** sürümler bu deponun herkese açık kaynağından, yalnızca oradan, GitHub
  Actions ile derlenir ([`release.yml`](.github/workflows/release.yml)).
- **Uygulama içi güncellemeler** zaten kriptografik olarak imzalıdır; uygulama imzasız
  hiçbir şeyi kabul etmez.
- **Gizlilik:** bu program, kullanıcı ya da kuran kişi özellikle istemedikçe başka ağ
  sistemlerine bilgi aktarmaz. Bkz. [Gizlilik](#gizlilik).

O zamana kadar Windows SmartScreen ilk çalıştırmada uyarır. Bu, eksik bir sertifikadır;
tespit edilmiş bir tehdit değil.

## Antivirüs uyarıları

Yükleyici yt-dlp ve ffmpeg taşır; imzasız bir `.exe` olarak bu programları çalıştırdığı
için bazı antivirüs motorları sezgisel olarak işaretleyebilir. yt-dlp sarmalayıcılarında
yaygındır ve yanlış alarmdır. Sürüm sayfasındaki SHA-256 değerini indirdiğin dosyayla
karşılaştır; istersen tespiti üreticiye yanlış alarm olarak bildir.

## Sorumluluk reddi

Bu, **olduğu gibi, hiçbir garanti olmadan** sunulan ücretsiz bir yazılımdır
([lisans](#lisans)). Nasıl kullandığından ve ne indirdiğinden yalnızca sen sorumlusun.
YouTube'dan indirmek [hizmet şartlarını](https://www.youtube.com/t/terms) ihlal
edebilir; yalnızca saklamaya hakkın olan içeriği indir (kendi yüklemelerin, kamu malı,
Creative Commons ya da izin verilmiş içerik) ve yaşadığın yerin telif hukukuna uy.
Yazarlar kötüye kullanımdan, veri kaybından, hesap işlemlerinden ya da başka zarardan
sorumlu değildir. Kişisel kullanım içindir, telif ihlali için değil.

## Lisans

[GNU Genel Kamu Lisansı v3.0 veya üstü](LICENSE). Kullan, incele, değiştir, dağıt; dağıtılan
her türev GPL altında açık kalmak zorundadır.

## Geliştirme, katkı, bildirim

Derleme adımları [app/README.md](app/README.md#develop) içinde. Pull request'ler açıktır;
önce [CONTRIBUTING](.github/CONTRIBUTING.md) dosyasını oku. Katılım
[Davranış Kuralları](.github/CODE_OF_CONDUCT.md)'na tabidir. Güvenlik açığı mı buldun?
Herkese açık issue açma; bkz. [SECURITY](.github/SECURITY.md).
