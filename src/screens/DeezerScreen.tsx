/// Deezer: the covers side by side like records in a crate. The one in the
/// middle is the song the buttons mean, and the equalizer below fills up as
/// the download runs.

import { useEffect, useState } from "react";
import { formatDuration, type PlaylistInfo, type VideoInfo } from "@/lib/api";
import { isLive } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { trackOf, useList, type Track } from "@/lib/list";
import { Act, Check, FolderCheck, Ico, Kbps, LinkField, New, Pic, progressLine, Reveal, size, Two, type LinkProps } from "@/screens/kit";

// The same uneven shape every time, so it reads as a drawing and not as data.
const BARS = Array.from({ length: 96 }, (_, i) => Math.round(18 + 74 * Math.abs(Math.sin(i * 0.41) * Math.cos(i * 0.13 + 1) * 0.7 + Math.sin(i * 1.7) * 0.3)));

const Eq = ({ percent, flat }: { percent: number; flat?: boolean }) => (
  <div className="eq" aria-hidden="true">
    {BARS.map((h, i) => (
      <i key={i} className={i < (percent / 100) * BARS.length ? "f" : ""} style={{ height: `${flat ? 3 : h}%` }} />
    ))}
  </div>
);

export function DeezerStart(props: LinkProps) {
  return (
    <div className="p dz" data-s={props.busy ? "fetch" : "empty"}>
      <div className="dz-covers">
        {[-2, 2, -1, 1, 0].map((d) => (
          <div key={d} className="cv sk" style={{ transform: `translateX(${d * 68}%) scale(${1 - Math.abs(d) * 0.2})`, opacity: d ? 0.8 - Math.abs(d) * 0.25 : 1, background: d ? undefined : "color-mix(in srgb, var(--fg) 6%, var(--pb))" }} />
        ))}
      </div>
      <h1>{t("Song, album or playlist.")}</h1>
      <Eq percent={0} flat />
      <div className="dz-field">
        <LinkField {...props} placeholder={t("{site} link", { site: "Deezer" })} />
        <p className="t3">{t("The sound comes from YouTube Music.")}</p>
      </div>
    </div>
  );
}

export default function DeezerScreen({ playlist, song, onNew }: { playlist?: PlaylistInfo; song?: VideoInfo; onNew: () => void }) {
  const tracks: Track[] = playlist ? playlist.entries : [trackOf(song!)];
  const l = useList(tracks, playlist ?? { id: song!.id, title: song!.title }, "mp3");
  const { now } = l;
  const [at, setAt] = useState(0);
  const last = tracks.length - 1;
  const go = (i: number) => setAt(Math.max(0, Math.min(last, i)));
  const cur = tracks[at];
  const g = l.get(cur);
  const all = l.running && last > 0;

  // The whole list running: the middle follows the song being saved.
  const busy = all ? tracks.findIndex((e) => l.get(e).at === "running") : -1;
  useEffect(() => {
    if (busy >= 0) setAt(busy);
  }, [busy]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,select,[role=radiogroup]")) return;
      if (e.key === "ArrowLeft") setAt((i) => Math.max(0, i - 1));
      if (e.key === "ArrowRight") setAt((i) => Math.min(last, i + 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [last]);

  const under =
    now.phase === "down"
      ? progressLine(all ? t("{n} songs", { n: l.count }) : (l.one?.title ?? "MP3"), now, l.bytes(all ? l.picked : [l.one ?? cur]))
      : g.at === "failed"
        ? t(g.error!)
        : [cur.uploader, cur.duration > 0 ? formatDuration(cur.duration) : ""].filter(Boolean).join(" · ");

  return (
    <div className="p dz" data-s={now.phase}>
      <div className="dz-top">
        <New onClick={onNew} />
        {playlist ? <span className="t2 el">{`${playlist.title} · ${t("{n} songs", { n: tracks.length })}`}</span> : null}
      </div>
      <div className="dz-covers">
        {tracks.map((e, i) => {
          const d = i - at;
          const a = Math.abs(d);
          if (a > 3) return null;
          const q = l.get(e);
          return (
            <div key={e.id} className="cv" style={{ transform: `translateX(${d * 68}%) scale(${1 - a * 0.17})`, zIndex: 9 - a, opacity: a > 2 ? 0 : l.isOn(e) ? 1 : 0.3 }} onClick={() => go(i)}>
              {a ? <Pic src={e.thumbnail} className="full" /> : <Two src={e.thumbnail} className="full" grab={{ live: isLive(q), percent: q.percent }} />}
              {a ? (
                <i className="dim" style={{ opacity: 0.25 + a * 0.2 }} />
              ) : last > 0 ? (
                <span className="on-pic">
                  <Check on={l.isOn(e)} onClick={() => l.toggle(e)} disabled={all} label={t("Include this song")} />
                </span>
              ) : null}
            </div>
          );
        })}
        {last > 0 ? (
          <>
            <button type="button" className="ic prev" aria-label={t("Previous")} disabled={at === 0} onClick={() => go(at - 1)}>
              <Ico n="back" />
            </button>
            <button type="button" className="ic next" aria-label={t("Next")} disabled={at === last} onClick={() => go(at + 1)}>
              <Ico n="fwd" />
            </button>
          </>
        ) : null}
      </div>
      <h1 className="el" title={cur.title}>
        {cur.title}
      </h1>
      <p className={`dz-under el ${now.phase !== "down" && g.at === "failed" ? "bad" : "t2"}`}>
        {under} {now.phase === "done" ? <Reveal path={now.path} /> : null}
      </p>
      <Eq percent={now.phase === "down" || now.phase === "done" ? now.percent : 0} />
      <div className="dz-bar">
        <div className="q">
          <p className="t3">{t("MP3 quality")}</p>
          <Kbps disabled={now.phase === "down"} />
        </div>
        <div className="one">
          <div className="gr">
            <b>{t("This song")}</b>
            <span className="t2">{size(l.bytes([cur]))}</span>
          </div>
          <Act grab={g} name={cur.title} onStart={() => l.start(cur)} onStop={() => l.stop(cur)} />
        </div>
        {last > 0 ? (
          <div className="one">
            <div className="gr">
              <b>{l.failed.length && !all ? t("Try the failed ones again ({n})", { n: l.failed.length }) : t("{n} songs", { n: l.picked.length })}</b>
              <span className="t2">{size(l.bytes(l.picked))}</span>
            </div>
            <button
              type="button"
              className="ic"
              disabled={!all && l.picked.length === 0}
              aria-label={all ? t("Stop") : t("Download {n}", { n: l.picked.length })}
              onClick={() => (all ? l.stopAll() : void (l.failed.length ? l.retry() : l.startPicked()))}
            >
              <Ico n={all ? "stop" : l.failed.length ? "retry" : "down"} />
            </button>
          </div>
        ) : null}
        {last > 0 ? <FolderCheck disabled={all} /> : null}
      </div>
    </div>
  );
}
