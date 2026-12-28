/// AI: say what is in your head in plain words, and the video lands as a
/// picture made of the dots that were searching for it.

import { useEffect, useRef, useState } from "react";
import { formatDuration, type DownloadCodec, type SearchHit, type VideoInfo } from "@/lib/api";
import { hasCodecs } from "@/lib/choices";
import type { Want } from "@/lib/grabs";
import { isLive } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { savePrefs, usePrefs } from "@/lib/prefs";
import { useVideo } from "@/lib/video";
import Dots from "@/screens/Dots";
import { ExtraRows } from "@/screens/Extras";
import { Act, Big, Go, Ico, Kbps, Pic, press, progressLine, Reveal, size, useMenu, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";

const SAYS = ["Reading your request", "Searching YouTube for a match", "Choosing between the results", "Opening the video"];

/// One screen for all of it, so the dots are the same dots from start to end.
export default function AiScreen({ link, step, info, others, onOther, onAgain }: { link: LinkProps; step: number; info: VideoInfo | null; others: SearchHit[]; onOther: (hit: SearchHit) => void; onAgain: () => void }) {
  const { url: words, busy } = link;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!info && !busy) box.current?.focus();
  }, [info, busy]);

  // Told by the found video, since the dots outlive the switch to it.
  const [down, setDown] = useState<number | null>(null);
  return (
    <div className={`p ai ${info ? "found" : ""}`} data-s={busy ? "fetch" : info ? "ready" : "empty"}>
      <Dots state={busy ? "storm" : !info ? "ball" : down === null ? "picture" : "down"} src={info?.thumbnail} percent={down ?? 0} />
      <div className={`aig ${busy ? "hot" : ""}`} aria-hidden="true" />
      <div className={`aig line ${busy ? "hot" : ""}`} aria-hidden="true" />
      {info ? <Found key={info.id} info={info} words={words} others={others} onOther={onOther} onAgain={onAgain} onDown={setDown} /> : null}
      {info ? null : (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) link.onSubmit();
        }}
      >
        {busy ? (
          <>
            <h1>{words}</h1>
            <p className="shine" role="status">
              {t(SAYS[Math.min(step, SAYS.length - 1)])}
            </p>
          </>
        ) : (
          <>
            <textarea
              ref={box}
              rows={1}
              maxLength={300}
              spellCheck={false}
              aria-label={t("Describe it")}
              placeholder={t("What are you thinking of?")}
              value={words}
              onChange={(e) => link.onUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey) return;
                e.preventDefault();
                e.currentTarget.form!.requestSubmit();
              }}
            />
            <p className="t3">{t("A line of the lyrics, a scene, a mood. Any language.")}</p>
          </>
        )}
        <span className="rb">
          <Go busy={busy}>{t("Find it")}</Go>
        </span>
      </form>
      )}
    </div>
  );
}

function Found({ info, words, others, onOther, onAgain, onDown }: { info: VideoInfo; words: string; others: SearchHit[]; onOther: (hit: SearchHit) => void; onAgain: () => void; onDown: (percent: number | null) => void }) {
  const v = useVideo(info);
  const { videoCodec } = usePrefs();
  const menu = useMenu();
  const { now, grabs } = v;
  const loose = now.phase === "down" ? now.percent : null;
  useEffect(() => {
    onDown(loose);
    return () => onDown(null);
  }, [loose, onDown]);
  const row = (key: string, want: Want, name: string, title: React.ReactNode, bytes: number | null) => {
    const g = grabs.get(key);
    const start = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="ep" onClick={() => press(g, start, stop)}>
        <span className="gr">{title}</span>
        <em>{size(bytes)}</em>
        <Act grab={g} onStart={start} onStop={stop} name={name} />
        <i className="ln" style={{ width: isLive(g) ? `${g.percent}%` : 0 }} />
      </div>
    );
  };
  return (
    <div data-s={now.phase} className="ai-found" style={{ "--p": `${now.percent}%` } as React.CSSProperties}>
      <Pic src={info.thumbnail} className="ai-pic" />
      <div className="ai-shade" />
      <div className="ai-text">
        <div>
          <p className="t2 asked">{words}</p>
          <button type="button" className="nw lk" onClick={onAgain}>
            {t("Not it? Change the words")}
          </button>
          {/* Not over a running download: switching would leave it unseen. */}
          {others.length && now.phase !== "down" ? (
            <div className="ai-or">
              <small className="t3">{t("Or did you mean")}</small>
              {others.map((o) => (
                <button key={o.id} type="button" className="el" title={`${o.title} · ${o.channel}`} onClick={() => onOther(o)}>
                  {o.title} <span className="t3">{o.channel}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div>
          <div className="ai-head">
            {now.phase === "down" ? (
              <>
                <Big percent={now.percent} />
                <p className="t2">{progressLine(v.label, now, v.total)}</p>
              </>
            ) : now.phase === "failed" ? (
              <Failed error={now.error!} />
            ) : (
              <>
                {now.phase === "done" ? null : <p className="t2 it">{t("Found it")}</p>}
                <h1 title={info.title}>{now.phase === "done" ? t("Saved.") : info.title}</h1>
                <p className="t2">{now.phase === "done" ? <Reveal path={now.path} /> : [info.uploader, info.duration > 0 ? formatDuration(info.duration) : ""].filter(Boolean).join(" · ")}</p>
              </>
            )}
          </div>
          <div className="ai-cols">
            <b>{t("Video")}</b>
            {hasCodecs(info) ? (
              <span role="radiogroup" aria-label={t("Video format")}>
                {(["h264", "av1"] as DownloadCodec[]).map((c) => (
                  <button key={c} type="button" role="radio" className="un" aria-checked={videoCodec === c} onClick={() => savePrefs({ videoCodec: c })}>
                    {c === "av1" ? "AV1" : "H.264"}
                  </button>
                ))}
              </span>
            ) : null}
          </div>
          {/* A new key per format: the rows come in again, so the change shows. */}
          <div key={videoCodec} className="swap">
          {v.vids.map((q) =>
            row(
              q.key,
              q.want,
              q.name,
              <>
                <b>{q.name}</b> <span className="t3">{q.tag}</span>
              </>,
              q.bytes
            )
          )}
          </div>
          {row(
            v.sound.key,
            v.sound.want,
            "MP3",
            <span className="mp3">
              <b>MP3</b>
              <Kbps disabled={now.phase === "down"} />
            </span>,
            v.sound.bytes
          )}
          <div className="menu left" ref={menu.box}>
            <button type="button" className="nw t2" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              {t("Extras")}
              <Ico n="more" />
            </button>
            {menu.open ? (
              <div className="drop up sm sc">
                <ExtraRows v={v} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
