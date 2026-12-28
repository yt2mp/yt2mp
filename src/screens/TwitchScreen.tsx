/// Twitch in theatre mode: the stream on the left, and where the chat would
/// be, what it can be saved as. Streams run for hours, so the big number says
/// how long is left, over a timeline cut into the stream's chapters.

import { formatDuration, type VideoInfo } from "@/lib/api";
import type { Want } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { useVideo } from "@/lib/video";
import { ExtraRows } from "@/screens/Extras";
import { Act, Big, Ico, Kbps, LinkField, New, press, progressLine, Reveal, size, Two, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";
import { day } from "@/screens/XScreen";

export function TwitchStart(props: LinkProps) {
  return (
    <div className="p twi" data-s={props.busy ? "fetch" : "empty"}>
      <div className="twi-l">
        <div className="twi-pic sk">
          <Ico n="play" w={54} />
        </div>
        <div className="twi-text">
          <h1>{t("Whole streams, or just a clip.")}</h1>
        </div>
      </div>
      <div className="twi-r">
        <h2>{t("Stream or clip")}</h2>
        <div className="twi-chat" aria-hidden="true">
          {[150, 200, 120, 180, 90, 170].map((w) => (
            <i key={w} className="sk" style={{ width: w }} />
          ))}
        </div>
        <LinkField {...props} placeholder={t("{site} link", { site: "Twitch" })} />
      </div>
    </div>
  );
}

export default function TwitchScreen({ info, onNew }: { info: VideoInfo; onNew: () => void }) {
  const v = useVideo(info);
  const { now, grabs } = v;
  const eta = now.running?.transfer?.eta ?? 0;
  const chapters = info.details.chapters;
  const length = info.duration || 1;
  const parts = chapters.length > 1 ? chapters.map((c, i) => ({ ...c, long: Math.max(1, (chapters[i + 1]?.start ?? length) - c.start) })) : [{ title: "", start: 0, long: length }];
  const reached = now.phase === "done" ? length : now.phase === "down" ? (length * now.percent) / 100 : 0;

  const row = (key: string, want: Want, title: string, bytes: number | null) => {
    const g = grabs.get(key);
    const start = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="ep" onClick={() => press(g, start, stop)}>
        <span className="d">
          <b>{title}</b>
          <span>{size(bytes)}</span>
        </span>
        <Act grab={g} onStart={start} onStop={stop} name={title} />
        <i className="ln" style={{ width: g.at === "running" ? `${g.percent}%` : 0 }} />
      </div>
    );
  };

  return (
    <div className="p twi" data-s={now.phase}>
      <div className="twi-l">
        <Two src={info.thumbnail} className="twi-pic" grab={{ live: now.phase === "down", percent: now.percent }}>
          <div className="fade top" />
          <div className="on-pic back">
            <New onClick={onNew} />
          </div>
        </Two>
        <div className="twi-text">
          {now.phase === "down" ? (
            <>
              {eta > 90 ? (
                <div className="big">
                  <span>{Math.ceil(eta / 60)}</span>
                  <small>{t("min left")}</small>
                </div>
              ) : (
                <Big percent={now.percent} />
              )}
              <p className="t2 under">{`${Math.floor(now.percent)}% · ${progressLine(v.label, now, v.total, eta <= 90)}`}</p>
            </>
          ) : now.phase === "done" ? (
            <>
              <h1>{t("Saved.")}</h1>
              <Reveal path={now.path} />
            </>
          ) : now.phase === "failed" ? (
            <Failed error={now.error!} />
          ) : (
            <>
              <h1 className="selectable">{info.title}</h1>
              <p className="twi-who">
                <b>{info.uploader}</b>
                <span className="t3">{[info.duration > 0 ? formatDuration(info.duration) : "", day(info.details.uploadDate)].filter(Boolean).join(" · ")}</span>
              </p>
            </>
          )}
        </div>
        <div className="twi-time">
          {chapters.length > 1 ? (
            <p>
              <b>{t("Chapters")}</b>
              <span className="t3">{chapters.length}</span>
            </p>
          ) : null}
          <div className="tline">
            {parts.map((c) => (
              <i key={c.start} title={c.title} style={{ flex: c.long, "--q": `${Math.max(0, Math.min(1, (reached - c.start) / c.long)) * 100}%` } as React.CSSProperties} />
            ))}
          </div>
          {chapters.length > 1 ? (
            <div className="names">
              {chapters.map((c) => (
                <span key={c.start}>
                  <span className="t3">{formatDuration(c.start)}</span> {c.title}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="twi-r sc">
        <h2>{t("Save this stream")}</h2>
        {v.vids.map((q, i) => row(q.key, q.want, q.height ? (i ? q.name : `${q.name} · ${t("Best")}`) : "MP4", q.bytes))}
        {row(v.sound.key, v.sound.want, "MP3", v.sound.bytes)}
        <Kbps disabled={now.phase === "down"} />
        <div className="sm">
          <ExtraRows v={v} />
        </div>
      </div>
    </div>
  );
}
