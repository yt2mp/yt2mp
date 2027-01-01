//! yt2mp — Tauri backend.
//!
//! Replaces the Electron build's three-layer arrangement (renderer → preload
//! bridge → main process → localhost Next server → yt-dlp) with two layers:
//! the webview calls a command, Rust runs yt-dlp. There is no HTTP server, no
//! second Node process, and no port to negotiate at startup.

mod binaries;
mod browsers;
mod cache_node;
mod convert;
mod groq;
mod instagram;
mod logins;
mod quota;
mod platform;
mod scan;
mod search;
mod settings;
mod sponsor;
mod spotify;
mod deezer;
mod tabs;
mod tiktok;
mod tools;
mod ytdlp;

use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use ytdlp::Control;

/// Tracks in-flight downloads so pause/resume/stop can act on the right one
/// when several are running at once (e.g. two playlist tracks).
#[derive(Default)]
struct Downloads {
    inner: Mutex<HashMap<String, tokio::sync::watch::Sender<Control>>>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum InfoResult {
    Video {
        video: ytdlp::VideoInfo,
        /// AI search only: the next likeliest videos.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        others: Vec<search::Hit>,
    },
    Playlist { playlist: ytdlp::PlaylistInfo },
    /// Pictures, or several pictures and videos under one link.
    Post { post: instagram::Post },
}

/// Resolves a link (single item or collection) or, in AI mode, a description.
///
/// URL validation is deliberately shallow: this checks only that the input
/// looks like a link and works out which site it belongs to. Deciding whether
/// a URL is actually downloadable is yt-dlp's job — it ships ~1750 extractors,
/// and re-implementing per-site URL shapes here would reject valid links the
/// moment a site changed one.
#[tauri::command]
async fn fetch_info(app: AppHandle, url: String, mode: String) -> Result<InfoResult, String> {
    let clean = url.trim().to_string();
    if clean.is_empty() {
        return Err(if mode == "ai" {
            "Describe what you're looking for.".into()
        } else {
            "Paste a link to get started.".into()
        });
    }

    // AI mode never touches URL parsing: the words go to search.rs.
    if mode == "ai" {
        let mut hits = search::find(&clean).await?;
        let first = hits.remove(0);
        let video = ytdlp::get_video_info(&first.url(), platform::Platform::YouTube)
            .await
            .map_err(|e| platform::explain_error(&e, platform::Platform::YouTube))?;
        return Ok(InfoResult::Video { video, others: hits });
    }

    let Some(detected) = platform::detect(&clean) else {
        return Err("That doesn't look like a link. Paste a URL, or switch to AI search.".into());
    };

    if detected.is_matched() {
        return music_info(&clean, detected).await;
    }

    if platform::is_collection(&clean, detected) {
        let playlist = ytdlp::get_playlist_info(&clean, detected)
            .await
            .map_err(|e| platform::explain_error(&e, detected))?;
        return Ok(InfoResult::Playlist { playlist });
    }

    logins::refresh(&app, detected).await;
    if detected == platform::Platform::Instagram {
        return instagram_info(&clean).await;
    }
    if detected == platform::Platform::TikTok {
        return tiktok_info(&clean).await;
    }

    let video = ytdlp::get_video_info(&clean, detected)
        .await
        .map_err(|e| platform::explain_error(&e, detected))?;
    Ok(InfoResult::Video { video, others: Vec::new() })
}

/// A lone video goes to yt-dlp, which knows its qualities. Everything else on
/// Instagram, and a video yt-dlp is refused, comes from src/instagram.rs.
async fn instagram_info(url: &str) -> Result<InfoResult, String> {
    let site = platform::Platform::Instagram;
    let cookie = logins::header(site);
    let code = match instagram::parse(url) {
        Some(instagram::Link::Post(code)) => Some(code),
        Some(story) => {
            let cookie = cookie.ok_or_else(|| platform::needs_login(site))?;
            return Ok(InfoResult::Post { post: instagram::story(&story, &cookie).await? });
        }
        None => None,
    };
    let public = match &code {
        Some(code) => instagram::public(code).await,
        None => None,
    };
    if let Some(post) = public.clone().filter(|p| !p.is_single_video()) {
        return Ok(InfoResult::Post { post });
    }
    let refused = match ytdlp::get_video_info(url, site).await {
        Ok(video) => return Ok(InfoResult::Video { video, others: Vec::new() }),
        Err(e) => platform::explain_error(&e, site),
    };
    if let Some(post) = public {
        return Ok(InfoResult::Post { post });
    }
    match (code, cookie) {
        (Some(code), Some(cookie)) => {
            let post = instagram::signed(&code, &cookie).await.map_err(|_| refused)?;
            Ok(InfoResult::Post { post })
        }
        // The photos can be saved, only not without being let in.
        (Some(_), None) if refused == platform::ONLY_PHOTOS => Err(platform::needs_login(site)),
        _ => Err(refused),
    }
}

/// A video goes to yt-dlp, a photo post to src/tiktok.rs.
async fn tiktok_info(url: &str) -> Result<InfoResult, String> {
    let site = platform::Platform::TikTok;
    let id = match tiktok::photo_id(url).await {
        Some(id) => id,
        None => match ytdlp::get_video_info(url, site).await {
            // Sound without a picture is a photo post under a video address.
            Ok(video) if video.available_heights.is_empty() => {
                return Ok(match tiktok::photos(&video.id, logins::header(site)).await {
                    Ok(post) => InfoResult::Post { post },
                    Err(_) => InfoResult::Video { video, others: Vec::new() },
                });
            }
            Ok(video) => return Ok(InfoResult::Video { video, others: Vec::new() }),
            Err(e) => return Err(platform::explain_error(&e, site)),
        },
    };
    let post = tiktok::photos(&id, logins::header(site)).await?;
    Ok(InfoResult::Post { post })
}

/// One link of several pasted at once: see `ytdlp::brief`. YouTube is read
/// without its format work, which is the slow part and not needed for a row.
#[tauri::command]
async fn link_brief(app: AppHandle, url: String) -> Result<Vec<ytdlp::PlaylistEntry>, String> {
    let Some(detected) = platform::detect(&url) else {
        return Err("That doesn't look like a link.".into());
    };
    if detected == platform::Platform::Instagram {
        logins::refresh(&app, detected).await;
        if let InfoResult::Post { post } = instagram_info(&url).await? {
            return Ok(post_rows(post));
        }
    }
    if detected == platform::Platform::TikTok {
        if let Some(id) = tiktok::photo_id(&url).await {
            return Ok(post_rows(tiktok::photos(&id, logins::header(detected)).await?));
        }
    }
    let read_as = match detected {
        platform::Platform::YouTube => platform::Platform::Other,
        other => other,
    };
    ytdlp::brief(&url, read_as)
        .await
        .map_err(|e| platform::explain_error(&e, detected))
}

/// A post's pictures and videos as rows of a list.
fn post_rows(post: instagram::Post) -> Vec<ytdlp::PlaylistEntry> {
    let many = post.items.len() > 1;
    let name = post.title();
    post.items
        .into_iter()
        .enumerate()
        .map(|(i, item)| ytdlp::PlaylistEntry {
            id: format!("{}-{i}", post.id),
            title: if many { format!("{name} {}", i + 1) } else { name.clone() },
            url: item.url,
            duration: item.duration,
            uploader: post.owner.clone(),
            thumbnail: item.thumb,
            photo: !item.video,
        })
        .collect()
}

/// What a Spotify or Deezer link names.
enum Music {
    Song(spotify::Track),
    List(spotify::Collection),
}

async fn read_music(url: &str, site: platform::Platform) -> Result<Music, String> {
    if site == platform::Platform::Deezer {
        let link = deezer::resolve(url).await?;
        return Ok(match link.kind {
            spotify::Kind::Track => Music::Song(deezer::track(&link.id).await?),
            _ => Music::List(deezer::collection(&link).await?),
        });
    }
    let link = spotify::resolve(url).await?;
    Ok(match link.kind {
        spotify::Kind::Track => Music::Song(spotify::track(&link.id).await?),
        _ => Music::List(spotify::collection(&link).await?),
    })
}

/// A Spotify or Deezer song becomes its YouTube Music match, dressed in the
/// site's own name, artists and cover. An album or playlist becomes a list of
/// that site's song links, each matched when it is opened or downloaded.
async fn music_info(url: &str, site: platform::Platform) -> Result<InfoResult, String> {
    let song = match read_music(url, site).await? {
        Music::Song(song) => song,
        Music::List(list) => {
            let entries = list
                .tracks
                .iter()
                .map(|t| ytdlp::PlaylistEntry {
                    id: t.id.clone(),
                    title: t.title.clone(),
                    url: t.url.clone(),
                    duration: t.duration,
                    uploader: t.artist_line(),
                    thumbnail: t.cover.clone().unwrap_or_default(),
                    photo: false,
                })
                .collect();
            return Ok(InfoResult::Playlist {
                playlist: ytdlp::PlaylistInfo { id: list.id, title: list.title, entries },
            });
        }
    };
    let found = spotify::find(&song).await?;
    let mut video = ytdlp::get_video_info(&found.candidate.watch_url(), platform::Platform::YouTube)
        .await
        .map_err(|e| platform::explain_error(&e, platform::Platform::YouTube))?;

    // Audio only: a YouTube Music song's "video" is its cover on a loop.
    video.title = song.file_title();
    video.uploader = found.candidate.album.clone().unwrap_or_else(|| song.artist_line());
    if let Some(cover) = song.cover.clone() {
        video.thumbnail = cover;
    }
    video.available_heights.clear();
    video.qualities.clear();
    video.platform = site;
    video.can_embed = false;
    video.webpage_url = found.candidate.watch_url();
    video.source_url = Some(song.url);
    Ok(InfoResult::Video { video, others: Vec::new() })
}

/// Turns a video title into a filename that is safe on Windows/macOS/Linux.
/// Falls back to a timestamped name so two downloads never silently overwrite
/// each other.
/// Every file this app saves starts with "yt2mp-", the way an image saved
/// from ChatGPT starts with "ChatGPT Image": in a full Downloads folder it
/// says where the file came from.
pub fn branded(name: &str) -> String {
    if name.starts_with("yt2mp-") {
        name.to_string()
    } else {
        format!("yt2mp-{name}")
    }
}

fn safe_file_name(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .filter(|c| !c.is_control())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    let cleaned: String = cleaned.chars().take(120).collect();
    let cleaned = cleaned.trim_end_matches(['.', ' ']).to_string();

    // Windows keeps these names for devices, with any extension: a video
    // titled "CON" or "nul" cannot be saved as CON.mp3 at all.
    if is_reserved_on_windows(&cleaned) {
        return format!("{cleaned}_");
    }

    if !cleaned.is_empty() {
        return cleaned;
    }

    format!(
        "yt2mp-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    )
}

fn is_reserved_on_windows(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.len() == 4
            && upper.as_bytes()[3].is_ascii_digit())
}

#[derive(Serialize, Clone)]
struct ProgressEvent {
    id: String,
    percent: f64,
    stage: String,
    /// Bytes and pace, while a download is actually moving data. Absent for
    /// conversions and for stages that move none (starting, merging).
    #[serde(skip_serializing_if = "Option::is_none")]
    transfer: Option<ytdlp::Transfer>,
}

/// Preferred window size, in logical pixels, on a screen large enough for it.
const PREFERRED_W: f64 = 900.0;
const PREFERRED_H: f64 = 760.0;

/// Shrink the window to fit the screen it opens on, and re-centre it.
///
/// The configured 900x760 is a good size at 1080p and does not fit a 1366x768
/// laptop at all: 760px of window plus a taskbar exceeds the 768px screen, so
/// the bottom of the app — including whatever the user was reaching for —
/// ends up under the taskbar or off-screen entirely, on a window with no
/// title bar to drag it back by.
///
/// Work-area rather than full screen size, so the taskbar is already excluded
/// rather than guessed at. Only ever shrinks: on a large monitor this leaves
/// the configured size alone.
fn fit_window_to_screen(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    // No monitor information is a reason to leave the window as configured,
    // not to guess at a size.
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };

    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let avail_w = area.size.width as f64 / scale;
    let avail_h = area.size.height as f64 / scale;

