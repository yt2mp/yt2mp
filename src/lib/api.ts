// The bridge to Rust. Replaces the Electron build's window.yt2mp preload
// bridge *and* its fetch("/api/...") calls — there is no HTTP server in this
// app, so both collapse into plain command invocations.

import { getLang, t } from "@/lib/i18n";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { cancelQueued, describe, runQueued, stoppable } from "@/lib/queue";
import { loadPrefs } from "@/lib/prefs";
import { addHistory } from "@/lib/history";

export type DownloadFormat = "mp3" | "mp4" | "m4a" | "opus" | "photo";

/** The picture format inside an MP4: H.264 plays everywhere, AV1 is smaller. */
export type DownloadCodec = "h264" | "av1";

export interface QualityOption {
  /** What the download asks for. */
  height: number;
  /** What people call it: the short side, so a tall 720x1280 is 720p. */
  lines: number;
  /** Estimated size of the final merged file, or null if yt-dlp reported none.
   *  This is the H.264 figure where there is one: the download's default. */
  estimatedBytes: number | null;
  /** The same file as H.264 / as AV1; null where YouTube has no such stream
   *  at this height. Only a height with both has a choice to make. */
  h264Bytes: number | null;
  av1Bytes: number | null;
}

/** Sites the UI has specific handling for. "other" is anything else yt-dlp
 *  supports — there are ~1750 extractors, and those still work. */
export type Platform =
  | "youtube"
  | "tiktok"
  | "instagram"
  | "twitter"
  | "twitch"
  | "spotify"
  | "deezer"
  | "other";

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  twitter: "X",
  twitch: "Twitch",
  spotify: "Spotify",
  deezer: "Deezer",
  other: "Link",
};

export interface VideoInfo {
  id: string;
  title: string;
  thumbnail: string;
  duration: number;
  uploader: string;
  availableHeights: number[];
  qualities: QualityOption[];
  audioEstimatedBytes: number | null;
  /** Sound the site already keeps in a format of its own, saved untouched. */
  audioFormats: { format: "m4a" | "opus"; estimatedBytes: number | null }[];
  platform: Platform;
  /** Whether this can be played inline. Decided in Rust (platform.rs) so the
   *  rule lives in one place rather than being duplicated here. */
  canEmbed: boolean;
  /** yt-dlp's resolved page URL — survives short links (vm.tiktok.com, t.co). */
  webpageUrl: string;
  /** The link the user pasted when the media comes from elsewhere: a Spotify
   *  song downloads from YouTube Music, and history keeps the Spotify link. */
  sourceUrl?: string;
  /** What the site publishes besides the media; shown under Advanced. */
  details: VideoDetails;
}

export interface VideoDetails {
  description: string;
  tags: string[];
  chapters: { title: string; start: number }[];
  /** `YYYYMMDD`, or empty. */
  uploadDate: string;
  views: number | null;
  likes: number | null;
  channelUrl: string;
  categories: string[];
  subtitles: { code: string; name: string; auto: boolean }[];
}

export interface PlaylistEntry {
  id: string;
  title: string;
  url: string;
  duration: number;
  uploader: string;
  thumbnail: string;
  /** A picture: saved as it is, with no format to pick. */
  photo?: boolean;
}

export interface PlaylistInfo {
  id: string;
  title: string;
  entries: PlaylistEntry[];
}

/** One picture or video of an Instagram post or story, or a TikTok photo post. */
export interface PostItem {
  video: boolean;
  url: string;
  thumb: string;
  width: number;
  height: number;
  duration: number;
  /** When a story was put up, in seconds; 0 on posts. */
  taken: number;
}

export interface Post {
  site: Platform;
  id: string;
  url: string;
  owner: string;
  avatar: string;
  caption: string;
  story: boolean;
  items: PostItem[];
  /** The music under a TikTok photo post. */
  sound?: { url: string; duration: number };
}

/** Another video an AI search may have meant. */
export interface SearchHit {
  id: string;
  title: string;
  channel: string;
  duration: number;
}

export type InfoResult =
  | { kind: "video"; video: VideoInfo; others?: SearchHit[] }
  | { kind: "playlist"; playlist: PlaylistInfo }
  | { kind: "post"; post: Post };

