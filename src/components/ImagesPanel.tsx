import { useRef, useState } from "react";
import { revealFile, saveImage, scanImages, tabImages } from "@/lib/api";
import { useBrowser } from "@/lib/browser";
import ErrorNote from "@/components/ErrorNote";

/// Every picture on a page, as a grid. A click on a picture saves it, no
/// dialog in between: the folder is the download folder, asked for once.
///
/// An address is read from outside, so what a page draws with script or keeps
/// behind a sign-in is missing. An open browser tab is read as it looks now,
/// which has both. Tiny pictures (icons, tracking pixels) are hidden by
/// default once they have loaded and their size is known.

const SMALL = 150;

type Save = { at: "idle" } | { at: "saving" } | { at: "done"; path: string } | { at: "failed"; error: string };

interface Pic {
  url: string;
  save: Save;
  /// Longest side in pixels, known once the picture has loaded.
  size?: number;
  picked?: boolean;
}

type Phase = "idle" | "searching" | "results" | "empty" | { error: string };

export default function ImagesPanel() {
  const [url, setUrl] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [pics, setPics] = useState<Pic[]>([]);
  const [hideSmall, setHideSmall] = useState(true);
  const page = useRef("");
  const searching = phase === "searching";
  const { tabs } = useBrowser();
  const open = tabs.filter((t) => t.live && t.url);

  function patch(u: string, change: Partial<Pic>) {
    setPics((list) => list.map((p) => (p.url === u ? { ...p, ...change } : p)));
  }

  function show(found: string[]) {
    setPics(found.map((u) => ({ url: u, save: { at: "idle" } })));
    setPhase(found.length > 0 ? "results" : "empty");
  }

  async function fromTab(id: string) {
    if (searching) return;
    setPics([]);
    setPhase("searching");
    try {
      const [at, found] = await tabImages(id);
      page.current = at;
      show(found);
    } catch (err) {
      setPhase({ error: typeof err === "string" ? err : "That tab couldn't be read." });
    }
  }

  async function find(e: React.FormEvent) {
    e.preventDefault();
    const clean = url.trim();
    if (!clean || searching) return;
    page.current = clean;
    setPics([]);
    setPhase("searching");
    try {
      show(await scanImages(clean));
    } catch (err) {
      setPhase({ error: typeof err === "string" ? err : "That page couldn't be searched." });
    }
  }

  async function save(u: string) {
    patch(u, { save: { at: "saving" } });
    try {
      patch(u, { save: { at: "done", path: await saveImage(u, page.current) } });
    } catch (err) {
      patch(u, { save: { at: "failed", error: typeof err === "string" ? err : "That image failed." } });
    }
  }

  // Three at a time: enough to be quick, few enough that a site does not
  // take it for an attack.
  async function saveMany(list: Pic[]) {
    const queue = list.filter((p) => p.save.at !== "done").map((p) => p.url);
    const worker = async () => {
      for (let u = queue.shift(); u; u = queue.shift()) await save(u);
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  const shown = pics.filter((p) => !hideSmall || p.size === undefined || p.size >= SMALL);
  const small = pics.length - shown.length;
  const picked = shown.filter((p) => p.picked);
  const saved = shown.filter((p) => p.save.at === "done").length;
  const busy = pics.some((p) => p.save.at === "saving");

  return (
    <section className="images">
      <form className="scan-form" onSubmit={find}>
        <input
          type="text"
          className="url-input"
          placeholder="Paste the address of a page that has pictures on it"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={searching}
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit" className="submit-btn" disabled={searching || !url.trim()}>
          {searching ? (
            <>
              <span className="submit-spinner" aria-hidden="true" />
              Searching…
            </>
          ) : (
            "Find images"
          )}
        </button>
      </form>

      {open.length > 0 ? (
        <div className="images-tabs">
          <span className="images-tabs-label">Or read an open tab</span>
          {open.map((t) => (
            <button key={t.id} type="button" className="images-tab" onClick={() => fromTab(t.id)} disabled={searching} title={t.url}>
              {t.title || t.url}
            </button>
          ))}
        </div>
      ) : null}

      {typeof phase === "object" ? <ErrorNote message={phase.error} /> : null}

      {phase === "empty" ? (
        <div className="scan-empty">
          <p className="scan-wait-title">No pictures found on that page.</p>
          <p className="scan-wait-sub">
            Pictures a page draws after it loads, or behind a sign-in, can't be seen from here.
          </p>
        </div>
      ) : null}

      {phase === "results" ? (
        <>
          <div className="scan-summary">
            <span className="scan-count">
              {shown.length} {shown.length === 1 ? "picture" : "pictures"}
              {saved > 0 ? `, ${saved} saved` : ""}
            </span>
            <label className="images-filter">
              <input type="checkbox" checked={hideSmall} onChange={(e) => setHideSmall(e.target.checked)} />
              Hide small and broken{small > 0 ? ` (${small})` : ""}
            </label>
            {picked.length > 0 ? (
              <button type="button" className="scan-deeper-btn" onClick={() => saveMany(picked)} disabled={busy}>
                Save {picked.length} picked
              </button>
            ) : null}
            <button type="button" className="scan-deeper-btn" onClick={() => saveMany(shown)} disabled={busy || saved === shown.length}>
              Save all
            </button>
          </div>
          <ul className="images-grid">
            {shown.map((p) => (
              <li key={p.url}>
                <input
                  type="checkbox"
                  className="images-pick"
                  checked={!!p.picked}
                  onChange={(e) => patch(p.url, { picked: e.target.checked })}
                  aria-label="Pick this picture"
                />
                <button
                  type="button"
                  className={`images-tile images-${p.save.at}`}
                  title={p.save.at === "failed" ? p.save.error : p.url}
                  onClick={() => (p.save.at === "done" ? revealFile(p.save.path) : save(p.url))}
                  disabled={p.save.at === "saving"}
                >
                  <img
                    src={p.url}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onLoad={(e) => patch(p.url, { size: Math.max(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight) })}
                    // One that won't preview counts as small: out of the way, but
                    // still there when the filter is off.
                    onError={() => patch(p.url, { size: 0 })}
                  />
                  <span className="images-badge">
                    {p.save.at === "saving"
                      ? "Saving…"
                      : p.save.at === "done"
                        ? "Saved - show"
                        : p.save.at === "failed"
                          ? "Failed - retry"
                          : "Save"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
