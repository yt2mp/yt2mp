/// History: one plain list, a small heading per day. A press fetches the
/// thing again.

import { PLATFORM_LABELS } from "@/lib/api";
import type { HistoryItem } from "@/lib/history";
import { getLang, t } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import StyleGlyph, { hasStyled } from "@/components/StyleGlyph";
import { TABS } from "@/components/SourceRail";
import { Ico, Pic } from "@/screens/kit";

function dayName(ms: number): string {
  const day = new Date(ms);
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const now = new Date();
  const ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - from) / 86_400_000);
  const word =
    ago < 2
      ? new Intl.RelativeTimeFormat(getLang(), { numeric: "auto" }).format(-ago, "day")
      : day.toLocaleDateString(getLang(), { weekday: ago < 7 ? "long" : undefined, day: "numeric", month: "long", year: day.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  return word.charAt(0).toLocaleUpperCase(getLang()) + word.slice(1);
}

const kind = (i: HistoryItem) => (i.format === "photo" ? t("Photo") : `${i.format.toUpperCase()}${i.quality ? ` ${i.quality}${i.format === "mp3" ? "" : "p"}` : ""}`);

export default function HistoryScreen({ history, onReplay, onRemove, onClear }: { history: HistoryItem[]; onReplay: (item: HistoryItem) => void; onRemove: (id: string) => void; onClear: () => void }) {
  const { historyThumbs, iconStyle } = usePrefs();
  const days = new Map<string, HistoryItem[]>();
  for (const i of history) {
    const d = dayName(i.at);
    days.set(d, [...(days.get(d) ?? []), i]);
  }
  return (
    <div className="p hist">
      <header className="hd">
        <h1>{t("History")}</h1>
        <i className="gr" />
        {history.length ? (
          <button type="button" className="nw t2" onClick={onClear}>
            {t("Clear all")}
          </button>
        ) : null}
      </header>
      {history.length === 0 ? <p className="t2 hist-none">{t("Nothing here yet. Your downloads show up in this list.")}</p> : null}
      <div className="sc">
        {[...days].map(([day, items]) => (
          <section key={day}>
            <h2 className="t3">{day}</h2>
            {items.map((i) => {
              const tab = TABS.find((x) => x.id === i.platform);
              return (
                <div key={i.id} className="hr">
                  <button type="button" className="again" title={t("Fetch again")} onClick={() => onReplay(i)}>
                    {historyThumbs ? <Pic src={i.thumbnail} className="th" /> : null}
                    <span className="el gr">{i.title}</span>
                    <span className="t3 what">{kind(i)}</span>
                    <span className="site" title={i.platform ? PLATFORM_LABELS[i.platform] : undefined}>
                      {tab ? tab.id === "other" && hasStyled(iconStyle, "other") ? <StyleGlyph style={iconStyle} name="other" size={16} /> : <tab.icon /> : null}
                    </span>
                    <time className="t3">{new Date(i.at).toLocaleTimeString(getLang(), { hour: "2-digit", minute: "2-digit" })}</time>
                  </button>
                  <button type="button" className="x" aria-label={`${t("Remove")}: ${i.title}`} onClick={() => onRemove(i.id)}>
                    <Ico n="stop" w={15} />
                  </button>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