/** Bytes and pace while a download is moving data. */
export interface Transfer {
  /** Every stream so far, video and audio together. */
  downloaded: number;
  /** Bytes per second, when yt-dlp knows it. */
  speed: number | null;
  /** Seconds left on the stream being fetched, when known. */
  eta: number | null;
}

export interface DownloadProgress {
  percent: number;
  stage: string;
  /** Absent for stages that move no data: starting, merging, converting. */
  transfer?: Transfer;
}

export type Mode = "link" | "ai";

/** Resolves a link or an AI-search phrase into something downloadable. */
export function fetchInfo(url: string, mode: Mode): Promise<InfoResult> {
  return invoke<InfoResult>("fetch_info", { url, mode });
}

/** Titles, lengths and channels for one of several pasted links, without the
 *  slow format work: a video is one row, a playlist its rows. */
export function linkBrief(url: string): Promise<PlaylistEntry[]> {
  return invoke<PlaylistEntry[]>("link_brief", { url });
}

/** What an MP3 of this length weighs at this kbps. */
export function mp3Bytes(seconds: number, kbps: number): number | null {
  return seconds > 0 ? seconds * kbps * 125 : null;
}

export interface StartDownloadArgs {
  id: string;
  url: string;
  format: DownloadFormat;
  /** The height of an MP4; the kbps of an MP3, the saved choice if left out. */
  quality?: number;
  /** What a video of that height is called: a tall 720x1280 is 720p. */
  lines?: number;
  /** MP4 only; left out, it is H.264. */
  codec?: DownloadCodec;
  title: string;
  /**
   * Save straight into this folder instead of opening the save dialog. Set
   * only by the whole-playlist download, which asks for a folder once up
   * front — a dialog per track would make a 40-song mix 40 prompts.
   *
   * The name is derived from the title, and a clash gets " (2)" appended
   * rather than overwriting.
   */
  intoDir?: string;
  /**
   * The page Find saw this on. If the site refuses the plain download, it is
   * asked again the way that page would: as its referrer, with the sign-in
   * the built-in browser holds for it.
   */
  page?: string;
  /** The channel, for "a folder per channel" in Settings. */
  uploader?: string;
  /** A folder inside the download folder, instead of the channel's. */
  folder?: string;
  /** What the history keeps once it is saved; left out, it keeps nothing. */
  record?: { videoId: string; url: string; thumbnail: string; platform: Platform };
}

/**
 * Opens the native save dialog and downloads to the chosen path. Resolves
 * with the final file path. Rejects with "Save cancelled" if the user closes
 * the dialog, or "Download stopped" if they stop it mid-transfer — both are
 * deliberate user actions, and the UI treats them as such rather than as
 * failures.
 */
export async function startDownload(asked: StartDownloadArgs): Promise<string> {
  // Fixed when it joins the line, not when its turn comes.
  if (asked.format === "mp3") asked = { ...asked, quality: asked.quality ?? loadPrefs().mp3Kbps };
  let args = asked;
  const byChannel = loadPrefs().folderByChannel;
  const filePath = await runQueued(asked, async () => {
    args = await named(asked);
    return invoke<string>("start_download", {
      id: args.id,
      url: args.url,
      format: args.format,
      quality: args.quality ?? null,
      codec: args.codec ?? null,
      title: args.title,
      intoDir: args.intoDir ?? null,
      page: args.page ?? null,
      subfolder: args.folder || (byChannel ? args.uploader : null) || null,
      skipSponsors: loadPrefs().skipSponsors,
    });
  });
  if (args.record) {
    addHistory({ ...args.record, title: args.title, format: args.format, quality: args.lines ?? args.quality });
  }
  return filePath;
}

/** A pasted link whose title never came is asked for properly, or its file
 *  would be named after the address. Done when its turn comes, so fifty links
 *  are never fifty lookups at once; the download then reuses the answer. */
