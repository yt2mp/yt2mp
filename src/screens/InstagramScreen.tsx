/// Instagram. The start is always the same, since nobody can tell what a link
/// is before reading it; then a reel, a post and a story each open as their
/// own screen.

import { useEffect, useState } from "react";
import { formatDuration, type Post, type VideoInfo } from "@/lib/api";
import { IDLE, isLive, type Want } from "@/lib/grabs";
import { getLang, t } from "@/lib/i18n";
import { trackWant, useList } from "@/lib/list";
import { postTracks, sizeName, soundTrack } from "@/lib/post";
import { useVideo } from "@/lib/video";
import { ExtraRows } from "@/screens/Extras";
import { Act, Big, Check, FolderCheck, Go, Ico, Kbps, LinkField, New, Pic, press, progressLine, Reveal, size, Two, useMenu, type LinkProps } from "@/screens/kit";
import { Failed } from "@/screens/Trouble";

export function InstagramStart(props: LinkProps) {
  return (
    <div className="p ig-start" data-s={props.busy ? "fetch" : "empty"}>
      <div className="ig-kinds" aria-hidden="true">
        <div>
          <div className="sk">
            <Ico n="play" w={34} />
          </div>
          <p className="t3">{t("Reel")}</p>
        </div>
        <div>
          <div className="sk wide">
            <span className="dots">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <p className="t3">{t("Post")}</p>
        </div>
        <div>
          <div className="sk">
            <span className="sg">
              <i />
              <i />
              <i />
            </span>
          </div>
          <p className="t3">{t("Story")}</p>
        </div>
      </div>
      <h1>{t("Any Instagram link.")}</h1>
      <LinkField {...props} placeholder={t("{site} link", { site: "Instagram" })} />
    </div>
  );
}

const Who = ({ name, avatar, line, ring = true }: { name: string; avatar?: string; line: string; ring?: boolean }) => (
  <div className="who">
    {avatar ? (
      <span className={ring ? "ring" : "ring none"}>
        <Pic src={avatar} className="av" />
      </span>
    ) : null}
    <span className="gr">
      <b className="el">{name}</b>
      <span className="t3">{line}</span>
    </span>
  </div>
);

/// A reel: the video in the middle, whose it is on the left, the buttons on
/// the right.
export function ReelScreen({ info, onNew }: { info: VideoInfo; onNew: () => void }) {
  const v = useVideo(info);
  const { now, grabs } = v;
  const menu = useMenu();
  const line = (key: string, want: Want, icon: "video" | "note", title: string, hint: string) => {
    const g = grabs.get(key);
    const start = () => grabs.start(key, want);
    const stop = () => grabs.stop(key);
    return (
      <div key={key} className="tt-row" onClick={() => press(g, start, stop)}>
        <Act grab={g} onStart={start} onStop={stop} name={title} idle={icon} />
        <span className="gr">
          <b>{title}</b>
          <span className="t3">{hint}</span>
        </span>
      </div>
    );
  };
  return (
    <div className="p reel" data-s={now.phase}>
      <div className="reel-l">
        <New onClick={onNew} />
        <i className="gr" />
        <Who name={info.uploader} line={info.duration > 0 ? formatDuration(info.duration) : ""} />
        <p className="cap selectable">{info.title}</p>
      </div>
      <Two src={info.thumbnail} className="reel-pic" grab={{ live: now.phase === "down", percent: now.percent }}>
        {now.phase === "ready" ? null : (
          <>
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
              ) : (
                <Failed error={now.error!} />
              )}
            </div>
          </>
        )}
      </Two>
      <div className="reel-r">
        <i className="gr" />
        {v.vids.map((q) => line(q.key, q.want, "video", q.height ? q.name : "MP4", size(q.bytes)))}
        {line(v.sound.key, v.sound.want, "note", "MP3", size(v.sound.bytes))}
        <Kbps disabled={now.phase === "down"} unit="" />
        <div className="menu" ref={menu.box}>
          <button type="button" className="nw" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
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
  );
}

