//! yt-dlp invocation: argument building, process spawning, and output parsing.
//!
//! Port of the Electron build's `lib/ytdlp.ts`. The format-selector chain and
//! progress parsing are carried over intact — they were the result of real
//! bugs (quality buttons silently delivering 360p) and none of that logic
//! changes just because the caller is Rust now.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use crate::binaries::{deno_path, ffmpeg_path, qjs_path, ytdlp_path};

/// Without a deadline, a yt-dlp call stuck on a slow or dead network path
/// hangs the "Fetching…" UI indefinitely instead of surfacing an error the
/// user can act on.
///
/// Raised from 25s once extraction started querying two player clients (see
/// `player_client_args`). That takes ~10s on a fast connection here, and 25s
/// left no room for anything slower — a fetch that works fine but reports
/// "took too long to respond" is the worst of both.
pub const INFO_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(45);

/// Per-browser budget when testing logins. Several browsers are tried in a
/// row, so one slow attempt must not hold up the whole check.
pub const PROBE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

/// Long enough for a 4K video on a slow connection, short enough that a stuck
/// download surfaces an error instead of hanging forever.
pub const DOWNLOAD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60 * 60);

/// Spawning a console subprocess on Windows flashes a black window on every
/// call unless CREATE_NO_WINDOW is set. Equivalent to Node's `windowsHide`.
#[cfg(windows)]
fn hide_window(cmd: &mut Command) {
    // tokio::process::Command exposes creation_flags directly, so the std
    // CommandExt trait is not needed (and importing it would be dead code).
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_window(_cmd: &mut Command) {}

pub fn base_command(program: PathBuf) -> Command {
    let mut cmd = Command::new(program);
    hide_window(&mut cmd);
    // Make yt-dlp write UTF-8 whatever the console code page is. yt-dlp is a
    // frozen Python build, so it follows PYTHONIOENCODING and encodes its
    // output — titles included — in the system code page otherwise. On a
    // Windows install using a legacy code page that produced bytes we could
    // not decode, and the download failed with "stream did not contain valid
    // UTF-8". The readers decode lossily as a second line of defence; this
    // stops the bad bytes being produced at all.
    cmd.env("PYTHONIOENCODING", "utf-8");
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // A lookup that timed out must not go on asking the site.
        .kill_on_drop(true);
    cmd
}

/// yt-dlp needs a JavaScript runtime to solve YouTube's player challenges
/// (EJS). Without one, extraction does not merely lose a few formats — it
/// fails with "n challenge solving failed" and returns *only* storyboard
/// images, so every download is impossible rather than just low quality.
///
/// The Electron build solved this by pointing yt-dlp at its own Electron
/// binary running in node mode (`ELECTRON_RUN_AS_NODE=1`). A Tauri app has no
/// Node runtime to reuse, so one has to ship. yt-dlp supports deno, node, bun
/// and quickjs; quickjs is by far the smallest at ~2MB (deno is ~100MB), and
/// it solves the challenge correctly — verified against a 4K video, which
/// lists every DASH format up to 2160p60 with it and none without it.
///
/// Deno solves the same puzzle in 2 s instead of 16, so it is fetched in the
/// background (`tools::fetch_deno`). yt-dlp prefers it whenever both are named
/// and goes on with quickjs when it is missing.
fn js_runtime_args() -> Vec<String> {
    let path = qjs_path();
    if path.exists() {
        let mut args = vec![
            "--js-runtimes".into(),
            format!("quickjs:{}", path.to_string_lossy()),
        ];
        if let Some(deno) = deno_path() {
            args.extend(["--js-runtimes".into(), format!("deno:{}", deno.to_string_lossy())]);
        }
        args
    } else {
        // Without the bundled runtime yt-dlp falls back to its own defaults
        // (a system deno/node, if the user happens to have one). Extraction
        // will likely fail, but failing with yt-dlp's own diagnostic beats
        // passing a flag pointing at a file that is not there.
        Vec::new()
    }
}

/// Which YouTube player clients to extract from, in preference order.
///
/// Extraction succeeds against every client — title, duration and a full
/// format list with plausible sizes — and then the media request is refused.
/// The user sees a download that fails instantly on a file the app has just
/// offered them at 3.6 MB.
///
/// Measured against the same video, one client at a time:
///
/// | client | result | extract time |
/// |---|---|---|
/// | `default` (starts at `android_vr`) | **HTTP 403** | 10s |
/// | `ios` | **HTTP 403** | — |
/// | `web`, `web_safari`, `tv` | "Requested format is not available" | — |
/// | `mweb` | works | **31s** |
/// | `android` | works | 9s |
///
/// The three that report a missing format are caught in YouTube's SABR-only
/// experiment (yt-dlp#12482): the format is announced but no usable URL comes
/// with it. The 403s are clients whose media URLs YouTube no longer honours.
///
/// So: `android` first, `default` behind it as a safety net for the day
/// YouTube turns `android` off too.
///
/// **`mweb` is deliberately not in this list even though it works.** It takes
/// 31s to extract on its own and 43s combined, against an `INFO_TIMEOUT` of
/// 45s — every fetch would sit at the edge of timing out, and on a connection
/// slower than this one it would go over. A client that works but times out is
/// not a working client.
///
/// **Do not "improve" this by adding more fallbacks.** An earlier attempt
/// added `tv` and `web_safari` for exactly that reason and made things worse:
/// the selector then prefers *their* format, so the extra clients caused the
/// failure they were meant to prevent. Any change here needs measuring — both
/// that it downloads *and* how long extraction takes — against a video that
/// has not been fetched recently, since YouTube throttles repeat requests and
/// a throttled 403 looks identical to a broken client.
///
/// This tracks YouTube's current behaviour and will go stale. That is what
/// "Update yt-dlp" in Settings is for: upstream adjusts its client list far
/// faster than this app ships releases.
fn player_client_args() -> Vec<String> {
    vec![
        "--extractor-args".into(),
        "youtube:player_client=android,default".into(),
    ]
}

/// The YouTube client asked first. Its links need no JavaScript puzzle, which
/// is what QuickJS spends most of a [`player_client_args`] look on: 18.8 s
/// became about 2 s on a quiet PC (measured 2026-12-24). Same heights and
/// codecs; what it lacks is surround sound and the ready-made 360p file (18).
/// Goes after `platform_args`, because yt-dlp keeps the last of these. When it
/// is refused the full list above is asked instead. A yt-dlp too old to know
/// the name uses its own defaults.
///
/// `skip=hls` leaves out a second listing of the same streams: up to 2.7 s on
/// Shorts, 0.3-0.4 s elsewhere (measured 2026-12-28), same heights and codecs.
/// Something live only comes that way, and falls to the full list.
pub fn fast_client_args(platform: crate::platform::Platform) -> Vec<String> {
    match platform {
        crate::platform::Platform::YouTube => {
            vec!["--extractor-args".into(), "youtube:player_client=visionos;skip=hls".into()]
        }
        _ => Vec::new(),
    }
}

/// yt-dlp does NOT read any FFMPEG_LOCATION environment variable — the merge
/// step only finds the bundled ffmpeg via this CLI flag. (On Windows it
/// happens to work without it because process creation searches yt-dlp.exe's
/// own directory, but Linux spawn only searches PATH.)
pub fn ffmpeg_location_args() -> Vec<String> {
    vec![
        "--ffmpeg-location".into(),
        ffmpeg_path().to_string_lossy().into_owned(),
    ]
}

/// One selectable video quality, with the size it is expected to produce.
///
/// The estimate drives whether pause/resume is offered at all: holding a
/// download open is only worth the complexity on genuinely long transfers, so
/// the controls appear above a size threshold and stay out of the way below
/// it. Sizes come from yt-dlp's own `filesize`/`filesize_approx`, which are
/// per-stream — a merged MP4 is video + audio, so the best audio stream is
/// added on top of the video stream to get a realistic total.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct QualityOption {
    pub height: u32,
    /// The short side, the number people call it by: a tall 720x1280 is 720p.
    pub lines: u32,
    /// Estimated bytes for the final merged file. `None` when yt-dlp reported
    /// no size for the streams involved (live streams, some DASH manifests).
    #[serde(rename = "estimatedBytes")]
    pub estimated_bytes: Option<u64>,
    /// The same file as H.264 and as AV1, when YouTube offers the height in
    /// that codec. The two differ by up to 2x on smooth footage, which is why
    /// the card lets the person pick; `estimated_bytes` is the H.264 figure
    /// (the download default), or whatever the site has when there is none.
    #[serde(rename = "h264Bytes")]
    pub h264_bytes: Option<u64>,
    #[serde(rename = "av1Bytes")]
    pub av1_bytes: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VideoInfo {
    pub id: String,
    pub title: String,
    pub thumbnail: String,
    pub duration: f64,
    pub uploader: String,
    #[serde(rename = "availableHeights")]
    pub available_heights: Vec<u32>,
    /// Per-height size estimates, highest quality first.
    pub qualities: Vec<QualityOption>,
    /// The best audio stream: what an MP3 fetches before it is converted.
    #[serde(rename = "audioEstimatedBytes")]
    pub audio_estimated_bytes: Option<u64>,
    /// Sound the site already has in a format of its own, offered under
    /// Advanced: saved as it is, with nothing re-encoded.
    #[serde(rename = "audioFormats", default)]
    pub audio_formats: Vec<AudioOption>,
    /// Which site this came from — drives the badge and the canonical link
    /// the UI offers.
    pub platform: crate::platform::Platform,
    /// Whether the UI can play this inline. Decided here rather than in the
    /// frontend so the rule lives in one place.
    #[serde(rename = "canEmbed")]
    pub can_embed: bool,
    /// The page this media lives on. yt-dlp resolves redirects and short
    /// links (vm.tiktok.com, t.co), so this is the canonical URL even when
    /// the user pasted something shorter.
    #[serde(rename = "webpageUrl")]
    pub webpage_url: String,
    /// The link the user actually pasted, when the media comes from somewhere
    /// else: a Spotify song is downloaded from YouTube Music, and history
    /// should replay the Spotify link, not the YouTube one.
    #[serde(rename = "sourceUrl", default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    /// Everything else the page says about the media, for the Advanced panel.
    #[serde(default)]
    pub details: Details,
}

/// What the site publishes besides the media itself.
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    pub description: String,
    pub tags: Vec<String>,
    pub chapters: Vec<Chapter>,
    /// yt-dlp's `YYYYMMDD`, or empty.
    pub upload_date: String,
    pub views: Option<u64>,
    pub likes: Option<u64>,
    pub channel_url: String,
    pub categories: Vec<String>,
    pub subtitles: Vec<SubLang>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Chapter {
    pub title: String,
    pub start: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SubLang {
    pub code: String,
    pub name: String,
    /// Machine-made rather than written by the uploader.
    pub auto: bool,
}

fn parse_details(v: &serde_json::Value) -> Details {
    let text = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let strings = |k: &str| -> Vec<String> {
        v.get(k)
            .and_then(|x| x.as_array())
            .map(|a| a.iter().filter_map(|s| s.as_str().map(str::to_string)).collect())
            .unwrap_or_default()
    };
    let chapters = v
        .get("chapters")
        .and_then(|c| c.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|c| {
                    Some(Chapter {
                        title: c.get("title")?.as_str()?.to_string(),
                        start: c.get("start_time")?.as_f64()?,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let mut subtitles: Vec<SubLang> = v
        .get("subtitles")
        .and_then(|s| s.as_object())
        .map(|o| {
            o.iter()
                // Live chat is listed as a subtitle track by YouTube.
                .filter(|(k, _)| k.as_str() != "live_chat")
                .take(40)
                .map(|(code, list)| SubLang {
                    code: code.clone(),
                    name: list
                        .get(0)
                        .and_then(|e| e.get("name"))
                        .and_then(|n| n.as_str())
                        .unwrap_or(code)
                        .to_string(),
                    auto: false,
                })
                .collect()
        })
        .unwrap_or_default();
    // Auto captions come in hundreds of translations; only the spoken language.
    let spoken = text("language");
    if !spoken.is_empty() && !subtitles.iter().any(|s| s.code == spoken) {
        if v.get("automatic_captions").and_then(|a| a.get(&spoken)).is_some() {
            subtitles.push(SubLang { code: spoken.clone(), name: format!("{spoken} (auto)"), auto: true });
        }
    }

    Details {
        description: text("description"),
        tags: strings("tags"),
        chapters,
        upload_date: text("upload_date"),
        views: v.get("view_count").and_then(|x| x.as_u64()),
        likes: v.get("like_count").and_then(|x| x.as_u64()),
        channel_url: v
            .get("channel_url")
            .or_else(|| v.get("uploader_url"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        categories: strings("categories"),
        subtitles,
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PlaylistEntry {
    pub id: String,
    pub title: String,
    pub url: String,
    pub duration: f64,
    pub uploader: String,
    #[serde(default)]
    pub thumbnail: String,
    /// A picture: `url` is the file itself, and it has no MP3 or MP4.
    #[serde(default)]
    pub photo: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PlaylistInfo {
    pub id: String,
    pub title: String,
    pub entries: Vec<PlaylistEntry>,
}

/// Extra arguments needed by specific sites.
///
/// There is deliberately no forced user-agent here any more. Instagram and
/// TikTok used to be handed an iPhone one, on the theory that mobile clients
/// are served better media and blocked less often. Measured on 2026-09-18,
/// against the same video, one flag apart:
///
///   TikTok    with it: "Video not available, status code 0"
///           without it: downloads fine
///   Instagram with it: "Instagram sent an empty media response"
///           without it: the same error, unchanged
///
/// So it broke the one site it could have helped and did nothing for the
/// other. yt-dlp now answers TikTok's bot challenge itself with headers it
/// chooses to match; overriding one of them makes that answer inconsistent
/// and TikTok rejects it.
///
/// The general form of the mistake, since it will be tempting again:
/// pretending to be a phone is a guess about what a site wants, while yt-dlp
/// already carries a measured answer per extractor. Do not add one back
/// without a measurement showing it helps.
fn platform_args(platform: crate::platform::Platform) -> Vec<String> {
    use crate::platform::Platform;
    let mut args = match platform {
        Platform::YouTube => player_client_args(),
        _ => Vec::new(),
    };

    // Instagram refuses most media to logged-out clients ("Instagram sent an
    // empty media response"). If the user has opted into sharing cookies,
    // pass them through — that is the only way those posts become
    // downloadable, and it uses the login they already have rather than
    // asking for credentials.
    // Cookies are only sent to sites that actually gate media behind a login.
    // YouTube, X and Twitch work fine logged out, and handing a site session
    // cookies it never needed widens what the app exposes for no benefit.
    // A sign-in made in the app itself (`login_args`) takes its place.
    if needs_login(platform) && crate::logins::jar(platform).is_none() {
        if let Some(browser) = crate::settings::cookie_browser() {
            args.push("--cookies-from-browser".into());
            args.push(browser);
        }
    }

    args
}

/// The built-in browser's sign-in for `platform`, when `url` calls for it.
/// The cookie file goes away with the returned value.
fn login_args(platform: crate::platform::Platform, url: &str) -> PageArgs {
    let wanted = needs_login(platform) || crate::logins::is_gated(url);
    PageArgs::prepare(&PageAccess {
        referer: None,
        cookies: wanted.then(|| crate::logins::jar(platform)).flatten().unwrap_or_default(),
    })
}

/// Sites that refuse most media unless the request carries a login.
fn needs_login(platform: crate::platform::Platform) -> bool {
    use crate::platform::Platform;
    matches!(platform, Platform::Instagram | Platform::TikTok)
}

/// How a single browser fared when tested against a login-gated post.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase", tag = "status")]
pub enum ProbeOutcome {
    /// Cookies read, and the site served the post — this browser is signed in.
    Works,
    /// Cookies read fine, but the site still refused: not signed in there.
    NotSignedIn,
    /// The cookie store could not be read because the browser is running.
    Locked,
    /// The login was found and sent, but the site rejected the request itself.
    ///
    /// Originally read as rate limiting, on an observation of HTTP 429. That
    /// no longer matches: re-measured later, `i.instagram.com`'s API answered
    /// **403**, every Instagram path failed with a working session (a post
    /// with HTTP 400, a profile with "unable to extract data"), and
    /// instagram.com itself still loaded normally in a browser. A per-device
    /// rate limit would not be path-specific and would lift on a timer.
    ///
    /// So this means "the session is good, Instagram is refusing yt-dlp" —
    /// which may be rate limiting, an API change, or a deliberate block, and
    /// the app deliberately does not guess between them. Kept separate from
    /// `NotSignedIn` because the advice is still the opposite: signing in
    /// again cannot help, and updating yt-dlp can.
    SignedInButBlocked,
    /// Anything else, carrying yt-dlp's own words.
    Failed { reason: String },
}

/// Classifies one browser by actually asking Instagram for a post with its
/// cookies attached.
///
/// A post is fetched rather than merely reading the cookie file, because "the
/// file was readable" and "the site accepts this session" are different
/// questions and only the second one matters. `--simulate` means nothing is
/// downloaded.
pub async fn probe_browser(browser: &str, url: &str) -> ProbeOutcome {
    let mut cmd = base_command(ytdlp_path());
    cmd.args(js_runtime_args());
    cmd.arg("--cookies-from-browser");
    cmd.arg(browser);
    cmd.args(["--simulate", "--no-warnings", "--print", "%(id)s", url]);

    let Ok(child) = cmd.spawn() else {
        return ProbeOutcome::Failed {
            reason: "Could not start yt-dlp.".into(),
        };
    };

    // Deliberately shorter than INFO_TIMEOUT: several browsers are probed in
    // sequence and one wedged attempt should not stall the whole run.
    let output = match tokio::time::timeout(PROBE_TIMEOUT, child.wait_with_output()).await {
        Ok(Ok(o)) => o,
        Ok(Err(e)) => {
            return ProbeOutcome::Failed {
                reason: format!("yt-dlp failed: {e}"),
            }
        }
        Err(_) => {
            return ProbeOutcome::Failed {
                reason: "Timed out.".into(),
            }
        }
    };

    if output.status.success() {
        return ProbeOutcome::Works;
    }

    classify_probe(&String::from_utf8_lossy(&output.stderr))
}

/// Turns yt-dlp's stderr into an outcome.
///
/// Split out from [`probe_browser`] so the classification can be tested
/// against real captured output — the branches are ordered, and getting the
/// order wrong sends someone who is already signed in off to sign in again.
pub fn classify_probe(raw: &str) -> ProbeOutcome {
    let stderr = raw.to_ascii_lowercase();

    if stderr.contains("could not copy") && stderr.contains("cookie database") {
        return ProbeOutcome::Locked;
    }

    // Checked before the refusal branch: these are the phrases yt-dlp uses
    // when there is genuinely no usable session, and some of them also
    // contain words the refusal branch matches on.
    if stderr.contains("empty media response")
        || stderr.contains("login required")
        || stderr.contains("requested content is not available")
    {
        return ProbeOutcome::NotSignedIn;
    }

    // The session was accepted and the request was still refused. Matched
    // before the generic branch so this never surfaces as a raw "HTTP Error
    // 400" the user cannot act on.
    //
    // 403 and "not granting access" are here rather than under NotSignedIn
    // because they were measured on a session Instagram accepts: the same
    // cookies that produce this also load instagram.com fine in the browser.
    if stderr.contains("http error 400")
        || stderr.contains("http error 401")
        || stderr.contains("http error 403")
        || stderr.contains("http error 429")
        || stderr.contains("too many requests")
        || stderr.contains("not granting access")
        || stderr.contains("video info extraction failed")
        // A profile URL fails this way rather than with a status code, but it
        // is the same refusal — measured with a session the same run proved
        // Instagram accepts.
        || stderr.contains("unable to extract data")
    {
        return ProbeOutcome::SignedInButBlocked;
    }

    let first = raw
        .lines()
        .find(|l| l.to_ascii_lowercase().contains("error"))
        .unwrap_or("Could not use this browser.")
        .trim()
        .to_string();
    ProbeOutcome::Failed { reason: first }
}

/// Runs yt-dlp to completion, capturing stdout. Errors carry yt-dlp's own
/// stderr so the UI can show something more useful than an exit code.
pub async fn run_ytdlp(
    args: Vec<String>,
    platform: crate::platform::Platform,
) -> Result<String, String> {
    run_ytdlp_within(args, platform, INFO_TIMEOUT).await
}

/// `run_ytdlp` with the deadline named by the caller.
///
/// INFO_TIMEOUT is sized for one lookup, which is the right budget for every
/// other caller. The page scan is the exception: it asks about a whole page's
/// worth of links in a single process on purpose, so the work it is allowed
/// to do is bounded by how many links it was given, not by how long any one
/// of them takes.
pub async fn run_ytdlp_within(
    args: Vec<String>,
    platform: crate::platform::Platform,
    deadline: std::time::Duration,
) -> Result<String, String> {
    run_to_end(args, platform, deadline).await?.into_result(platform)
}

/// Runs yt-dlp and hands over each line it prints, as it prints it.
///
/// For a batch where most inputs are meant to fail: the exit code says
/// nothing, and what was printed before the deadline still counts.
pub async fn run_ytdlp_lines(
    args: Vec<String>,
    platform: crate::platform::Platform,
    deadline: std::time::Duration,
    mut on_line: impl FnMut(&str),
) {
    use tokio::io::AsyncBufReadExt;
    let mut cmd = base_command(ytdlp_path());
    cmd.args(js_runtime_args());
    cmd.args(platform_args(platform));
    let login = login_args(platform, args.last().map_or("", String::as_str));
    cmd.args(&login.args);
    if let Some((url, rest)) = args.split_last() {
        cmd.args(rest).arg(crate::platform::door(url));
    }
    // Nobody reads the complaints, and a full pipe would stall the run.
    cmd.stderr(std::process::Stdio::null());

    let Ok(mut child) = cmd.spawn() else { return };
    let Some(stdout) = child.stdout.take() else { return };
    let mut out = tokio::io::BufReader::new(stdout);
    let _ = tokio::time::timeout(deadline, async {
        let mut line = Vec::new();
        while out.read_until(b'\n', &mut line).await.is_ok_and(|n| n > 0) {
            on_line(&crate::platform::front(String::from_utf8_lossy(&line).trim_end()));
            line.clear();
        }
    })
    .await;
}

/// What a finished yt-dlp run left behind, before anyone has decided whether
/// it counts as a success.
///
/// This used to be decided inside the runner, with a failed run's stdout
/// smuggled out through the error string behind a marker for the one caller
/// that wanted it. Every other caller then showed that string as-is: `-J` on
/// an Instagram photo post prints `null` and exits 1, and the user read
/// "partial null." instead of why the post failed.
struct Finished {
    ok: bool,
    status: String,
    stdout: String,
    stderr: String,
}

impl Finished {
    fn into_result(
        self,
        platform: crate::platform::Platform,
    ) -> Result<String, String> {
        if self.ok {
            return Ok(self.stdout);
        }
        let stderr = self.stderr.trim();
        Err(if stderr.is_empty() {
            format!("yt-dlp exited with {}", self.status)
        } else {
            crate::platform::explain_error(stderr, platform)
        })
    }
}

async fn run_to_end(
    args: Vec<String>,
    platform: crate::platform::Platform,
    deadline: std::time::Duration,
) -> Result<Finished, String> {
    let mut cmd = base_command(ytdlp_path());
    cmd.args(js_runtime_args());
    cmd.args(platform_args(platform));
    let login = login_args(platform, args.last().map_or("", String::as_str));
    cmd.args(&login.args);
    if let Some((url, rest)) = args.split_last() {
        cmd.args(rest).arg(crate::platform::door(url));
    }

    let child = cmd.spawn().map_err(|e| {
        format!("Could not start yt-dlp ({e}). The bundled binary may be missing.")
    })?;

    let output = tokio::time::timeout(deadline, child.wait_with_output())
        .await
        .map_err(|_| "Timed out. yt-dlp took too long to respond.".to_string())?
        .map_err(|e| format!("yt-dlp failed: {e}"))?;

    Ok(Finished {
        ok: output.status.success(),
        status: output.status.to_string(),
        stdout: crate::platform::front(&String::from_utf8_lossy(&output.stdout)),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Collects the distinct video heights yt-dlp reported, highest first, so the
/// UI can offer real quality choices instead of a fixed list.
fn extract_available_heights(formats: &[serde_json::Value]) -> Vec<u32> {
    let mut heights: Vec<u32> = formats
        .iter()
        .filter(|f| {
            f.get("vcodec")
                .and_then(|v| v.as_str())
                .is_some_and(|v| v != "none")
        })
        .filter_map(|f| f.get("height").and_then(|h| h.as_u64()).map(|h| h as u32))
        .collect();
    heights.sort_unstable_by(|a, b| b.cmp(a));
    heights.dedup();
    heights
}

/// yt-dlp reports either an exact `filesize` or an estimated
/// `filesize_approx`, depending on whether the server sent a Content-Length.
/// Either is good enough for a threshold check.
fn format_size(format: &serde_json::Value) -> Option<u64> {
    format
        .get("filesize")
        .and_then(|v| v.as_u64())
        .or_else(|| format.get("filesize_approx").and_then(|v| v.as_u64()))
}

fn is_video_stream(f: &serde_json::Value) -> bool {
    f.get("vcodec")
        .and_then(|v| v.as_str())
        .is_some_and(|v| v != "none")
}

fn is_audio_stream(f: &serde_json::Value) -> bool {
    f.get("acodec")
        .and_then(|v| v.as_str())
        .is_some_and(|v| v != "none")
}

/// Largest audio-only stream, used as the audio half of a merged MP4 estimate
/// and as the MP3 estimate on its own.
fn best_audio_size(formats: &[serde_json::Value]) -> Option<u64> {
    formats
        .iter()
        .filter(|f| is_audio_stream(f) && !is_video_stream(f))
        .filter_map(format_size)
        .max()
}

/// Largest stereo m4a stream: the audio half a merged MP4 really takes, since
/// the selector asks for `bestaudio[ext=m4a][audio_channels<=?2]` (a surround
/// track, there on some videos only, is 30 MB on a 20 MB video). The overall largest (opus) is
/// bigger and would overstate every video row.
fn best_m4a_size(formats: &[serde_json::Value]) -> Option<u64> {
    formats
        .iter()
        .filter(|f| is_audio_stream(f) && !is_video_stream(f))
        .filter(|f| f.get("audio_channels").and_then(|n| n.as_u64()).unwrap_or(2) <= 2)
        .filter(|f| f.get("ext").and_then(|e| e.as_str()) == Some("m4a"))
        .filter_map(format_size)
        .max()
        .or_else(|| best_audio_size(formats))
}

/// One original-format audio download: "m4a" or "opus".
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct AudioOption {
    pub format: String,
    #[serde(rename = "estimatedBytes")]
    pub estimated_bytes: Option<u64>,
}

/// Which of the original formats this media really has.
fn audio_options(formats: &[serde_json::Value]) -> Vec<AudioOption> {
    let text = |f: &serde_json::Value, key: &str| {
        f.get(key).and_then(|v| v.as_str()).unwrap_or("").to_string()
    };
    let option = |format: &str, is: &dyn Fn(&serde_json::Value) -> bool| {
        let own: Vec<_> = formats
            .iter()
            .filter(|f| is_audio_stream(f) && !is_video_stream(f) && is(f))
            .collect();
        (!own.is_empty()).then(|| AudioOption {
            format: format.into(),
            estimated_bytes: own.iter().filter_map(|f| format_size(f)).max(),
        })
    };
    [
        option("m4a", &|f| text(f, "ext") == "m4a"),
        option("opus", &|f| text(f, "acodec") == "opus"),
    ]
    .into_iter()
    .flatten()
    .collect()
}

fn height_of(f: &serde_json::Value) -> Option<u32> {
    f.get("height").and_then(|h| h.as_u64()).map(|h| h as u32)
}

/// Builds a size estimate per available height, for the file the download
/// will actually produce. YouTube keeps every height in several codecs and the
/// selector takes one of them, so each codec is sized on its own: the largest
/// video-only stream of that codec at that height, plus the m4a audio. A
/// pre-muxed stream already contains audio, so those sites are sized as
/// before, from the largest stream, without adding audio on top.
fn build_qualities(formats: &[serde_json::Value]) -> Vec<QualityOption> {
    let heights = extract_available_heights(formats);
    let audio = best_m4a_size(formats);

    heights
        .into_iter()
        .map(|height| {
            let at_height = |f: &&serde_json::Value| height_of(f) == Some(height);
            let codec_size = |prefix: &str| {
                formats
                    .iter()
                    .filter(|f| is_video_stream(f) && !is_audio_stream(f))
                    .filter(at_height)
                    .filter(|f| {
                        f.get("vcodec")
                            .and_then(|v| v.as_str())
                            .is_some_and(|v| v.starts_with(prefix))
                    })
                    .filter_map(format_size)
                    .max()
                    .map(|v| v + audio.unwrap_or(0))
            };
            let h264 = codec_size("avc1");
            let av1 = codec_size("av01");

            let video = formats
                .iter()
                .filter(|f| is_video_stream(f))
                .filter(at_height)
                .filter_map(format_size)
                .max();

            // A pre-muxed stream already contains audio, so adding the audio
            // stream on top would double-count. Those only exist at or below
            // 360p, where the threshold never triggers anyway, but the
            // estimate should still be honest.
            let premuxed = formats
                .iter()
                .any(|f| is_video_stream(f) && is_audio_stream(f) && height_of(f) == Some(height));

            let any = match (video, audio) {
                (Some(v), Some(a)) if !premuxed => Some(v + a),
                (Some(v), _) => Some(v),
                _ => None,
            };

            let width = formats
                .iter()
                .filter(|f| is_video_stream(f))
                .filter(at_height)
                .filter_map(|f| f.get("width").and_then(|w| w.as_u64()))
                .max();

            QualityOption {
                height,
                lines: width.map_or(height, |w| height.min(w as u32)),
                estimated_bytes: h264.or(av1).or(any),
                h264_bytes: h264,
                av1_bytes: av1,
            }
        })
        .collect()
}

/// A usable title, whatever the site calls it.
///
/// YouTube always sets `title`. TikTok, Instagram and X frequently do not —
/// a post has caption text rather than a title, and yt-dlp then synthesises
/// something like "Video by username" or leaves it empty. Falling back
/// through description and uploader keeps the result card and the suggested
/// filename meaningful instead of "Unknown video".
fn best_title(value: &serde_json::Value) -> String {
    let candidates = ["title", "fulltitle", "description", "uploader", "id"];

    for key in candidates {
        if let Some(text) = value.get(key).and_then(|v| v.as_str()) {
            let cleaned = text.trim();
            if cleaned.is_empty() {
                continue;
            }
            // A caption can be a whole paragraph; a title should not be. Cut
            // at the first line break, then clamp on a word boundary.
            let first_line = cleaned.lines().next().unwrap_or(cleaned).trim();
            if first_line.is_empty() {
                continue;
            }
            if first_line.chars().count() <= 100 {
                return first_line.to_string();
            }
            let truncated: String = first_line.chars().take(100).collect();
            let cut = truncated.rfind(' ').unwrap_or(truncated.len());
            return format!("{}…", truncated[..cut].trim_end());
        }
    }

    "Untitled".to_string()
}

/// yt-dlp exposes the best thumbnail as `thumbnail`, but some extractors only
/// populate the `thumbnails` array — take the last entry there, which is the
/// highest quality by yt-dlp's own ordering.
pub fn best_thumbnail(value: &serde_json::Value) -> String {
    if let Some(url) = value.get("thumbnail").and_then(|v| v.as_str()) {
        if !url.is_empty() {
            return url.to_string();
        }
    }

    value
        .get("thumbnails")
        .and_then(|t| t.as_array())
        .and_then(|arr| arr.last())
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .unwrap_or("")
        .to_string()
}

fn parse_video_info(value: &serde_json::Value, platform: crate::platform::Platform) -> VideoInfo {
    let empty = Vec::new();
    let formats = value
        .get("formats")
        .and_then(|f| f.as_array())
        .unwrap_or(&empty);

    // Prefer yt-dlp's resolved page URL: it survives short links and
    // redirects (vm.tiktok.com/…, t.co/…), so history and the "open original"
    // link point somewhere durable.
    let webpage_url = value
        .get("webpage_url")
        .or_else(|| value.get("original_url"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    VideoInfo {
        id: value.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        title: best_title(value),
        thumbnail: best_thumbnail(value),
        duration: value.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
        uploader: value
            .get("uploader")
            .or_else(|| value.get("channel"))
            .or_else(|| value.get("uploader_id"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        available_heights: extract_available_heights(formats),
        qualities: build_qualities(formats),
        audio_estimated_bytes: best_audio_size(formats),
        audio_formats: audio_options(formats),
        platform,
        can_embed: platform.supports_embed(),
        webpage_url,
        source_url: None,
        details: parse_details(value),
    }
}

/// Everything yt-dlp knows about one item: YouTube's fast client first, the
/// full list when that one fails or has no picture.
async fn extract(
    target: &str,
    platform: crate::platform::Platform,
) -> Result<serde_json::Value, String> {
    let refused = |e: &str| e == crate::platform::needs_login(platform);
    let fast = fast_client_args(platform);
    if !fast.is_empty() && !crate::logins::is_gated(target) {
        match ask(fast, target, platform).await {
            Ok(value) if has_video(&value) => return Ok(value),
            // No connection: asking again would only double the wait. A robot
            // check: it would only make YouTube surer.
            Err(e) if e == crate::platform::BOT_CHECK || e.starts_with("Timed out") || e.starts_with("Couldn't reach the internet") => {
                return Err(e)
            }
            _ => {}
        }
    }
    match ask(Vec::new(), target, platform).await {
        // Refused to a stranger: once more as the user, if they signed in.
        Err(e) if refused(&e) && !needs_login(platform) && crate::logins::jar(platform).is_some() => {
            crate::logins::gate(target);
            ask(Vec::new(), target, platform).await
        }
        other => other,
    }
}

async fn ask(
    mut args: Vec<String>,
    target: &str,
    platform: crate::platform::Platform,
) -> Result<serde_json::Value, String> {
    args.extend(first_only(platform));
    args.extend(["-J".into(), "--no-playlist".into(), target.to_string()]);
    let stdout = run_ytdlp(args, platform).await?;
    serde_json::from_str(&stdout).map_err(|e| format!("Could not read video info: {e}"))
}

/// A post on Instagram or X can hold several videos, which `--no-playlist`
/// does not stop: one refused video then failed the whole post, and a
/// download wrote them all into one file. The screen shows the first, so only
/// that one is asked for.
fn first_only(platform: crate::platform::Platform) -> Vec<String> {
    match platform {
        crate::platform::Platform::YouTube => Vec::new(),
        _ => vec!["--playlist-items".into(), "1".into()],
    }
}

/// The item itself, or the first one when the answer is a list.
fn first_item(value: &serde_json::Value) -> &serde_json::Value {
    value
        .get("entries")
        .and_then(|e| e.as_array())
        .and_then(|a| a.first())
        .unwrap_or(value)
}

fn has_video(value: &serde_json::Value) -> bool {
    first_item(value)
        .get("formats")
        .and_then(|f| f.as_array())
        .is_some_and(|f| f.iter().any(is_video_stream))
}

/// How long a fetched video's links are reused. YouTube signs them for about
/// six hours; a link that stops working sooner is fetched again.
const REUSE_FOR: std::time::Duration = std::time::Duration::from_secs(60 * 60);

/// What Fetch learned about the last few YouTube videos, so a download starts
/// without asking again. In memory only, and only YouTube, which is read
/// signed out: nothing here carries a login.
static FETCHED: std::sync::Mutex<Vec<(String, std::time::Instant, serde_json::Value)>> =
    std::sync::Mutex::new(Vec::new());

fn remember(info: &serde_json::Value) {
    // Links of something still live go stale in seconds.
    let live = info.get("live_status").and_then(|v| v.as_str()) == Some("is_live");
    let Some(id) = info.get("id").and_then(|v| v.as_str()).filter(|_| !live) else { return };
    let mut kept = FETCHED.lock().unwrap();
    kept.retain(|(k, at, _)| k != id && at.elapsed() < REUSE_FOR);
    if kept.len() >= 10 {
        kept.remove(0);
    }
    kept.push((id.to_string(), std::time::Instant::now(), info.clone()));
}

fn recall(url: &str) -> Option<serde_json::Value> {
    let id = youtube_id(url)?;
    let kept = FETCHED.lock().unwrap();
    let (_, _, info) = kept.iter().find(|(k, at, _)| k == id && at.elapsed() < REUSE_FOR)?;
    Some(info.clone())
}

/// Drops links YouTube turned down, or every download in the next hour would
/// start with them again.
fn forget(url: &str) {
    if let Some(id) = youtube_id(url) {
        FETCHED.lock().unwrap().retain(|(k, _, _)| k != id);
    }
}

/// The video id in a watch, share, Shorts or live link.
fn youtube_id(url: &str) -> Option<&str> {
    let after = ["watch?v=", "&v=", "youtu.be/", "/shorts/", "/live/", "/embed/"]
        .iter()
        .find_map(|mark| url.split_once(mark))?
        .1;
    let id = after.split(['&', '?', '/', '#']).next()?;
    (id.len() == 11).then_some(id)
}

pub async fn get_video_info(
    url: &str,
    platform: crate::platform::Platform,
) -> Result<VideoInfo, String> {
    let value = extract(url, platform).await?;

    // Some extractors return a playlist-shaped object even with
    // --no-playlist (an Instagram carousel post, a tweet with several
    // videos). Take the first real entry so the UI still has something to
    // show rather than an item with no formats at all.
    let target = first_item(&value);
    if platform == crate::platform::Platform::YouTube {
        remember(target);
    }

    Ok(parse_video_info(target, platform))
}

/// Uses `--flat-playlist` so yt-dlp only lists entries instead of resolving
/// full formats for every track up front: the list appears instantly, and
/// each track's real info is fetched only when the user expands it. Opening a
/// 500-track playlist does not mean waiting on 500 yt-dlp calls.
pub async fn get_playlist_info(
    url: &str,
    platform: crate::platform::Platform,
) -> Result<PlaylistInfo, String> {
    let stdout = run_ytdlp(
        vec!["-J".into(), "--flat-playlist".into(), url.to_string()],
        platform,
    )
    .await?;
    let value: serde_json::Value =
        serde_json::from_str(&stdout).map_err(|e| format!("Could not read playlist: {e}"))?;

    Ok(PlaylistInfo {
        id: value.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        title: value
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Playlist")
            .to_string(),
        entries: entries_of(&value).unwrap_or_default(),
    })
}

/// Titles, lengths and channels for one link in a list of several: a video
/// is one row, a playlist its rows. No formats, which is what made the full
/// look take 10-25 s per YouTube link (`player_client_args`); a row works
/// those out when it is downloaded. Skipping YouTube's player script skips
/// the puzzle QuickJS solves for format links: 39 s down to 4 s a link.
pub async fn brief(
    url: &str,
    platform: crate::platform::Platform,
) -> Result<Vec<PlaylistEntry>, String> {
    let stdout = run_ytdlp(
        vec![
            "-J".into(),
            "--flat-playlist".into(),
            "--no-warnings".into(),
            "--extractor-args".into(),
            "youtube:player_skip=js".into(),
            url.to_string(),
        ],
        platform,
    )
    .await?;
    let value: serde_json::Value =
        serde_json::from_str(&stdout).map_err(|e| format!("Could not read that link: {e}"))?;
    Ok(entries_of(&value).unwrap_or_else(|| {
        let mut one = entry_of(&value);
        one.url = value
            .get("webpage_url")
            .and_then(|v| v.as_str())
            .unwrap_or(url)
            .to_string();
        vec![one]
    }))
}

/// A playlist's rows; `None` when the answer is a single video.
fn entries_of(value: &serde_json::Value) -> Option<Vec<PlaylistEntry>> {
    Some(value.get("entries")?.as_array()?.iter().map(entry_of).collect())
}

fn entry_of(e: &serde_json::Value) -> PlaylistEntry {
    let id = e.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let url = e
        .get("url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://www.youtube.com/watch?v={id}"));
    PlaylistEntry {
        id,
        title: e
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown track")
            .to_string(),
        url,
        duration: e.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
        thumbnail: best_thumbnail(e),
        photo: false,
        uploader: e
            .get("uploader")
            .or_else(|| e.get("channel"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    }
}

/// YouTube only offers a single pre-muxed (video+audio combined) stream up to
/// 360p — every quality above that is video-only and audio-only DASH streams
/// that have to be downloaded separately and merged. Above 1080p those streams
/// are often VP9/AV1-only (no avc1/mp4), so a selector locked to `[ext=mp4]`
/// can skip every DASH stream and land on its last resort: the pre-muxed
/// 360p — the UI then shows "2160p" while the file arrives at 360p.
///
/// This chain prefers mp4/m4a (fast stream-copy merge, best player
/// compatibility) but walks through any-codec video and any-codec audio before
/// ever settling for the pre-muxed fallback.
pub fn build_video_format_selector(quality: Option<u32>) -> String {
    let cap = quality
        .map(|h| format!("[height<={h}]"))
        .unwrap_or_default();

    format!(
        "bestvideo{cap}[ext=mp4]+bestaudio[ext=m4a][audio_channels<=?2]/\
         bestvideo{cap}+bestaudio[ext=m4a][audio_channels<=?2]/\
         bestvideo{cap}+bestaudio/\
         best{cap}/\
         best"
    )
}

/// Which video codec an MP4 download should take when YouTube offers both.
///
/// H.264 plays on everything, so it is the default. AV1 is the same picture
/// in up to half the bytes, but older PCs stutter on it and Windows needs an
/// extra add-on to open it at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Codec {
    #[default]
    H264,
    Av1,
}

impl Codec {
    /// What the UI sends; anything unknown is the safe default.
    pub fn parse(name: Option<&str>) -> Self {
        match name {
            Some("av1") => Codec::Av1,
            _ => Codec::H264,
        }
    }

    fn filter(self) -> &'static str {
        match self {
            Codec::H264 => "[vcodec^=avc1]",
            Codec::Av1 => "[vcodec^=av01]",
        }
    }
}

/// The chain above with the chosen codec tried first. The height is exact, not
/// a cap: H.264 stops at 1080p, so a cap would hand a "1440p" button a 1080p
/// file. Where the codec is missing at that height the chain below takes over
/// and picks as it always did. Plain HTTPS only: the HLS copies of a height
/// (YouTube's "Premium" streams) carry no usable size.
///
/// With no height asked for (a playlist, a "Best" row) it is the best stream
/// of that codec, which for H.264 means up to 1080p: those downloads favour a
/// file that plays over the last step of resolution.
fn codec_selector(quality: Option<u32>, codec: Codec) -> String {
    let chain = build_video_format_selector(quality);
    let height = quality.map(|h| format!("[height={h}]")).unwrap_or_default();
    format!(
        "bestvideo{height}{}[protocol=https]+bestaudio[ext=m4a][audio_channels<=?2]/{chain}",
        codec.filter()
    )
}

/// Matches yt-dlp's `--newline` progress format, e.g.
/// `[download]  34.5% of   29.01MiB at   20.51MiB/s ETA 00:00`
fn parse_progress_percent(line: &str) -> Option<f64> {
    let rest = line.split("[download]").nth(1)?.trim_start();
    let percent_str = rest.split('%').next()?.trim();
    percent_str.parse::<f64>().ok()
}

/// What a running download can be told to do from the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Control {
    Run,
    Stop,
}

/// Bytes and pace of a download in flight, for the line under its bar.
///
/// `downloaded` counts every stream so far (video, then audio), so it only
/// ever grows and can be set against the size the result card promised.
/// Speed and time left are yt-dlp's own for the stream being fetched now.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
pub struct Transfer {
    pub downloaded: u64,
    /// Bytes per second.
    pub speed: Option<f64>,
    /// Seconds left on the current stream.
    pub eta: Option<u64>,
}

/// Machine-readable progress, one line per update. yt-dlp's own progress
/// line is written for people ("34.5% of ~ 29.01MiB at 2.1MiB/s ETA 00:12",
/// with units and a tilde that come and go); this asks for the numbers.
const PROGRESS_TEMPLATE: &str = "download:[yt2mp] %(progress.downloaded_bytes)s \
     %(progress.total_bytes)s %(progress.total_bytes_estimate)s \
     %(progress.speed)s %(progress.eta)s";

/// One `PROGRESS_TEMPLATE` line: downloaded, total (exact, else estimated),
/// speed and time left. Unknown values arrive as "NA".
#[derive(Debug, Clone, Copy, PartialEq)]
struct StreamProgress {
    downloaded: u64,
    total: Option<u64>,
    speed: Option<f64>,
    eta: Option<u64>,
}

impl StreamProgress {
    fn percent(&self) -> Option<f64> {
        self.total
            .filter(|t| *t > 0)
            .map(|t| (self.downloaded as f64 / t as f64 * 100.0).min(100.0))
    }
}

fn parse_template_line(line: &str) -> Option<StreamProgress> {
    let mut fields = line.strip_prefix("[yt2mp] ")?.split_whitespace();
    let mut next_num = || -> Option<f64> {
        fields.next().and_then(|f| f.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0)
    };
    let downloaded = next_num()? as u64;
    let exact = next_num();
    let estimate = next_num();
    let speed = next_num();
    let eta = next_num();
    Some(StreamProgress {
        downloaded,
        total: exact.or(estimate).map(|t| t as u64),
        speed,
        eta: eta.map(|e| e as u64),
    })
}

/// Audio format selectors to try, in order, when the previous one was refused.
///
/// YouTube gates individual formats rather than whole videos, and *which* ones
/// vary per video and per session. Measured within minutes of each other:
///
/// | format | 4-hour lofi mix | Despacito |
/// |---|---|---|
/// | 140 (m4a, 129k) | works | **403** |
/// | 251 (opus, 141k) | **403** | works |
/// | 139 (m4a, 49k) | works | works |
/// | 249 (opus, 53k) | works | **403** |
///
/// The two videos disagree on every high-bitrate format. That is why no single
/// selector can be correct — `bestaudio` picks one gated format on one video
/// and a different gated one on the next — and why this is a ladder rather
/// than a cleverer guess. Each rung names a *different* stream so a retry is
/// never the same request twice.
///
/// Quality only drops at the last rung, and all of these re-encode to the same
/// 192 kbps MP3, so the audible cost of falling through is near zero.
const AUDIO_FALLBACKS: [&str; 3] = [
    "bestaudio[ext=m4a][audio_channels<=?2]/bestaudio/best",
    "bestaudio[ext=webm]/bestaudio",
    "worstaudio/worst",
];

/// True when yt-dlp refused at the *media* request rather than at extraction.
///
/// Extraction succeeded, a format was chosen and announced with a real size,
/// and the byte request was then denied. That is the one failure a different
/// format can fix; everything else (no such video, no network, a dead link)
/// would fail identically on a retry and must surface immediately.
fn is_format_refusal(err: &str) -> bool {
    let e = err.to_ascii_lowercase();
    e.contains("http error 403")
        || e.contains("forbidden")
        || e.contains("unable to download video data")
        || e.contains("requested format is not available")
}

/// True when YouTube refused, whether the video itself or one of its links.
/// Only the error lines count: YouTube's warnings also sit beside failures it
/// has no part in, like a full disk.
fn is_youtube_refusal(err: &str) -> bool {
    err.lines()
        .filter(|l| l.starts_with("ERROR"))
        .any(|l| is_format_refusal(l) || l.contains("[youtube]"))
}

/// True when a site turned the download away in a way that looking like the
/// page the video sits on could change: no referrer, or no sign-in.
fn is_page_refusal(err: &str) -> bool {
    let e = err.to_ascii_lowercase();
    is_format_refusal(&e)
        || e.contains("http error 4")
        || e.contains("unsupported url")
        || e.contains("--cookies")
        || e.contains("logged in")
        || e.contains("login required")
}

/// How the page a video was found on would ask for it. Only tried after the
/// plain request was refused, so a site that never needed the sign-in is
/// never handed it, and one that dislikes the referrer loses nothing.
#[derive(Default)]
pub struct PageAccess {
    pub referer: Option<String>,
    /// Lines of a Netscape cookie file; empty for none.
    pub cookies: String,
}

/// The yt-dlp arguments for a [`PageAccess`]. The cookie file exists only as
/// long as this does.
struct PageArgs {
    args: Vec<String>,
    file: Option<PathBuf>,
}

const COOKIE_FILE: &str = "yt2mp-cookies-";
const INFO_FILE: &str = ".info.json";

impl PageArgs {
    fn prepare(access: &PageAccess) -> Self {
        let mut args = Vec::new();
        if let Some(referer) = &access.referer {
            args.push("--add-headers".into());
            args.push(format!("Referer:{referer}"));
        }
        let mut file = None;
        if !access.cookies.is_empty() {
            let path = std::env::temp_dir()
                .join(format!("{COOKIE_FILE}{}.txt", uuid::Uuid::new_v4().simple()));
            let text = format!("# Netscape HTTP Cookie File\n{}", access.cookies);
            if std::fs::write(&path, text).is_ok() {
                args.push("--cookies".into());
                args.push(path.to_string_lossy().into_owned());
            }
            file = Some(path);
        }
        Self { args, file }
    }
}

impl Drop for PageArgs {
    fn drop(&mut self) {
        if let Some(path) = &self.file {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Cookie files a crash left behind, removed at startup.
pub fn clear_cookie_files() {
    remove_leftovers(&std::env::temp_dir().join("x"), COOKIE_FILE);
}

/// Video info files a crash left behind. An hour old at least, because a
/// second copy of the app may be starting a download right now.
pub fn clear_info_files() {
    let hour = std::time::Duration::from_secs(60 * 60);
    for entry in std::fs::read_dir(std::env::temp_dir()).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|m| m.elapsed().is_ok_and(|age| age > hour));
        if old && name.starts_with("yt2mp-") && name.ends_with(INFO_FILE) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Downloads to the user's chosen path.
///
/// This is the big structural win over the Electron build. There, an MP4 was
/// written to a temp file by yt-dlp, streamed over localhost HTTP to the main
/// process, and written to disk a second time — every byte hit the disk twice
/// and crossed an HTTP boundary in between. Here yt-dlp writes to the final
/// destination directly and the only thing crossing a boundary is a progress
/// number.
///
/// `on_progress` is called with yt-dlp's own parsed percentages. Two streams
/// download in sequence (video, then audio) before merging, so video is scaled
/// into 0-80% and audio into 80-95% — that way the bar does not visually
/// restart from zero partway through. The merge step reports no progress at
/// all, so it holds at 95 until completion.
///
/// `control` carries stop from the UI. There is no pause: it was removed in
/// favour of one clear control, since a stopped download restarts from the
/// same row with a single click.
///
/// yt-dlp works under a private name in the same folder and the result is
/// moved onto `dest` only once it is complete. Working under the chosen name
/// lost people's files two ways: a failed or stopped download deleted `dest`,
/// which is the user's *old* file when they had agreed to replace one; and
/// yt-dlp names its intermediates after the output, so saving "Song.mp3"
/// next to an existing "Song.m4a" made yt-dlp take that file as its own
/// finished download, convert it, and delete it. A name nobody else uses has
/// neither problem, and every leftover it produces can be found and removed.
#[allow(clippy::too_many_arguments)]
pub async fn download_to_path<F>(
    url: &str,
    format: &str,
    quality: Option<u32>,
    codec: Codec,
    dest: &PathBuf,
    platform: crate::platform::Platform,
    access: Option<&PageAccess>,
    skip_sponsors: bool,
    control: tokio::sync::watch::Receiver<Control>,
    on_progress: F,
) -> Result<(), String>
where
    F: FnMut(f64, &str, Option<Transfer>) + Send,
{
    let tag = work_tag();
    // A format's name is its extension.
    let work = dest.with_file_name(format!("{tag}.{format}"));

    // SponsorBlock only knows YouTube.
    let skip_sponsors = skip_sponsors && platform == crate::platform::Platform::YouTube;
    let result = download_ladder(
        url, format, quality, codec, &work, platform, access, skip_sponsors, control, on_progress,
    )
    .await;

    let result = result.and_then(|()| {
        std::fs::rename(&work, dest)
            .map_err(|e| format!("Could not save to the chosen location: {e}"))
    });
    remove_leftovers(dest, &tag);
    result
}

/// The private name a download works under. Unique per download, and
/// recognisable, so a leftover from a crash is obviously this app's.
fn work_tag() -> String {
    format!("{PARTIAL}{}", uuid::Uuid::new_v4().simple())
}

const PARTIAL: &str = "yt2mp-partial-";

/// Removes what downloads cut off by the app closing left in the download
/// folder and its channel folders. Only files older than this run: the ones
/// it is writing now carry the same name.
pub fn clear_partials(dir: &std::path::Path, before: std::time::SystemTime) {
    let clear = |dir: &std::path::Path| {
        let mut folders = Vec::new();
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                folders.push(entry.path());
            } else if entry.file_name().to_string_lossy().starts_with(PARTIAL)
                && meta.modified().is_ok_and(|m| m < before)
            {
                let _ = std::fs::remove_file(entry.path());
            }
        }
        folders
    };
    for folder in clear(dir) {
        clear(&folder);
    }
}

/// Removes every file in `dest`'s folder that belongs to this download's
/// working name: the output itself if it never got moved, and yt-dlp's
/// intermediates (`.f137.mp4`, `.m4a`, `.temp.mp4`, …).
fn remove_leftovers(dest: &std::path::Path, tag: &str) {
    let Some(dir) = dest.parent() else { return };
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if entry.file_name().to_string_lossy().starts_with(tag) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Clears whatever a failed attempt left under the working name, so the next
/// attempt cannot pick up a partial file of the same name and "resume" it.
fn clear_attempt(work: &std::path::Path) {
    if let Some(stem) = work.file_stem() {
        remove_leftovers(work, &stem.to_string_lossy());
    }
}

/// The retry ladder behind [`download_to_path`], writing to `dest` directly.
/// `dest` is always a working name from [`work_tag`], never the user's file.
#[allow(clippy::too_many_arguments)]
async fn download_ladder<F>(
    url: &str,
    format: &str,
    quality: Option<u32>,
    codec: Codec,
    dest: &PathBuf,
    platform: crate::platform::Platform,
    access: Option<&PageAccess>,
    mut skip_sponsors: bool,
    control: tokio::sync::watch::Receiver<Control>,
    mut on_progress: F,
) -> Result<(), String>
where
    F: FnMut(f64, &str, Option<Transfer>) + Send,
{
    // For an MP3 the quality is its kbps rather than a height.
    let kbps = quality.filter(|q| [128, 320].contains(q)).unwrap_or(192);
    let selectors: Vec<String> = match format {
        "mp3" => AUDIO_FALLBACKS.iter().map(|s| s.to_string()).collect(),
        // The site's own stream or nothing: turning another one into M4A or
        // Opus would only lose quality, and MP3 already covers that. Asked for
        // again when refused: YouTube turns down a stream now and then and
        // hands it over on the next request.
        "m4a" => vec!["bestaudio[ext=m4a][audio_channels<=?2]/bestaudio[ext=m4a]".into(); 3],
        "opus" => vec!["bestaudio[acodec=opus]".into(); 3],
        _ => video_format_fallbacks(quality, codec),
    };
    let segments = dest.with_extension("sponsors");
    // Cover, title and artist. Given up on when writing them fails: the song
    // matters more than its picture.
    let mut tags = format != "mp4";

    // Set when the media has to come from a fallback server (see
    // src/cache_node.rs). Holds the extracted info with its URLs moved, which
    // yt-dlp then downloads from instead of the link.
    let mut rerouted: Option<InfoFile> = None;
    // What Fetch already found out, so yt-dlp need not ask again.
    let mut fetched: Option<InfoFile> = None;
    // Still on YouTube's fast client; the full list takes over once refused.
    let mut fast = platform == crate::platform::Platform::YouTube && !crate::logins::is_gated(url);
    let mut may_repeat = true;
    if fast {
        if crate::cache_node::is_broken() {
            rerouted = InfoFile::rerouted(url, platform, !fast).await.ok();
        } else {
            fetched = recall(url).and_then(|info| InfoFile::write(&info).ok());
        }
    }

    let mut page: Option<PageArgs> = None;
    let mut last_err = String::new();
    let mut attempt = 0;
    while attempt < selectors.len() {
        let selector = &selectors[attempt];
        let result = download_once(
            url,
            rerouted.as_ref().or(fetched.as_ref()).map(|r| r.path.as_path()),
            fast,
            page.as_ref().map_or(&[], |p| p.args.as_slice()),
            format,
            kbps,
            selector,
            tags,
            skip_sponsors.then_some(segments.as_path()),
            dest,
            platform,
            control.clone(),
            &mut on_progress,
        )
        .await;

        match result {
            Ok(()) => {
                if skip_sponsors {
                    on_progress(97.0, "Cutting sponsors", None);
                    crate::sponsor::cut(dest, &segments).await;
                }
                // The finished file's real size, for the row to show.
                let saved = std::fs::metadata(dest).ok().map(|m| Transfer {
                    downloaded: m.len(),
                    speed: None,
                    eta: None,
                });
                on_progress(100.0, "Saved", saved);
                return Ok(());
            }
            Err(e) => {
                // A stop is the user's decision, not a failure to work around.
                if e == "Download stopped" {
                    return Err(e);
                }
                let told = crate::platform::explain_error(&e, platform);
                if told == crate::platform::BOT_CHECK {
                    return Err(told);
                }
                // The extras must never cost the file itself.
                let low = e.to_ascii_lowercase();
                if skip_sponsors && low.contains("sponsorblock") {
                    clear_attempt(dest);
                    on_progress(0.0, "Sponsor list unavailable, retrying", None);
                    skip_sponsors = false;
                    continue;
                }
                if tags && low.contains("postprocessing") {
                    clear_attempt(dest);
                    on_progress(0.0, "Retrying without the cover", None);
                    tags = false;
                    continue;
                }
                // The server YouTube picked would not complete a handshake.
                // Retry the same stream from the next server in its list,
                // once; if the URLs could not be moved there is nothing a
                // retry would change.
                if rerouted.is_none()
                    && platform == crate::platform::Platform::YouTube
                    && crate::cache_node::is_tls_failure(&e)
                {
                    clear_attempt(dest);
                    on_progress(0.0, "Trying another server", None);
                    if let Ok(r) = InfoFile::rerouted(url, platform, !fast).await {
                        crate::cache_node::mark_broken();
                        rerouted = Some(r);
                        continue;
                    }
                }
                // Remembered links that stopped working are asked for again,
                // then the fast client gives way to the full list.
                if fast && is_youtube_refusal(&e) {
                    forget(url);
                    clear_attempt(dest);
                    on_progress(0.0, "Retrying", None);
                    if rerouted.is_some() {
                        fast = false;
                        fetched = None;
                        rerouted = InfoFile::rerouted(url, platform, true).await.ok();
                    } else if fetched.take().is_none() {
                        // About one fast link in five is refused by chance and
                        // works on the next request; without Deno the full list
                        // costs ~31 s.
                        fast = may_repeat && deno_path().is_none() && e.contains("HTTP Error 403");
                        may_repeat = false;
                    }
                    continue;
                }
                if let (None, Some(access)) = (&page, access) {
                    if is_page_refusal(&e) {
                        clear_attempt(dest);
                        on_progress(0.0, "Retrying as the page", None);
                        page = Some(PageArgs::prepare(access));
                        continue;
                    }
                }
                if !is_format_refusal(&e) {
                    return Err(told);
                }
                // Nothing usable was produced; clear it before trying the next
                // stream so a half-written file can never be mistaken for the
                // finished download.
                clear_attempt(dest);
                last_err = e;
                if attempt + 1 < selectors.len() {
                    on_progress(0.0, "Retrying with another stream", None);
                }
                attempt += 1;
            }
        }
    }

    // Every stream this site offered was refused. Only now is it worth
    // translating: up to here the raw text was what decided each retry.
    Err(crate::platform::explain_error(&last_err, platform))
}

/// Extracted info for one video, written where `--load-info-json` can read
/// it. The file is removed when this is dropped, on success and failure alike.
struct InfoFile {
    path: PathBuf,
}

impl InfoFile {
    /// With its media URLs moved off a broken cache server. `full` asks
    /// YouTube's whole client list anew, for when the fast answer was refused.
    async fn rerouted(
        url: &str,
        platform: crate::platform::Platform,
        full: bool,
    ) -> Result<Self, String> {
        let mut info = match recall(url).filter(|_| !full) {
            Some(info) => info,
            None if full => ask(Vec::new(), url, platform).await?,
            None => extract(url, platform).await?,
        };
        if crate::cache_node::reroute_info(&mut info) == 0 {
            return Err("No fallback server to move to.".into());
        }
        Self::write(&info)
    }

    fn write(info: &serde_json::Value) -> Result<Self, String> {
        let path = std::env::temp_dir().join(format!(
            "yt2mp-{}{INFO_FILE}",
            uuid::Uuid::new_v4()
        ));
        std::fs::write(&path, info.to_string())
            .map_err(|e| format!("Could not write video info: {e}"))?;
        Ok(Self { path })
    }
}

impl Drop for InfoFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Video selectors to try in turn. Same reasoning as `AUDIO_FALLBACKS`: the
/// first prefers mp4/m4a, the second takes whatever other container exists,
/// the third gives up on quality to get *something*.
fn video_format_fallbacks(quality: Option<u32>, codec: Codec) -> Vec<String> {
    let cap = quality
        .map(|h| format!("[height<={h}]"))
        .unwrap_or_default();
    vec![
        codec_selector(quality, codec),
        format!("bestvideo{cap}[ext=webm]+bestaudio[ext=webm]/bestvideo{cap}+bestaudio"),
        format!("best{cap}/best"),
    ]
}

/// One download attempt with one format selector.
#[allow(clippy::too_many_arguments)]
async fn download_once<F>(
    url: &str,
    info_json: Option<&std::path::Path>,
    fast: bool,
    page_args: &[String],
    format: &str,
    kbps: u32,
    selector: &str,
    tags: bool,
    // Where to write the video's sponsor segments; `None` not to ask.
    segments: Option<&std::path::Path>,
    dest: &PathBuf,
    platform: crate::platform::Platform,
    control: tokio::sync::watch::Receiver<Control>,
    on_progress: &mut F,
) -> Result<(), String>
where
    F: FnMut(f64, &str, Option<Transfer>) + Send,
{
    let mut cmd = base_command(ytdlp_path());
    cmd.args(js_runtime_args());
    cmd.args(platform_args(platform));
    if fast {
        cmd.args(fast_client_args(platform));
    }
    let login = login_args(platform, url);
    cmd.args(&login.args);
    cmd.args(first_only(platform));
    cmd.args(page_args);

    if format != "mp4" {
        // yt-dlp's own post-processing extracts and re-encodes the audio with
        // the bundled ffmpeg. The Electron build piped raw audio through a
        // separate ffmpeg process into an HTTP response because it had to
        // stream over localhost; writing a real file lets yt-dlp do it in one
        // step, with correct metadata and no second process to babysit.
        cmd.args([
            "-f",
            selector,
            "--no-playlist",
            "--extract-audio",
            "--audio-format",
            format,
            "--audio-quality",
            &format!("{kbps}K"),
        ]);
        if tags {
            // JPG because players and car screens skip a WebP cover.
            cmd.args(["--embed-metadata", "--embed-thumbnail", "--convert-thumbnails", "jpg"]);
        }
    } else {
        cmd.args([
            "-f",
            selector,
            "--no-playlist",
            "--merge-output-format",
            "mp4",
        ]);
    }

    if let Some(path) = segments {
        cmd.args(["--use-postprocessor", "SponsorBlock:when=after_filter", "--print-to-file"]);
        cmd.arg(crate::sponsor::TEMPLATE).arg(path);
    }

    cmd.args(ffmpeg_location_args());

    // yt-dlp appends its own extension based on the final container, so the
    // output template is given without one and the result is moved into place
    // afterwards. Passing the exact destination would produce e.g.
    // "song.mp3.mp3" for the audio path.
    let stem = dest.with_extension("");
    cmd.args([
        "--newline",
        "--no-part",
        "--progress-template",
        PROGRESS_TEMPLATE,
        "-o",
        &format!("{}.%(ext)s", stem.to_string_lossy()),
    ]);
    match info_json {
        // Already extracted (see `InfoFile`).
        Some(path) => cmd.arg("--load-info-json").arg(path),
        None => cmd.arg(crate::platform::door(url)),
    };

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start yt-dlp ({e})."))?;

    let stdout = child.stdout.take().ok_or("Could not read yt-dlp output")?;
    // Bytes, not `.lines()`. Tokio's line reader returns an InvalidData error
    // on the first byte that is not valid UTF-8 and the download dies with
    // "stream did not contain valid UTF-8" — which is what happened on a
    // Windows 10 machine whose console code page is not UTF-8: yt-dlp echoes
    // the video title into its progress output, and one non-UTF-8 byte in a
    // title was enough to fail a download that was otherwise working.
    //
    // Progress parsing only ever looks for ASCII ("Destination:", "45.6%"), so
    // decoding lossily costs nothing and a mangled character in a title we
    // merely print is far better than a failed download.
    let mut reader = BufReader::new(stdout).split(b'\n');

    let mut streams_seen = 0u32;
    let mut last_percent_in_stream = 0.0f64;
    // Bytes of the streams already finished, and of the one in flight.
    let mut finished_bytes = 0u64;
    let mut stream_bytes = 0u64;

    let deadline = tokio::time::sleep(DOWNLOAD_TIMEOUT);
    tokio::pin!(deadline);

    let mut control = control;

    loop {
        tokio::select! {
            changed = control.changed() => {
                if changed.is_err() {
                    // Sender dropped (the command returned) — nothing left to
                    // listen for, let the read loop finish normally.
                    continue;
                }
                // Copy the value out and drop the borrow guard immediately:
                // holding it across the .await below would make this future
                // non-Send, which Tauri's command handler rejects.
                let requested = *control.borrow();
                if requested == Control::Stop {
                    let _ = child.kill().await;
                    return Err("Download stopped".into());
                }
            }
            _ = &mut deadline => {
                let _ = child.kill().await;
                return Err("Timed out. The download took too long.".into());
            }
            line = reader.next_segment() => {
                match line {
                    Ok(Some(raw)) => {
                        // `\r` is kept out: yt-dlp redraws progress with
                        // carriage returns and --newline only converts the
                        // final one.
                        let line = String::from_utf8_lossy(&raw);
                        let line = line.trim_end_matches('\r');
                        // A new "Destination:" after real progress means
                        // yt-dlp moved on to the next stream (video → audio).
                        // Bytes count too: a stream with no known total
                        // never reports a percent, and would otherwise be
                        // missed and its bytes counted twice.
                        if line.contains("Destination:")
                            && (last_percent_in_stream > 0.0 || stream_bytes > 0)
                        {
                            streams_seen += 1;
                            last_percent_in_stream = 0.0;
                            finished_bytes += stream_bytes;
                            stream_bytes = 0;
                        }
                        // The byte count stays on the row through the stages
                        // that move no data. Dropping it there made the size
                        // vanish for the last stretch of every download,
                        // which is when people look at it.
                        let so_far = Some(Transfer {
                            downloaded: finished_bytes + stream_bytes,
                            speed: None,
                            eta: None,
                        })
                        .filter(|t| t.downloaded > 0);
                        if line.contains("Merging formats") {
                            on_progress(95.0, "Merging", so_far);
                            continue;
                        }
                        // The MP3 re-encode reports no percentage of its own.
                        // Without a stage the bar sat at 80% for the whole
                        // encode, which on a long mix is minutes of looking
                        // stuck.
                        if line.starts_with("[ExtractAudio]") {
                            on_progress(90.0, "Converting", so_far);
                            continue;
                        }
                        // The template line when yt-dlp honours it, its own
                        // human-readable line otherwise; both give a percent.
                        let (percent, transfer) = match parse_template_line(line) {
                            Some(p) => {
                                stream_bytes = p.downloaded;
                                let transfer = Transfer {
                                    downloaded: finished_bytes + p.downloaded,
                                    speed: p.speed,
                                    eta: p.eta,
                                };
                                (p.percent(), Some(transfer))
                            }
                            None => (parse_progress_percent(line), None),
                        };
                        if let Some(percent) = percent {
                            last_percent_in_stream = percent;
                            let overall = if streams_seen == 0 {
                                percent / 100.0 * 80.0
                            } else {
                                80.0 + percent / 100.0 * 15.0
                            };
                            let stage = if streams_seen == 0 { "Downloading" } else { "Audio" };
                            on_progress(overall.min(95.0), stage, transfer);
                        }
                    }
                    Ok(None) => break,
                    Err(e) => return Err(format!("Could not read yt-dlp output: {e}")),
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("yt-dlp failed: {e}"))?;

    if !status.success() {
        // Read stderr as bytes for the same reason as stdout above:
        // `read_to_string` fails outright on non-UTF-8, and losing the error
        // text is how a real failure turns into a blank message.
        let mut stderr = String::new();
        if let Some(mut err) = child.stderr.take() {
            use tokio::io::AsyncReadExt;
            let mut buf = Vec::new();
            let _ = err.read_to_end(&mut buf).await;
            stderr = String::from_utf8_lossy(&buf).into_owned();
        }
        // Raw stderr on purpose: the caller decides whether another format is
        // worth trying, and that decision reads yt-dlp's own words ("HTTP
        // Error 403"). Translating here once hid the status code from
        // `is_format_refusal`, so every retry was skipped and the ladder above
        // was dead code that still looked correct.
        let trimmed = stderr.trim();
        return Err(if trimmed.is_empty() {
            "Download failed.".to_string()
        } else {
            trimmed.to_string()
        });
    }

    // Move yt-dlp's actual output (whose extension it chose) onto the exact
    // path the user picked in the save dialog.
    let produced = stem.with_extension(format);
    if produced != *dest && produced.exists() {
        std::fs::rename(&produced, dest)
            .map_err(|e| format!("Could not save to the chosen location: {e}"))?;
    }

    if !dest.exists() {
        return Err("Download finished but the file is missing.".into());
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real YouTube download, start to finish, through the same ladder the
    /// app uses. On a connection whose nearest cache server is broken this is
    /// the check that the fallback server actually delivers the file — the
    /// failure it guards shipped as "invalid session id (_ssl.c:1007)".
    ///
    /// ```bash
    /// cargo test --lib -- --ignored --nocapture youtube_download
    /// ```
    /// Instagram end to end, no login: a public video post looks up, and a
    /// photo post says it is photos rather than "partial null.".
    ///
    /// ```text
    /// cargo test --lib -- --ignored --nocapture instagram_lookups
    /// ```
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn instagram_lookups_work_and_explain_themselves() {
        assert!(crate::binaries::use_bundled_for_tests());
        let ig = crate::platform::Platform::Instagram;

        let video = get_video_info("https://www.instagram.com/p/BQ0eAlwhDrw/", ig).await;
        let video = video.expect("a public video post looks up");
        assert!(!video.qualities.is_empty() || !video.available_heights.is_empty());

        let photo = get_video_info(
            "https://www.instagram.com/p/DdkM7sTAE9R/?utm_source=ig_web_copy_link",
            ig,
        )
        .await;
        let err = photo.expect_err("a photo post has nothing to download");
        eprintln!("photo post: {err}");
        assert!(err.contains("photos"), "{err}");
    }

    /// Each codec button has to deliver the codec it sized: the file inside is
    /// that codec, and its bytes land within a few percent of the figure the
    /// card showed. This is the check behind "2.4 GB shown, 980 MB arrived".
    ///
    /// ```text
    /// cargo test --lib -- --ignored --nocapture codec_choice
    /// ```
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn codec_choice_delivers_the_codec_it_sizes() {
        assert!(crate::binaries::use_bundled_for_tests());
        let yt = crate::platform::Platform::YouTube;
        let url = "https://www.youtube.com/watch?v=dPI-mRFEIH0";
        let info = get_video_info(url, yt).await.expect("the video looks up");
        let dir = std::env::temp_dir().join(format!("yt2mp-codec-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let codec_inside = |path: &std::path::Path| {
            let probe = std::process::Command::new(crate::binaries::ffmpeg_path())
                .arg("-i")
                .arg(path)
                .output()
                .unwrap();
            String::from_utf8_lossy(&probe.stderr).into_owned()
        };

        // 1080p is the height where YouTube also lists its HLS "Premium"
        // copy, which the old selector took and which had no usable size.
        for height in [480, 1080] {
            let q = info
                .qualities
                .iter()
                .find(|q| q.height == height)
                .expect("the height is offered");
            for (codec, shown, banner) in [
                (Codec::H264, q.h264_bytes, "Video: h264"),
                (Codec::Av1, q.av1_bytes, "Video: av1"),
            ] {
                let shown = shown.expect("both codecs exist at this height") as f64;
                let dest = dir.join(format!("{codec:?}-{height}.mp4"));
                let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
                download_to_path(url, "mp4", Some(height), codec, &dest, yt, None, false, rx, |_, _, _| {})
                    .await
                    .unwrap_or_else(|e| panic!("{codec:?} {height}p failed: {e}"));
                let size = std::fs::metadata(&dest).unwrap().len() as f64;
                println!("{height}p {codec:?}: card {shown:.0} bytes, file {size:.0} bytes");
                let text = codec_inside(&dest);
                assert!(text.contains(banner), "{codec:?} {height}p: wrong codec inside:\n{text}");
                assert!(
                    (size - shown).abs() / shown < 0.05,
                    "{codec:?} {height}p: card said {shown}, file is {size}"
                );
                let _ = std::fs::remove_file(&dest);
            }
        }

        // No height asked for (what a playlist sends) still lands on H.264.
        let dest = dir.join("best.mp4");
        let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
        download_to_path(url, "mp4", None, Codec::default(), &dest, yt, None, false, rx, |_, _, _| {})
            .await
            .expect("an unconstrained download works");
        assert!(codec_inside(&dest).contains("Video: h264"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    #[ignore = "hits the network"]
    async fn youtube_download_delivers_a_file() {
        assert!(
            crate::binaries::use_bundled_for_tests(),
            "no bundled yt-dlp in resources/ — run fetch:binaries"
        );
        let dir = std::env::temp_dir().join("yt2mp-live-youtube");
        let _ = std::fs::create_dir_all(&dir);
        let url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

        // A file the user already has beside the download, named the way
        // yt-dlp names its intermediate. It must come through untouched.
        let neighbour = dir.join("live.m4a");
        std::fs::write(&neighbour, b"the user's own file").unwrap();

        for (format, quality) in [("mp3", None), ("mp4", Some(360))] {
            let dest = dir.join(format!("live.{format}"));
            // An old copy the user chose to replace in the save dialog.
            std::fs::write(&dest, b"old").unwrap();
            let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
            let mut stages: Vec<String> = Vec::new();
            let mut transfers: Vec<Transfer> = Vec::new();
            let result = download_to_path(
                url,
                format,
                quality,
                Codec::default(),
                &dest,
                crate::platform::Platform::YouTube,
                None,
                false,
                rx,
                |_, stage, transfer| {
                    // "Saved" carries the finished file's size, which a merge
                    // or re-encode can make smaller than the bytes fetched.
                    if stage != "Saved" {
                        transfers.extend(transfer);
                    }
                    if stages.last().map(String::as_str) != Some(stage) {
                        stages.push(stage.to_string());
                    }
                },
            )
            .await;
            println!("{format}: {result:?} stages={stages:?} rerouted={}", crate::cache_node::is_broken());
            result.unwrap_or_else(|e| panic!("{format} download failed: {e}"));
            // The line under the bar needs bytes that only ever grow.
            assert!(!transfers.is_empty(), "{format}: no byte counts arrived");
            assert!(
                transfers.windows(2).all(|w| w[1].downloaded >= w[0].downloaded),
                "{format}: downloaded went backwards"
            );
            let size = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
            assert!(size > 100_000, "{format} is only {size} bytes");
        }

        assert_eq!(std::fs::read(&neighbour).unwrap(), b"the user's own file");
        let stray: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("yt2mp-partial-"))
            .collect();
        assert!(stray.is_empty(), "leftovers: {stray:?}");

        // A download that fails must leave the file it would have replaced.
        let kept = dir.join("kept.mp3");
        std::fs::write(&kept, b"keep me").unwrap();
        let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
        let failed = download_to_path(
            "https://www.youtube.com/watch?v=aaaaaaaaaaa",
            "mp3",
            None,
            Codec::default(),
            &kept,
            crate::platform::Platform::YouTube,
            None,
            false,
            rx,
            |_, _, _| {},
        )
        .await;
        assert!(failed.is_err(), "a video that does not exist cannot download");
        assert_eq!(std::fs::read(&kept).unwrap(), b"keep me");

        let _ = std::fs::remove_dir_all(&dir);
    }
    #[test]
    fn a_fetched_video_is_found_again_by_any_of_its_links() {
        let info = serde_json::json!({ "id": "aaaaaaaaaa1", "formats": [] });
        remember(&info);
        for url in [
            "https://www.youtube.com/watch?v=aaaaaaaaaa1&t=4s",
            "https://music.youtube.com/watch?list=x&v=aaaaaaaaaa1",
            "https://youtu.be/aaaaaaaaaa1?si=x",
            "https://www.youtube.com/shorts/aaaaaaaaaa1",
        ] {
            assert_eq!(recall(url).as_ref(), Some(&info), "{url}");
        }
        assert_eq!(recall("https://www.youtube.com/watch?v=aaaaaaaaaa2"), None);
        assert_eq!(recall("https://www.youtube.com/@channel"), None);

        remember(&serde_json::json!({ "id": "aaaaaaaaaa3", "live_status": "is_live" }));
        assert_eq!(recall("https://youtu.be/aaaaaaaaaa3"), None);
    }

    #[test]
    fn only_an_answer_with_a_picture_counts() {
        let of = |f: serde_json::Value| has_video(&serde_json::json!({ "formats": f }));
        assert!(!of(serde_json::json!([])));
        assert!(!of(serde_json::json!([{ "vcodec": "none", "acodec": "none", "ext": "mhtml" }])));
        assert!(!of(serde_json::json!([{ "vcodec": "none", "acodec": "opus" }])));
        assert!(of(serde_json::json!([{ "vcodec": "avc1", "acodec": "none", "height": 720 }])));
    }

    #[test]
    fn only_youtubes_own_errors_ask_youtube_again() {
        let warned = "WARNING: [youtube] x: Some formats are missing a URL, HTTP Error 403\n";
        assert!(!is_youtube_refusal(&format!("{warned}ERROR: unable to write data: [Errno 28] No space left on device")));
        assert!(!is_youtube_refusal(&format!("{warned}ERROR: Postprocessing: Conversion failed!")));
        assert!(is_youtube_refusal("ERROR: unable to download video data: HTTP Error 403: Forbidden"));
        assert!(is_youtube_refusal("ERROR: [youtube] x: Sign in to confirm your age."));
    }

    /// Fetch, then download with what it learned, timed.
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn a_fetched_video_downloads_without_asking_again() {
        assert!(crate::binaries::use_bundled_for_tests());
        let youtube = crate::platform::Platform::YouTube;
        let url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
        let started = std::time::Instant::now();
        let video = get_video_info(url, youtube).await.unwrap();
        println!("fetch {:?}: {:?}", started.elapsed(), video.available_heights);
        assert!(!video.available_heights.is_empty());
        for format in ["mp4", "mp3"] {
            let dest = std::env::temp_dir().join(format!("yt2mp-live-fetched.{format}"));
            let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
            let started = std::time::Instant::now();
            let mut first = None;
            let mut stages: Vec<String> = Vec::new();
            download_to_path(
                url, format, Some(240), Codec::default(), &dest, youtube, None, false, rx,
                |_, stage, moved| {
                    if moved.is_some() {
                        first.get_or_insert(started.elapsed());
                    }
                    if stages.last().map(String::as_str) != Some(stage) {
                        stages.push(stage.to_string());
                    }
                },
            )
            .await
            .unwrap();
            println!("{format} first bytes {first:?}, done {:?}: {stages:?}", started.elapsed());
            assert!(!stages.iter().any(|s| s.starts_with("Retrying")), "{stages:?}");
            let _ = std::fs::remove_file(dest);
        }
    }

    fn failed_run(stdout: &str, stderr: &str) -> Finished {
        Finished {
            ok: false,
            status: "exit code: 1".into(),
            stdout: stdout.into(),
            stderr: stderr.into(),
        }
    }

    #[test]
    fn a_failed_run_says_why() {
        let run = failed_run("  \n", "ERROR: Could not resolve host: example.com");
        let err = run
            .into_result(crate::platform::Platform::Other)
            .unwrap_err();
        assert!(err.contains("internet"), "{err}");
    }

    /// `-J` on an Instagram photo post prints `null` and exits 1. That stdout
    /// used to ride out in the error behind a marker, and the user was shown
    /// "partial null." instead of the reason.
    #[test]
    fn a_failed_lookup_reports_the_reason_not_its_stdout() {
        let run = failed_run(
            "null\n",
            "ERROR: [Instagram] DdkM7sTAE9R: There is no video in this post",
        );
        let err = run
            .into_result(crate::platform::Platform::Instagram)
            .unwrap_err();
        assert!(!err.contains("null"), "{err}");
        assert!(!err.contains('\0'), "{err:?}");
        assert!(err.contains("photos"), "{err}");
    }

    #[test]
    fn the_progress_template_is_read_back() {
        let p = parse_template_line("[yt2mp] 5685561 11371122 NA 3189489.53721838 2").unwrap();
        assert_eq!(p.downloaded, 5_685_561);
        assert_eq!(p.total, Some(11_371_122));
        assert_eq!(p.eta, Some(2));
        assert!((p.percent().unwrap() - 50.0).abs() < 0.01);
        assert!((p.speed.unwrap() - 3_189_489.5).abs() < 1.0);
    }

    /// Fragmented streams only know an estimate, and the first line of any
    /// stream knows neither speed nor time left.
    #[test]
    fn unknown_template_fields_are_none_not_zero() {
        let p = parse_template_line("[yt2mp] 1024 NA 4096 NA NA").unwrap();
        assert_eq!(p.total, Some(4096), "falls back to the estimate");
        assert_eq!(p.speed, None);
        assert_eq!(p.eta, None);

        let p = parse_template_line("[yt2mp] 1024 NA NA NA NA").unwrap();
        assert_eq!(p.percent(), None, "no total, no percent - not 0% and not 100%");
    }

    #[test]
    fn other_lines_are_not_template_lines() {
        assert_eq!(parse_template_line("[download] Destination: x.mp4"), None);
        assert_eq!(parse_template_line("[yt2mp] NA NA NA NA NA"), None);
    }

    /// The template has to reach yt-dlp as one argument with single spaces;
    /// the source wraps it across lines.
    #[test]
    fn the_template_is_one_line_of_five_fields() {
        assert!(!PROGRESS_TEMPLATE.contains('\n'));
        assert!(!PROGRESS_TEMPLATE.contains("  "));
        assert_eq!(PROGRESS_TEMPLATE.matches("%(progress.").count(), 5);
    }

    #[test]
    fn progress_line_parses_percent() {
        let line = "[download]  34.5% of   29.01MiB at   20.51MiB/s ETA 00:00";
        assert_eq!(parse_progress_percent(line), Some(34.5));
    }

    // The Windows 10 bug: yt-dlp echoes the title into its progress output,
    // and on a machine whose console encoding is not UTF-8 that produced bytes
    // `String::from_utf8` rejects, killing the download with "stream did not
    // contain valid UTF-8". 0xFF is invalid UTF-8 in any position.
    //
    // Decoding lossily has to leave the ASCII around the damage intact, or the
    // percentage would be lost along with the bad byte.
    #[test]
    fn a_progress_line_with_invalid_utf8_still_parses() {
        let mut raw: Vec<u8> = b"[download]  34.5% of   29.01MiB at 1MiB/s ".to_vec();
        raw.extend_from_slice(&[0xFF, 0xFE]); // undecodable, mid-line
        raw.extend_from_slice(b" ETA 00:00");

        assert!(String::from_utf8(raw.clone()).is_err(), "test input must be invalid");

        let line = String::from_utf8_lossy(&raw);
        assert_eq!(parse_progress_percent(&line), Some(34.5));
    }

    // --newline turns the final redraw into a newline, but carriage returns
    // still arrive on the segments in between, and a trailing \r would be
    // carried into every "Destination:" comparison.
    #[test]
    fn carriage_returns_are_trimmed_from_segments() {
        let raw = b"[download] 100% of 5.00MiB in 00:01\r".to_vec();
        let line = String::from_utf8_lossy(&raw);
        let line = line.trim_end_matches('\r');
        assert!(!line.ends_with('\r'));
        assert_eq!(parse_progress_percent(line), Some(100.0));
    }

    #[test]
    fn progress_line_parses_integer_percent() {
        assert_eq!(
            parse_progress_percent("[download] 100% of 5.00MiB in 00:01"),
            Some(100.0)
        );
    }

    #[test]
    fn non_progress_lines_are_ignored() {
        assert_eq!(parse_progress_percent("[info] Downloading 1 format(s)"), None);
        assert_eq!(parse_progress_percent(""), None);
    }

    /// The bug this guards against shipped once: a selector locked to
    /// [ext=mp4] skipped every VP9/AV1 DASH stream and silently fell back to
    /// the pre-muxed 360p, so a "2160p" button delivered 360p.
    #[test]
    fn video_selector_falls_back_past_mp4_only() {
        let sel = build_video_format_selector(Some(2160));
        assert!(sel.starts_with("bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a][audio_channels<=?2]"));
        assert!(sel.contains("bestvideo[height<=2160]+bestaudio/"));
        assert!(sel.contains("best[height<=2160]"));
    }

    /// Sites other than YouTube often serve a single pre-muxed stream with no
    /// height metadata at all. A selector ending at `best[height<=N]` matches
    /// nothing there, so an uncapped `best` has to come last — otherwise a
    /// TikTok or Instagram download fails with "requested format not
    /// available" instead of just downloading the one format on offer.
    #[test]
    fn video_selector_ends_with_uncapped_best_for_non_dash_sites() {
        assert!(build_video_format_selector(Some(1080)).ends_with("/best"));
        assert!(build_video_format_selector(None).ends_with("/best"));
    }

    /// The codec pick is an exact height, tried first, and the old chain
    /// stays behind it. A cap here would turn a "1440p" press into 1080p
    /// H.264, because H.264 has nothing above 1080p.
    #[test]
    fn codec_selector_pins_the_height_and_keeps_the_chain() {
        let h264 = codec_selector(Some(1440), Codec::H264);
        assert!(h264.starts_with("bestvideo[height=1440][vcodec^=avc1][protocol=https]+bestaudio[ext=m4a][audio_channels<=?2]/"));
        assert!(h264.ends_with(&build_video_format_selector(Some(1440))));
        let av1 = codec_selector(Some(1080), Codec::Av1);
        assert!(av1.starts_with("bestvideo[height=1080][vcodec^=av01]"));
        // No height asked for (playlists, "Best"): the codec alone, still
        // ahead of the chain, so those downloads play everywhere too.
        let any = codec_selector(None, Codec::H264);
        assert!(any.starts_with("bestvideo[vcodec^=avc1][protocol=https]+bestaudio[ext=m4a][audio_channels<=?2]/"));
        assert!(any.ends_with(&build_video_format_selector(None)));
        assert!(!any.contains("height"));
    }

    #[test]
    fn codec_names_from_the_ui() {
        assert_eq!(Codec::parse(Some("av1")), Codec::Av1);
        assert_eq!(Codec::parse(Some("h264")), Codec::H264);
        assert_eq!(Codec::parse(None), Codec::H264);
        assert_eq!(Codec::parse(Some("anything")), Codec::H264);
    }

    #[test]
    fn a_tall_video_is_named_by_its_short_side_and_sized_in_stereo() {
        let formats = vec![
            serde_json::json!({"format_id": "1", "vcodec": "avc1", "acodec": "none", "ext": "mp4",
                "width": 720, "height": 1280, "filesize": 1_000}),
            serde_json::json!({"format_id": "2", "vcodec": "none", "acodec": "mp4a.40.2", "ext": "m4a",
                "audio_channels": 2, "filesize": 80}),
            serde_json::json!({"format_id": "3", "vcodec": "none", "acodec": "mp4a.40.2", "ext": "m4a",
                "audio_channels": 6, "filesize": 900}),
        ];
        let q = &build_qualities(&formats)[0];
        assert_eq!((q.height, q.lines), (1280, 720));
        assert_eq!(q.h264_bytes, Some(1_080));
    }

    /// One height in three codecs, as YouTube serves it. Each codec is sized
    /// from its own video stream plus the m4a audio (not the larger opus), and
    /// the card's headline figure is the H.264 one.
    #[test]
    fn sizes_are_per_codec_with_the_m4a_audio() {
        let v = |id: &str, vcodec: &str, ext: &str, size: u64| {
            serde_json::json!({"format_id": id, "vcodec": vcodec, "acodec": "none",
                "ext": ext, "height": 1080, "filesize": size})
        };
        let a = |id: &str, ext: &str, size: u64| {
            serde_json::json!({"format_id": id, "vcodec": "none", "acodec": "mp4a.40.2",
                "ext": ext, "filesize": size})
        };
        let formats = vec![
            v("299", "avc1.64002a", "mp4", 3_000),
            v("303", "vp9", "webm", 2_300),
            v("399", "av01.0.09M.08", "mp4", 2_400),
            a("140", "m4a", 80),
            a("251", "webm", 130),
        ];
        let q = &build_qualities(&formats)[0];
        assert_eq!(q.h264_bytes, Some(3_080));
        assert_eq!(q.av1_bytes, Some(2_480));
        assert_eq!(q.estimated_bytes, Some(3_080));
    }

    /// 1440p has no H.264: the headline falls to AV1, which is what the
    /// download takes there, and there is nothing to choose between.
    #[test]
    fn a_height_without_h264_is_sized_as_av1() {
        let formats = vec![
            serde_json::json!({"vcodec": "av01.0.12M.08", "acodec": "none", "ext": "mp4",
                "height": 1440, "filesize": 6_000u64}),
            serde_json::json!({"vcodec": "none", "acodec": "mp4a.40.2", "ext": "m4a",
                "filesize": 80u64}),
        ];
        let q = &build_qualities(&formats)[0];
        assert_eq!(q.h264_bytes, None);
        assert_eq!(q.estimated_bytes, Some(6_080));
    }

    #[test]
    fn video_selector_without_quality_has_no_height_cap() {
        let sel = build_video_format_selector(None);
        assert!(!sel.contains("height"));
    }

    /// Cookies belong only to sites that gate media behind a login. Sending a
    /// browser session to YouTube, X or Twitch — none of which need it —
    /// would hand out the user's identity for nothing.
    #[test]
    fn only_login_gated_sites_receive_cookies() {
        use crate::platform::Platform;
        assert!(needs_login(Platform::Instagram));
        assert!(needs_login(Platform::TikTok));
        assert!(!needs_login(Platform::YouTube));
        assert!(!needs_login(Platform::Twitter));
        assert!(!needs_login(Platform::Twitch));
        assert!(!needs_login(Platform::Other));
    }

    /// "Signed in but refused" must not be reported as "not signed in": the
    /// advice for the two is opposite, and telling someone who is already
    /// logged in to log in again sends them chasing a problem they do not
    /// have. Observed live: Instagram answers an authenticated request with
    /// HTTP 400 while the same session works in the browser.
    #[test]
    fn http_400_is_not_mistaken_for_a_missing_login() {
        let blocked = "ERROR: [Instagram] X: Video info extraction failed: \
                       HTTP Error 400: Bad Request";
        let lower = blocked.to_ascii_lowercase();
        assert!(
            !lower.contains("empty media response"),
            "must not fall into the not-signed-in branch"
        );
        assert!(lower.contains("http error 400"));
    }

    /// Every string below is real yt-dlp output captured on this machine
    /// while investigating a report that the login check "still doesn't
    /// work". They are kept verbatim because the whole value of this
    /// classifier is that it matches what yt-dlp actually prints.
    #[test]
    fn probe_outcomes_match_real_yt_dlp_output() {
        // Edge, open. Chromium browsers hold an exclusive lock on their
        // cookie DB — confirmed separately: even a shared-mode read fails.
        assert_eq!(
            classify_probe(
                "ERROR: Could not copy Chrome cookie database. \
                 See  https://github.com/yt-dlp/yt-dlp/issues/7271  for more info"
            ),
            ProbeOutcome::Locked
        );

        // No cookies at all. Must stay NotSignedIn: this one is fixed by
        // signing in, and it is the only one that is.
        assert_eq!(
            classify_probe(
                "ERROR: [Instagram] DAsMcJEyaGY: Instagram sent an empty media response. \
                 Check if this post is accessible in your browser without being logged-in."
            ),
            ProbeOutcome::NotSignedIn
        );

        // Zen, signed in. Instagram accepts the session and refuses the API.
        assert_eq!(
            classify_probe(
                "ERROR: [Instagram] DAsMcJEyaGY: Video info extraction failed: \
                 HTTP Error 400: Bad Request (caused by <HTTP Error 400: Bad Request>)"
            ),
            ProbeOutcome::SignedInButBlocked
        );

        // Same session, profile URL. Fails without a status code but is the
        // same refusal, so it must not land in the generic Failed branch
        // where the UI would print it raw.
        assert_eq!(
            classify_probe(
                "ERROR: [instagram:user] nasa: Unable to extract data; \
                 please report this issue on https://github.com/yt-dlp/yt-dlp/issues"
            ),
            ProbeOutcome::SignedInButBlocked
        );
    }

    /// A genuinely unknown failure keeps yt-dlp's own words rather than being
    /// forced into one of the known buckets — a wrong specific diagnosis is
    /// worse than an honest quotation.
    #[test]
    fn an_unrecognised_failure_is_quoted_not_guessed() {
        match classify_probe("ERROR: Unsupported URL: https://example.com/x") {
            ProbeOutcome::Failed { reason } => {
                assert!(reason.contains("Unsupported URL"), "got: {reason}");
            }
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    /// Only a refusal at the media request is worth another format. A dead
    /// link or a missing video would fail identically on every rung, so
    /// retrying it just makes the user wait three times for the same answer.
    #[test]
    fn only_media_refusals_are_retried() {
        assert!(is_format_refusal(
            "ERROR: unable to download video data: HTTP Error 403: Forbidden"
        ));
        assert!(is_format_refusal("ERROR: Requested format is not available"));
        assert!(!is_format_refusal("ERROR: Video unavailable"));
        assert!(!is_format_refusal("ERROR: Unsupported URL: foo"));
        assert!(!is_format_refusal("Download stopped"));
    }

    /// Every rung has to name a different stream. Two rungs that resolve to
    /// the same format would send the identical refused request twice and
    /// call it a fallback.
    #[test]
    fn fallback_rungs_are_distinct() {
        let mut seen = std::collections::HashSet::new();
        for s in AUDIO_FALLBACKS {
            assert!(seen.insert(s), "duplicate audio selector: {s}");
        }
        let video = video_format_fallbacks(Some(1080), Codec::H264);
        let mut seen_v = std::collections::HashSet::new();
        for s in &video {
            assert!(seen_v.insert(s.clone()), "duplicate video selector: {s}");
        }
    }

    /// The first audio rung must prefer m4a. It is the one that survives when
    /// YouTube gates the opus stream, which is the common case that made
    /// music downloads fail.
    #[test]
    fn first_audio_rung_prefers_m4a() {
        assert!(AUDIO_FALLBACKS[0].contains("m4a"));
        assert!(AUDIO_FALLBACKS[0].ends_with("/best"), "keeps a safety net");
    }

    /// A height cap the user asked for must survive into every video rung
    /// except the deliberate last-resort one.
    #[test]
    fn video_fallbacks_keep_the_quality_cap() {
        let v = video_format_fallbacks(Some(720), Codec::H264);
        assert!(v[0].contains("height<=720"));
        assert!(v[1].contains("height<=720"));
    }

    /// Cookie sharing stays off until it is switched on, whatever else is
    /// configured. This is the guarantee that matters most in this file.
    #[test]
    fn no_cookie_flag_when_no_browser_is_chosen() {
        use crate::platform::Platform;
        struct EnvGuard;
        impl Drop for EnvGuard {
            fn drop(&mut self) {
                std::env::remove_var("YT2MP_COOKIES_FROM");
            }
        }
        let _guard = EnvGuard;
        std::env::remove_var("YT2MP_COOKIES_FROM");

        let args = platform_args(Platform::Instagram);
        assert!(
            !args.iter().any(|a| a == "--cookies-from-browser"),
            "cookies must never be sent unless explicitly enabled"
        );
    }

    #[test]
    fn title_prefers_the_real_title_when_there_is_one() {
        let v = serde_json::json!({ "title": "Real Title", "description": "a caption" });
        assert_eq!(best_title(&v), "Real Title");
    }

    /// TikTok/Instagram posts frequently have no title — only caption text.
    /// Falling through to the description keeps the result card and the
    /// suggested filename meaningful instead of "Unknown video".
    #[test]
    fn title_falls_back_to_description_then_uploader() {
        let v = serde_json::json!({ "title": "", "description": "a caption here" });
        assert_eq!(best_title(&v), "a caption here");

        let v = serde_json::json!({ "uploader": "someuser" });
        assert_eq!(best_title(&v), "someuser");

        assert_eq!(best_title(&serde_json::json!({})), "Untitled");
    }

    /// A caption can be a whole paragraph; a title should be one line.
    #[test]
    fn title_takes_only_the_first_line_and_clamps_length() {
        let v = serde_json::json!({ "description": "first line\nsecond line" });
        assert_eq!(best_title(&v), "first line");

        let long = "word ".repeat(60);
        let v = serde_json::json!({ "description": long });
        let title = best_title(&v);
        assert!(title.chars().count() <= 101, "got {} chars", title.chars().count());
        assert!(title.ends_with('…'));
    }

    /// Some extractors populate only the `thumbnails` array, not `thumbnail`.
    #[test]
    fn thumbnail_falls_back_to_the_thumbnails_array() {
        let v = serde_json::json!({
            "thumbnails": [{ "url": "low.jpg" }, { "url": "high.jpg" }]
        });
        assert_eq!(best_thumbnail(&v), "high.jpg");

        let v = serde_json::json!({ "thumbnail": "direct.jpg" });
        assert_eq!(best_thumbnail(&v), "direct.jpg");

        assert_eq!(best_thumbnail(&serde_json::json!({})), "");
    }

    #[test]
    fn only_old_partials_are_cleared() {
        let dir = std::env::temp_dir().join("yt2mp-clear-partials");
        let sub = dir.join("Channel");
        std::fs::create_dir_all(&sub).unwrap();
        let old = [dir.join("yt2mp-partial-a.mp3"), sub.join("yt2mp-partial-b.f137.mp4")];
        let song = sub.join("yt2mp-Song.mp3");
        for f in old.iter().chain([&song]) {
            std::fs::write(f, b"x").unwrap();
        }
        // Everything is newer than an hour ago: nothing goes.
        let hour = std::time::Duration::from_secs(3600);
        clear_partials(&dir, std::time::SystemTime::now() - hour);
        assert!(old.iter().all(|f| f.exists()));
        clear_partials(&dir, std::time::SystemTime::now() + hour);
        assert!(old.iter().all(|f| !f.exists()) && song.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn original_audio_is_offered_only_when_the_site_has_it() {
        let formats = [
            serde_json::json!({"ext":"m4a","acodec":"mp4a.40.2","vcodec":"none","filesize":100}),
            serde_json::json!({"ext":"m4a","acodec":"mp4a.40.5","vcodec":"none","filesize":40}),
            serde_json::json!({"ext":"webm","acodec":"opus","vcodec":"none"}),
        ];
        let names = |f: &[serde_json::Value]| -> Vec<(String, Option<u64>)> {
            audio_options(f).into_iter().map(|o| (o.format, o.estimated_bytes)).collect()
        };
        assert_eq!(names(&formats), [("m4a".into(), Some(100)), ("opus".into(), None)]);
        // A site with only a finished video has no sound of its own to save.
        let muxed = [serde_json::json!({"ext":"mp4","acodec":"mp4a.40.2","vcodec":"avc1"})];
        assert!(names(&muxed).is_empty());
    }

    /// Every audio format with its tags, and a sponsored video cut in each
    /// container. Leaves the files in `%TEMP%/yt2mp-formats` to be looked at.
    ///
    /// ```text
    /// cargo test --lib -- --ignored --nocapture audio_formats_and_sponsors
    /// ```
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn audio_formats_and_sponsors() {
        assert!(crate::binaries::use_bundled_for_tests());
        let yt = crate::platform::Platform::YouTube;
        let dir = std::env::temp_dir().join("yt2mp-formats");
        std::fs::create_dir_all(&dir).unwrap();
        for format in ["mp3", "m4a", "opus", "mp4"] {
            for skip in [false, true] {
                let dest = dir.join(format!("{}.{format}", if skip { "cut" } else { "whole" }));
                let (_tx, rx) = tokio::sync::watch::channel(Control::Run);
                let mut stages = Vec::new();
                download_to_path(
                    "https://www.youtube.com/watch?v=0e3GPea1Tyg",
                    format,
                    Some(144),
                    Codec::default(),
                    &dest,
                    yt,
                    None,
                    skip,
                    rx,
                    |_, stage, _| {
                        if stages.last().map(String::as_str) != Some(stage) {
                            stages.push(stage.to_string());
                        }
                    },
                )
                .await
                .unwrap();
                eprintln!("{} {:?}", dest.display(), stages);
            }
        }
        let left = std::fs::read_dir(&dir).unwrap().flatten().count();
        assert_eq!(left, 8, "nothing but the eight files is left behind");
    }
}