    // Leave a margin so the window reads as a window rather than something
    // wedged into the screen edge to edge.
    let w = PREFERRED_W.min(avail_w - 40.0);
    let h = PREFERRED_H.min(avail_h - 40.0);

    if w >= PREFERRED_W && h >= PREFERRED_H {
        return;
    }

    // Never below the minimums the layout needs to stay usable; on a screen
    // smaller than that, a window running off the edge is still better than
    // one whose contents overlap.
    let w = w.max(560.0);
    let h = h.max(480.0);

    let _ = window.set_size(tauri::LogicalSize::new(w, h));
    let _ = window.center();
}

/// Destinations that downloads still running have claimed. A download only
/// appears at its final name once it is complete, so the disk alone cannot
/// say that a name is taken: two downloads of the same title into the same
/// folder would both pick "Song.mp3" and the second would replace the first.
static CLAIMED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// A destination reserved for one download, released when dropped.
struct Claim {
    path: PathBuf,
}

impl Claim {
    /// The first free name for `desired`, free both on disk and among the
    /// downloads still running.
    fn new(desired: &Path) -> Self {
        let mut claimed = CLAIMED.lock().unwrap();
        let path = free_path(desired, |p| p.exists() || claimed.iter().any(|c| c == p));
        claimed.push(path.clone());
        Self { path }
    }
}

impl Drop for Claim {
    fn drop(&mut self) {
        CLAIMED.lock().unwrap().retain(|c| c != &self.path);
    }
}

/// Returns a path that does not exist yet, adding " (2)", " (3)" … before the
/// extension.
///
/// Only used for whole-playlist downloads. The save dialog asks about
/// overwriting on its own, but a playlist saving unattended has no one to ask
/// — and mixes really do repeat titles, so without this a 40-track mix with
/// two "Intro" entries would silently end up with 39 files.
fn unique_path(desired: &Path) -> PathBuf {
    free_path(desired, Path::exists)
}