async function named(args: StartDownloadArgs): Promise<StartDownloadArgs> {
  if (args.title !== args.url) return args;
  const data = await stoppable(args.id, fetchInfo(args.url, "link"));
  if (data.kind !== "video") throw "Could not load this track.";
  const { id, title, uploader, webpageUrl, thumbnail } = data.video;
  const record = args.record && { ...args.record, videoId: id, thumbnail: thumbnail || args.record.thumbnail };
  describe(args.id, { title, record });
  return { ...args, url: webpageUrl || args.url, title, uploader, record };
}

/** Keeps yt2mp running beside the clock when its window is closed. */
export function setTray(on: boolean): Promise<void> {
  return invoke("set_tray", { on });
}

/**
 * The folder a playlist saves into: the download folder, asked for now if
 * this is the first download. Resolves with null if the user closes the
 * dialog.
 */
export function downloadFolder(): Promise<string | null> {
  return invoke<string | null>("download_folder");
}

/// A file on disk the converter can read.
export interface SourceInfo {
  /** Absolute path. Also the id the converter list keys its rows by. */
  path: string;
  name: string;
  sizeBytes: number | null;
  /** Seconds, or null when the container reports none — not an error. */
  duration: number | null;
  /** False when there is no audio stream; the UI refuses to queue those for MP3. */
  hasAudio: boolean;
  /** True when there is a real picture: a video or an image. Cover art in a
   *  song does not count. */
  hasVideo: boolean;
  /** Decides which formats are offered. */
  kind: FileKind;
  width: number | null;
  height: number | null;
  /** "h264", "vp9", "png"… for the file's card. */
  videoCodec: string | null;
  audioCodec: string | null;
}

export type FileKind = "video" | "audio" | "image";

/**
 * What a converted file should become.
 *
 * Deliberately narrower than DownloadFormat, which this looks like but is
 * not: that one picks a stream to fetch from a site, this one picks an
 * encoder to run locally. Keeping them separate means adding a download
 * format later cannot silently offer a conversion target ffmpeg has no
 * arguments for.
 */
export type ConvertTarget =
  // Video
  | "mp4" | "mkv" | "webm" | "mov" | "avi" | "flv" | "wmv" | "ts" | "mpg" | "3gp" | "ogv"
  // Moving pictures without sound
  | "gif" | "apng" | "webpanim"
  // Audio
  | "mp3" | "m4a" | "aac" | "wav" | "flac" | "alac" | "ogg" | "opus" | "wma" | "aiff" | "ac3" | "mp2" | "amr"
  // Image
  | "png" | "jpg" | "webp" | "avif" | "bmp" | "tiff" | "ico";

export type VideoCodec =
  | "h264" | "h265" | "av1" | "vp9" | "vp8" | "prores" | "mpeg4" | "wmv2" | "mpeg2" | "theora";

/** Everything besides the format; mirrors `convert::Options` in Rust. Every
 *  field is optional and the defaults change nothing. */
export interface ConvertOptions {
  videoCodec?: VideoCodec | null;
  quality?: "auto" | "high" | "medium" | "small";
  height?: number | null;
  fps?: number | null;
  rotate?: 90 | 180 | 270 | null;
  start?: number | null;
  end?: number | null;
  mute?: boolean;
  audioBitrate?: number | null;
  channels?: 1 | 2 | null;
  sampleRate?: number | null;
  normalize?: boolean;
  imageSize?: number | null;
}

/// One picked file: convertible, or a named reason it is not.
///
/// Files that cannot be read come back as entries rather than being dropped,
/// so picking five files and getting four rows never happens silently — the
/// fifth says what was wrong with it.
export type PickedFile =
  | { kind: "ok"; info: SourceInfo }
  | { kind: "bad"; path: string; name: string; reason: string };

/**
 * Opens a file picker for the converter tab.
 *
 * No extension filter is offered: the tab's promise is that whatever goes in
 * comes out converted, and a filter listing a dozen extensions would both
 * misrepresent that and hide a working file nobody thought to include.
 * Resolves with an empty array if the dialog is closed.
 */
export function pickMediaFiles(): Promise<PickedFile[]> {
  return invoke<PickedFile[]>("pick_media_files");
}

/**
 * Puts a converted file in the download folder (asking for one the first
 * time). Resolves with where it went, or null if no folder was chosen.
 */
