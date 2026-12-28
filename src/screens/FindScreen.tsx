/// Find: everything on the page on the left, all about the picked one on the
/// right.

import { useEffect, useState } from "react";
import { fetchInfo, formatDuration, mp3Bytes, type VideoInfo } from "@/lib/api";
import { mp3, videos } from "@/lib/choices";
import { BROWSER, openTab } from "@/lib/browser";
import { useFind, type Hit, type Pass } from "@/lib/find";
import { isLive, type Want } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { hostName } from "@/lib/links";
import { trackWant, useList } from "@/lib/list";
import { usePrefs } from "@/lib/prefs";
import { Act, Big, Check, FolderCheck, Go, Ico, Kbps, Pic, press, progressLine, Reveal, size, Two } from "@/screens/kit";

const PASSES: Record<Pass, [string, string]> = {
  player: ["The page's player", "The video that plays when you open it"],
  links: ["Every link on the page", "Other videos it points to"],
  browser: ["The page in a browser", "Videos that only show up after it loads"],
  tab: ["The open tab", "What it is playing, with you signed in"],
};

export default function FindScreen({ live, active }: { live: { id: string; n: number } | null; active: boolean }) {
  const f = useFind(live);
  const [format, setFormat] = useState<"mp4" | "mp3">("mp4");
  const [only, setOnly] = useState<"all" | "embedded" | "linked">("all");
  const [at, setAt] = useState<string | null>(null);
  const l = useList(f.hits, { id: "", title: hostName(f.page) }, format);
  const { now } = l;
  const busy = f.phase === "searching";
  const cur = f.hits.find((h) => h.id === at) ?? f.hits[0];
  const playing = f.hits.filter((h) => h.found.how === "embedded").length;
  const shown = only === "all" ? f.hits : f.hits.filter((h) => h.found.how === only);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = f.url.trim();
    // A new search replaces the list, and a running download's row with it.
    if (!clean || now.phase === "down") return;
    setOnly("all");
    setAt(null);
    void f.search(clean);
  }

  return (
    <div className="p find" data-s={now.phase}>
      <header className="hd">
        <h1>{t("Find")}</h1>
      </header>
      <form className="fld" onSubmit={submit}>
        <input aria-label={t("Page")} placeholder={t("Address of a page with videos on it")} value={f.url} onChange={(e) => f.setUrl(e.target.value)} spellCheck={false} autoComplete="off" autoFocus={active} />
        {/* Never locked while searching: a new search replaces the running one. */}
        <Go busy={busy} disabled={!f.url.trim() || now.phase === "down"}>
          {t("Search page")}
        </Go>
      </form>

      {f.phase === "idle" ? (
        <div className="find-how">
          <p className="t2">{t("Looks in three places at the same time")}</p>
          {(["player", "links", "browser"] as const).map((p) => (
            <div key={p}>
              <b>{t(PASSES[p][0])}</b>
              <span className="t3">{t(PASSES[p][1])}</span>
            </div>
          ))}
        </div>
      ) : f.hits.length === 0 && !busy ? (
        <Nothing phase={f.phase} error={f.error} page={f.page} />
      ) : (
        <>
          <div className="find-bar">
            {busy ? (
              <>
                {f.passes.map((p) => (
                  <span key={p.id} className={`pass ${p.done ? "ok" : ""}`}>
                    {p.done ? <Ico n="ok" w={15} /> : <i className="spin" />}
                    {t(PASSES[p.id][0])}
                  </span>
                ))}
                <i className="gr" />
                <button type="button" className="lk" onClick={f.stop}>
                  {f.hits.length ? t("That's enough") : t("Stop")}
                </button>
              </>
            ) : (
              <>
                <span role="tablist">
                  {(
                    [
                      ["all", t("All {n}", { n: f.hits.length })],
                      ["embedded", t("Playing {n}", { n: playing })],
                      ["linked", t("Linked {n}", { n: f.hits.length - playing })],
                    ] as const
                  ).map(([id, name]) => (
                    <button key={id} type="button" role="tab" className="un" aria-selected={only === id} onClick={() => setOnly(id)}>
                      {name}
                    </button>
                  ))}
                </span>
                <i className="gr" />
                <Check on={l.picked.length === f.hits.length} onClick={l.toggleAll} disabled={l.running}>
                  {t("Select all")}
                </Check>
              </>
            )}
          </div>
          <div className="find-body">
            <div className="sc">
              {shown.map((h) => {
                const g = l.get(h);
                return (
                  <div key={h.id} className={`fr ${cur?.id === h.id ? "cur" : ""}`}>
                    <Check on={l.isOn(h)} onClick={() => l.toggle(h)} disabled={l.running} label={h.title} />
                    <button type="button" aria-pressed={cur?.id === h.id} onClick={() => setAt(h.id)}>
                      <Pic src={h.thumbnail} className="th" />
                      <span className="gr">
                        <b className="el">{h.title}</b>
                        <small className={`el ${g.error ? "bad" : isLive(g) || g.at === "done" ? "" : "t3"}`}>
                          {g.error ? t(g.error)
                          : g.at === "done" ? t("Saved")
                          : g.at === "waiting" ? t("Waiting")
                          : g.at === "running" ? `${Math.floor(g.percent)}%`
                          : [hostName(h.url), h.duration > 0 ? formatDuration(h.duration) : ""].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
            {cur ? <Detail key={cur.id} hit={cur} l={l} active={active} /> : null}
          </div>
          {f.hits.length ? (
            <footer className="ft">
              <span className="t2">
                {l.running ? `${Math.floor(now.percent)}%` : now.phase === "done" && l.count > 1 ? <>{t("Saved.")} <Reveal path={now.path} /></> : t("{n} picked", { n: l.picked.length })}
              </span>
              <i className="gr" />
              <span role="radiogroup" aria-label={t("Format")}>
                {(["mp4", "mp3"] as const).map((x) => (
                  <button key={x} type="button" role="radio" className="un" aria-checked={format === x} disabled={l.running} onClick={() => setFormat(x)}>
                    {x.toUpperCase()}
                  </button>
                ))}
              </span>
              <FolderCheck disabled={l.running} />
              <Go type="button" className="s" disabled={!l.running && !l.picked.length} onClick={() => (l.running ? l.stopAll() : void (l.failed.length ? l.retry() : l.startPicked()))}>
                {l.running ? t("Stop") : l.failed.length ? t("Try the failed ones again ({n})", { n: l.failed.length }) : t("Download {n}", { n: l.picked.length })}
              </Go>
            </footer>
          ) : null}
        </>
      )}
    </div>
  );
}

function Nothing({ phase, error, page }: { phase: string; error: string; page: string }) {
  const [head, body] =
    phase === "locked" ? ["This video is locked.", "The site protects it against copying, like Netflix does, so it can only be watched there. Searching again won't change that."]
    : phase === "robot" ? ["This page wants to check that you're human first.", "Only you can pass that. Open the page in a tab here, pass the check, then press Download."]
    : phase === "error" ? ["That page didn't open.", error]
    : ["No videos on that page.", "If one only plays after you sign in, open the page in a tab here, start it, and press Download."];
  return (
    <div className="find-none">
      <h1>{t(head)}</h1>
      <p className="t2">{t(body)}</p>
      {phase === "robot" && BROWSER ? (
        <Go type="button" onClick={() => openTab(page)}>
          {t("Open the page")}
        </Go>
      ) : null}
    </div>
  );
}

/// What the site offers for a hit. Asked for when it is picked, once.
const known = new Map<string, Promise<VideoInfo | null>>();
function useInfo(hit: Hit, active: boolean) {
  const [info, setInfo] = useState<VideoInfo | null | undefined>();
  useEffect(() => {
    if (!active) return;
    let gone = false;
    // Not for every row somebody only passes by.
    const wait = setTimeout(() => {
      const ask = known.get(hit.id) ?? fetchInfo(hit.url, "link").then((d) => (d.kind === "video" ? d.video : null), () => null);
      known.set(hit.id, ask);
      void ask.then((x) => !gone && setInfo(x));
    }, 300);
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [hit.id, hit.url, active]);
  return info;
}

export function Detail({ hit, l, active }: { hit: Hit; l: ReturnType<typeof useList>; active: boolean }) {
  const info = useInfo(hit, active);
  const { videoCodec, mp3Kbps } = usePrefs();
  const { grabs, now } = l;
  const from = (want: Want): Want => ({ ...trackWant(hit, want.format), quality: want.quality, lines: want.lines, codec: want.codec });

  const vids = info?.qualities.length
    ? videos(info, videoCodec).slice(0, 3).map((v) => ({ key: `${hit.id}/${v.key}`, name: v.name, tag: v.tag, bytes: v.bytes, want: from(v.want) }))
    : [{ key: `${hit.id}/mp4`, name: "MP4", tag: info === undefined ? t("Checking the qualities") : t("Best there is"), bytes: null, want: trackWant(hit, "mp4") }];
  const sound = info ? mp3(info, mp3Kbps) : { key: `mp3-${mp3Kbps}`, bytes: mp3Bytes(hit.duration, mp3Kbps), want: { ...trackWant(hit, "mp3"), quality: mp3Kbps } };
  const audio = { key: `${hit.id}/${sound.key}`, bytes: sound.bytes, want: from(sound.want) };

  const mine = [...vids, audio].find((r) => r.key === grabs.focus[0]);
  const alone = grabs.focus.length === 1 && !!mine;
  const down = alone && now.phase === "down";
  const line = (key: string, name: React.ReactNode, bytes: number | null | undefined, want: Want, label: string) => {
    const g = grabs.get(key);
    const go = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="ep" onClick={() => press(g, go, stop)}>
        <span className="d">{name}</span>
        <span className="t2">{size(bytes)}</span>
        <Act grab={g} onStart={go} onStop={stop} name={label} />
        <i className="ln" style={{ width: isLive(g) ? `${g.percent}%` : 0 }} />
      </div>
    );
  };

  return (
    <div className="find-one sc">
      <Two src={info?.thumbnail || hit.thumbnail} grab={{ live: down, percent: now.percent }}>
        {down ? <Big percent={now.percent} /> : null}
      </Two>
      <h1 title={hit.title}>{hit.title}</h1>
      {down || (alone && now.phase !== "ready") ? (
        <p className={now.error ? "bad" : "t2"}>
          {down ? progressLine(mine!.want.format.toUpperCase(), now, mine!.bytes) : now.error ? t(now.error) : <>{t("Saved.")} <Reveal path={now.path} /></>}
        </p>
      ) : (
        <dl>
          <dt>{t("Site")}</dt>
          <dd>{hostName(hit.url)}</dd>
          {hit.uploader || hit.duration > 0 ? (
            <>
              <dt>{hit.uploader ? t("By") : t("Length")}</dt>
              <dd>{[hit.uploader, hit.duration > 0 ? formatDuration(hit.duration) : ""].filter(Boolean).join(", ")}</dd>
            </>
          ) : null}
          <dt>{t("Found")}</dt>
          <dd>{hit.found.how === "embedded" ? t("Playing on the page") : t("Linked from the page")}</dd>
        </dl>
      )}
      {vids.map((v) =>
        line(
          v.key,
          <>
            <b>{v.name}</b> <span className="t3">{v.tag}</span>
          </>,
          v.bytes,
          v.want,
          v.name
        )
      )}
      {line(
        audio.key,
        <span className="mp3">
          <b>MP3</b>
          <Kbps unit="" />
        </span>,
        audio.bytes,
        audio.want,
        "MP3"
      )}
    </div>
  );
}