/// `unique_path` with the test for "taken" supplied by the caller.
fn free_path(desired: &Path, taken: impl Fn(&Path) -> bool) -> PathBuf {
    if !taken(desired) {
        return desired.to_path_buf();
    }
    let dir = desired.parent().unwrap_or(Path::new("."));
    let stem = desired
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "download".into());
    let ext = desired
        .extension()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();

    for n in 2..1000 {
        let candidate = dir.join(if ext.is_empty() {
            format!("{stem} ({n})")
        } else {
            format!("{stem} ({n}).{ext}")
        });
        if !taken(&candidate) {
            return candidate;
        }
    }
    desired.to_path_buf()
}

/// The folder a whole playlist saves into: the download folder, asked for
/// here if this is the first download. Called once before the queue starts,
/// so a first-time playlist asks a single time rather than per track.
#[tauri::command]
async fn download_folder(app: AppHandle) -> Result<Option<String>, String> {
    Ok(download_folder_or_ask(&app)
        .await?
        .map(|d| d.to_string_lossy().into_owned()))
}

/// Opens a file picker for the converter tab and reports what was chosen.
///
/// No extension filter is offered on purpose: the tab takes whatever ffmpeg
/// can read, and a filter listing a few dozen extensions would hide a working
/// file whose extension nobody thought to include. ffmpeg decides what it can read, and
/// [`convert::probe`] reports the verdict per file before anything runs.
///
/// Files that cannot be read are returned as errors rather than dropped, so
/// the UI can say which file it refused and why instead of silently picking
/// up four of the five files someone selected.
#[tauri::command]
async fn pick_media_files(app: AppHandle) -> Result<Vec<ProbedFile>, String> {
    let start_dir = app
        .path()
        .audio_dir()
        .or_else(|_| app.path().download_dir())
        .unwrap_or_else(|_| PathBuf::from("."));

    let picked = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || {
            app.dialog()
                .file()
                .set_directory(&start_dir)
                .blocking_pick_files()
        }
    })
    .await
    .map_err(|e| format!("File dialog failed: {e}"))?;

    let Some(picked) = picked else {
        return Ok(Vec::new());
    };

    let paths = picked.into_iter().filter_map(|p| p.into_path().ok()).collect();
    Ok(probe_all(paths).await)
}

/// Files dropped onto the converter, probed the same way as picked ones.
///
/// The drop hands the webview paths, not files, and they can be anything —
/// a folder, a shortcut, a document. Only regular files are looked at; the
/// rest are dropped silently, since "you dropped a folder" is not something
/// to report file by file.
#[tauri::command]
async fn probe_files(paths: Vec<String>) -> Vec<ProbedFile> {
    let files = paths
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .collect();
    probe_all(files).await
}

/// Probes each file, keeping the unreadable ones as named refusals so the UI
/// can say which file it turned down and why.
async fn probe_all(paths: Vec<PathBuf>) -> Vec<ProbedFile> {
    let mut out = Vec::new();
    for group in paths.chunks(6) {
        let running: Vec<_> = group.iter().cloned().map(|p| tokio::spawn(probe_one(p))).collect();
        for file in running {
            // Only a panic loses one, and that already went to the log.
            out.extend(file.await.ok());
        }
    }
    out
}

async fn probe_one(path: PathBuf) -> ProbedFile {
    match convert::probe(&path).await {
        Ok(info) => ProbedFile::Ok { info },
        Err(reason) => ProbedFile::Bad {
            path: path.to_string_lossy().into_owned(),
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
            reason,
        },
    }
}

/// Saves an already-converted file somewhere else, via the save dialog.
///
/// The converter writes beside the original because that is what makes it
/// usable on twenty files at once. This is the escape hatch for the one file
/// someone wants somewhere specific — it copies rather than moves, so the
/// list's own row keeps working afterwards.
///
/// The dialog's filter is taken from the file's own extension rather than
/// being fixed to MP3: offering "MP3 audio" while saving an MP4 would have
/// the dialog append `.mp3` to a video on the platforms that enforce their
/// filter, producing a file that will not open.
#[tauri::command]
async fn save_a_copy(app: AppHandle, path: String, name: String) -> Result<Option<String>, String> {
    let source = PathBuf::from(&path);
    if !source.is_file() {
        return Err("That file was moved or deleted.".into());
    }

    let start_dir = app
        .path()
        .audio_dir()
        .or_else(|_| app.path().download_dir())
        .unwrap_or_else(|_| PathBuf::from("."));

    // Whatever the file already is. An unknown extension gets no filter at
    // all, which is better than a wrong one.
    let extension = source
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase());

    let chosen = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || {
            let mut dialog = app
                .dialog()
                .file()
                .set_directory(&start_dir)
                .set_file_name(&name);

            if let Some(extension) = extension.as_deref() {
                let label = match extension {
                    "mp3" => "MP3 audio",
                    "mp4" => "MP4 video",
                    other => return dialog.add_filter(other, &[other]).blocking_save_file(),
                };
                dialog = dialog.add_filter(label, &[extension]);
            }

            dialog.blocking_save_file()
        }
    })
    .await
    .map_err(|e| format!("Save dialog failed: {e}"))?;

    // Closing the dialog is a decision, not a failure: None travels back as a
    // plain result so the UI leaves the row exactly as it was.
    let Some(chosen) = chosen else {
        return Ok(None);
    };

    let dest = chosen
        .into_path()
        .map_err(|_| "That save location can't be used.".to_string())?;

    if dest == source {
        return Ok(Some(dest.to_string_lossy().into_owned()));
    }

    tokio::fs::copy(&source, &dest)
        .await
        .map_err(|_| "Couldn't save it there. Try another folder.".to_string())?;

    Ok(Some(dest.to_string_lossy().into_owned()))
}

/// The size of a file on disk, for showing the MP3 that replaced a source in
/// the converter list. None rather than an error: a missing size is worth
/// leaving blank, not worth a failure.
#[tauri::command]
async fn file_size(path: String) -> Option<u64> {
    tokio::fs::metadata(&path).await.ok().map(|m| m.len())
}

/// Looks for downloadable media on a page that is not itself a video page.
///
/// Split into two commands rather than one, because they cost different
/// things and the user is told which is running. `scan_page_quick` is a few
/// seconds and always safe; `scan_page_deep` fetches the page and tests its
/// links, and is only run when the user asks for it after the quick pass came
/// back empty.
#[tauri::command]
async fn scan_page_quick(url: String) -> Result<Vec<scan::Found>, String> {
    let clean = url.trim();
    if clean.is_empty() {
        return Err("Paste the address of the page you want to search.".into());
    }
    if platform::detect(clean).is_none() {
        return Err("That doesn't look like a link. Paste a page address.".into());
    }

    scan::quick(clean).await
}

/// Every picture on a page, in page order. The page is fetched from outside
/// like the other scans, so one behind a sign-in comes back empty.
#[tauri::command]
async fn scan_images(url: String) -> Result<Vec<String>, String> {
    let clean = url.trim();
    if platform::detect(clean).is_none() {
        return Err("That doesn't look like a link. Paste a page address.".into());
    }
    scan::images(clean).await
}