export function saveConverted(path: string): Promise<string | null> {
  return invoke<string | null>("save_converted", { path });
}

/** Throws away a converted file that was never downloaded. */
export function discardConverted(path: string): Promise<void> {
  return invoke<void>("discard_converted", { path });
}

/** Probes files dropped onto the window; folders and the like are skipped. */
export function probeFiles(paths: string[]): Promise<PickedFile[]> {
  return invoke<PickedFile[]>("probe_files", { paths });
}

/**
 * Converts one file already on disk into the converter's own folder; nothing
 * reaches the user's files until `saveConverted`.
 *
 * Resolves with the path that was actually written, which is not always the
 * predictable one: converting an MP4 to MP4 cannot overwrite its own source,
 * so the backend picks a free name. Callers must read the result rather than
 * computing it.
 *
 * Reports progress on the same channel as downloads, so `onDownloadProgress`
 * works here unchanged. Rejects with "Conversion stopped" when the user stops
 * it — a deliberate action, which the UI treats as such rather than a failure.
 */
export function convertFile(args: {
  id: string;
  path: string;
  target: ConvertTarget;
  options: ConvertOptions;
  duration: number | null;
}): Promise<string> {
  return invoke<string>("convert_file", {
    id: args.id,
    path: args.path,
    target: args.target,
    options: args.options,
    duration: args.duration,
  });
}

/**
 * Saves an already-converted file somewhere else, through the save dialog.
 *
 * Copies rather than moves, so the converter row keeps working afterwards.
 * Resolves with null when the dialog is closed — a decision, not a failure.
 */
export function saveACopy(path: string, name: string): Promise<string | null> {
  return invoke<string | null>("save_a_copy", { path, name });
}

/** Size of a file on disk, or null. Used to show the converted file's size. */
export function fileSize(path: string): Promise<number | null> {
  return invoke<number | null>("file_size", { path });
}

/// One thing a page scan turned up.
export interface Found {
  /** The link to hand to the normal download path. */
  url: string;
  title: string;
  /** Seconds, or 0 when the site did not say — common on a flat listing. */
  duration: number;
  uploader: string;
  /** The site it turned out to live on, e.g. "Youtube". */
  site: string;
  /** How it was found. Shown on the row so the list explains itself. */
  how: "embedded" | "linked";
  /** A small picture for the row, or empty. */
  thumbnail: string;
}

/**
 * The quick pass: asks the extractor to look at the page as-is, which finds an
 * embedded player when there is an obvious one. A few seconds, one request.
 *
 * An empty result is the normal answer for most pages, not an error.
 */
export function scanPageQuick(url: string): Promise<Found[]> {
  return invoke<Found[]>("scan_page_quick", { url });
}

/**
 * The deep pass: fetches the page, keeps the media files it names, and asks
 * the extractor which of its links and declared embeds it recognises. Can
 * take a minute on a page full of videos, so each one is handed over as found.
 */
export function scanPageDeep(url: string, onFound: (f: Found) => void): Promise<Found[]> {
  return invoke<Found[]>("scan_page_deep", { url, onFound: new Channel<Found>(onFound) });
}

/**
 * Reads an open browser tab for the media it is playing. Unlike the two scans
 * above it sees the page as the signed-in user does.
 */
export async function scanTab(id: string): Promise<Found[]> {
  return orLocked(id, await invoke<Found[]>("tab_scan", { id }));
}

/** An empty answer from a page whose player is locked says so, by failing
 *  with the "(DRM)" message every other locked video gets. */
async function orLocked(id: string, found: Found[]): Promise<Found[]> {
  if (found.length === 0) await invoke("tab_locked", { id });
  return found;
}

/** How Rust (scan.rs, ROBOT) words a page that is behind a human check. */
export const ROBOT_CHECK = "This page wants to check that you're human first.";

/**
 * Opens the page in a hidden, muted tab and lets its own scripts start the
 * player, then reads what it loaded. Finds videos a page builds with
 * JavaScript, which neither the extractor nor the link harvest can see.
 * Empty where there is no built-in browser (not Windows). Gives up, closing
 * the tab, once `cancelled` says so.
 */
