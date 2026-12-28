/// The Link tab: one box for any address or a whole pile of them, and under
/// it the list they became.

import { useEffect, useRef, useState } from "react";
import { hostName } from "@/lib/links";
import { fetchInfo, formatDuration, type PlaylistInfo } from "@/lib/api";
import { lookAhead } from "@/lib/ahead";
import { TABS } from "@/components/SourceRail";
import { t } from "@/lib/i18n";
import { linksIn } from "@/lib/links";
import { useList } from "@/lib/list";
import { useOpen } from "@/screens/ListScreen";
import { Act, Check, FolderCheck, Go, Kbps, Pic, progressLine, Reveal, size, type LinkProps } from "@/screens/kit";
import { isLive } from "@/lib/grabs";

function Box({ url, busy, onUrl, onSubmit, tall }: LinkProps & { tall?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => (tall ? box.current?.focus() : undefined), [tall]);
  return (
    <form
      className="fld"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <textarea
        ref={box}
        className="sc"
        aria-label={t("Links")}
        placeholder={t("Paste one link, or many, one per line")}
        value={url}
        spellCheck={false}
        style={{ height: tall ? 148 : 56 }}
        onChange={(e) => onUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey) return;
          e.preventDefault();
          e.currentTarget.form!.requestSubmit();
        }}
        onPaste={(e) => {
          const links = linksIn(e.clipboardData.getData("text"));
          if (links.length > 1) {
            e.preventDefault();
            // Added to what is there, so links can be collected one by one.
            onUrl([...new Set([...linksIn(url), ...links])].join("\n") + "\n");
          } else if (links.length === 1) lookAhead(links[0], fetchInfo);
        }}
      />
      <Go busy={busy}>{t("Fetch")}</Go>
    </form>
  );
}

export function LinksStart(props: LinkProps) {
  const waiting = Math.max(1, linksIn(props.url).length);
  return (
    <div className="p lnk" data-s={props.busy ? "fetch" : "empty"}>
      <h1>{t("Link")}</h1>
      <Box {...props} tall />
      {props.busy ? (
        <div className="lnk-list">
          {Array.from({ length: Math.min(6, waiting) }, (_, i) => (
            <div key={i} className="li">
              <i />
              <span className="sk pic" />
              <span className="sk bar" />
            </div>
          ))}
        </div>
      ) : (
        <div className="lnk-sites">
          <p className="t2">{t("Works with these, and almost any other video site.")}</p>
          <div aria-hidden="true">
            {TABS.slice(0, 7).map((x) => (
              <span key={x.id}>
                <x.icon />
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LinksScreen({ playlist, link }: { playlist: PlaylistInfo; link: LinkProps }) {
  const [format, setFormat] = useState<"mp4" | "mp3">("mp4");
  const tracks = playlist.entries;
  const l = useList(tracks, playlist, format);
  const { now } = l;
  const row = useOpen();
  const all = l.picked.length === tracks.length;
  const bytes = size(l.bytes(l.picked));

  return (
    <div className="p lnk has" data-s={now.phase}>
      <h1>{t("Link")}</h1>
      <Box {...link} />
      <div className="lnk-head">
        <Check on={all} onClick={l.toggleAll} disabled={l.running}>
          {now.phase === "down"
            ? `${Math.floor(now.percent)}% · ${progressLine(l.one?.title ?? t("{n} videos", { n: l.count }), now, l.bytes(l.one ? [l.one] : l.picked))}`
            : t(tracks.some((e) => e.photo) ? "{n} items" : "{n} videos", { n: tracks.length })}
        </Check>
        {now.phase === "done" ? (
          <span className="t2">
            {t("Saved.")} <Reveal path={now.path} />
          </span>
        ) : null}
        {l.failed.length ? <span className="bad">{t("{n} didn't download", { n: l.failed.length })}</span> : null}
      </div>
      <div className="lnk-list sc">
        {tracks.map((e) => {
          const g = l.get(e);
          return (
            <div key={e.id} className={`li ${l.isOn(e) ? "" : "off"}`}>
              <Check on={l.isOn(e)} onClick={() => l.toggle(e)} disabled={l.running} label={e.title} />
              <Pic src={e.thumbnail} className="th" />
              <button type="button" className="name" disabled={e.photo} onClick={() => void row.look(e)}>
                <span className="el">{e.title || e.url}</span>
                <small className={`el ${g.error || row.failed(e) ? "bad" : "t3"}`}>
                  {g.error ? t(g.error) : (row.note(e) ?? [hostName(e.url), e.duration > 0 ? formatDuration(e.duration) : ""].filter(Boolean).join(" · "))}
                </small>
              </button>
              <span className="t2">{size(l.bytes([e]))}</span>
              <Act grab={g} onStart={() => l.start(e)} onStop={() => l.stop(e)} name={e.title} />
              <i className="ln" style={{ width: isLive(g) ? `${g.percent}%` : 0 }} />
            </div>
          );
        })}
      </div>
      <div className="ft">
        <span role="radiogroup" aria-label={t("Format")}>
          {(["mp4", "mp3"] as const).map((f) => (
            <button key={f} type="button" role="radio" className="un" aria-checked={format === f} disabled={l.running} onClick={() => setFormat(f)}>
              {f.toUpperCase()}
            </button>
          ))}
        </span>
        {format === "mp3" ? <Kbps disabled={l.running} /> : null}
        <i className="gr" />
        <FolderCheck disabled={l.running} />
        <Go type="button" className="s" disabled={!l.running && !l.picked.length} onClick={() => (l.running ? l.stopAll() : void (l.failed.length ? l.retry() : l.startPicked()))}>
          {l.running ? t("Stop") : l.failed.length ? t("Try the failed ones again ({n})", { n: l.failed.length }) : [t("Download {n}", { n: l.picked.length }), bytes].filter(Boolean).join(" · ")}
        </Go>
      </div>
      {row.screen}
    </div>
  );
}