/// A folder or file name from a title: no path characters, no trailing dots.
fn safe_name(raw: &str) -> String {
    let s: String = raw
        .chars()
        .map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .take(90)
        .collect();
    s.trim().trim_end_matches('.').to_string()
}

/// Writes a text file (a description, a tag list) into a folder inside the
/// download folder. The text comes from the page's own info, already on
/// screen, so nothing is fetched.
#[tauri::command]
async fn save_text(app: AppHandle, folder: String, name: String, content: String) -> Result<String, String> {
    let Some(root) = download_folder_or_ask(&app).await? else {
        return Err("Save cancelled".into());
    };
    let (folder, name) = (safe_name(&folder), safe_name(&name));
    if folder.is_empty() || name.is_empty() {
        return Err("That name isn't usable.".into());
    }
    let dir = root.join(folder);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|_| "Couldn't make the folder.".to_string())?;
    let path = unique_path(&dir.join(format!("{name}.txt")));
    tokio::fs::write(&path, content)
        .await
        .map_err(|_| "Couldn't save the file.".to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Saves a picture the interface drew itself (a QR code), base64 in.
#[tauri::command]
async fn save_drawing(app: AppHandle, name: String, ext: String, data: String) -> Result<String, String> {
    use base64::Engine;
    if !["png", "svg"].contains(&ext.as_str()) {
        return Err("That isn't an image address.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| "Couldn't save the image.".to_string())?;
    let Some(root) = download_folder_or_ask(&app).await? else {
        return Err("Save cancelled".into());
    };
    let path = unique_path(&root.join(format!("{}.{ext}", branded(&safe_file_name(&name)))));
    tokio::fs::write(&path, bytes)
        .await
        .map_err(|_| "Couldn't save the image.".to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// A small picture of a file on the converter's list: a frame of a video, the
/// cover of a song. None when it has neither.
#[tauri::command]
async fn file_thumb(path: String) -> Option<String> {
    convert::thumb(std::path::Path::new(&path)).await
}

/// Saves subtitle tracks as .srt next to the other extras: one language, or
/// several with commas between. `auto` lets machine-made ones stand in for a
/// language nobody wrote.
#[tauri::command]
async fn save_subs(
    app: AppHandle,
    url: String,
    folder: String,
    lang: String,
    auto: bool,
) -> Result<String, String> {
    let Some(root) = download_folder_or_ask(&app).await? else {
        return Err("Save cancelled".into());
    };
    let platform = platform::detect(url.trim()).ok_or("That doesn't look like a link.")?;
    let dir = root.join(safe_name(&folder));
    let wanted = lang.split(',').count();
    let mut args = ytdlp::ffmpeg_location_args();
    if auto {
        args.push("--write-auto-subs".into());
    }
    args.extend([
        "--skip-download".into(),
        "--write-subs".into(),
        // One language refused must not lose the rest, and asking for forty
        // in one breath is what gets them refused.
        "--ignore-errors".into(),
        "--sleep-subtitles".into(),
        "1".into(),
        "--sub-langs".into(),
        lang,
        "--convert-subs".into(),
        "srt".into(),
        "--windows-filenames".into(),
        "--no-playlist".into(),
        "-o".into(),
        format!("{}/%(title).100B.%(ext)s", dir.to_string_lossy()),
        url,
    ]);
    let time = std::time::Duration::from_secs(60 + 5 * wanted as u64);
    let count = |out: String| out.matches("Writing video subtitles to").count();
    let fast = ytdlp::fast_client_args(platform);
    let mut saved = 0;
    if !fast.is_empty() {
        let args = [fast, args.clone()].concat();
        match ytdlp::run_ytdlp_within(args, platform, time).await {
            Ok(out) => saved = count(out),
            Err(e) if e == platform::BOT_CHECK => return Err(e),
            Err(_) => {}
        }
    }
    if saved < wanted {
        match ytdlp::run_ytdlp_within(args, platform, time).await {
            Ok(out) => saved = saved.max(count(out)),
            Err(e) if saved == 0 => return Err(e),
            Err(_) => {}
        }
    }
    if saved < wanted {
        return Err(match saved {
            0 => "The site didn't hand over the subtitles. Try again in a minute.".into(),
            _ => format!("Saved {saved} of {wanted}. The site held back the rest, try again in a minute."),
        });
    }
    Ok(dir.to_string_lossy().into_owned())
}

/// Saves one picture into a folder named after its site inside the download
/// folder, and returns where it went. The page's address goes along as the
/// referrer, because many sites refuse a picture requested without one.
#[tauri::command]
async fn save_image(
    app: AppHandle,
    url: String,
    page: String,
    folder: Option<String>,
) -> Result<String, String> {
    let Some(root) = download_folder_or_ask(&app).await? else {
        return Err("Save cancelled".into());
    };
    let (parsed, bytes, ext) = fetch_picture(&url, &page).await?;

    let stem: String = parsed
        .path_segments()
        .and_then(|s| s.last())
        .map(|f| f.rsplit_once('.').map_or(f, |(s, _)| s))
        .unwrap_or("")
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(80)
        .collect();
    let stem = if stem.is_empty() { "image".to_string() } else { stem };
    let site = match folder.as_deref().map(safe_name) {
        Some(f) if !f.is_empty() => f,
        _ => parsed
            .host_str()
            .unwrap_or("images")
            .chars()
            .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
            .collect(),
    };

    let dir = root.join(&site);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|_| "Couldn't make the folder.".to_string())?;
    let path = unique_path(&dir.join(format!("{}.{ext}", branded(&stem))));
    tokio::fs::write(&path, &bytes)
        .await
        .map_err(|_| "Couldn't save the image.".to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// One picture and the extension its type calls for.
async fn fetch_picture(url: &str, page: &str) -> Result<(reqwest::Url, Vec<u8>, &'static str), String> {
    const MAX: usize = 80 * 1024 * 1024;
    let parsed = reqwest::Url::parse(url).map_err(|_| "That isn't an image address.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("That isn't an image address.".into());
    }
    let resp = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(40))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")
        .build()
        .map_err(|_| "Couldn't start the download.".to_string())?
        .get(parsed.clone())
        .header(reqwest::header::REFERER, page)
        .send()
        .await
        .map_err(|_| "Couldn't reach that image.".to_string())?;
    if !resp.status().is_success() {
        return Err("The site refused that image.".into());
    }
    let ext = match resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|t| t.split(';').next().unwrap_or("").trim().to_lowercase())
        .as_deref()
    {
        Some("image/jpeg") => "jpg",
        Some("image/png") => "png",
        Some("image/webp") => "webp",
        Some("image/gif") => "gif",
        Some("image/avif") => "avif",
        Some("image/bmp") => "bmp",
        _ => return Err("That address isn't a picture.".into()),
    };
    let bytes = resp.bytes().await.map_err(|_| "The image didn't finish loading.".to_string())?;
    if bytes.len() > MAX {
        return Err("That image is too large.".into());
    }
    Ok((parsed, bytes.to_vec(), ext))
}

/// The deep pass: only the page's links, `scan_page_quick` runs beside it.
/// Rows go out one by one as they are found, and all together at the end.
#[tauri::command]
async fn scan_page_deep(
    url: String,
    on_found: tauri::ipc::Channel<scan::Found>,
) -> Result<Vec<scan::Found>, String> {
    let clean = url.trim();
    if clean.is_empty() {
        return Err("Paste the address of the page you want to search.".into());
    }
    if platform::detect(clean).is_none() {
        return Err("That doesn't look like a link. Paste a page address.".into());
    }

    let report = std::sync::Arc::new(move |f: &scan::Found| {
        let _ = on_found.send(f.clone());
    });
    Ok(scan::merge(Vec::new(), scan::deep(clean, report).await?))
}

/// One picked file: either something convertible, or a named reason it is not.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum ProbedFile {
    Ok { info: convert::SourceInfo },
    Bad { path: String, name: String, reason: String },
}

/// Where converted files wait until they are downloaded: a folder of the
/// app's own, one subfolder per conversion so two files with the same name
/// never meet. Emptied at every start, so nothing piles up there.
fn convert_workspace(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_cache_dir().ok().map(|d| d.join("converted"))
}

fn clear_convert_workspace(app: &AppHandle) {
    if let Some(dir) = convert_workspace(app) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// Converts one already-on-disk file into the converter's own folder. The
/// original is never touched, and nothing lands among the user's files until
/// they press Download ([`save_converted`]).
///
/// Shares the download path's registry and its `download:progress` channel, so
/// the same stop button and the same progress plumbing work here.
#[tauri::command]
async fn convert_file(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    id: String,
    path: String,
    target: convert::Target,
    options: Option<convert::Options>,
    duration: Option<f64>,
) -> Result<String, String> {
    let options = options.unwrap_or_default();
    let source = PathBuf::from(&path);
    if !source.is_file() {
        return Err("That file was moved or deleted.".into());
    }

    // Read the file as it is right now, not as it was when the user picked
    // it: the probe behind the row may be minutes old and the file can be
    // replaced on disk in between.
    //
    // Two things depend on the answer. An MP3 from a soundless file is a
    // valid, empty, useless file, so it is refused here as well as in the UI.
    // An MP4 from a pictureless file needs a picture generated for it, or
    // ffmpeg writes an MP4 containing only audio.
    let info = convert::probe(&source).await?;

    if target.needs_audio() && !info.has_audio {
        return Err(format!("{} has no sound in it.", info.name));
    }
    if !target.accepts(info.kind, info.has_audio) {
        return Err(format!("{} can't become a {}.", info.name, target.label()));
    }

    // The id is a UUID from the UI; anything else is not used as a folder name.
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("That conversion id is not valid.".into());
    }
    let folder = convert_workspace(&app)
        .ok_or("There's no folder to convert into.")?
        .join(&id);
    std::fs::create_dir_all(&folder).map_err(|_| "Couldn't make room for the converted file.".to_string())?;
    let dest = folder.join(convert::output_name(&source, target));

    let (tx, rx) = tokio::sync::watch::channel(Control::Run);
    {
        downloads.inner.lock().unwrap().insert(id.clone(), tx);
    }

    let emit_id = id.clone();
    let result = convert::convert(
        &source,
        &dest,
        target,
        &options,
        duration,
        rx,
        |percent, stage, transfer| {
            let _ = app.emit(
                "download:progress",
                ProgressEvent {
                    id: emit_id.clone(),
                    percent,
                    stage: stage.to_string(),
                    transfer,
                },
            );
        },
    )
    .await;

    downloads.inner.lock().unwrap().remove(&id);

    match result {
        Ok(()) => Ok(dest.to_string_lossy().into_owned()),
        Err(e) => {
            // A half-written file is worse than none: it plays, badly, and
            // looks like a finished file in the folder.
            let _ = std::fs::remove_file(&dest);
            Err(e)
        }
    }
}

/// The converter's Download button: the converted file goes into the
/// download folder (asked for the first time, like any download), under a
/// free name, and leaves the converter's own folder.
#[tauri::command]
async fn save_converted(app: AppHandle, path: String) -> Result<Option<String>, String> {
    let source = PathBuf::from(&path);
    let workspace = convert_workspace(&app).ok_or("Nothing to save.")?;
    // Only ever a file this app converted: the path comes from the UI.
    if !source.starts_with(&workspace) || !source.is_file() {
        return Err("That converted file is gone. Convert it again.".into());
    }
    let Some(dir) = download_folder_or_ask(&app).await? else {
        return Ok(None);
    };
    let name = source.file_name().ok_or("Nothing to save.")?;
    let mut dest = unique_path(&dir.join(name));
    // Instant on the same drive: the converted copy is only ever deleted.
    let mut linked = std::fs::hard_link(&source, &dest);
    // Another save took the name in between; never copy over its file.
    while linked.as_ref().is_err_and(|e| e.kind() == std::io::ErrorKind::AlreadyExists) {
        let next = unique_path(&dir.join(name));
        if next == dest {
            break;
        }
        dest = next;
        linked = std::fs::hard_link(&source, &dest);
    }
    if linked.is_err() {
        tokio::fs::copy(&source, &dest)
            .await
            .map_err(|_| "Couldn't save it to your download folder.".to_string())?;
    }
    Ok(Some(dest.to_string_lossy().into_owned()))
}

/// Throws away a converted file nobody downloaded (the converter was cleared,
/// or a new file was picked).
#[tauri::command]
async fn discard_converted(app: AppHandle, path: String) -> Result<(), String> {
    let source = PathBuf::from(&path);
    let Some(workspace) = convert_workspace(&app) else {
        return Ok(());
    };
    if let Some(folder) = source.parent().filter(|f| f.starts_with(&workspace) && *f != workspace) {
        let _ = tokio::fs::remove_dir_all(folder).await;
    }
    Ok(())
}

/// Opens a native save dialog, then downloads straight to the chosen path.
///
/// Unlike the Electron build, nothing is buffered and nothing is written
/// twice: yt-dlp writes to the destination itself. Progress is pushed to the
/// UI as events rather than polled over HTTP.
#[tauri::command]
async fn start_download(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    id: String,
    url: String,
    format: String,
    quality: Option<u32>,
    codec: Option<String>,
    title: String,
    into_dir: Option<String>,
    page: Option<String>,
    subfolder: Option<String>,
    skip_sponsors: Option<bool>,
) -> Result<String, String> {
    let Some(mut detected) = platform::detect(&url) else {
        return Err("That doesn't look like a link.".into());
    };
    // Normally the frontend already passes the matched YouTube address; a
    // Spotify or Deezer link that arrives here anyway is matched now rather
    // than handed to yt-dlp, which can read neither.
    let url = if detected.is_matched() {
        let Music::Song(song) = read_music(&url, detected).await? else {
            return Err("Open the list and download its songs one by one.".into());
        };
        detected = platform::Platform::YouTube;
        spotify::find(&song).await?.candidate.watch_url()
    } else {
        url
    };
    // A picture has no stream to pick: fetched whole, named by its own type.
    let photo = format == "photo";
    if !photo && !["mp3", "mp4", "m4a", "opus"].contains(&format.as_str()) {
        return Err("Format must be mp3, mp4, m4a or opus.".into());
    }

    let default_name = format!("{}.{}", branded(&safe_file_name(&title)), format);

    // `into_dir` is the whole-playlist path: the folder was chosen once, up
    // front, so each track saves without a dialog. Asking per track would mean
    // sitting through one prompt per song, which defeats the point of a
    // "download everything" button.
    //
    // Everything else goes to the saved download folder. The first download
    // asks for it; after that nothing asks, and Settings changes it.
    let dir: PathBuf = match into_dir {
        Some(dir) => {
            let dir = PathBuf::from(dir);
            if !dir.is_dir() {
                return Err("That folder no longer exists.".into());
            }
            dir
        }
        None => match download_folder_or_ask(&app).await? {
            Some(dir) => dir,
            None => return Err("Save cancelled".into()),
        },
    };
    // "A folder per channel": the name is cleaned like a file name, so it can
    // never climb out of the download folder.
    let dir = match subfolder.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => {
            let sub = dir.join(safe_file_name(name));
            std::fs::create_dir_all(&sub)
                .map_err(|e| format!("Could not make the folder {}: {e}", sub.display()))?;
            sub
        }
        None => dir,
    };
    if photo {
        let (_, bytes, ext) = fetch_picture(&url, page.as_deref().unwrap_or("")).await?;
        let claim = Claim::new(&dir.join(format!("{}.{ext}", branded(&safe_file_name(&title)))));
        tokio::fs::write(&claim.path, &bytes)
            .await
            .map_err(|_| "Couldn't save the image.".to_string())?;
        let size = ytdlp::Transfer { downloaded: bytes.len() as u64, speed: None, eta: None };
        let _ = app.emit(
            "download:progress",
            ProgressEvent { id, percent: 100.0, stage: "Saved".into(), transfer: Some(size) },
        );
        return Ok(claim.path.to_string_lossy().into_owned());
    }
    let claim = Claim::new(&dir.join(&default_name));
    let dest = claim.path.clone();

    // Control channel: the command holds the receiver, the map holds the
    // sender so pause/resume/stop can signal it by id.
    //
    // The lock is taken and released inside its own scope on purpose: holding
    // a std MutexGuard across the .await below would make this future non-Send
    // and Tauri would refuse to spawn it.
    let (tx, rx) = tokio::sync::watch::channel(Control::Run);
    {
        downloads.inner.lock().unwrap().insert(id.clone(), tx);
    }

    logins::refresh(&app, detected).await;
    // The sites yt2mp knows have their own rules for sign-in.
    let access = match page {
        Some(page) if detected == platform::Platform::Other => {
            Some(tabs::page_access(&app, &page, &url).await)
        }
        _ => None,
    };

    let emit_id = id.clone();
    let result = ytdlp::download_to_path(
        &url,
        &format,
        quality,
        ytdlp::Codec::parse(codec.as_deref()),
        &dest,
        detected,
        access.as_ref(),
        skip_sponsors.unwrap_or(false),
        rx,
        |percent, stage, transfer| {
            let _ = app.emit(
                "download:progress",
                ProgressEvent {
                    id: emit_id.clone(),
                    percent,
                    stage: stage.to_string(),
                    transfer,
                },
            );
        },
    )
    .await;

    downloads.inner.lock().unwrap().remove(&id);
    // Released only now: the file is at its name (or never will be), so the
    // disk answers for it from here on.
    drop(claim);

    match result {
        Ok(()) => Ok(dest.to_string_lossy().into_owned()),
        Err(e) => {
            // Nothing to clean up here: the download worked under its own
            // name and removed its leftovers, and `dest` is never touched
            // unless it finished. Deleting it here once took the user's
            // previous file with it when they had chosen to replace one.
            // "Download stopped" is a deliberate user action the UI matches
            // on by exact text — it must not be rewritten into a site
            // explanation.
            if e == "Download stopped" {
                Err(e)
            } else {
                Err(platform::explain_error(&e, detected))
            }
        }
    }
}

/// Held while the first download asks where downloads go, so pressing MP3 and
/// MP4 in quick succession opens one folder dialog rather than two. The
/// second waits, then finds the answer the first one saved.
static ASKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The saved download folder, or, when there is none yet, the one the user
/// picks now — which is then saved. `None` when they close the dialog.
async fn download_folder_or_ask(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    if let Some(dir) = settings::download_dir() {
        return Ok(Some(dir));
    }
    let _asking = ASKING.lock().await;
    if let Some(dir) = settings::download_dir() {
        return Ok(Some(dir));
    }
    let Some(dir) = ask_for_folder(app, "Where should downloads be saved?").await? else {
        return Ok(None);
    };
    settings::update(|s| s.download_dir = Some(dir.to_string_lossy().into_owned()))?;
    Ok(Some(dir))
}

/// A folder dialog opening on the current download folder, or on the
/// system's Downloads when there is none.
async fn ask_for_folder(app: &AppHandle, title: &'static str) -> Result<Option<PathBuf>, String> {
    let start = settings::download_dir()
        .or_else(|| app.path().download_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));

    let picked = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || {
            app.dialog()
                .file()
                .set_title(title)
                .set_directory(&start)
                .blocking_pick_folder()
        }
    })
    .await
    .map_err(|e| format!("Folder dialog failed: {e}"))?;

    match picked {
        None => Ok(None),
        Some(p) => p
            .into_path()
            .map(Some)
            .map_err(|e| format!("Invalid folder: {e}")),
    }
}

