/// Finding videos on a page that is not itself a video page.
///
/// One search runs every technique at once, and rows appear as each answers:
///
///   player  — hands the page to the extractor as-is. Seconds.
///   links   — fetches the page, takes every link, declared embed and media
///             address in it, and asks the extractor which links it knows.
///   browser — opens the page out of sight, lets its scripts run and presses
///             play, then reads its traffic, the rendered page and its frames.
///   tab     — from the browser's Download button: the open tab as the user
///             sees it, sign-in included.

import { useEffect, useRef, useState } from "react";
import { ROBOT_CHECK, scanPageDeep, scanPageQuick, scanRendered, scanTab, type Found } from "@/lib/api";
import { getBrowser } from "@/lib/browser";
import type { Track } from "@/lib/list";
import { sameVideo } from "@/lib/links";
import { tabForUrl } from "@/lib/sources";
import type { Platform } from "@/lib/api";

export type Pass = "player" | "links" | "browser" | "tab";
export interface Hit extends Track {
  found: Found;
}
export type Phase = "idle" | "searching" | "done" | "locked" | "robot" | "error";

const DIRECT = /\.(m3u8|mpd|mp4|m4v|webm|mov|mp3|m4a|ts)(\?|#|$)/i;

function hitOf(f: Found, page: string): Hit {
  const at = tabForUrl(f.url);
  return {
    found: f,
    id: sameVideo(f.url),
    url: f.url,
    title: f.title || f.url,
    uploader: f.uploader,
    duration: f.duration,
    thumbnail: f.thumbnail,
    known: {
      url: f.url,
      title: f.title,
      uploader: f.uploader || undefined,
      page: page || undefined,
      // A bare media address stops working after a while, so it is no use in
      // the history.
      record: DIRECT.test(f.url) ? undefined : { videoId: f.url, url: f.url, thumbnail: f.thumbnail, platform: (at ?? "other") as Platform },
    },
  } as Hit;
}

/// The same video found twice: by its address, or by a title and a length
/// that both match on the same site. The page's own player wins.
export function addHits(list: Hit[], fresh: Hit[]): Hit[] {
  const out = [...list];
  for (const h of fresh) {
    const i = out.findIndex(
      (o) => o.id === h.id || (o.found.site === h.found.site && o.duration > 0 && Math.round(o.duration) === Math.round(h.duration) && o.title === h.title)
    );
    if (i < 0) out.push(h);
    else if (h.found.how === "embedded" && out[i].found.how !== "embedded") out[i] = { ...out[i], found: { ...out[i].found, how: "embedded" } };
  }
  return out.sort((a, b) => Number(a.found.how !== "embedded") - Number(b.found.how !== "embedded"));
}

export function useFind(live: { id: string; n: number } | null) {
  const [url, setUrl] = useState("");
  const [page, setPage] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [passes, setPasses] = useState<{ id: Pass; done: boolean }[]>([]);
  // A newer search makes an older one's late answers moot.
  const run = useRef(0);

  async function search(from: string, tabId?: string) {
    const me = ++run.current;
    const show = (found: Found[]) => {
      if (me === run.current) setHits((list) => addHits(list, found.map((f) => hitOf(f, from))));
    };
    const work: [Pass, () => Promise<Found[]>][] = [];
    if (tabId) work.push(["tab", () => scanTab(tabId)]);
    if (from) {
      work.push(["player", () => scanPageQuick(from)], ["links", () => scanPageDeep(from, (f) => show([f]))]);
      if (!tabId) work.push(["browser", () => scanRendered(from, () => me !== run.current)]);
    }
    let any = false;
    const errors: string[] = [];
    setPage(from);
    setHits([]);
    setPhase("searching");
    setPasses(work.map(([id]) => ({ id, done: false })));

    await Promise.all(
      work.map(async ([id, pass]) => {
        try {
          const found = await pass();
          if (me !== run.current) return;
          any ||= found.length > 0;
          show(found);
        } catch (err) {
          errors.push(typeof err === "string" ? err : "That page couldn't be searched.");
        } finally {
          if (me === run.current) setPasses((l) => l.map((p) => (p.id === id ? { id, done: true } : p)));
        }
      })
    );
    if (me !== run.current) return;
    // "(DRM)" is how Rust words it (platform.rs), whichever pass hit it. Only
    // when every pass failed is it an error: one empty answer among several
    // is just that technique finding nothing.
    if (any) return setPhase("done");
    if (errors.some((e) => e.includes("(DRM)"))) return setPhase("locked");
    if (errors.includes(ROBOT_CHECK)) return setPhase("robot");
    if (errors.length < work.length) return setPhase("done");
    setError(errors[0]);
    setPhase("error");
  }

  /// Keeps what was found so far; answers still on their way are dropped.
  function stop() {
    run.current++;
    setPhase(hits.length ? "done" : "idle");
  }

  // Opened from the browser's Download button on a page no source knows: read
  // the tab itself, and search its address from outside as well.
  useEffect(() => {
    if (!live) return;
    const at = getBrowser().tabs.find((x) => x.id === live.id)?.url ?? "";
    const from = /^https?:/.test(at) ? at : "";
    setUrl(from);
    void search(from, live.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  return { url, setUrl, page, phase, error, hits, passes, search, stop };
}
