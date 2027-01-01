# Changelog

All notable changes to yt2mp. Versions follow the app; the Android app and the website
carry the same number. Dates are release dates.

## 1.0.1 (2027-01-01)

- TikTok photo posts open: save one picture, all of them, or the sound as an MP3. They used to be
  refused as a link the app can't download from.
- Linux: a .deb for Debian, Ubuntu and Mint and an .rpm for Fedora, next to the AppImage. yt2mp
  shows up in the application menu like any other program.

## 1.0.0 (2026-12-29)

- A new look from top to bottom. Every site has its own screen in its own colour, qualities say
  what they are good for, and a picture turns from grey to colour while its file comes in.
  The window opens filling the screen.
- yt2mp speaks ten languages: English, Turkish, German, French, Russian, Spanish, Portuguese,
  Chinese, Korean and Japanese.
- Find looks in more places: the page itself, the site's own video pages and what the page
  plays when it is opened. Ads, copies and dead links are left out. When a site wants to check
  that you are human, yt2mp says so and offers to open the page.
- AI search works out what you mean first, searches YouTube, then picks the best answer. Two
  other likely videos are listed under it.
- Instagram posts and stories show every picture and video, to save one, some or all.
- Sign in to a site inside yt2mp when a link needs it. The window closes when you are done.
- Convert has a QR code page: any link or text becomes a code, made on your computer.
- The address bar can search with Brave and Perplexity too, and the icons come in a CachyOS
  colour.
- "Sign in" in the settings changes to "Signed in" right after signing in.

## 0.9.6 (2026-12-27)

- Deezer has its own tab. Songs, albums and playlists are matched on YouTube Music, the way
  Spotify links are. Private playlists can't be read.
- MP3 downloads come in 128, 192 or 320 kbps. The choice is kept, and the size beside MP3 is
  now the size of the file you get.
- Clicking the cover of a Spotify song opens it on Spotify.

## 0.9.5 (2026-12-24)

- Enter works again on "Download the copied link?". It did nothing when you came back to yt2mp
  with the keyboard, or when the box still held the last link.

## 0.9.4 (2026-12-24)

- YouTube links open in about 2 seconds instead of about 19, and a download right after Fetch
  no longer asks YouTube again.
- On Windows yt-dlp now runs unpacked, which starts faster. yt2mp also fetches Deno in the
  background (44 MB, about 100 MB on disk): it solves YouTube's puzzle in seconds when the
  quick way is closed. Without it everything still works, slower.
- A link YouTube turned down is thrown away and asked for again, instead of failing for an hour.
- When YouTube asks for a robot check, yt2mp says so and stops asking. Before, it kept trying
  and told you to sign in.
- Long lists of links are read a few at a time instead of all at once. Stop also ends the ones
  still being looked up, and links without a title can be downloaded right away.
- Instagram and X posts with several videos download the first one instead of failing.
- Asking for an MP3 of a silent video says that it has no sound.
- AI search and Spotify matching use the site's new address, yt2mp.albis.dev.

## 0.9.3 (2026-12-22)

- Downloads wait in one line and go on while you use other tabs. The new button in the title
  bar lists them, with Stop, Show and Try again. What was unfinished when the app closed is
  picked up at the next start.
- Paste several links at once and they become one list. Lists show pictures, let you pick
  which ones to download, save them as a folder, and try the failed ones again.
- MP3 files carry their cover, title and artist.
- Under Advanced, "Advanced choices" saves YouTube's original sound as M4A or Opus. Subtitles
  are one row with a language picker and "Download all".
- A copied link is offered when you come back to yt2mp; Enter fetches it.
- New in Settings, Downloads: a folder per channel, a notice when downloads finish, skip
  sponsors in YouTube videos (off), and on Windows keep running when closed (off).
- Find says when a video is copy-protected instead of finding nothing.
- Updating installs the newest version directly, not the one that was offered earlier.
- Quality rows no longer overlap in a narrow window.
- Opening yt2mp while it is running brings its window forward instead of starting a second one.
- Tauri and other dependencies updated, which closes the reported security advisories.

## 0.9.2 (2026-12-20)

- The yt2mp tab has the same shape as every other tab and opens into the left column, which
  no longer cuts across its foot. The window's top-left corner is clean.
- Videos Find turns up on pages that need a sign-in can be downloaded: when the site refuses
  the plain request, yt2mp asks again as the page would, with the sign-in the built-in browser
  holds for that site.
- A running search can be stopped; what it found so far stays.