export async function scanRendered(url: string, cancelled: () => boolean): Promise<Found[]> {
  const id = "scan-" + crypto.randomUUID().slice(0, 8);
  try {
    await invoke("tab_open", { id, url, show: false });
  } catch {
    return [];
  }
  try {
    // Quick reads (no extractor) for up to ~20 s while the page loads and its
    // play buttons are pressed; done early once two reads agree on a
    // non-empty list. Then one full read that also checks frames and links.
    let last = -1;
    for (let i = 0; i < 13; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (cancelled()) return [];
      const now = await invoke<Found[]>("tab_scan", { id, probe: false }).catch(
        () => [] as Found[]
      );
      if (now.length > 0 && now.length === last) break;
      last = now.length;
    }
    const all = await invoke<Found[]>("tab_scan", { id, probe: true }).catch((e) => {
      if (e === ROBOT_CHECK) throw e;
      return [] as Found[];
    });
    return await orLocked(id, all);
  } finally {
    invoke("tab_close", { id }).catch(() => {});
  }
}

/** Pictures on an open tab as it looks now: the page address and the list. */
export function tabImages(id: string): Promise<[string, string[]]> {
  return invoke<[string, string[]]>("tab_images", { id });
}

/** Every picture on a page, in page order. */
export function scanImages(url: string): Promise<string[]> {
  return invoke<string[]>("scan_images", { url });
}

/** Saves one picture into the download folder and returns where it went. */
export function saveImage(url: string, page: string, folder?: string): Promise<string> {
  return invoke<string>("save_image", { url, page, folder: folder ?? null });
}

/** Writes a text file into `folder` inside the download folder. */
export function saveText(folder: string, name: string, content: string): Promise<string> {
  return invoke<string>("save_text", { folder, name, content });
}

/** Saves subtitles as .srt into `folder`, one language or several with commas
 *  between; resolves to the folder. */
export function saveSubs(url: string, folder: string, lang: string, auto: boolean): Promise<string> {
  return invoke<string>("save_subs", { url, folder, lang, auto });
}

export function stopDownload(id: string): Promise<void> {
  // One still waiting its turn never reached Rust.
  if (cancelQueued(id)) return Promise.resolve();
  return invoke("stop_download", { id });
}

/** Opens the containing folder in the system file manager. */
export function revealFile(path: string): Promise<void> {
  return invoke("reveal_file", { path });
}

/// Settings that persist between runs.
export interface Settings {
  /** Browser to borrow cookies from, or null to share nothing. */
  cookiesFrom: string | null;
  /** Where downloads are saved without asking; null until the first one. */
  downloadDir: string | null;
}

interface RawSettings {
  cookies_from: string | null;
  download_dir: string | null;
}

/// Rust uses snake_case on the wire; this is the only place that difference
/// exists, so the rest of the UI never sees it.
function toSettings(raw: RawSettings): Settings {
  return { cookiesFrom: raw.cookies_from, downloadDir: raw.download_dir ?? null };
}

export async function getSettings(): Promise<Settings> {
  return toSettings(await invoke<RawSettings>("get_settings"));
}

/// Saves the cookie choice. Returns what was actually stored, which may differ
/// from what was sent if a value was rejected — callers should render the
/// result rather than assume their input took effect.
export async function saveSettings(next: Pick<Settings, "cookiesFrom">): Promise<Settings> {
  return toSettings(
    await invoke<RawSettings>("save_settings", {
      next: { cookies_from: next.cookiesFrom },
    })
  );
}

/// Picks a new download folder. Null when the dialog was closed.
export async function chooseDownloadDir(): Promise<Settings | null> {
  const raw = await invoke<RawSettings | null>("choose_download_dir");
  return raw ? toSettings(raw) : null;
}

/// Forgets the download folder, so the next download asks for one.
export async function forgetDownloadDir(): Promise<Settings> {
  return toSettings(await invoke<RawSettings>("forget_download_dir"));
}

/// What the AI features have used, and whether the person has a key of their
/// own (which lifts the allowance).
export interface AiUsage {
  limit: number;
  searchUsed: number;
  verifyUsed: number;
  /** Seconds until the counters start again; 0 when none is running. */
  resetsIn: number;
  ownKey: boolean;
  /** The tail of the saved key, e.g. "…a1b2". */
  keyHint: string | null;
}

