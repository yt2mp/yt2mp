/// A Spotify song, album or playlist, and every other list of links: the
/// cover and the name on top, the big round button, then the rows. One song
/// is the same screen with one row.

import { useEffect, useState } from "react";
import { fetchInfo, formatDuration, type PlaylistInfo, type VideoInfo } from "@/lib/api";
import { isLive } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { trackOf, useList, type Track } from "@/lib/list";
import { isMatched, tabForUrl } from "@/lib/sources";
import { Act, Big, Check, FolderCheck, Ico, Kbps, LinkField, New, Pic, progressLine, Reveal, size, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";
import VideoScreen from "@/screens/VideoScreen";

export function SongStart(props: LinkProps & { site: string }) {
  return (
    <div className="p song-start" data-s={props.busy ? "fetch" : "empty"}>
      <div className="sk cover" />
      <div className="gr">
        <h1>{t("Song, album or playlist.")}</h1>
        <p className="t2">{t("The sound comes from YouTube Music.")}</p>
        <LinkField {...props} placeholder={t("{site} link", { site: props.site })} />
      </div>
    </div>
  );
}

/// "3 hr 5 min", "43 min", "3:31".
export function longTime(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 1) return seconds > 0 ? formatDuration(seconds) : "";
  return min < 60 ? t("{n} min", { n: min }) : t("{h} hr {n} min", { h: Math.floor(min / 60), n: min % 60 });
}

/// The picture's average colour, for the light behind the cover.
export function useTint(src?: string): string | undefined {
  const [tint, setTint] = useState<string>();
  useEffect(() => {
    setTint(undefined);
    if (!src) return;
    let on = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0, 1, 1);
        const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
        if (on) setTint(`rgb(${r} ${gr} ${b})`);
      } catch {
        /* A site that keeps its pixels to itself: the site's colour stays. */
      }
    };
    img.src = src;
    return () => void (on = false);
  }, [src]);
  return tint;
}

/// One picture, or four of them when the list has no cover of its own.
export function Cover({ pics, live, percent }: { pics: string[]; live: boolean; percent: number }) {
  const four = pics.length >= 4 ? pics.slice(0, 4) : pics.slice(0, 1);
  const side = (c: string) => (
    <div className={`pic ${c} ${four.length === 4 ? "four" : ""}`}>{four.length === 4 ? four.map((s) => <Pic key={s} src={s} />) : <Pic src={four[0]} />}</div>
  );
  return (
    <div className={`two cover ${live ? "live" : ""}`} style={{ "--q": `${percent}%` } as React.CSSProperties}>
      {side("g")}
      {side("k")}
    </div>
  );
}

