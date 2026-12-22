import { useEffect, useRef, useState } from "react";
import {
  formatDuration,
  onDownloadProgress,
  scanPageDeep,
  scanPageQuick,
  scanRendered,
  scanTab,
  startDownload,
  stopDownload,
  type DownloadFormat,
  type Found,
  type DownloadProgress,
} from "@/lib/api";
import { getBrowser } from "@/lib/browser";
import DownloadRow, { type RowState } from "@/components/DownloadRow";
import ErrorNote from "@/components/ErrorNote";

/// Finding downloadable things on a page that is not itself a video page.
///
/// Every other tab starts from a link that *is* the thing you want. This one
/// starts from a link that merely contains things you want — an article with
/// embeds, a course page, a listing, a site with its own player.
///
/// One search runs every technique at once, and rows appear as each one
/// answers:
///
///   player  — hands the page to the extractor as-is (an embedded player on a
///             site it knows). Seconds.
///   links   — fetches the page, takes every link, declared embed and media
///             address in it, and asks the extractor which links it knows.
///   browser — opens the page out of sight, lets its scripts run and presses
///             play, then reads its network traffic, the rendered page, its
///             frames and links. Finds players built with JavaScript.
///   tab     — from the browser's Download button: the open tab as the user
///             sees it, sign-in included.
///
/// The waiting copy names what is still running, because the slowest pass
/// can legitimately take minutes and silence reads as a hang.

type Phase =
  | { at: "idle" }
  | { at: "searching"; left: string[] }
  | { at: "done" }
  /** Nothing to take, because the site locks its player (DRM). */
  | { at: "locked" }
  | { at: "error"; message: string };

/// One result, plus whatever has happened to it since.
interface Item {
  found: Found;
  /** The page it was found on; empty when that is not a web address. */
  page: string;
  id: string | null;
  progress: DownloadProgress;
  running: boolean;
  done: boolean;
  /** Stopped by the user; the row offers a fresh start. */
  stopped: boolean;
  savedPath: string | null;
  error: string | null;
}

function itemOf(found: Found, page: string): Item {
  return {
    found,
    page,
    id: null,
    progress: { percent: 0, stage: "" },
    running: false,
    done: false,
    stopped: false,
    savedPath: null,
    error: null,
  };
}

function rowState(item: Item): RowState {
  if (item.running) return { at: "running", progress: item.progress };
  if (item.done)
    return { at: "done", filePath: item.savedPath, bytes: item.progress.transfer?.downloaded };
  if (item.error) return { at: "failed", error: item.error };
  if (item.stopped) return { at: "cancelled" };
  return { at: "idle" };
}

/// Where a result came from, in words the person reading it can act on.
/// "generic extractor" and "iframe" are true and useless; what they want to
/// know is whether this was the video the page was built around or one of the
/// links scattered through it.
function originLabel(found: Found): string {
  return found.how === "embedded" ? "Playing on the page" : "Linked from the page";
}

interface ScanPanelProps {
  /// Read this open browser tab instead of a typed address.
  live?: { id: string; n: number } | null;
}

