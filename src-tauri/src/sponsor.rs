//! Cutting sponsor segments out of a finished download.
//!
//! yt-dlp asks SponsorBlock which parts of a YouTube video are sponsor talk
//! (it sends the first four characters of the video id's hash, never the id),
//! but its own cutter needs ffprobe, which this app does not ship: another
//! 80 MB for one duration. ffmpeg alone can do the cut, so it is done here.
//!
//! Streams are copied, not re-encoded, so a cut in a video lands on the
//! nearest keyframe and can be a second or two off.

use std::path::Path;

use crate::binaries::ffmpeg_path;
use crate::ytdlp::base_command;

/// What yt-dlp writes for [`keep`] to read: the length and the segments.
pub const TEMPLATE: &str = "before_dl:%(duration)s|%(sponsorblock_chapters)j";

/// Outros stay: they are often the last seconds of the song or the story.
const CATEGORIES: [&str; 4] = ["sponsor", "selfpromo", "interaction", "intro"];

type Range = (f64, Option<f64>);

/// The parts of the file to keep, or `None` when there is nothing to cut.
/// An open end means "to the end of the file".
fn keep(raw: &str) -> Option<Vec<Range>> {
    let (duration, segments) = raw.lines().next()?.split_once('|')?;
    let duration = duration.trim().parse::<f64>().unwrap_or(f64::INFINITY);
    let segments: Vec<serde_json::Value> = serde_json::from_str(segments).ok()?;
    let mut cuts: Vec<(f64, f64)> = segments
        .iter()
        .filter(|s| s["type"] == "skip")
        .filter(|s| s["category"].as_str().is_some_and(|c| CATEGORIES.contains(&c)))
        .filter_map(|s| Some((s["start_time"].as_f64()?, s["end_time"].as_f64()?)))
        .filter(|(start, end)| end > start)
        .collect();
    if cuts.is_empty() {
        return None;
    }
    cuts.sort_by(|a, b| a.0.total_cmp(&b.0));

    let mut out: Vec<Range> = Vec::new();
    let mut at = 0.0f64;
    for (start, end) in cuts {
        // Slivers under a second between two cuts are noise, not content.
        if start - at >= 1.0 {
            out.push((at, Some(start)));
        }
        at = at.max(end);
    }
    if duration - at >= 1.0 {
        out.push((at, None));
    }
    // Marked from end to end: someone's joke, or a whole video of ads the
    // user asked for by name. Either way the file they asked for wins.
    (!out.is_empty()).then_some(out)
}

/// ffmpeg's concat list playing `file` from each kept range in turn.
fn list(file: &str, keep: &[Range]) -> String {
    let mut out = String::from("ffconcat version 1.0\n");
    for (start, end) in keep {
        out.push_str(&format!("file '{file}'\ninpoint {start:.3}\n"));
        if let Some(end) = end {
            out.push_str(&format!("outpoint {end:.3}\n"));
        }
    }
    out
}

/// Cuts `work` in place. `segments` is the file yt-dlp wrote with
/// [`TEMPLATE`]. Any failure leaves `work` whole: a song with its sponsor in
/// it beats no song.
pub async fn cut(work: &Path, segments: &Path) {
    let Some(ranges) = std::fs::read_to_string(segments).ok().as_deref().and_then(keep) else {
        return;
    };
    let (Some(name), Some(stem), Some(ext)) = (
        work.file_name().map(|n| n.to_string_lossy()),
        work.file_stem().map(|n| n.to_string_lossy()),
        work.extension().map(|e| e.to_string_lossy()),
    ) else {
        return;
    };
    // Both under the download's private name, so its clean-up takes them too.
    // The list names the file relative to itself; a private name has nothing
    // in it that needs quoting, which the folder's path might.
    let list_path = work.with_file_name(format!("{stem}.cut.txt"));
    let out = work.with_file_name(format!("{stem}.cut.{ext}"));
    if std::fs::write(&list_path, list(&name, &ranges)).is_err() {
        return;
    }

    let mut cmd = base_command(ffmpeg_path());
    cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-i"]);
    cmd.arg(&list_path).arg("-i").arg(work);
    // Tags and the cover come from the uncut file: concat carries neither.
    cmd.args(match &*ext {
        "mp4" => &["-map", "0:v:0", "-map", "0:a:0?"][..],
        // ffmpeg cannot write a cover into Opus, so a cut Opus file has none.
        "opus" => &["-map", "0:a:0", "-map_metadata:s:a:0", "1:s:a:0"],
        _ => &["-map", "0:a:0", "-map", "1:v?", "-disposition:v", "attached_pic"],
    });
    cmd.args(["-c", "copy", "-map_metadata", "1", "-map_chapters", "-1"]);
    if ext == "mp3" {
        cmd.args(["-id3v2_version", "3"]);
    }
    cmd.arg(&out);

    let Ok(child) = cmd.spawn() else { return };
    let done = child.wait_with_output().await;
    if done.is_ok_and(|d| d.status.success()) {
        let _ = std::fs::rename(&out, work);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(category: &str, kind: &str, start: f64, end: f64) -> String {
        format!(r#"{{"category":"{category}","type":"{kind}","start_time":{start},"end_time":{end}}}"#)
    }

    #[test]
    fn keeps_everything_but_the_sponsors() {
        let raw = format!(
            "100|[{},{},{},{}]",
            seg("sponsor", "skip", 40.0, 50.0),
            seg("intro", "skip", 0.0, 5.0),
            seg("outro", "skip", 90.0, 100.0),
            seg("sponsor", "poi", 60.0, 61.0),
        );
        assert_eq!(keep(&raw), Some(vec![(5.0, Some(40.0)), (50.0, None)]));
    }

    #[test]
    fn overlapping_and_trailing_cuts() {
        let raw = format!(
            "100|[{},{},{}]",
            seg("sponsor", "skip", 10.0, 30.0),
            seg("selfpromo", "skip", 20.0, 25.0),
            seg("sponsor", "skip", 80.0, 99.8),
        );
        assert_eq!(keep(&raw), Some(vec![(0.0, Some(10.0)), (30.0, Some(80.0))]));
    }

    #[test]
    fn nothing_to_cut_leaves_the_file_alone() {
        assert_eq!(keep("100|[]"), None);
        assert_eq!(keep("100|NA"), None);
        assert_eq!(keep(""), None);
        assert_eq!(keep(&format!("100|[{}]", seg("sponsor", "skip", 0.0, 100.0))), None);
    }

    #[test]
    fn the_list_has_no_outpoint_on_an_open_end() {
        assert_eq!(
            list("a.mp3", &[(5.0, Some(40.0)), (50.0, None)]),
            "ffconcat version 1.0\nfile 'a.mp3'\ninpoint 5.000\noutpoint 40.000\nfile 'a.mp3'\ninpoint 50.000\n"
        );
    }
}
