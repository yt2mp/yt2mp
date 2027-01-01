<div align="center">

<img src=".github/assets/icon.png" alt="yt2mp" width="112" height="112">

# yt2mp

**Paste a link, keep the file.**
A free desktop app that downloads from YouTube, Spotify, Deezer, TikTok, Instagram, X and Twitch,
converts to 34 formats, and has a browser built in. No account, no server, no ads.

[![release](https://img.shields.io/github/v/release/yt2mp/yt2mp?style=flat-square&labelColor=15131a&color=2b2830)](https://github.com/yt2mp/yt2mp/releases/latest)
[![license](https://img.shields.io/badge/license-GPL--3.0-2b2830?style=flat-square&labelColor=15131a)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/yt2mp/yt2mp/ci.yml?style=flat-square&labelColor=15131a&label=CI)](https://github.com/yt2mp/yt2mp/actions/workflows/ci.yml)

**English** | [Türkçe](README.tr.md) | [Español](README.es.md) | [Português](README.pt-BR.md) | [Русский](README.ru.md)

[Website](https://yt2mp.albis.dev) | [Download](https://github.com/yt2mp/yt2mp/releases/latest) | [Report a bug](https://github.com/yt2mp/yt2mp/issues)

<img src=".github/assets/app-video.webp" alt="yt2mp fetching a YouTube video, with the MP3 and video quality options listed" width="100%">

</div>

## Download

| Platform | File |
|---|---|
| Windows | `yt2mp_x.y.z_x64-setup.exe` (per user, updates itself) or `yt2mp_x.y.z_x64_en-US.msi` (machine-wide) |
| Linux | `yt2mp_x.y.z_amd64.deb` (Debian, Ubuntu, Mint), `yt2mp-x.y.z-1.x86_64.rpm` (Fedora) or `yt2mp_x.y.z_amd64.AppImage` |
| Android | [`yt2mp_0.8.3_android.apk`](https://github.com/yt2mp/yt2mp/releases/tag/v0.8.3) |

Everything is on the **[latest release](https://github.com/yt2mp/yt2mp/releases/latest)**.

## What it does

- **Download.** A video, a playlist, a Spotify or Deezer song, album or playlist (matched on
  YouTube Music), a TikTok, a reel, a post or a Twitch VOD. Pick MP3 (128, 192 or 320 kbps) or a video quality
  and go. Every quality shows the size of the file you will actually get.
- **H.264 or AV1.** H.264 plays everywhere. AV1 is the same picture in up to half the
  bytes, but older PCs stutter on it. One switch picks, and the sizes follow it.
- **Convert.** Drop any video, song or picture and turn it into one of 34 formats. Trim,
  resize, change the codec, mute, normalise the volume. All local, with the bundled ffmpeg.
- **Find on page.** Give it an article or a listing that is not a video and it digs out
  whatever is downloadable.
- **AI search.** Describe the song or video you are after and it finds it on YouTube.
- **Built-in browser.** Tabs inside the app, with a Download button that hands the
  current page to the downloader (Windows).
- **History.** Everything you downloaded, one click to fetch it again.
- **And also.** Subtitles and covers on their own, every picture on a page, a QR code from any link.

<table>
  <tr>
    <td width="50%"><img src=".github/assets/app-list.webp" alt="Lists: pick the songs, take them all at once"><br><sub>Lists: pick the songs, take them all at once</sub></td>
    <td width="50%"><img src=".github/assets/app-post.webp" alt="Posts: every picture and video in one go"><br><sub>Posts: every picture and video in one go</sub></td>
  </tr>
  <tr>
    <td><img src=".github/assets/app-ai.webp" alt="AI: describe it, and it finds the video"><br><sub>AI: describe it, and it finds the video</sub></td>
    <td><img src=".github/assets/app-convert.webp" alt="Convert: 34 formats, on your own computer"><br><sub>Convert: 34 formats, on your own computer</sub></td>
  </tr>
</table>

<sub>Pictures: made with sample lists and posts. Film: [Spring](https://studio.blender.org/films/spring/) © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).</sub>

## Other repositories

| Part | Where |
|---|---|
| Landing page (Next.js) | [yt2mp/yt2mp-web](https://github.com/yt2mp/yt2mp-web) |
| Android app (Kotlin, Compose) | [yt2mp/yt2mp-APK](https://github.com/yt2mp/yt2mp-APK) |

## Bundled software

The installer ships three tools next to the app. None of them is proprietary.

| Tool | License | Used for |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense | extraction and download |
| [FFmpeg](https://ffmpeg.org/) | GPL | merging, MP3 encoding, conversion |
| [QuickJS-ng](https://github.com/quickjs-ng/quickjs) | MIT | the JavaScript runtime yt-dlp needs for YouTube |
| [Deno](https://github.com/denoland/deno) | MIT | optional: does the same job faster (Windows only) |

Sources and the FFmpeg source offer: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privacy

There is no account, no analytics and no tracking, and nothing is sent to the
maintainers. The app talks to other services only when you ask it to, and only with what
the request needs:

- The link you paste goes to the site it belongs to, to fetch the file.
- **AI search** sends the words you typed, and the Spotify and Deezer match check a song title,
  artist and length, to this project's server, which passes them to
  [Groq](https://groq.com) and keeps no copy. Nothing at all if you use neither. With
  your own Groq key (Settings, AI) the app talks to Groq directly.
- The update check asks GitHub whether a newer version exists.
- If you let it borrow a browser session (Instagram and TikTok need one for most posts),
  the cookies stay on your computer and go only to the site they belong to.
- When a site refuses a video Find found, yt2mp asks again as the page would, with the
  sign-in you have for that site in the built-in browser. Those cookies go only to that site.
- **Skip sponsors** (off until you turn it on) asks [SponsorBlock](https://sponsor.ajay.app)
  which parts of a YouTube video are ads. It gets the first four characters of a scrambled
  form of the video's id, which thousands of videos share, not the link.
- A copied link is read from the clipboard on your computer to offer it, and goes nowhere
  unless you press Fetch. Settings, Downloads turns it off. A link you paste into the box is
  read right away, so its answer is ready sooner.

Downloads, history and settings are stored on your computer and nowhere else. The AI
features have a small daily allowance on the shared keys (5 searches and 5 song
match checks per 24 hours); your own free Groq key removes the limit.

## Code signing policy

The Windows installer is **not code-signed yet**. We applied for free code signing for open
source projects from [SignPath Foundation](https://signpath.org/), which asked for more
public adoption first, so we will apply again as the project grows. When a certificate is in
place this section will say so, and every release will be signed after a manual approval.

- **Roles:** [Albis0](https://github.com/Albis0) is the author, committer, reviewer and
  approver of every release.
- **Builds:** releases are built from this repository's public source by GitHub Actions
  ([`release.yml`](.github/workflows/release.yml)), and only from that source.
- **Updates inside the app** are already cryptographically signed, and the app refuses
  anything that is not.
- **Privacy:** this program will not transfer any information to other networked systems
  unless specifically requested by the user or the person installing or operating it.
  See [Privacy](#privacy).

Until then, Windows SmartScreen warns on first run. That is a missing certificate, not a
detected threat.

## Antivirus warnings

The installer bundles yt-dlp and ffmpeg, and because it is an unsigned `.exe` that runs
those programs, some antivirus engines flag it heuristically. This is common for yt-dlp
wrappers and is a false positive. Compare the SHA-256 shown on the release page with the
file you downloaded, and report the detection to the vendor as a false positive if you
like.

## Disclaimer

This is free software provided **"as is", without any warranty** (see the
[license](#license)). You are solely responsible for how you use it and for what you
download. Downloading from YouTube may violate
[its Terms of Service](https://www.youtube.com/t/terms); only download what you have the
right to keep (your own uploads, public domain, Creative Commons, or otherwise
permitted), and respect copyright law where you live. The authors are not liable for
misuse, data loss, account action or any other damage. It is meant for personal use,
not for copyright infringement.

## License

[GNU General Public License v3.0 or later](LICENSE). Use it, study it, change it,
redistribute it; any distributed derivative must stay open under the GPL.

## Develop, contribute, report

Build steps are in [app/README.md](app/README.md#develop). Pull requests are welcome;
read [CONTRIBUTING](.github/CONTRIBUTING.md) first. Participation follows the
[Code of Conduct](.github/CODE_OF_CONDUCT.md). Found a security problem? Do not open a
public issue; see [SECURITY](.github/SECURITY.md).