/// A post: its pictures and videos to flip through, and beside them the list
/// of which ones to keep.
export function PostScreen({ post, onNew }: { post: Post; onNew: () => void }) {
  const [soundOnly, setSoundOnly] = useState(false);
  const [at, setAt] = useState(0);
  const all = postTracks(post);
  const movies = all.filter((e) => !e.photo);
  const rows = soundOnly ? movies : all;
  const l = useList(rows, { id: post.id, title: rows.length ? (post.caption ? all[0].title.replace(/ 1$/, "") : post.owner) : post.owner }, soundOnly ? "mp3" : "mp4");
  const { now } = l;
  const photos = all.length - movies.length;
  const music = soundTrack(post);
  const musicKey = `${post.id}-sound/mp3`;
  const playMusic = () => l.grabs.start(musicKey, trackWant(music!, "mp3"));
  const go = (i: number) => setAt(Math.max(0, Math.min(all.length - 1, i)));

  const busy = l.running ? all.findIndex((e) => l.get(e).at === "running") : -1;
  useEffect(() => {
    if (busy >= 0) setAt(busy);
  }, [busy]);

  const kinds = [
    movies.length ? (movies.length === 1 ? t("1 video") : t("{n} videos", { n: movies.length })) : "",
    photos ? (photos === 1 ? t("1 photo") : t("{n} photos", { n: photos })) : "",
  ].filter(Boolean);
  const n = l.picked.length;

  return (
    <div className="p post" data-s={now.phase}>
      <div className="post-l">
        <div className="reelstrip" data-strip style={{ transform: `translateX(${-at * 100}%)` }}>
          {all.map((e, i) => {
            const g = l.get(e);
            return (
              <Two key={e.id} src={Math.abs(i - at) < 3 ? e.thumbnail : undefined} grab={{ live: isLive(g), percent: g.percent }}>
                {e.photo ? null : (
                  <span className="mark">
                    <Ico n="video" w={22} />
                  </span>
                )}
              </Two>
            );
          })}
        </div>
        <div className="fade top" />
        <div className="on-pic back">
          <New onClick={onNew} />
        </div>
        {all.length > 1 ? (
          <div className="on-pic">
            <button type="button" className="ic prev" aria-label={t("Previous")} disabled={at === 0} onClick={() => go(at - 1)}>
              <Ico n="back" />
            </button>
            <button type="button" className="ic next" aria-label={t("Next")} disabled={at === all.length - 1} onClick={() => go(at + 1)}>
              <Ico n="fwd" />
            </button>
          </div>
        ) : null}
        {now.phase === "ready" ? null : (
          <>
            <div className="fade" />
            <div className="say on-pic">
              {now.phase === "down" ? (
                <Big percent={now.percent} />
              ) : now.phase === "done" ? (
                <>
                  <h1>{t("Saved.")}</h1>
                  <Reveal path={now.path} />
                </>
              ) : (
                <Failed error={now.error!} />
              )}
            </div>
          </>
        )}
        {all.length > 1 && all.length <= 20 ? (
          <span className="dots" aria-hidden="true">
            {all.map((e, i) => (
              <i key={e.id} className={i === at ? "on" : ""} />
            ))}
          </span>
        ) : null}
      </div>

      <div className="post-r">
        <Who name={post.owner} avatar={post.avatar} line={kinds.join(", ")} ring={post.site === "instagram"} />
        {post.caption ? <p className="cap sc selectable">{post.caption}</p> : null}
        {rows.length > 1 ? (
          <Check on={n === rows.length} onClick={l.toggleAll} disabled={l.running}>
            {t("Select all")}
          </Check>
        ) : null}
        <div className="post-list sc">
          {rows.map((e) => {
            const i = all.indexOf(all.find((x) => x.id === e.id)!);
            const g = l.get(e);
            const item = post.items[i];
            return (
              <div key={e.id} className={`post-row ${l.isOn(e) ? "" : "off"} ${i === at ? "at" : ""}`} onClick={() => go(i)}>
                {rows.length > 1 ? <Check on={l.isOn(e)} onClick={() => l.toggle(e)} disabled={l.running} label={`${item.video ? t("Video") : t("Photo")} ${i + 1}`} /> : null}
                <Pic src={e.thumbnail} />
                <span className="gr el">
                  {item.video ? t("Video") : t("Photo")} <span className="t3">{soundOnly ? formatDuration(e.duration) : sizeName(item)}</span>
                </span>
                {isLive(g) && g.percent > 0 ? <span className="t2">{Math.floor(g.percent)}%</span> : null}
                <Act grab={g} onStart={() => l.start(e)} onStop={() => l.stop(e)} name={`${item.video ? t("Video") : t("Photo")} ${i + 1}`} />
              </div>
            );
          })}
          {music ? (
            <div className="post-row still">
              <Pic src={music.thumbnail} />
              <span className="gr el">
                {t("Sound")} <span className="t3">{music.duration > 0 ? formatDuration(music.duration) : "MP3"}</span>
              </span>
              <Act grab={l.grabs.get(musicKey)} onStart={playMusic} onStop={() => l.grabs.stop(musicKey)} name="MP3" idle="note" />
            </div>
          ) : null}
        </div>
        <div className="post-opts">
          {rows.length > 1 ? <FolderCheck disabled={l.running} /> : <i />}
          {movies.length ? (
            <Check on={soundOnly} onClick={() => setSoundOnly(!soundOnly)} disabled={l.running}>
              {t("Sound only")}
            </Check>
          ) : null}
        </div>
        {soundOnly ? (
          <div className="post-opts">
            <span>MP3</span>
            <Kbps disabled={l.running} />
          </div>
        ) : null}
        <Go type="button" disabled={!l.running && n === 0} onClick={() => (l.running ? l.stopAll() : l.failed.length ? void l.retry() : rows.length === 1 ? l.start(rows[0]) : void l.startPicked())}>
          {l.running
            ? t("Stop")
            : l.failed.length
              ? t("Try the failed ones again ({n})", { n: l.failed.length })
              : rows.length === 1
                ? t("Save")
                : n === rows.length
                  ? t("Save all {n}", { n })
                  : t("Save {n}", { n })}
        </Go>
      </div>
    </div>
  );
}