export default function ScanPanel({ live }: ScanPanelProps) {
  const [url, setUrl] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [items, setItems] = useState<Item[]>([]);
  const [format, setFormat] = useState<DownloadFormat>("mp3");
  // A newer search makes an older one's late answers moot.
  const run = useRef(0);

  function patch(url: string, next: Partial<Item>) {
    setItems((list) =>
      list.map((i) => (i.found.url === url ? { ...i, ...next } : i))
    );
  }

  // A new search replaces the rows, and a running one's Cancel with them.
  const downloading = items.some((i) => i.running);

  /// Every pass at once; rows are added as each answers, the page's own
  /// players ahead of links.
  async function search(page: string, tabId?: string) {
    const me = ++run.current;
    const passes: [string, () => Promise<Found[]>][] = [];
    if (tabId) passes.push(["the open tab", () => scanTab(tabId)]);
    if (page) {
      passes.push(["the page's player", () => scanPageQuick(page)]);
      passes.push(["every link on the page", () => scanPageDeep(page)]);
      if (!tabId) passes.push(["the page in a browser", () => scanRendered(page, () => me !== run.current)]);
    }

    const seen = new Set<string>();
    const errors: string[] = [];
    let left = passes.map(([name]) => name);
    setItems([]);
    setPhase({ at: "searching", left });

    await Promise.all(
      passes.map(async ([name, pass]) => {
        try {
          const found = await pass();
          if (me !== run.current) return;
          const fresh = found.filter((f) => !seen.has(f.url));
          fresh.forEach((f) => seen.add(f.url));
          if (fresh.length > 0) {
            setItems((list) =>
              [...list, ...fresh.map((f) => itemOf(f, page))].sort(
                (a, b) => Number(a.found.how !== "embedded") - Number(b.found.how !== "embedded")
              )
            );
          }
        } catch (err) {
          errors.push(typeof err === "string" ? err : "That page couldn't be searched.");
        } finally {
          if (me === run.current) {
            left = left.filter((n) => n !== name);
            if (left.length > 0) setPhase({ at: "searching", left });
          }
        }
      })
    );

    if (me !== run.current) return;
    // "(DRM)" is how Rust words it (platform.rs), whichever pass hit it.
    if (seen.size === 0 && errors.some((e) => e.includes("(DRM)"))) {
      setPhase({ at: "locked" });
      return;
    }
    // Only when every pass failed is it an error; one empty answer among
    // several is just that technique finding nothing.
    setPhase(
      seen.size === 0 && errors.length === passes.length
        ? { at: "error", message: errors[0] }
        : { at: "done" }
    );
  }

  /// Keeps what was found so far. Answers still on their way are dropped, as
  /// when a new search replaces this one.
  function stopSearch() {
    run.current++;
    setPhase({ at: items.length > 0 ? "done" : "idle" });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = url.trim();
    // A new search replaces the list, and a running download's row with it.
    if (!clean || downloading) return;
    search(clean);
  }

  // Opened from the browser's Download button on a page yt2mp has no source
  // for: read the tab itself, which has the user's sign-in, and search its
  // address from outside as well.
  useEffect(() => {
    if (!live) return;
    const page = getBrowser().tabs.find((t) => t.id === live.id)?.url ?? "";
    search(/^https?:/.test(page) ? page : "", live.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  async function grab(item: Item) {
    const id = crypto.randomUUID();
    patch(item.found.url, {
      id,
      running: true,
      progress: { percent: 0, stage: "Starting" },
      stopped: false,
      error: null,
    });

    const unsubscribe = onDownloadProgress(id, (p) =>
      patch(item.found.url, { progress: p })
    );

    try {
      const savedPath = await startDownload({
        id,
        url: item.found.url,
        format,
        title: item.found.title,
        page: item.page || undefined,
        uploader: item.found.uploader || undefined,
      });
      patch(item.found.url, {
        running: false,
        done: true,
        savedPath,
      });
    } catch (err) {
      const message = typeof err === "string" ? err : "That download failed.";
      patch(item.found.url, {
        running: false,
        // Cancelling the folder dialog or stopping a transfer are decisions,
        // not failures, and neither deserves red text.
        stopped: message === "Download stopped",
        error:
          message === "Save cancelled" || message === "Download stopped"
            ? null
            : message,
      });
    } finally {
      unsubscribe();
    }
  }

  const searching = phase.at === "searching";

  return (
    <section className="scan">
      <form className="scan-form" onSubmit={submit}>
        <input
          type="text"
          className="url-input"
          placeholder="Paste the address of a page that has videos on it"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
        {/* Never locked while searching: the slowest pass can take a minute,
            and a new search simply replaces the one still running. */}
        <button
          type="submit"
          className="submit-btn"
          disabled={downloading || !url.trim()}
          title={downloading ? "Finish or stop the downloads below first" : undefined}
        >
          {searching ? <span className="submit-spinner" aria-hidden="true" /> : null}
          Search page
        </button>
      </form>

      {phase.at === "idle" ? (
        <p className="scan-lead">
          Works on articles, course pages, listings and sites with their own player.
        </p>
      ) : null}

      {phase.at === "searching" ? (
        <div className="scan-wait">
          <p className="scan-wait-title">
            {items.length > 0 ? "Still looking…" : "Looking everywhere on the page…"}
          </p>
          <p className="scan-wait-sub">Checking {phase.left.join(", ")}. Can take a few minutes.</p>
          <button type="button" className="scan-deeper-btn" onClick={stopSearch}>
            {items.length > 0 ? "That's enough" : "Stop"}
          </button>
        </div>
      ) : null}

      {phase.at === "error" ? <ErrorNote message={phase.message} /> : null}

      {phase.at === "locked" ? (
        <div className="scan-empty">
          <p className="scan-wait-title">This video is protected.</p>
          <p className="scan-wait-sub">
            The site locks it with copy protection (DRM), like Netflix does, so it can only be
            watched there. Searching again won't change that.
          </p>
        </div>
      ) : null}

      {phase.at === "done" && items.length === 0 ? (
        <div className="scan-empty">
          <p className="scan-wait-title">No videos found on that page.</p>
          <p className="scan-wait-sub">
            If the video only plays after you sign in, open the page in a tab,
            start it, and press Download.
          </p>
        </div>
      ) : null}

      {items.length > 0 ? (
        <>
          <div className="scan-summary">
            <span className="scan-count">
              {items.length} {items.length === 1 ? "thing" : "things"} found
            </span>

            {/* One format switch for the whole list rather than per row: the
                reason someone scans a page is to take several things off it,
                and choosing audio-or-video once is the choice they meant. */}
            <div className="scan-format" role="group" aria-label="Download as">
              <button
                type="button"
                className={`scan-format-btn${format === "mp3" ? " is-on" : ""}`}
                onClick={() => setFormat("mp3")}
              >
                MP3
              </button>
              <button
                type="button"
                className={`scan-format-btn${format === "mp4" ? " is-on" : ""}`}
                onClick={() => setFormat("mp4")}
              >
                Video
              </button>
            </div>
          </div>

          <div className="dllist scan-list">
            {items.map((item) => (
              <DownloadRow
                key={item.found.url}
                label={item.found.title}
                thumb={item.found.thumbnail}
                tags={item.found.site ? [item.found.site] : []}
                sub={[
                  originLabel(item.found),
                  item.found.duration > 0 ? formatDuration(item.found.duration) : null,
                  item.found.uploader || null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                state={rowState(item)}
                onStart={() => grab(item)}
                onCancel={() => item.id && stopDownload(item.id)}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
