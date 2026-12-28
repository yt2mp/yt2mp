/// A list of things to download: which are ticked, in what format, and the
/// downloads they became. Shared by every screen that shows a list.

import { useState } from "react";
import { mp3Bytes, type DownloadFormat, type Platform, type PlaylistEntry, type PlaylistInfo, type VideoInfo } from "@/lib/api";
import { wantOf } from "@/lib/choices";
import { useGrabs, type Want } from "@/lib/grabs";
import { usePrefs } from "@/lib/prefs";
import { isMatched, tabForUrl } from "@/lib/sources";

export interface Track extends PlaylistEntry {
  /** Set when the link was already looked up, so it isn't looked up twice. */
  known?: Omit<Want, "format">;
}

export const trackOf = (info: VideoInfo): Track => ({
  id: info.id,
  title: info.title,
  url: info.sourceUrl ?? info.webpageUrl,
  duration: info.duration,
  uploader: info.uploader,
  thumbnail: info.thumbnail,
  known: wantOf(info),
});

/// The folder "As a folder" makes. Pasted links have no name of their own, and
/// "5 links" would mix every such batch together, so they get their time.
export function folderName(list: Pick<PlaylistInfo, "id" | "title">): string {
  const at = Number(/^links-(\d+)$/.exec(list.id)?.[1]);
  if (!at) return list.title;
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `Links ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`;
}

export function trackWant(e: Track, format: DownloadFormat): Want {
  if (e.known) return { ...e.known, format: e.photo ? "photo" : format };
  const tab = tabForUrl(e.url);
  return {
    url: e.url,
    format: e.photo ? "photo" : format,
    title: isMatched(tab) && e.uploader ? `${e.uploader} - ${e.title}` : e.title,
    uploader: e.uploader,
    record: { videoId: e.id, url: e.url, thumbnail: e.thumbnail, platform: (tab ?? "other") as Platform },
  };
}

export function useList(tracks: Track[], list: Pick<PlaylistInfo, "id" | "title">, format: DownloadFormat) {
  // The unticked ones, so rows that arrive later start out ticked.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const { mp3Kbps, bulkAsFolder } = usePrefs();
  const grabs = useGrabs();

  const key = (e: Track) => `${e.id}/${e.photo ? "photo" : format}`;
  const get = (e: Track) => grabs.get(key(e));
  const picked = tracks.filter((e) => !off.has(e.id));
  const failed = tracks.filter((e) => get(e).at === "failed");
  const all = grabs.focus.length > 1;
  const live = grabs.now.phase === "down";

  function run(list_: Track[]) {
    const folder = bulkAsFolder && tracks.length > 1 ? folderName(list) : undefined;
    return grabs.startAll(list_.map((e) => [key(e), { ...trackWant(e, format), folder }]));
  }

  return {
    grabs,
    now: grabs.now,
    get,
    picked,
    failed,
    /** The whole list is running, not one row of it. */
    running: live && (all || tracks.length === 1),
    /** The one row that is running by itself. */
    one: live && !all ? tracks.find((e) => key(e) === grabs.focus[0]) : undefined,
    count: grabs.focus.length,
    isOn: (e: Track) => !off.has(e.id),
    toggle: (e: Track) =>
      setOff((s) => {
        const next = new Set(s);
        if (!next.delete(e.id)) next.add(e.id);
        return next;
      }),
    toggleAll: () => setOff(picked.length === tracks.length ? new Set(tracks.map((e) => e.id)) : new Set()),
    start: (e: Track) => grabs.start(key(e), trackWant(e, format)),
    stop: (e: Track) => grabs.stop(key(e)),
    startPicked: () => run(picked),
    retry: () => run(failed),
    stopAll: () => grabs.stop(...grabs.focus),
    /** Roughly how much some of them take, or null when nobody can say. */
    bytes: (some: Track[]) => (format === "mp3" ? some.reduce((n, e) => n + (mp3Bytes(e.duration, mp3Kbps) ?? 0), 0) || null : null),
  };
}

export type List = ReturnType<typeof useList>;
