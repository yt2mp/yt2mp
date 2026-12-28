/// Beside an open page: the videos on it, or that they are locked. The page
/// keeps running, so it can still be started or scrolled.

import { useState } from "react";
import { useFind } from "@/lib/find";
import { t } from "@/lib/i18n";
import { hostName } from "@/lib/links";
import { useList } from "@/lib/list";
import { Ico, Pic } from "@/screens/kit";
import { Detail } from "@/screens/FindScreen";

export default function PageVideos({ live, onClose }: { live: { id: string; n: number }; onClose: () => void }) {
  const f = useFind(live);
  const l = useList(f.hits, { id: "", title: hostName(f.page) }, "mp4");
  const [at, setAt] = useState<string | null>(null);
  const cur = f.hits.find((h) => h.id === at) ?? f.hits[0];
  const site = hostName(f.page);
  return (
    <aside className="side">
      <div className="p find" data-s={l.now.phase}>
        <header>
          <h2>{f.phase === "searching" ? t("Looking for videos") : f.hits.length ? t(f.hits.length === 1 ? "1 video" : "{n} videos", { n: f.hits.length }) : f.phase === "locked" ? t("This one is locked") : t("No videos on that page.")}</h2>
          <button type="button" aria-label={t("Close")} onClick={onClose}>
            <Ico n="stop" />
          </button>
        </header>
        {f.phase === "searching" && !cur ? <i className="spin" /> : null}
        {f.phase === "locked" ? (
          <p className="t2">{t("{site} and services like it lock their videos, so they can't be downloaded here. Their own app can save some of them for offline.", { site })}</p>
        ) : f.phase === "error" ? (
          <p className="bad">{t(f.error)}</p>
        ) : f.phase === "done" && !cur ? (
          <p className="t2">{t("Start the video, then press Download again.")}</p>
        ) : null}
        {cur ? <Detail key={cur.id} hit={cur} l={l} active /> : null}
        {f.hits.length > 1 ? (
          <div className="sc rest">
            {f.hits.map((h) => (
              <div key={h.id} className={`fr ${h === cur ? "cur" : ""}`}>
                <button type="button" aria-pressed={h === cur} onClick={() => setAt(h.id)}>
                  <Pic src={h.thumbnail} className="th" />
                  <b className="el gr">{h.title}</b>
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
