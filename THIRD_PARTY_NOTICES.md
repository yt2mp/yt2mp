# Third-party notices

yt2mp's own code is licensed under the [GPL-3.0-or-later](LICENSE). The installers
and the Android app also ship the programs below, unmodified, as separate executables
that yt2mp starts as child processes.

| Program | License | Source |
|---|---|---|
| yt-dlp | Unlicense | https://github.com/yt-dlp/yt-dlp |
| FFmpeg | GPL (the builds used are GPL builds) | https://ffmpeg.org/download.html |
| QuickJS-ng | MIT | https://github.com/quickjs-ng/quickjs |
| Python (Android app only, via youtubedl-android) | PSF License | https://www.python.org/ |

## Where the binaries come from

`scripts/fetch-binaries.mjs` downloads them at build time:

- **Windows FFmpeg:** the "release essentials" build from https://www.gyan.dev/ffmpeg/builds/
  (its page links the matching FFmpeg source).
- **Linux FFmpeg:** the GPL build from https://github.com/BtbN/FFmpeg-Builds
  (build scripts and the FFmpeg source revision are in that repository).
- **yt-dlp:** the official release binaries from https://github.com/yt-dlp/yt-dlp/releases.
- **QuickJS-ng:** the official release binaries from https://github.com/quickjs-ng/quickjs/releases.

## Source code offer (FFmpeg)

FFmpeg is licensed under the GNU General Public License. The complete corresponding
source code for the FFmpeg version shipped in a given yt2mp release is available from
the links above and from https://ffmpeg.org/download.html. If you cannot get it there,
open an issue at https://github.com/yt2mp/yt2mp/issues, or email yt2mp@proton.me, naming the
yt2mp version, and we will provide it.

## Trademarks

YouTube, Spotify, TikTok, Instagram, X and Twitch are trademarks of their respective
owners. yt2mp is not affiliated with or endorsed by any of them.