export default function ListScreen({ playlist, song, url, onNew }: { playlist?: PlaylistInfo; song?: VideoInfo; url: string; onNew: () => void }) {
  const tracks: Track[] = playlist ? playlist.entries : [trackOf(song!)];
  const music = isMatched(tabForUrl(tracks[0]?.url ?? url));
  const one = tracks.length === 1;
  const [format, setFormat] = useState<"mp3" | "mp4">("mp3");
  const title = playlist?.title ?? song!.title;
  const l = useList(tracks, playlist ?? { id: song!.id, title }, format);
  const { now } = l;
  // A row of a plain list opens as its own screen, with every size and extra.
  const row = useOpen();

  const pics = [...new Set(tracks.map((e) => e.thumbnail).filter(Boolean))];
  const tint = useTint(pics[0]);
  const seconds = tracks.reduce((n, e) => n + e.duration, 0);
  const artists = new Set(tracks.map((e) => e.uploader).filter(Boolean));
  const album = /\/album\//.test(url);
  const kind = music ? (one && !playlist ? t("Song") : album ? t("Album") : t("Playlist")) : /^links-/.test(playlist?.id ?? "") ? t("Links") : t("Playlist");
  const count = t(music ? "{n} songs" : tracks.some((e) => e.photo) ? "{n} items" : "{n} videos", { n: tracks.length });
  const line = [artists.size === 1 ? [...artists][0] : "", one ? "" : count, one ? formatDuration(seconds) : longTime(seconds)].filter(Boolean).join(" · ");
  const label = l.one ? l.one.title : one ? format.toUpperCase() : t(music ? "{n} songs" : "{n} videos", { n: l.count });
  const total = l.bytes(l.one ? [l.one] : l.picked);
  const all = l.picked.length === tracks.length;

  return (
    <div className="p sp sc" data-s={now.phase} style={tint ? ({ "--tint": tint } as React.CSSProperties) : undefined}>
      <div className="sp-top">
        <New onClick={onNew} />
      </div>
      <div className="sp-head">
        <Cover pics={album ? pics.slice(0, 1) : pics} live={l.running} percent={now.percent} />
        <div className="gr">
          {now.phase === "down" ? (
            <>
              <Big percent={now.percent} />
              <p className="t2 el under">{progressLine(label, now, total)}</p>
            </>
          ) : now.phase === "failed" && now.failed === 1 ? (
            <Failed error={now.error!} />
          ) : (
            <>
              <p className="t2">{kind}</p>
              <h1 title={title}>{now.phase === "done" ? t("Saved.") : title}</h1>
              <p className="t2">
                {now.phase === "ready" ? line : now.done ? <Reveal path={now.path} /> : null}
                {now.failed ? <span className="bad"> {t("{n} didn't download", { n: now.failed })}</span> : null}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="sp-bar">
        <button
          type="button"
          className="go"
          disabled={!l.running && l.picked.length === 0}
          aria-label={l.running ? t("Stop") : t("Download")}
          onClick={() => (l.running ? l.stopAll() : l.failed.length ? void l.retry() : one ? l.start(tracks[0]) : void l.startPicked())}
        >
          <Ico n={l.running ? "stop" : l.failed.length ? "retry" : "down"} w={26} />
        </button>
        <div className="gr">
          <b>
            {l.running
              ? t("Stop")
              : l.failed.length
                ? t("Try the failed ones again ({n})", { n: l.failed.length })
                : one
                  ? t("Download")
                  : all
                    ? t("Download all")
                    : t("Download {n}", { n: l.picked.length })}
          </b>
          <span className="t2">{size(l.bytes(l.picked))}</span>
        </div>
        {one ? null : <FolderCheck disabled={l.running} />}
      </div>

      <div className="sp-list">
        <div className="sp-cols">
          {one ? (
            <i className="gr" />
          ) : (
            <span className="gr">
              <Check on={all} onClick={l.toggleAll} disabled={l.running}>
                {t("Select all")}
              </Check>
            </span>
          )}
          {music ? (
            <span className="t3">MP3</span>
          ) : (
            <span role="radiogroup" aria-label={t("Format")}>
              {(["mp3", "mp4"] as const).map((f) => (
                <button key={f} type="button" role="radio" className="un" aria-checked={format === f} disabled={l.running} onClick={() => setFormat(f)}>
                  {f.toUpperCase()}
                </button>
              ))}
            </span>
          )}
          {format === "mp3" ? <Kbps disabled={l.running} /> : null}
        </div>
        {tracks.map((e, i) => {
          const g = l.get(e);
          return (
            <div key={e.id} className={`tr ${l.isOn(e) ? "" : "off"} ${one ? "single" : ""}`}>
              {one ? <i /> : <Check on={l.isOn(e)} onClick={() => l.toggle(e)} disabled={l.running} label={e.title} />}
              <span className={`num ${g.percent > 0 ? "hot" : ""}`}>{g.at === "done" ? <Ico n="ok" w={16} /> : isLive(g) && g.percent > 0 ? Math.floor(g.percent) : i + 1}</span>
              <Pic src={e.thumbnail} className="th" />
              <button type="button" className="name" disabled={music || e.photo} onClick={() => void row.look(e)}>
                <span className="el">{e.title || e.url}</span>
                <small className={`el ${g.at === "failed" || row.failed(e) ? "bad" : "t3"}`}>
                  {g.error ? t(g.error) : row.note(e) ?? e.uploader}
                </small>
              </button>
              <span className="t3 len">{e.duration > 0 ? formatDuration(e.duration) : ""}</span>
              <Act grab={g} onStart={() => l.start(e)} onStop={() => l.stop(e)} name={e.title} />
            </div>
          );
        })}
      </div>
      {row.screen}
    </div>
  );
}

/// One row of a list opened as its own screen, over the list.
export function useOpen() {
  const [open, setOpen] = useState<{ at: string; info?: VideoInfo; error?: string } | null>(null);
  const done = (id: string, next: { info?: VideoInfo; error?: string }) => setOpen((o) => (o?.at === id ? { at: id, ...next } : o));
  async function look(e: Track) {
    setOpen({ at: e.id });
    try {
      const data = await fetchInfo(e.url, "link");
      if (data.kind !== "video") throw "Couldn't open that one.";
      done(e.id, { info: data.video });
    } catch (err) {
      done(e.id, { error: typeof err === "string" ? err : "Couldn't open that one." });
    }
  }
  return {
    look,
    failed: (e: Track) => open?.at === e.id && !!open.error,
    note: (e: Track) => (open?.at === e.id && !open.info ? t(open.error ?? "Opening") : null),
    screen: open?.info ? (
      <div className="over">
        <VideoScreen info={open.info} onNew={() => setOpen(null)} back={t("Back to the list")} />
      </div>
    ) : null,
  };
}