/// Settings' "Change…": picks a new download folder and saves it. Returns the
/// stored settings, or `None` when the dialog was closed.
#[tauri::command]
async fn choose_download_dir(app: AppHandle) -> Result<Option<settings::Settings>, String> {
    let Some(dir) = ask_for_folder(&app, "Save downloads to").await? else {
        return Ok(None);
    };
    settings::update(|s| s.download_dir = Some(dir.to_string_lossy().into_owned())).map(Some)
}

/// Settings' "Ask next time": forgets the folder, so the next download asks.
#[tauri::command]
fn forget_download_dir() -> Result<settings::Settings, String> {
    settings::update(|s| s.download_dir = None)
}

fn signal(downloads: &State<'_, Downloads>, id: &str, control: Control) {
    if let Some(tx) = downloads.inner.lock().unwrap().get(id) {
        let _ = tx.send(control);
    }
}

/// Kills an in-flight download and deletes its partial file. There is no
/// byte-offset to resume from afterwards (yt-dlp/ffmpeg re-transcode from
/// scratch every run), so the UI offers "Restart" rather than "Resume".
#[tauri::command]
fn stop_download(downloads: State<'_, Downloads>, id: String) {
    signal(&downloads, &id, Control::Stop);
}

/// Opens the finished file's containing folder in the system file manager.
#[tauri::command]
fn reveal_file(app: AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|e| e.to_string())
}

