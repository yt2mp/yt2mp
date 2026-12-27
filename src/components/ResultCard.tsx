import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  formatDuration,
  mp3Bytes,
  PLATFORM_LABELS,
  type DownloadCodec,
  type DownloadFormat,
  type VideoInfo,
} from "@/lib/api";
import { loadPrefs, savePrefs, usePrefs } from "@/lib/prefs";
import type { ActiveDownload } from "@/App";
import DownloadRow, { type RowState } from "@/components/DownloadRow";
import Mp3Quality from "@/components/Mp3Quality";
import { isMatched } from "@/lib/sources";
import AdvancedPanel from "@/components/AdvancedPanel";

interface ResultCardProps {
  info: VideoInfo;
  downloads: Record<string, ActiveDownload>;
  onDownload: (format: DownloadFormat, quality?: number, codec?: DownloadCodec) => void;
  onStop: (key: string) => void;
}

/// What a row shows for the download under its key, if any.
function rowStateOf(dl: ActiveDownload | undefined): RowState {
  if (!dl) return { at: "idle" };
  if (dl.stopped) return { at: "cancelled" };
  // Closing the folder dialog on a first download is a decision, not a
  // failure: the row simply goes back to how it was.
  if (dl.error === "Save cancelled") return { at: "idle" };
  if (dl.error) return { at: "failed", error: dl.error };
  if (dl.done)
    return { at: "done", filePath: dl.filePath, bytes: dl.progress.transfer?.downloaded };
  return { at: "running", progress: dl.progress };
}

/// The badge YouTube's own quality menu puts beside a resolution, so the
/// list reads the way the site's player does.
function resolutionTag(height: number): string | null {
  if (height >= 4320) return "8K";
  if (height >= 2160) return "4K";
  if (height >= 720) return "HD";
  return null;
}

