<div align="center">

<img src="public/icon.png" alt="yt2mp logo" width="96" height="96">

# yt2mp, landing page

The site at **[yt2mp.onrender.com](https://yt2mp.onrender.com)**. It describes the app and
links the downloads. It does no downloading itself.

[![Next.js](https://img.shields.io/badge/Next.js-16-15131a?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![License](https://img.shields.io/badge/license-GPL--3.0-ff4a1c?style=flat-square&labelColor=15131a)](../LICENSE)
[![App release](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=ff4a1c&label=app)](https://github.com/yt2mp/yt2mp/releases/latest)

**🇬🇧 English** · [🇹🇷 Türkçe](README.tr.md)

</div>

## What is here

- The one-page site: hero with the split Download button (Windows, Linux, Android; on an
  Android phone it downloads the APK straight away), the three download cards, the
  features, FAQ, **Code signing policy** and **Privacy** sections.
- Two small API routes for the app's AI search (`/api/ai/search`, `/api/ai/verify`). They
  pass the request to Groq and keep no copy.
- Download links come from `lib/site.ts`: the installer, MSI and APK names are derived
  from one `VERSION`, and every link points at the repo's `releases/latest/download`.

## Develop

```bash
bun install
bun run dev      # http://localhost:3000
bun run build    # production build
```

This is a recent Next.js with breaking changes; read `node_modules/next/dist/docs/`
before changing framework-level code.

## Deploy

Render builds the root [`Dockerfile`](../Dockerfile) (a small bun image that copies
`web/` and serves it on `$PORT`); a push to `main` redeploys. The free plan sleeps after
15 minutes, so [`keepalive.yml`](../.github/workflows/keepalive.yml) pings the home page.

## Versioning

`bun app/scripts/version.mjs X.Y.Z` (in the repo root) bumps the app, the site and the
download names together. Cutting a release also needs the APK and MSI attached, or the
site's links for them 404.

Part of [yt2mp](../README.md).