interface RawAiUsage {
  limit: number;
  search_used: number;
  verify_used: number;
  resets_in: number;
  own_key: boolean;
  key_hint: string | null;
}

function toAiUsage(raw: RawAiUsage): AiUsage {
  return {
    limit: raw.limit,
    searchUsed: raw.search_used,
    verifyUsed: raw.verify_used,
    resetsIn: raw.resets_in,
    ownKey: raw.own_key,
    keyHint: raw.key_hint,
  };
}

export async function aiUsage(): Promise<AiUsage> {
  return toAiUsage(await invoke<RawAiUsage>("ai_usage"));
}

/// Saves the person's own Groq key (checked against Groq first), or forgets it
/// when given null.
export async function setGroqKey(key: string | null): Promise<AiUsage> {
  return toAiUsage(await invoke<RawAiUsage>("set_groq_key", { key }));
}

/// Fires when a daily allowance runs out, once per 24 hours for each of the
/// two uses: the AI search, and the check of Spotify matches.
export function onAiLimit(callback: (kind: "search" | "verify") => void): () => void {
  let unlisten: (() => void) | null = null;
  let cancelled = false;

  listen<"search" | "verify">("ai:limit", (e) => callback(e.payload)).then((fn) => {
    if (cancelled) {
      fn();
      return;
    }
    unlisten = fn;
  });

  return () => {
    cancelled = true;
    unlisten?.();
  };
}

/// A browser installed on this machine.
export interface Browser {
  /** Display name, e.g. "Zen". */
  label: string;
  /** The yt-dlp argument identifying it; also what gets stored in settings. */
  arg: string;
  /** Chromium-family browsers lock their cookie store while running. */
  chromium: boolean;
}

export function detectedBrowsers(): Promise<Browser[]> {
  return invoke<Browser[]>("detected_browsers");
}

/// The display name for a saved choice, since settings hold the raw argument.
export function browserLabel(arg: string): Promise<string | null> {
  return invoke<string | null>("browser_label", { arg });
}

/// What happened when one browser was tested against a login-gated post.
export type ProbeOutcome =
  | { status: "works" }
  | { status: "notsignedin" }
  | { status: "locked" }
  | { status: "signedinbutblocked" }
  | { status: "failed"; reason: string };

export interface ProbeStep {
  label: string;
  arg: string;
  outcome: ProbeOutcome;
}

/// Tries every installed browser and saves the first one that is signed in.
/// Resolves with what each browser did, so the UI can explain the result.
export function findWorkingBrowser(): Promise<ProbeStep[]> {
  return invoke<ProbeStep[]>("find_working_browser");
}

/// Fires as each browser is about to be tested, carrying its name.
export function onLoginProbing(callback: (label: string) => void): () => void {
  let unlisten: (() => void) | null = null;
  let cancelled = false;

  listen<string>("login:probing", (e) => callback(e.payload)).then((fn) => {
    if (cancelled) {
      fn();
      return;
    }
    unlisten = fn;
  });

  return () => {
    cancelled = true;
    unlisten?.();
  };
}

/// State of the three external binaries (yt-dlp, ffmpeg, the JS runtime).
/// They are downloaded on first run rather than bundled, so the UI has to be
/// able to ask whether they are there yet.
export interface ToolsStatus {
  ready: boolean;
  /// Labels of what is still missing, for the first-run copy.
  missing: string[];
  ytdlpVersion: string | null;
}

interface RawToolsStatus {
  ready: boolean;
  missing: string[];
  ytdlp_version: string | null;
}

function toToolsStatus(raw: RawToolsStatus): ToolsStatus {
  return {
    ready: raw.ready,
    missing: raw.missing,
    ytdlpVersion: raw.ytdlp_version,
  };
}

export async function toolsStatus(): Promise<ToolsStatus> {
  return toToolsStatus(await invoke<RawToolsStatus>("tools_status"));
}

