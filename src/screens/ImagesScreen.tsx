/// Images: every picture on a page as a wall. A tap picks one; what isn't
/// picked goes grey. With nothing picked the button takes them all.
///
/// An address is read from outside, so what a page draws with script or keeps
/// behind a sign-in is missing. An open browser tab is read as it looks now,
/// which has both. Tiny pictures (icons, tracking pixels) are hidden once they
/// have loaded and their size is known.

import { useEffect, useRef, useState } from "react";
import { saveImage, scanImages, tabImages } from "@/lib/api";
import { useBrowser } from "@/lib/browser";
import { t } from "@/lib/i18n";
import { Check, Go, Ico, LinkField, New, Reveal } from "@/screens/kit";

const SMALL = 150;

interface Shot {
  url: string;
  /** Known once it has loaded; 0 when it would not. */
  w?: number;
  h?: number;
  at?: "waiting" | "saving" | "done" | "failed";
  error?: string;
}

export default function ImagesScreen() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ head: string; body: string } | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [hide, setHide] = useState(true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState<string[] | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const page = useRef("");
  const halt = useRef(false);
  const open = useBrowser().tabs.filter((x) => x.live && x.url);

  const patch = (u: string, change: Partial<Shot>) => setShots((l) => l.map((s) => (s.url === u ? { ...s, ...change } : s)));

  async function read(work: () => Promise<[string, string[]]>) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const [from, found] = await work();
      page.current = from;
      setPicked(new Set());
      setFolder(null);
      setSaving(null);
      setShots([...new Set(found)].map((u) => ({ url: u })));
      if (!found.length) setNote({ head: "No pictures on that page.", body: "What a page draws later or keeps behind a sign-in can't be seen from here. Open it in a tab and read that." });
    } catch (err) {
      setNote({ head: "That page didn't open.", body: typeof err === "string" ? err : "That page couldn't be searched." });
    } finally {
      setBusy(false);
    }
  }

  const shown = shots.filter((s) => !hide || s.w === undefined || Math.max(s.w, s.h!) >= SMALL);
  const mine = shown.filter((s) => picked.has(s.url));
  const failed = shown.filter((s) => s.at === "failed");
  const todo = (mine.length ? mine : shown).filter((s) => s.at !== "done");
  const running = shots.some((s) => s.at === "saving" || s.at === "waiting");
  const over = saving ? shots.filter((s) => saving.includes(s.url) && (s.at === "done" || s.at === "failed")).length : 0;

  // Three at a time: enough to be quick, few enough that a site does not take
  // it for an attack.
  async function save(list: Shot[]) {
    halt.current = false;
    const queue = list.map((s) => s.url);
    setSaving([...queue]);
    setShots((l) => l.map((s) => (queue.includes(s.url) ? { ...s, at: "waiting", error: undefined } : s)));
    const worker = async (most = Infinity) => {
      for (let u; most-- > 0 && !halt.current && (u = queue.shift()); ) {
        patch(u, { at: "saving" });
        try {
          setFolder(await saveImage(u, page.current));
          patch(u, { at: "done" });
        } catch (err) {
          // Closing the folder dialog means "no" to all of them.
          if (err === "Save cancelled") halt.current = true;
          patch(u, err === "Save cancelled" ? { at: undefined } : { at: "failed", error: typeof err === "string" ? err : "That image failed." });
        }
      }
    };
    // The first one alone, so the folder is asked for once.
    await worker(1);
    await Promise.all([worker(), worker(), worker()]);
    setShots((l) => l.map((s) => (s.at === "waiting" ? { ...s, at: undefined } : s)));
  }

  // Holding the button down and passing over pictures picks them all, or
  // unpicks them, whichever the first one did.
  const brush = useRef<boolean | null>(null);
  const put = (u: string, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(u);
      else next.delete(u);
      return next;
    });
  useEffect(() => {
    const up = () => (brush.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  if (!shots.length)
    return (
      <div className="p imgs blank" data-s={busy ? "fetch" : "empty"}>
        <header className="hd">
          <h1>{t("Images")}</h1>
        </header>
        <LinkField
          url={url}
          busy={busy}
          onUrl={setUrl}
          onSubmit={() => {
            const clean = url.trim();
            if (clean) void read(async () => [clean, await scanImages(clean)]);
          }}
          placeholder={t("Address of a page with pictures on it")}
          go={t("Find")}
        />
        {busy ? (
          <div className="wall" aria-hidden="true">
            {[1.5, 0.8, 1.8, 1.2, 1.5, 1, 1.6, 0.75, 1.4].map((r, i) => (
              <span key={i} className="sk" style={{ "--r": r } as React.CSSProperties} />
            ))}
          </div>
        ) : note ? (
          <div className="find-none">
            <h1>{t(note.head)}</h1>
            <p className="t2">{t(note.body)}</p>
          </div>
        ) : null}
        {!busy && open.length ? (
          <div className="imgs-tabs">
            <p className="t3">{t("Or read a tab you have open")}</p>
            {open.map((x) => (
              <button key={x.id} type="button" onClick={() => void read(() => tabImages(x.id))}>
                <span className="el">{x.title || x.url}</span>
                <Ico n="fwd" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );

  return (
    <div className="p imgs" data-s={running ? "down" : "ready"}>
      <header className="imgs-bar">
        <New
          onClick={() => {
            halt.current = true;
            setShots([]);
          }}
        >
          {t("New page")}
        </New>
        <span className="t3">{t(shown.length === 1 ? "1 picture" : "{n} pictures", { n: shown.length })}</span>
        <i className="gr" />
        <Check on={hide} onClick={() => setHide(!hide)}>
          {t("Hide small ones")}
        </Check>
      </header>
      <div className="wall sc">
        {shown.map((s) => {
          const on = picked.has(s.url);
          return (
            <button
              key={s.url}
              type="button"
              className={`shot ${on ? "yes" : ""} ${mine.length && !on ? "no" : ""} ${s.at ?? ""}`}
              style={{ "--r": s.w && s.h ? Math.min(3, Math.max(0.5, s.w / s.h)) : 1.4 } as React.CSSProperties}
              aria-pressed={on}
              aria-label={t("Picture")}
              title={s.error ? t(s.error) : undefined}
              disabled={running}
              onPointerDown={(e) => {
                if (e.button) return;
                // Otherwise the first picture keeps the pointer to itself.
                if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                brush.current = !on;
                put(s.url, !on);
              }}
              onPointerEnter={() => brush.current !== null && put(s.url, brush.current)}
              onClick={(e) => e.detail === 0 && put(s.url, !on)}
            >
              <img
                src={s.url}
                alt=""
                draggable={false}
                loading="lazy"
                referrerPolicy="no-referrer"
                className={s.w ? "in" : ""}
                onLoad={(e) => patch(s.url, { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                // One that won't preview counts as small: out of the way, but
                // still there when the filter is off.
                onError={() => patch(s.url, { w: 0, h: 0 })}
              />
              {on ? (
                <span className="tk">
                  <Ico n="ok" w={15} />
                </span>
              ) : null}
              {s.at === "done" || s.at === "failed" ? <span className="ps">{s.at === "done" ? t("Saved") : t("Didn't save")}</span> : null}
            </button>
          );
        })}
      </div>
      <footer className="ft">
        <span className="t2">
          {running ? (
            `${Math.floor((over / Math.max(1, saving!.length)) * 100)}%`
          ) : failed.length ? (
            <span className="bad">{t("{n} didn't download", { n: failed.length })}</span>
          ) : folder && !todo.length ? (
            <>
              {t("Saved.")} <Reveal path={folder} />
            </>
          ) : mine.length ? (
            t("{n} picked", { n: mine.length })
          ) : (
            t("Tap the ones you want")
          )}
        </span>
        <i className="gr" />
        {mine.length && !running ? (
          <button type="button" className="nw t2" onClick={() => setPicked(new Set())}>
            {t("Clear")}
          </button>
        ) : null}
        <Go type="button" className="s" disabled={!running && !todo.length} onClick={() => (running ? (halt.current = true) : void save(failed.length ? failed : todo))}>
          {running ? t("Stop") : failed.length ? t("Try the failed ones again ({n})", { n: failed.length }) : mine.length ? t("Save {n}", { n: todo.length }) : t("Save all {n}", { n: todo.length })}
        </Go>
      </footer>
    </div>
  );
}
