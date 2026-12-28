/// X: the post as it stands over there, and in the place of the replies the
/// things it can be saved as, all on one thread. Black and white like X.

import { formatDuration, type VideoInfo } from "@/lib/api";
import { getLang, t } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import { useVideo } from "@/lib/video";
import { ExtraRows, Text } from "@/screens/Extras";
import { Act, Big, Kbps, LinkField, New, press, progressLine, Reveal, size, Two, type LinkProps } from "@/screens/kit";
import { split } from "@/screens/Trouble";
import type { Want } from "@/lib/grabs";

export function XStart(props: LinkProps) {
  return (
    <div className="p x" data-s={props.busy ? "fetch" : "empty"}>
      <div className="x-col">
        <h2>{t("Post")}</h2>
        <div className="x-ask">
          <span className="sk av" />
          <div className="gr">
            <h1>{t("Paste a post with a video.")}</h1>
            <LinkField {...props} placeholder={t("{site} link", { site: "X" })} />
          </div>
        </div>
        {[1, 2, 3].map((i) => (
          <div key={i} className="x-ask" aria-hidden="true">
            <span className="sk av" />
            <div className="gr">
              <i className="sk bar short" />
              <i className="sk bar" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/// "Dec 24" from yt-dlp's 20261224.
export function day(raw: string): string {
  const m = /^(\d{4})(\d\d)(\d\d)$/.exec(raw);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(getLang(), { month: "short", day: "numeric" }) : "";
}

export default function XScreen({ info, onNew }: { info: VideoInfo; onNew: () => void }) {
  const v = useVideo(info);
  const { mp3Kbps } = usePrefs();
  const { now, grabs } = v;
  const handle = /(?:x|twitter)\.com\/(\w+)\/status/.exec(info.webpageUrl)?.[1];
  const top = Math.max(0, ...info.qualities.map((q) => q.lines));

  const reply = (key: string, want: Want, title: string, hint: string, bytes: number | null, extra?: React.ReactNode) => {
    const g = grabs.get(key);
    const start = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="ep" onClick={() => press(g, start, stop)}>
        <Text title={title} hint={hint} grab={g} />
        {extra}
        <em>{size(bytes)}</em>
        <Act grab={g} onStart={start} onStop={stop} name={title} />
      </div>
    );
  };

  return (
    <div className="p x sc" data-s={now.phase}>
      <div className="x-col">
        <div className="x-back">
          <New onClick={onNew} />
        </div>
        <article className="x-post">
          <span className="av x-letter" aria-hidden="true">
            {[...(info.uploader || "X")][0].toUpperCase()}
          </span>
          <p className="el">
            <b>{info.uploader}</b> <span className="t3">{[handle ? `@${handle}` : "", day(info.details.uploadDate)].filter(Boolean).join(" · ")}</span>
          </p>
          <p className="cap selectable">{info.title}</p>
          <Two src={info.thumbnail} className="x-pic" grab={{ live: now.phase === "down", percent: now.percent }}>
            {now.phase === "down" ? (
              <div className="say on-pic">
                <Big percent={now.percent} />
              </div>
            ) : null}
          </Two>
          <p className={`x-under ${now.phase === "failed" ? "bad" : "t3"}`} role={now.phase === "failed" ? "alert" : undefined}>
            {now.phase === "down" ? (
              progressLine(v.label, now, v.total)
            ) : now.phase === "done" ? (
              <>
                {t("Saved.")} <Reveal path={now.path} />
              </>
            ) : now.phase === "failed" ? (
              split(t(now.error!)).join(" ")
            ) : (
              [info.duration > 0 ? formatDuration(info.duration) : "", top ? `${top}p` : ""].filter(Boolean).join(" · ")
            )}
          </p>
        </article>
        <div className="x-thread">
          {v.vids.map((q) => reply(q.key, q.want, q.height ? q.name : "MP4", q.word, q.bytes))}
          {reply(v.sound.key, v.sound.want, "MP3", `${mp3Kbps} kbps`, v.sound.bytes, <Kbps disabled={now.phase === "down"} unit="" />)}
          <ExtraRows v={v} />
        </div>
      </div>
    </div>
  );
}
