/// What a single video can be saved as, in words, shared by the screens.

import { mp3Bytes, PLATFORM_LABELS, type DownloadCodec, type VideoInfo } from "@/lib/api";
import type { Want } from "@/lib/grabs";
import { t } from "@/lib/i18n";

export interface Choice {
  key: string;
  /** "1080p", for the line under the big number: "MP4 1080p". */
  name: string;
  height: number;
  word: string;
  hint: string;
  bytes: number | null;
  tag: "" | "H.264" | "AV1";
  want: Want;
}

/// Download from the resolved page, not from what was typed: that can be a
/// search phrase or a short link.
export function wantOf(info: VideoInfo): Omit<Want, "format"> {
  const url = info.webpageUrl || (info.platform === "youtube" ? `https://www.youtube.com/watch?v=${info.id}` : (info.sourceUrl ?? ""));
  return {
    url,
    title: info.title,
    uploader: info.uploader,
    // A Spotify or Deezer song is fetched again from its own link.
    record: { videoId: info.id, url: info.sourceUrl ?? url, thumbnail: info.thumbnail, platform: info.platform },
  };
}

function words(h: number): [string, string] {
  if (h >= 4320) return ["8K", t("The biggest there is")];
  if (h >= 2160) return ["4K", t("4K TVs and big monitors")];
  if (h >= 1440) return [t("Extra sharp"), t("Big monitors")];
  if (h >= 1080) return ["Full HD", t("Right for almost every screen")];
  if (h >= 720) return ["HD", t("Phones and laptops")];
  return [t("Small"), t("When space is tight")];
}

/// Whether H.264 or AV1 is a real question for this video.
export const hasCodecs = (info: VideoInfo) => info.qualities.some((q) => q.h264Bytes != null && q.av1Bytes != null);

export function videos(info: VideoInfo, codec: DownloadCodec): Choice[] {
  const asks = hasCodecs(info);
  const base = wantOf(info);
  if (info.qualities.length === 0)
    return [{ key: "mp4", name: "MP4", height: 0, word: t("Best"), hint: PLATFORM_LABELS[info.platform], bytes: null, tag: "", want: { ...base, format: "mp4" } }];
  return info.qualities.map((q) => {
    const only = asks && codec === "h264" && q.h264Bytes == null && q.av1Bytes != null;
    const av1 = asks && q.av1Bytes != null && (codec === "av1" || only);
    const [word, hint] = words(q.lines);
    return {
      key: `mp4-${q.height}${av1 ? "-av1" : ""}`,
      name: `${q.lines}p`,
      height: q.lines,
      word,
      hint: only ? `${hint}. ${t("Comes only as AV1")}` : hint,
      bytes: av1 ? q.av1Bytes : asks ? q.h264Bytes ?? q.estimatedBytes : q.estimatedBytes,
      tag: av1 ? "AV1" : asks ? "H.264" : "",
      want: { ...base, format: "mp4", quality: q.height, lines: q.lines, codec },
    };
  });
}

export function mp3(info: VideoInfo, kbps: number): { key: string; bytes: number | null; want: Want } {
  return { key: `mp3-${kbps}`, bytes: mp3Bytes(info.duration, kbps) ?? info.audioEstimatedBytes, want: { ...wantOf(info), format: "mp3", quality: kbps } };
}

export const originals = (info: VideoInfo) =>
  info.audioFormats.map((a) => ({ key: a.format, name: a.format === "m4a" ? "M4A" : "Opus", bytes: a.estimatedBytes, want: { ...wantOf(info), format: a.format } as Want }));