/// The stored settings, for the settings screen to render.
#[tauri::command]
fn get_settings() -> settings::Settings {
    settings::get()
}

/// Persists settings. Returns what was actually stored, which may differ from
/// what was sent if a value was rejected — the UI shows the stored value so
/// it can never claim a setting took effect when it did not.
#[tauri::command]
fn save_settings(next: settings::Settings) -> Result<settings::Settings, String> {
    // Only the cookie source is edited through here. The download folder has
    // its own commands, and taking it from `next` would clear it whenever the
    // page saved a cookie choice without mentioning the folder.
    settings::update(|s| s.cookies_from = next.cookies_from)
}

/// What the AI features have used today, for the settings screen.
#[tauri::command]
fn ai_usage() -> quota::Usage {
    quota::usage()
}

/// Saves the person's own Groq key after checking it works, or forgets it
/// when `key` is empty. With a key of their own, the daily allowance no longer
/// applies.
#[tauri::command]
async fn set_groq_key(key: Option<String>) -> Result<quota::Usage, String> {
    let key = key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
    if let Some(k) = &key {
        groq::check_key(k).await?;
    }
    quota::set_own_key(key);
    Ok(quota::usage())
}

/// Browsers found on this machine, forks included.
#[tauri::command]
fn detected_browsers() -> Vec<browsers::Browser> {
    browsers::detect()
}

