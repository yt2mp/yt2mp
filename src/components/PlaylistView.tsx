import { useState } from "react";
import {
  fetchInfo,
  formatDuration,
  mp3Bytes,
  downloadFolder,
  startDownload,
  stopDownload,
  type DownloadFormat,
  type Platform,
  type PlaylistEntry,
  type PlaylistInfo,
  type VideoInfo,
} from "@/lib/api";
import { savePrefs, usePrefs } from "@/lib/prefs";
import { BOT_CHECK, useJobs, WAITING, type Job } from "@/lib/queue";
import { isMatched, tabForUrl } from "@/lib/sources";
import Mp3Quality from "@/components/Mp3Quality";
import Thumb from "@/components/Thumb";
import DownloadRow, { type RowState } from "@/components/DownloadRow";

/** A "download these" run: every track of it is already in the line. */
interface BulkState {
  format: DownloadFormat;
  entries: PlaylistEntry[];
}

interface TrackDownload {
  id: string;
  format: DownloadFormat;
  bytes?: number;
  done: boolean;
  error: string | null;
  /** Where it was saved, once it was. */
  filePath: string | null;
}

interface TrackState {
  loading?: boolean;
  error?: string | null;
  info?: VideoInfo | null;
  download?: TrackDownload | null;
}

/// The folder "As a folder" makes. Pasted links have no name of their own, and
/// "5 links" would mix every such batch together, so they get their time.
function folderName(playlist: PlaylistInfo): string {
  const at = Number(/^links-(\d+)$/.exec(playlist.id)?.[1]);
  if (!at) return playlist.title;
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `Links ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`;
}

const isLive = (d?: TrackDownload | null) => !!d && !d.done && !d.error;
const isStopped = (d?: TrackDownload | null) =>
  d?.error === "Download stopped" || d?.error === "Save cancelled";
const isFailed = (d?: TrackDownload | null) => !!d?.error && !isStopped(d);
const matched = (e: PlaylistEntry) => isMatched(tabForUrl(e.url));