export default function ResultCard({ info, downloads, onDownload, onStop }: ResultCardProps) {
  const [playing, setPlaying] = useState(false);
  const [codec, setCodec] = useState<DownloadCodec>(() => loadPrefs().videoCodec);
  const topQualities = info.qualities.slice(0, 4);
  // Only worth asking when some row really differs between the two.
  const hasCodecChoice = topQualities.some((q) => q.h264Bytes != null && q.av1Bytes != null);
  // Heights YouTube serves only as AV1 (1440p and up for H.264) download as
  // AV1 whatever is picked, so they say so.
  const noH264 = topQualities.some((q) => q.h264Bytes == null && q.av1Bytes != null);
  const isAv1 = (q: (typeof topQualities)[number]) =>
    hasCodecChoice && q.av1Bytes != null && (codec === "av1" || q.h264Bytes == null);
  const pickCodec = (next: DownloadCodec) => {
    setCodec(next);
    savePrefs({ videoCodec: next });
  };
  const canEmbed = info.canEmbed;
  const platformLabel = PLATFORM_LABELS[info.platform];

  // Keyed by quality, so one saved at 192 can still be taken at 320.
  const { mp3Kbps } = usePrefs();
  const mp3Key = `mp3-${mp3Kbps}`;
  const mp3State = rowStateOf(downloads[mp3Key]);
  const videoRows =
    topQualities.length > 0
      ? topQualities
      : [{ height: 0, estimatedBytes: null, h264Bytes: null, av1Bytes: null }];
  // A YouTube Music song has no video worth saving: its picture is the cover
  // on a loop. Spotify and Deezer results are audio only.
  const audioOnly = isMatched(info.platform);
  // Opening the post goes to where the user found it, not to the YouTube
  // copy it downloads from.
  const pageUrl = info.sourceUrl ?? info.webpageUrl;

  return (
    <div className="result-card">
      <div className="result-preview">
        {canEmbed && playing && info.id ? (
          <iframe
            className="result-embed"
            src={`https://www.youtube.com/embed/${info.id}?autoplay=1&rel=0`}
            title={info.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          // Only YouTube can be played inline. For every other site the
          // thumbnail opens the original post in the user's real browser,
          // where they're already logged in if the site needs it.
          <button
            type="button"
            className={`result-thumb${audioOnly ? " result-thumb-cover" : ""}`}
            onClick={() =>
              canEmbed ? setPlaying(true) : pageUrl && openUrl(pageUrl)
            }
            disabled={!canEmbed && !pageUrl}
            aria-label={canEmbed ? "Play preview" : `Open on ${platformLabel}`}
            title={canEmbed ? undefined : `Open on ${platformLabel}`}
          >
            {info.thumbnail ? <img src={info.thumbnail} alt="" /> : null}
            <span className="play-overlay" aria-hidden="true">
              {canEmbed ? (
                <span className="play-triangle" />
              ) : (
                <span className="open-glyph">↗</span>
              )}
            </span>
          </button>
        )}
        <span className={`platform-badge platform-${info.platform}`}>{platformLabel}</span>
      </div>

      <div className="result-meta">
        <h2 className="result-title">{info.title}</h2>
        <p className="result-sub">
          {info.uploader ? `${info.uploader} · ` : ""}
          {info.duration > 0 ? formatDuration(info.duration) : "—"}
        </p>

        <div className="format-section">
          <div className="format-group-label format-group-split">
            <span>Audio</span>
            <Mp3Quality disabled={mp3State.at === "running"} />
          </div>
          <div className="dllist">
            <DownloadRow
              label="MP3"
              tags={[`${mp3Kbps} kbps`]}
              // While it runs the bar counts what is fetched, not the MP3.
              size={
                mp3State.at === "running"
                  ? info.audioEstimatedBytes
                  : (mp3Bytes(info.duration, mp3Kbps) ?? info.audioEstimatedBytes)
              }
              state={mp3State}
              onStart={() => onDownload("mp3", mp3Kbps)}
              onCancel={() => onStop(mp3Key)}
            />
          </div>

          {audioOnly ? null : (
            <div className="format-group-label format-group-split">
              <span>Video</span>
              {hasCodecChoice ? (
                <div className="seg seg-small" role="radiogroup" aria-label="Video format">
                  {(
                    [
                      ["h264", "H.264", "Plays on every device"],
                      ["av1", "AV1", "Smaller file; older PCs may stutter or need an add-on"],
                    ] as const
                  ).map(([id, label, hint]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={codec === id}
                      className={`seg-btn${codec === id ? " is-on" : ""}`}
                      title={hint}
                      onClick={() => pickCodec(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          {hasCodecChoice && !audioOnly ? (
            <p className="codec-hint">
              {codec === "h264"
                ? `H.264 plays on every device.${noH264 ? " Higher resolutions only come as AV1." : ""}`
                : "AV1 is smaller, but older PCs may stutter and Windows may need an add-on to open it."}
            </p>
          ) : null}
          <div className="dllist">
            {(audioOnly ? [] : videoRows).map((q) => {
              const h = q.height || undefined;
              const key = `mp4-${h ?? "auto"}`;
              const res = h ? resolutionTag(h) : null;
              return (
                <DownloadRow
                  key={key}
                  label={h ? `${h}p` : "Best"}
                  tags={["MP4", ...(res ? [res] : []), ...(isAv1(q) ? ["AV1"] : [])]}
                  size={codec === "av1" ? (q.av1Bytes ?? q.estimatedBytes) : q.estimatedBytes}
                  state={rowStateOf(downloads[key])}
                  onStart={() => onDownload("mp4", h, codec)}
                  onCancel={() => onStop(key)}
                />
              );
            })}
          </div>
        </div>

        <AdvancedPanel info={info}>
          {info.audioFormats.length > 0 ? (
            <div>
              <div className="format-group-label">Advanced choices</div>
              <p className="codec-hint">
                The original sound, saved as it is with nothing re-encoded. Best quality, but
                MP3 plays in more places.
              </p>
              <div className="dllist">
                {info.audioFormats.map((a) => (
                  <DownloadRow
                    key={a.format}
                    label={a.format === "m4a" ? "M4A" : "Opus"}
                    tags={["Original"]}
                    size={a.estimatedBytes}
                    state={rowStateOf(downloads[`${a.format}-auto`])}
                    onStart={() => onDownload(a.format)}
                    onCancel={() => onStop(`${a.format}-auto`)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </AdvancedPanel>
      </div>
    </div>
  );
}