/// The name to show for a saved choice, since settings store the yt-dlp
/// argument rather than a label.
#[tauri::command]
fn browser_label(arg: String) -> Option<String> {
    browsers::label_for(&arg)
}

/// One browser's result during the auto-check.
#[derive(Serialize, Clone)]
struct ProbeStep {
    label: String,
    arg: String,
    outcome: ytdlp::ProbeOutcome,
}

/// Posts used to tell "signed in" from "not signed in". They have to be ones
/// Instagram gates behind a login, otherwise every browser would pass and the
/// check would prove nothing.
///
/// More than one, because a single hard-coded reel can be deleted at any time
/// and a deleted post fails for every browser — which would look exactly like
/// "none of your browsers is signed in" and send the user chasing a problem
/// they do not have.
const PROBE_URLS: [&str; 2] = [
    "https://www.instagram.com/reel/DAqU8ZBRtvW/",
    "https://www.instagram.com/reel/C8k9y0RtqXm/",
];

/// Tries every installed browser against a login-gated post and saves the
/// first one that works.
///
/// This exists because asking the user which browser they are signed into is
/// a question they often cannot answer — people have four browsers and no
/// memory of which one has Instagram open. Pressing one button and being told
/// the answer is the whole point.
///
/// Progress is emitted per browser so the UI can show the check happening
/// rather than freezing for the length of several network round-trips.
#[tauri::command]
async fn find_working_browser(app: AppHandle) -> Result<Vec<ProbeStep>, String> {
    let found = browsers::detect();
    if found.is_empty() {
        return Err("No browser was found on this computer.".into());
    }

    let mut steps: Vec<ProbeStep> = Vec::new();
    let mut winner: Option<String> = None;

    for browser in found {
        let _ = app.emit("login:probing", browser.label.clone());

        // Try the next post only when the previous one gave a verdict that
        // could be the post's own fault rather than the browser's.
        let mut outcome = ytdlp::ProbeOutcome::Failed {
            reason: "No probe ran.".into(),
        };
        for url in PROBE_URLS {
            outcome = ytdlp::probe_browser(&browser.arg, url).await;
            match outcome {
                // A locked cookie store is about the browser, and a working
                // one needs no second opinion — both are final.
                ytdlp::ProbeOutcome::Works | ytdlp::ProbeOutcome::Locked => break,
                _ => continue,
            }
        }

        let step = ProbeStep {
            label: browser.label.clone(),
            arg: browser.arg.clone(),
            outcome: outcome.clone(),
        };
        steps.push(step.clone());
        let _ = app.emit("login:probed", step);

        // Stop at the first success — continuing would only spend the user's
        // time confirming that other browsers also work.
        if outcome == ytdlp::ProbeOutcome::Works {
            winner = Some(browser.arg);
            break;
        }
    }

    // The stored setting always reflects what the check just proved. Leaving a
    // previously-chosen browser saved after it demonstrably failed is how the
    // panel ends up claiming "Currently using Zen" directly above a row saying
    // Zen did not work.
    settings::update(|s| s.cookies_from = winner)?;

    Ok(steps)
}

/// Whether the external tools are present, and which yt-dlp is installed.
#[tauri::command]
async fn tools_status(app: AppHandle) -> tools::ToolsStatus {
    tools::status(&app).await
}

/// Downloads whatever is missing. Safe to call repeatedly: anything already
/// on disk is left alone, so a retry after a failed first run resumes rather
/// than starting over.
#[tauri::command]
async fn ensure_tools(app: AppHandle) -> Result<tools::ToolsStatus, String> {
    tools::ensure(&app, Vec::new()).await
}

/// Re-downloads yt-dlp on its own. This is how a user fixes a site that has
/// broken upstream without waiting for a yt2mp release.
#[tauri::command]
async fn update_ytdlp(app: AppHandle) -> Result<tools::ToolsStatus, String> {
    tools::update_ytdlp(&app).await
}

/// Asks whether a newer yt-dlp exists, without downloading anything. Lets the
/// settings panel behave like the app's own updater — look first, then offer.
#[tauri::command]
async fn check_ytdlp(app: AppHandle) -> Result<tools::YtdlpCheck, String> {
    tools::check_ytdlp(&app).await
}

/// The running version, for the settings panel and the update check. Read
/// from the bundle rather than a constant so it cannot disagree with what was
/// actually installed.
#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// True when a package manager keeps this copy up to date. The AUR package
/// leaves the mark (packaging/aur/PKGBUILD); the .deb and .rpm do not, because
/// no repository serves them and the next version comes from GitHub.
#[tauri::command]
fn updated_by_system(app: AppHandle) -> bool {
    app.path().resource_dir().is_ok_and(|d| d.join("updated-by-system").exists())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let started = std::time::SystemTime::now();
    tauri::Builder::default()
        // First, as its docs ask: a second start ends here and only brings
        // the running window forward, out of the tray if it was there.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Provides relaunch() so the app can restart itself into the new
        // version after an update installs.
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(Downloads::default())
        .manage(tabs::Tabs::default())
        .setup(move |app| {
            binaries::init(app.handle());
            groq::init(
                app.handle().path().resource_dir().ok(),
                app.handle().path().app_config_dir().ok(),
            );
            settings::init(app.handle().path().app_config_dir().ok());
            quota::init(app.handle().path().app_config_dir().ok());
            groq::set_app(app.handle().clone());
            clear_convert_workspace(app.handle());
            ytdlp::clear_cookie_files();
            ytdlp::clear_info_files();
            if let Some(dir) = settings::download_dir() {
                std::thread::spawn(move || ytdlp::clear_partials(&dir, started));
            }
            fit_window_to_screen(app.handle());
            // Opens filling the screen; the size above is what it goes back to.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.maximize();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && IN_TRAY.load(std::sync::atomic::Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_tray,
            fetch_info,
            link_brief,
            start_download,
            download_folder,
            pick_media_files,
            probe_files,
            convert_file,
            scan_page_quick,
            scan_page_deep,
            scan_images,
            save_image,
            save_text,
            save_drawing,
            file_thumb,
            save_subs,
            save_a_copy,
            file_size,
            stop_download,
            reveal_file,
            get_settings,
            save_settings,
            ai_usage,
            set_groq_key,
            detected_browsers,
            browser_label,
            find_working_browser,
            tools_status,
            ensure_tools,
            update_ytdlp,
            check_ytdlp,
            app_version,
            updated_by_system,
            choose_download_dir,
            forget_download_dir,
            save_converted,
            discard_converted,
            tabs::tab_open,
            tabs::tab_close,
            tabs::tab_show,
            tabs::tab_bounds,
            tabs::tab_navigate,
            tabs::tab_go,
            tabs::tab_scan,
            tabs::tab_locked,
            tabs::tab_images,
            tabs::clear_browsing_data,
            logins::site_logins,
            logins::site_logout
        ])
        .run(tauri::generate_context!())
        .expect("error while running yt2mp");
}