## 0.9.1 (2026-12-17)

- Find runs every search at once and lists results as they come in: the page's own player,
  every link, declared embeds and media files named in the page, and the page opened out of
  sight in a real browser, where play buttons are pressed and the network traffic and replies
  are read. Finds players a site builds with JavaScript. "Search deeper" is gone.
- Download in the browser also reads the tab's network traffic, so a player in a frame from
  another site is found too.
- Link checks run in parallel: a page full of videos no longer times out and loses every row.
- Titles with Turkish and other non-English letters are no longer garbled in Find.
- Sign-in popups (such as "Sign in with Google") close when they finish instead of staying
  open as a white window.

## 0.9.0 (2026-12-11)

- Images tab: lists every picture on a page, or on an open browser tab as it looks while
  signed in; click one to save it, pick several or save all, small and broken ones hidden.
- Download in the browser now reads the open tab for videos on sites yt2mp does not know.
- Quality card gets an "Advanced" section (closed by default): thumbnail, description, tags,
  chapters, info sheet and subtitles, each saved on its own or all into one folder.
- Tab strip redrawn as folder tabs, with open and close animations.
- The left column can be put in your own order (drag, or Alt+Up / Alt+Down), each entry can
  carry your own picture, and Settings can switch the icons to the Windows (Fluent), KDE
  (Breeze) or GNOME (Adwaita) look. The sites' own logos never change.
- Settings can save the look (order, pictures, icon style) to a file and load it back.
- The stylesheet is split into one file per area.
- Windows installer now also comes as an MSI (machine-wide install, asks for administrator
  rights); the regular installer still installs per user and is what the app updates with.
- Android app released with the same version number as the desktop app (0.8.3).
- Installers show the GPL license page and carry a publisher name, homepage and copyright.
- Added `THIRD_PARTY_NOTICES.md` with the licenses of the bundled tools and the FFmpeg
  source offer.
- The repository now holds the desktop app only; the website and the Android app live in
  their own repositories.

## 0.8.3 (2026-10-31)

- Choose H.264 or AV1 on the quality card; the sizes shown are the sizes that arrive.
- Playlist and "Best" downloads default to H.264; rows served only as AV1 are tagged.

## 0.8.2 (2026-10-23)

- AI search runs through the project's own server and works again on Groq's current models.
- Daily allowance of 5 AI searches and 5 Spotify checks on the shared keys; your own Groq
  key lifts it.
- Built-in browser: start page with shortcuts and starred sites, tab joins the toolbar,
  clear cookies, cache and history from Settings (the way out of a stuck "Access denied").
- Settings split into pages; history moved to its own tab.

## 0.8.1 (2026-09-26)

- The converter takes many files at once in a queue and supports 34 formats; saved files
  start with `yt2mp-`.

## 0.8.0 (2026-09-26)

- The converter turns any video, song or picture into other formats.
- Built-in browser with tabs in the title bar, one lasting profile, and a Download button
  that sends the page to the right source. Sign-in popups open as real windows.

## 0.7.16 (2026-09-26)

- The converter copies streams when it can, encodes on the graphics card, and shows the
  time left.

## 0.7.15 (2026-09-26)

- Spotify links, matched on YouTube Music.

## 0.7.14 (2026-09-26)

- Warm dark theme and new accent colors for Link, AI, Convert and Find.

## 0.7.13 (2026-09-26)

- Instagram photo posts explain themselves; errors appear as notes; toasts for updates.

## 0.7.12 (2026-09-26)

- New logo and sharper title bar and taskbar icons; the theme button flips light and dark
  in one click; the sites' own logos on the download rows.

## 0.7.11 (2026-09-26)

- Asks where downloads go once, then saves there without asking.

## 0.7.10 (2026-09-26)

- Running downloads stay on screen; YouTube media falls back to another server when the
  nearest one is broken.

## 0.7.9 (2026-09-22)

- Convert to MP4 as well as MP3; audio files get a picture, and the generated picture is
  always bounded.

## 0.7.8 (2026-09-18)

- Fixed TikTok by no longer forcing a phone user agent.

## 0.7.7 (2026-09-18)

- Release engineering: a release is published only once both platforms are in it.

## 0.7.6 (2026-09-18)

- Find on page: digs downloadable videos out of pages that are not a video themselves.
- A converted row turns into the MP3 it produced.

## 0.7.5 (2026-09-09)

- New tab that turns files you already have into MP3s.
- Linux builds moved to an FFmpeg series that is still published.