// Each track only fetches its own real info (formats, sizes) the moment the
// user expands it — the playlist itself loads instantly via --flat-playlist,
// so opening a 200-track playlist doesn't mean waiting on 200 yt-dlp calls.
export default function PlaylistView({ playlist }: { playlist: PlaylistInfo }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Record<string, TrackState>>({});
  const [bulk, setBulk] = useState<BulkState | null>(null);
  // The unticked ones, so rows that arrive later start out ticked.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const jobs = useJobs();
  const { bulkAsFolder, mp3Kbps } = usePrefs();
  // A Spotify or Deezer album or playlist downloads from YouTube Music, where a song's
  // "video" is its cover on a loop. Only audio is offered.
  const formats = playlist.entries.some(matched)
    ? (["mp3"] as const)
    : (["mp3", "mp4"] as const);

  function patch(id: string, next: TrackState) {
    setTracks((t) => ({ ...t, [id]: { ...t[id], ...next } }));
  }

  /// Puts one track in the line and follows it to its end. The line runs one
  /// at a time and outlives this screen; the title bar's list shows it too.
  async function grab(entry: PlaylistEntry, format: DownloadFormat, dir?: string, folder?: string) {
    const id = crypto.randomUUID();
    const settle = (d: Partial<TrackDownload>) =>
      setTracks((t) =>
        t[entry.id]?.download?.id === id
          ? { ...t, [entry.id]: { ...t[entry.id], download: { ...t[entry.id].download!, ...d } } }
          : t
      );
    patch(entry.id, { download: { id, format, done: false, error: null, filePath: null } });

    try {
      const info = tracks[entry.id]?.info;
      const title = matched(entry) && entry.uploader ? `${entry.uploader} - ${entry.title}` : entry.title;
      const filePath = await startDownload({
        id,
        url: info?.webpageUrl || entry.url,
        format,
        title: info?.title ?? title,
        intoDir: dir,
        folder,
        uploader: info?.uploader || entry.uploader,
        record: {
          videoId: info?.id ?? entry.id,
          url: entry.url,
          thumbnail: info?.thumbnail || entry.thumbnail,
          platform: (tabForUrl(entry.url) ?? "other") as Platform,
        },
      });
      settle({ done: true, filePath });
    } catch (err) {
      const error = typeof err === "string" ? err : "Download failed.";
      settle({ error });
    }
  }

  async function downloadAll(entries: PlaylistEntry[], format: DownloadFormat) {
    // The download folder, asked for only if nothing has been downloaded yet.
    // Closing that dialog means "no", so nothing starts.
    const dir = await downloadFolder().catch(() => null);
    if (!dir) return;
    setBulk({ format, entries });
    const folder = bulkAsFolder ? folderName(playlist) : undefined;
    for (const e of entries) void grab(e, format, dir, folder);
  }

  function stopAll() {
    const ids = new Set(bulk?.entries.map((e) => tracks[e.id]?.download?.id));
    const mine = jobs.filter((j) => ids.has(j.id));
    // The waiting ones first, or stopping the running one starts the next.
    for (const j of mine) if (j.state === "waiting") void stopDownload(j.id);
    for (const j of mine) if (j.state === "running") void stopDownload(j.id);
  }

  async function expand(entry: PlaylistEntry) {
    if (expanded === entry.id) {
      setExpanded(null);
      return;
    }
    setExpanded(entry.id);
    if (tracks[entry.id]?.info || tracks[entry.id]?.loading) return;

    patch(entry.id, { loading: true, error: null });
    try {
      const data = await fetchInfo(entry.url, "link");
      if (data.kind !== "video") throw "Could not load this track.";
      patch(entry.id, { loading: false, info: data.video });
    } catch (err) {
      patch(entry.id, {
        loading: false,
        error: typeof err === "string" ? err : "Could not load this track.",
      });
    }
  }

  const jobOf = (d?: TrackDownload | null): Job | undefined =>
    d ? jobs.find((j) => j.id === d.id) : undefined;

  /// A track's row for one format. Only the format that was last started
  /// carries a state; the other stays a plain option.
  function rowState(dl: TrackDownload | null | undefined, format: DownloadFormat): RowState {
    if (!dl || dl.format !== format) return { at: "idle" };
    if (dl.error === "Download stopped") return { at: "cancelled" };
    if (dl.error === "Save cancelled") return { at: "idle" };
    if (dl.error) return { at: "failed", error: dl.error };
    const job = jobOf(dl);
    if (dl.done)
      return { at: "done", filePath: dl.filePath, bytes: job?.progress.transfer?.downloaded };
    return { at: "running", progress: job?.progress ?? { percent: 0, stage: WAITING } };
  }

  /// The same in a word, for the closed row.
  function status(dl?: TrackDownload | null): string {
    if (!dl) return "";
    if (dl.done) return "Saved";
    if (isStopped(dl)) return "";
    if (dl.error) return "Failed";
    const job = jobOf(dl);
    return job?.state === "running" ? `${Math.round(job.progress.percent)}%` : "Waiting";
  }

  const picked = playlist.entries.filter((e) => !skipped.has(e.id));
  const all = picked.length === playlist.entries.length;
  const what = all ? "All" : `${picked.length} selected`;

  const run = bulk?.entries.map((e) => ({ entry: e, dl: tracks[e.id]?.download })) ?? [];
  const running = run.some((r) => isLive(r.dl));
  const saved = run.filter((r) => r.dl?.done).length;
  const failed = run.filter((r) => isFailed(r.dl));
  const stopped = run.some((r) => isStopped(r.dl));
  const now =
    run.find((r) => jobOf(r.dl)?.state === "running") ?? run.find((r) => isLive(r.dl));
  const settled = run.filter((r) => !isLive(r.dl)).length;

  return (
    <div className="playlist-view">
      <div className="playlist-head">
        <h2 className="playlist-title">{playlist.title}</h2>
        <span className="playlist-count">
          {all ? "" : `${picked.length} of `}
          {playlist.entries.length} tracks
        </span>
      </div>

      {running ? (
        <div className="bulk-bar">
          <div className="bulk-line">
            <span className="bulk-text">
              Downloading {Math.min(settled + 1, run.length)} of {run.length} as{" "}
              {bulk!.format.toUpperCase()}
            </span>
            <button type="button" className="dl-ctrl-btn dl-ctrl-btn-stop" onClick={stopAll}>
              Stop
            </button>
          </div>
          <div className="bulk-track">{jobOf(now?.dl)?.title ?? now?.entry.title}</div>
          <div className="bulk-meter">
            <div className="bulk-meter-fill" style={{ width: `${(settled / run.length) * 100}%` }} />
          </div>
        </div>
      ) : bulk ? (
        <div className="bulk-bar">
          <div className="bulk-line">
            <span className="bulk-text">
              {stopped ? "Stopped" : "Finished"} · {saved} of {run.length} saved
              {failed.length > 0 ? `, ${failed.length} failed` : ""}
            </span>
            <span className="bulk-line-actions">
              {failed.length > 0 ? (
                <button
                  type="button"
                  className="dl-ctrl-btn"
                  onClick={() => downloadAll(failed.map((f) => f.entry), bulk.format)}
                >
                  Try the failed {failed.length === 1 ? "one" : failed.length} again
                </button>
              ) : null}
              <button type="button" className="dl-ctrl-btn" onClick={() => setBulk(null)}>
                Dismiss
              </button>
            </span>
          </div>
          {failed.length > 0 ? (
            <ul className="bulk-failed">
              {/* One reason for all of them, said once. */}
              {failed.some((f) => f.dl!.error === BOT_CHECK) ? <li>{BOT_CHECK}</li> : null}
              {failed.filter((f) => f.dl!.error !== BOT_CHECK).map((f) => (
                <li key={f.entry.id}>
                  <span className="bulk-failed-title">{f.entry.title}</span>: {f.dl!.error}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <div className="bulk-actions">
          <label className="pick-all">
            <input
              type="checkbox"
              checked={all}
              ref={(el) => {
                if (el) el.indeterminate = !all && picked.length > 0;
              }}
              onChange={() =>
                setSkipped(new Set(all ? playlist.entries.map((e) => e.id) : []))
              }
            />
            Select all
          </label>
          {formats.map((f) => (
            <button
              key={f}
              type="button"
              className={`format-btn${f === "mp3" ? " format-btn-audio" : ""}`}
              disabled={picked.length === 0}
              onClick={() => downloadAll(picked, f)}
            >
              <span className="format-label">
                {what} as {f.toUpperCase()}
              </span>
            </button>
          ))}
          <Mp3Quality />
          <label className="pick-all">
            <input
              type="checkbox"
              checked={bulkAsFolder}
              onChange={() => savePrefs({ bulkAsFolder: !bulkAsFolder })}
            />
            As a folder
          </label>
          <span className="bulk-actions-note">
            {bulkAsFolder
              ? `Saves into "${folderName(playlist)}" in your download folder.`
              : "Saves to your download folder."}
          </span>
        </div>
      )}
      <ul className="playlist-list">
        {playlist.entries.map((entry, i) => {
          const track = tracks[entry.id];
          const isOpen = expanded === entry.id;
          const busy = isLive(track?.download);
          const word = status(track?.download);
          return (
            <li className="playlist-item" key={entry.id || i}>
              <input
                type="checkbox"
                className="playlist-pick"
                aria-label={`Select ${entry.title}`}
                checked={!skipped.has(entry.id)}
                disabled={running}
                onChange={() =>
                  setSkipped((old) => {
                    const next = new Set(old);
                    if (!next.delete(entry.id)) next.add(entry.id);
                    return next;
                  })
                }
              />
              <button type="button" className="playlist-row" onClick={() => expand(entry)}>
                <span className="playlist-index">{i + 1}</span>
                <Thumb src={entry.thumbnail} />
                <span className="playlist-text">
                  <span className="playlist-track-title">{entry.title}</span>
                  <span className="playlist-track-sub">
                    {[entry.uploader, entry.duration ? formatDuration(entry.duration) : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {word ? (
                  <span className={`playlist-state${word === "Failed" ? " is-failed" : ""}`}>
                    {word}
                  </span>
                ) : null}
                <span className="playlist-chevron">{isOpen ? "−" : "+"}</span>
              </button>

              {isOpen ? (
                <div className="playlist-expand">
                  {track?.loading ? (
                    <p className="playlist-status">Loading…</p>
                  ) : track?.error ? (
                    <p className="playlist-status playlist-status-error">
                      {track.error}
                    </p>
                  ) : track?.info ? (
                    <div className="dllist playlist-formats">
                      {formats.map((f) => (
                        <DownloadRow
                          key={f}
                          label={f === "mp3" ? "MP3" : "MP4"}
                          tags={f === "mp3" ? [`${mp3Kbps} kbps`] : ["Best"]}
                          size={
                            f === "mp3"
                              ? (rowState(track.download, f).at !== "running" &&
                                  mp3Bytes(track.info!.duration, mp3Kbps)) ||
                                (track.info?.audioEstimatedBytes ?? null)
                              : (track.info?.qualities[0]?.estimatedBytes ?? null)
                          }
                          state={rowState(track.download, f)}
                          onStart={() => grab(entry, f)}
                          onCancel={() => track.download && stopDownload(track.download.id)}
                          locked={busy}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