/// Downloads whatever is missing. Anything already present is left alone, so
/// this is safe to retry after a failed or interrupted first run.
export async function ensureTools(): Promise<ToolsStatus> {
  return toToolsStatus(await invoke<RawToolsStatus>("ensure_tools"));
}

/// Re-downloads yt-dlp on its own — the fix for a site that broke upstream.
export async function updateYtdlp(): Promise<ToolsStatus> {
  return toToolsStatus(await invoke<RawToolsStatus>("update_ytdlp"));
}

/// What a check against yt-dlp's releases found. Rust serialises this in
/// camelCase already, so there is no snake_case shape to convert.
export interface YtdlpCheck {
  current: string | null;
  latest: string | null;
  /// True only when both versions are known and differ — an unknown answer is
  /// never reported as "an update is waiting".
  updateAvailable: boolean;
}

/// Asks whether a newer yt-dlp exists without downloading it, so the button
/// can offer an update rather than always re-fetching 17 MB to find out.
export function checkYtdlp(): Promise<YtdlpCheck> {
  return invoke<YtdlpCheck>("check_ytdlp");
}

/// The running app version, read from the bundle rather than a constant so it
/// always matches what was actually installed.
export function appVersion(): Promise<string> {
  return invoke<string>("app_version");
}

/// True when a package manager (the AUR, on Arch) brings new versions.
export function updatedBySystem(): Promise<boolean> {
  return invoke<boolean>("updated_by_system");
}

export interface ToolProgress {
  label: string;
  percent: number;
  stage: string;
}

/// Progress while the tools download. Same shape as download progress, but on
/// its own channel so a first-run fetch and a video download never collide.
export function onToolsProgress(
  callback: (p: ToolProgress) => void
): () => void {
  let unlisten: (() => void) | null = null;
  let cancelled = false;

  listen<ToolProgress>("tools-progress", (e) => callback(e.payload)).then(
    (fn) => {
      if (cancelled) {
        fn();
        return;
      }
      unlisten = fn;
    }
  );

  return () => {
    cancelled = true;
    unlisten?.();
  };
}

interface ProgressEvent {
  id: string;
  percent: number;
  stage: string;
  transfer?: Transfer;
}

/**
 * Subscribes to progress for one download id. Rust pushes these as events, so
 * unlike the Electron build there is no polling loop against a progress
 * endpoint. Returns an unsubscribe function.
 */
export function onDownloadProgress(
  id: string,
  callback: (p: DownloadProgress) => void
): () => void {
  // listen() is async but callers want a synchronous unsubscribe, so the
  // handle is captured once it resolves and a flag covers the window where
  // unsubscribe is called before that happens.
  let unlisten: (() => void) | null = null;
  let cancelled = false;

  listen<ProgressEvent>("download:progress", (event) => {
    if (event.payload.id !== id) return;
    callback({
      percent: event.payload.percent,
      stage: event.payload.stage,
      transfer: event.payload.transfer,
    });
  }).then((fn) => {
    if (cancelled) {
      fn();
      return;
    }
    unlisten = fn;
  });

  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })} ${units[i]}`;
}

/** "4.2 MB/s" */
export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(Math.round(bytesPerSecond))}/s`;
}

/** Time left, the way a person would say it: "13s left", "4 min left". */
export function formatEta(seconds: number): string {
  if (seconds < 60) return t("{n}s left", { n: Math.max(1, Math.round(seconds)) });
  if (seconds < 3600) return t("{n} min left", { n: Math.round(seconds / 60) });
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m > 0 ? t("{h} h {n} min left", { h, n: m }) : t("{n} h left", { n: h });
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** A picture the interface drew itself; `data` is base64. */
export const saveDrawing = (name: string, ext: "png" | "svg", data: string) => invoke<string>("save_drawing", { name, ext, data });

/** A small picture of a file on this computer, or null. */
export const fileThumb = (path: string) => invoke<string | null>("file_thumb", { path });

/** The sites someone can sign in to, and whether they are, read from the
 *  in-app browser's cookies. Empty where there is no in-app browser. */
export const siteLogins = () => invoke<{ site: Platform; signedIn: boolean }[]>("site_logins");
export const siteLogout = (site: Platform) => invoke<void>("site_logout", { site });
