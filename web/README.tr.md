<div align="center">

<img src="public/icon.png" alt="yt2mp logosu" width="96" height="96">

# yt2mp, tanıtım sayfası

**[yt2mp.onrender.com](https://yt2mp.onrender.com)** sitesi. Uygulamayı anlatır ve indirme
bağlantılarını verir. Kendisi hiçbir şey indirmez.

[![Next.js](https://img.shields.io/badge/Next.js-16-15131a?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Lisans](https://img.shields.io/badge/lisans-GPL--3.0-ff4a1c?style=flat-square&labelColor=15131a)](../LICENSE)
[![Uygulama sürümü](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=ff4a1c&label=uygulama)](https://github.com/yt2mp/yt2mp/releases/latest)

[🇬🇧 English](README.md) · **🇹🇷 Türkçe**

</div>

## İçinde ne var

- Tek sayfalık site: bölünen İndir düğmeli ana bölüm (Windows, Linux, Android; Android
  telefonda doğrudan APK iner), üç indirme kartı, özellikler, SSS, **Kod imzalama
  politikası** ve **Gizlilik** bölümleri.
- Uygulamanın AI araması için iki küçük API yolu (`/api/ai/search`, `/api/ai/verify`).
  İsteği Groq'a iletirler, kopya tutmazlar.
- İndirme bağlantıları `lib/site.ts` içinden gelir: yükleyici, MSI ve APK adları tek bir
  `VERSION`'dan türer ve hepsi deponun `releases/latest/download` adresine bakar.

## Geliştirme

```bash
bun install
bun run dev      # http://localhost:3000
bun run build    # üretim derlemesi
```

Bu, kırıcı değişiklikleri olan yeni bir Next.js; framework seviyesinde bir şeyi
değiştirmeden önce `node_modules/next/dist/docs/` klasörünü oku.

## Yayın

Render kökteki [`Dockerfile`](../Dockerfile)'ı derler (`web/` klasörünü kopyalayıp
`$PORT`'ta sunan küçük bir bun imajı); `main`'e push yeniden yayınlar. Ücretsiz plan 15
dakikada uyur, bu yüzden [`keepalive.yml`](../.github/workflows/keepalive.yml) ana sayfayı
yoklar.

## Sürümleme

Depo kökündeki `bun app/scripts/version.mjs X.Y.Z` uygulamayı, siteyi ve indirme adlarını
birlikte yükseltir. Sürüm çıkarırken APK ve MSI de eklenmeli, yoksa sitedeki o
bağlantılar 404 verir.

[yt2mp](../README.tr.md) projesinin parçası.
