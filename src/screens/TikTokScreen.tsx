/// TikTok: the video stands upright on the left as tall as the window, and
/// the buttons sit beside it, where the heart and the comments are over there.

import { useState } from "react";
import { formatDuration, type VideoInfo } from "@/lib/api";
import { isLive, type Want } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import { useVideo } from "@/lib/video";
import { ExtraRows } from "@/screens/Extras";
import { Act, Big, Ico, Kbps, LinkField, New, press, progressLine, Reveal, size, Two, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";

export function TikTokStart(props: LinkProps) {
  return (
    <div className="p tt" data-s={props.busy ? "fetch" : "empty"}>
      <div className="tt-pic sk">
        <Ico n="play" w={54} />
      </div>
      <div className="tt-side mid">
        <h1>{t("Paste a TikTok.")}</h1>
        <LinkField {...props} placeholder={t("{site} link", { site: "TikTok" })} />
      </div>
    </div>
  );
}

export default function TikTokScreen({ info, onNew }: { info: VideoInfo; onNew: () => void }) {
  const v = useVideo(info);
  const { mp3Kbps } = usePrefs();
  const [more, setMore] = useState(false);
  const { now, grabs } = v;

  const line = (key: string, want: Want, icon: "video" | "note", title: string, hint: string, bytes: number | null) => {
    const g = grabs.get(key);
    const start = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="tt-row" onClick={() => press(g, start, stop)}>
        <Act grab={g} onStart={start} onStop={stop} name={title} idle={icon} />
        <span className="gr">
          <b>{title}</b>
          <span className={g.error ? "bad" : "t3"}>{g.error ? t(g.error) : hint}</span>
        </span>
        <em className="t2">{size(bytes)}</em>
      </div>
    );
  };

  return (
    <div className="p tt" data-s={now.phase}>
      <div className="tt-pic">
        <Two src={info.thumbnail} className="full" grab={{ live: now.phase === "down", percent: now.percent }} />
        <div className="fade" />
        <div className="say on-pic">
          {now.phase === "down" ? (
            <>
              <Big percent={now.percent} />
              <p className="t2">{progressLine(v.label, now, v.total)}</p>
            </>
          ) : now.phase === "done" ? (
            <>
              <h1>{t("Saved.")}</h1>
              <Reveal path={now.path} />
            </>
          ) : now.phase === "failed" ? (
            <Failed error={now.error!} />
          ) : (
            <p className="cap selectable">{info.title}</p>
          )}
        </div>
        <i className="tt-line" style={{ width: now.phase === "done" ? "100%" : isLive(grabs.get(grabs.focus[0] ?? "")) ? `${now.percent}%` : 0 }} />
      </div>
      <div className="tt-side sc">
        <New onClick={onNew} />
        <div className="tt-who">
          <b className="el">{info.uploader}</b>
          <p className="t3">{info.duration > 0 ? formatDuration(info.duration) : ""}</p>
        </div>
        {v.vids.map((q) => line(q.key, q.want, "video", q.height ? q.name : "MP4", q.word, q.bytes))}
        <hr />
        {line(v.sound.key, v.sound.want, "note", "MP3", `${mp3Kbps} kbps`, v.sound.bytes)}
        <div className="tt-in">
          <Kbps disabled={now.phase === "down"} />
        </div>
        <hr />
        <button type="button" className="tt-row" aria-expanded={more} onClick={() => setMore(!more)}>
          <span className="ic">
            <Ico n="menu" />
          </span>
          <b className="gr">{t("Extras")}</b>
          <span className={`t2 turn ${more ? "up" : ""}`}>
            <Ico n="more" />
          </span>
        </button>
        {more ? (
          <div className="tt-in sm">
            <ExtraRows v={v} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