/// Whether closing the window hides it instead ("Keep running when closed").
static IN_TRAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Puts the icon beside the clock, or takes it away. The window only hides
/// on close once the icon is really there, so it can never get lost.
#[tauri::command]
fn set_tray(app: AppHandle, on: bool) -> Result<(), String> {
    use std::sync::atomic::Ordering::Relaxed;
    #[cfg(windows)]
    {
        use tauri::menu::{Menu, MenuItem};
        use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
        const ID: &str = "main";

        if !on {
            IN_TRAY.store(false, Relaxed);
            app.remove_tray_by_id(ID);
            return Ok(());
        }
        if app.tray_by_id(ID).is_none() {
            let build = || -> tauri::Result<()> {
                let open = MenuItem::with_id(&app, "open", "Open yt2mp", true, None::<&str>)?;
                let quit = MenuItem::with_id(&app, "quit", "Quit", true, None::<&str>)?;
                let mut tray = TrayIconBuilder::with_id(ID)
                    .tooltip("yt2mp")
                    .menu(&Menu::with_items(&app, &[&open, &quit])?)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "open" => show_main(app),
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_main(tray.app_handle());
                        }
                    });
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                tray.build(&app)?;
                Ok(())
            };
            build().map_err(|e| format!("The icon beside the clock could not be added: {e}"))?;
        }
        IN_TRAY.store(true, Relaxed);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, on);
        IN_TRAY.store(false, Relaxed);
        Err("Only Windows has this for now.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Set YT2MP_TIKTOK_PHOTO to the link of a photo post, short or full.
    #[tokio::test]
    #[ignore = "asks TikTok"]
    async fn a_tiktok_photo_post_gives_its_picture_and_its_sound() {
        assert!(binaries::use_bundled_for_tests());
        let link = std::env::var("YT2MP_TIKTOK_PHOTO").unwrap();
        let InfoResult::Post { post } = tiktok_info(&link).await.unwrap() else { panic!("not a post") };
        let (_, bytes, ext) = fetch_picture(&post.items[0].url, &post.url).await.unwrap();
        eprintln!("{} {} pictures, {} bytes {ext}", post.url, post.items.len(), bytes.len());
        assert!(bytes.len() > 1000);
        // The full address and the video address of the same post end up there too.
        for url in [post.url.clone(), post.sound.as_ref().unwrap().url.clone()] {
            let got = tiktok_info(&url).await;
            assert!(matches!(got, Ok(InfoResult::Post { .. })), "{url}: {}", serde_json::to_string(&got).unwrap());
        }
        let dest = std::env::temp_dir().join("yt2mp-tiktok-sound.mp3");
        let (_keep, rx) = tokio::sync::watch::channel(Control::Run);
        let site = platform::Platform::TikTok;
        ytdlp::download_to_path(&post.sound.unwrap().url, "mp3", None, ytdlp::Codec::parse(None), &dest, site, None, false, rx, |_, _, _| {})
            .await
            .unwrap();
        eprintln!("mp3 {} bytes", std::fs::metadata(&dest).unwrap().len());
        std::fs::remove_file(dest).unwrap();
    }

    // URL detection and per-site behaviour are tested in platform.rs, which
    // owns them now.

    #[test]
    fn strips_characters_windows_rejects() {
        assert_eq!(safe_file_name("a/b:c*d?e\"f<g>h|i"), "abcdefghi");
    }

    /// Two downloads of the same title into one folder, both still running:
    /// neither file exists yet, so only the claim keeps them apart.
    #[test]
    fn running_downloads_never_share_a_destination() {
        let dir = std::env::temp_dir().join("yt2mp-claims");
        let _ = std::fs::create_dir_all(&dir);
        let want = dir.join("Same Title.mp3");
        let _ = std::fs::remove_file(&want);

        let first = Claim::new(&want);
        let second = Claim::new(&want);
        assert_eq!(first.path, want);
        assert_eq!(second.path, dir.join("Same Title (2).mp3"));

        drop(first);
        let third = Claim::new(&want);
        assert_eq!(third.path, want, "a released name is free again");
        drop((second, third));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unused_name_is_left_alone() {
        let dir = std::env::temp_dir().join("yt2mp-unique-free");
        let _ = std::fs::create_dir_all(&dir);
        let want = dir.join("song.mp3");
        let _ = std::fs::remove_file(&want);
        assert_eq!(unique_path(&want), want);
    }

    // Mixes really do repeat titles. Without this, the second "Intro" would
    // overwrite the first and a 40-track playlist would quietly yield 39 files.
    #[test]
    fn a_taken_name_gets_a_number_and_keeps_its_extension() {
        let dir = std::env::temp_dir().join("yt2mp-unique-taken");
        let _ = std::fs::create_dir_all(&dir);
        let first = dir.join("Intro.mp3");
        std::fs::write(&first, b"x").unwrap();

        let second = unique_path(&first);
        assert_eq!(second, dir.join("Intro (2).mp3"));

        std::fs::write(&second, b"x").unwrap();
        assert_eq!(unique_path(&first), dir.join("Intro (3).mp3"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn device_names_windows_reserves_are_made_saveable() {
        assert_eq!(safe_file_name("CON"), "CON_");
        assert_eq!(safe_file_name("nul"), "nul_");
        assert_eq!(safe_file_name("com1"), "com1_");
        assert_eq!(safe_file_name("Console"), "Console");
        assert_eq!(safe_file_name("COMA"), "COMA");
    }

    #[test]
    fn collapses_whitespace_and_trims_trailing_dots() {
        assert_eq!(safe_file_name("  hello   world...  "), "hello world");
    }

    #[test]
    fn empty_title_falls_back_to_timestamp() {
        assert!(safe_file_name("///").starts_with("yt2mp-"));
        // A channel folder can never climb out of the download folder.
        assert!(safe_file_name("../..").starts_with("yt2mp-"));
        assert_eq!(safe_file_name("..\\Windows"), "..Windows");
    }
}
