/// YouTube, and any single link without a screen of its own: the picture on
/// top, and under it one row per thing it can be saved as, the way a series
/// lists its episodes.

import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { formatDuration, PLATFORM_LABELS, type VideoInfo } from "@/lib/api";
import { hasCodecs } from "@/lib/choices";
import type { Want } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { savePrefs, usePrefs } from "@/lib/prefs";
import { useVideo } from "@/lib/video";
import { ExtraRows, Row, Text } from "@/screens/Extras";
import { Big, Ico, LinkField, New, Pic, progressLine, Reveal, size, useMenu, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";

type TabKey = "video" | "mp3" | "extras";

export function Start(props: LinkProps) {
  return (
    <div className="p start">
      <h1>{t("Paste a link.")}</h1>
      <p>{t("A video, a playlist, or several links at once.")}</p>
      <LinkField {...props} placeholder={t("Video or playlist link")} />
    </div>
  );
}

export default function VideoScreen({ info, onNew, back }: { info: VideoInfo; onNew: () => void; back?: string }) {
  const { videoCodec } = usePrefs();
  const [tab, setTab] = useState<TabKey>("video");
  const [playing, setPlaying] = useState(false);
  const menu = useMenu();
  const v = useVideo(info);
  const { grabs, now } = v;

  const words = {
    320: [t("Biggest"), t("Hardly better than 192, the source is already compressed")],
    192: [t("Good for nearly everything"), t("Phone, car, headphones")],
    128: [t("Small"), t("Talks and long recordings")],
  };

  const row = (k: string, want: Want, left: React.ReactNode, title: string, hint: string, bytes: number | null) => {
    const g = grabs.get(k);
    const start = () => grabs.start(k, want);
    return (
      <Row key={k} grab={g} name={title} onStart={start} onStop={() => grabs.stop(k)}>
        {left}
        <Text title={title} hint={hint} grab={g} />
        <em>{size(bytes)}</em>
      </Row>
    );
  };
  const page = info.sourceUrl ?? info.webpageUrl;
  const top = Math.max(0, ...info.qualities.map((q) => q.lines));

  return (
    <div className="p lo sc" data-s={now.phase} style={{ "--p": `${now.percent}%` } as React.CSSProperties}>
      <div className="hero">
        <Pic src={info.thumbnail} className="gray" />
        <Pic src={info.thumbnail} className="color" />
        <i className="edge" />
        <div className="shade" />
        <div className="tops">
          <New onClick={onNew}>{back}</New>
          {info.canEmbed ? (
            <button type="button" className="nw" onClick={() => setPlaying(true)}>
              <Ico n="play" />
              {t("Preview")}
            </button>
          ) : page ? (
            <button type="button" className="nw" onClick={() => void openUrl(page)}>
              {t("Open on {site}", { site: info.platform === "other" ? t("the site") : PLATFORM_LABELS[info.platform] })}
            </button>
          ) : null}
        </div>
        <div className="head">
          {now.phase === "down" ? (
            <>
              <Big percent={now.percent} />
              <div className="meta">{progressLine(v.label, now, v.total)}</div>
            </>
          ) : now.phase === "done" ? (
            <>
              <h1>{t("Saved.")}</h1>
              <div className="meta">
                {v.label}
                <Reveal path={now.path} />
              </div>
            </>
          ) : now.phase === "failed" ? (
            <Failed error={now.error!} />
          ) : (
            <>
              <h1 title={info.title}>{info.title}</h1>
              <div className="meta">
                <span>{info.uploader}</span>
                {info.duration > 0 ? <span>{formatDuration(info.duration)}</span> : null}
                {info.details.uploadDate ? <span>{info.details.uploadDate.slice(0, 4)}</span> : null}
                {top ? <s>{top}p</s> : null}
                {info.details.subtitles.length ? <s>CC</s> : null}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="tabs" role="tablist">
        {(["video", "mp3", "extras"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="t" onClick={() => setTab(k)}>
            {k === "video" ? t("Video") : k === "mp3" ? "MP3" : t("Extras")}
          </button>
        ))}
        {tab === "video" && hasCodecs(info) ? (
          <div className="menu" ref={menu.box}>
            <button type="button" className="season" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              {videoCodec === "av1" ? "AV1" : "H.264"}
              <Ico n="more" w={16} />
            </button>
            {menu.open ? (
              <div className="drop" role="radiogroup" aria-label={t("Video format")}>
                {(
                  [
                    ["h264", "H.264", t("Plays on every device")],
                    ["av1", "AV1", t("Newer and smaller. Older PCs may stutter or need an add-on")],
                  ] as const
                ).map(([id, name, hint]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={videoCodec === id}
                    onClick={() => {
                      savePrefs({ videoCodec: id });
                      menu.setOpen(false);
                    }}
                  >
                    {name}
                    <small>{hint}</small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div key={tab === "video" ? videoCodec : tab} className="list swap" role="tabpanel">
        {tab === "video"
          ? v.vids.map((q) =>
              row(
                q.key,
                q.want,
                <span className="n">
                  {q.height || "MP4"}
                  {q.height ? <small>p</small> : null}
                </span>,
                q.word,
                q.hint,
                q.bytes
              )
            )
          : tab === "mp3"
            ? v.sounds.map((s) =>
                row(
                  s.key,
                  s.want,
                  <span className="n">
                    {s.kbps}
                    <small>kbps</small>
                  </span>,
                  words[s.kbps][0],
                  words[s.kbps][1],
                  s.bytes
                )
              )
            : null}
        {tab === "extras" ? (
          <div className="sm">
            <ExtraRows v={v} />
          </div>
        ) : null}
      </div>

      {playing ? (
        <div className="player">
          <New onClick={() => setPlaying(false)}>{t("Back")}</New>
          <iframe src={`https://www.youtube.com/embed/${info.id}?autoplay=1&rel=0`} title={info.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
        </div>
      ) : null}
    </div>
  );
}