/// How long ago a story went up: "3 hours ago", in the reader's language.
export function ago(seconds: number, now = Date.now()): string {
  if (!seconds) return "";
  const min = Math.max(0, Math.round((now / 1000 - seconds) / 60));
  const say = new Intl.RelativeTimeFormat(getLang(), { numeric: "auto" });
  return min < 60 ? say.format(-min, "minute") : min < 1440 ? say.format(-Math.round(min / 60), "hour") : say.format(-Math.round(min / 1440), "day");
}

/// A story: cards one behind the other, with the lines on top that fill as
/// each one is saved.
export function StoryScreen({ post, onNew }: { post: Post; onNew: () => void }) {
  const tracks = postTracks(post);
  const l = useList(tracks, { id: post.id, title: post.owner }, "mp4");
  const { now, grabs } = l;
  const [at, setAt] = useState(0);
  const cur = tracks[at];
  const item = post.items[at];
  const many = tracks.length > 1;
  const all = l.running && many;

  const busy = all ? tracks.findIndex((e) => l.get(e).at === "running") : -1;
  useEffect(() => {
    if (busy >= 0) setAt(busy);
  }, [busy]);

  const sound = `${cur.id}/mp3`;
  const cell = (title: string, hint: string, act: React.ReactNode, extra?: React.ReactNode) => (
    <div>
      <div className="fx">
        <span className="gr">
          <b>{title}</b>
          <span className="t2">{hint}</span>
        </span>
        {act}
      </div>
      {extra}
    </div>
  );
  return (
    <div className="p story" data-s={now.phase}>
      <div className="story-back">
        <New onClick={onNew} />
      </div>
      <div className="story-cards">
        {tracks.map((e, i) => {
          const d = i - at;
          const a = Math.abs(d);
          if (a > 3) return null;
          const g = l.get(e);
          const mp3 = grabs.get(`${e.id}/mp3`);
          const show = isLive(mp3) ? mp3 : g;
          return (
            <div key={e.id} className="st" style={{ transform: `translateX(${d ? Math.sign(d) * (82 + (a - 1) * 59) : 0}%) scale(${d ? 0.56 : 1})`, opacity: a > 2 ? 0 : 1, zIndex: 5 - a }} onClick={() => setAt(i)}>
              <Two src={e.thumbnail} className="full" grab={{ live: !d && isLive(show), percent: show.percent }} />
              {d ? (
                <i className="dim" />
              ) : (
                <>
                  <div className="fade top" />
                  <div className="on-pic st-top">
                    <div className="sg">
                      {tracks.map((x) => (
                        <i key={x.id} style={{ "--q": `${l.get(x).percent}%` } as React.CSSProperties} />
                      ))}
                    </div>
                    <Who name={post.owner} avatar={post.avatar} line={ago(item.taken)} />
                  </div>
                  {now.phase === "ready" ? null : (
                    <>
                      <div className="fade" />
                      <div className="say on-pic">
                        {now.phase === "down" ? (
                          <Big percent={now.percent} />
                        ) : now.phase === "done" ? (
                          <>
                            <h1>{t("Saved.")}</h1>
                            <Reveal path={now.path} />
                          </>
                        ) : (
                          <Failed error={now.error!} />
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="cols">
        {cell(
          `${item.video ? t("Video") : t("Photo")}${many ? ` ${at + 1}` : ""}`,
          [sizeName(item), item.duration > 0 ? formatDuration(item.duration) : ""].filter(Boolean).join(" · "),
          <Act grab={l.get(cur)} onStart={() => l.start(cur)} onStop={() => l.stop(cur)} name={item.video ? t("Video") : t("Photo")} />
        )}
        {item.video
          ? cell(
              `MP3${many ? ` ${at + 1}` : ""}`,
              t("Sound only"),
              <Act grab={grabs.get(sound)} onStart={() => grabs.start(sound, trackWant(cur, "mp3"))} onStop={() => grabs.stop(sound)} name="MP3" />,
              <Kbps disabled={now.phase === "down"} />
            )
          : null}
        {many
          ? cell(
              t("All {n}", { n: tracks.length }),
              t("The whole story"),
              <Act
                grab={{ ...IDLE, at: all ? "running" : l.failed.length ? "failed" : "idle" }}
                onStart={() => void (l.failed.length ? l.retry() : l.startPicked())}
                onStop={l.stopAll}
                name={t("All {n}", { n: tracks.length })}
              />,
              <FolderCheck disabled={all} />
            )
          : null}
      </div>
    </div>
  );
}
