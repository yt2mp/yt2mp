/// The rows under "Extras", the same on every site.

import type { Extra } from "@/lib/extras";
import { isLive, type Grab } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { askQr } from "@/lib/qr";
import type { Video } from "@/lib/video";
import { Act, Ico, press, size } from "@/screens/kit";

/// Original sound, subtitles, picture, texts, and all of them together.
export function ExtraRows({ v }: { v: Video }) {
  const x = v.extras;
  const row = (e: Pick<Extra, "key" | "label" | "hint">, start: () => void, control?: React.ReactNode) => {
    const g = x.get(e.key);
    return (
      <Row key={e.key} grab={g} name={e.label} onStart={start} onStop={() => {}}>
        <Text title={e.label} hint={e.hint} grab={g} />
        {control}
      </Row>
    );
  };
  return (
    <>
      {v.orig.map((o) => {
        const g = v.grabs.get(o.key);
        return (
          <Row key={o.key} grab={g} name={o.name} onStart={() => v.grabs.start(o.key, o.want)} onStop={() => v.grabs.stop(o.key)}>
            <Text title={o.name} hint={t("Original sound, nothing re-encoded")} grab={g} />
            <em>{size(o.bytes)}</em>
          </Row>
        );
      })}
      {x.sub
        ? row(
            x.sub,
            () => void x.save(x.sub!),
            <select className="pick" aria-label={t("Subtitle language")} value={x.lang} onClick={(e) => e.stopPropagation()} onChange={(e) => x.setLang(e.target.value)}>
              {x.subs.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          )
        : null}
      {x.allSubs && x.subs.length > 1 ? row({ ...x.allSubs, label: t("Subtitles in every language"), hint: `${x.subs.length}, SRT` }, () => void x.save(x.allSubs!)) : null}
      {x.list.map((e) => row(e, () => void x.save(e)))}
      {row({ key: "all", label: t("Save all extras"), hint: t("Everything above except the sound, in one folder") }, () => void x.saveAll())}
      <div className="ep" onClick={() => askQr(v.info.sourceUrl ?? v.info.webpageUrl, v.info.title)}>
        <span className="d">
          <b>{t("QR code")}</b>
          <span>{t("Opens the link on a phone")}</span>
        </span>
        <button type="button" className="ic" aria-label={t("QR code")}>
          <Ico n="fwd" />
        </button>
      </div>
    </>
  );
}

export const Text = ({ title, hint, grab }: { title: string; hint: string; grab: Grab }) => (
  <span className="d">
    <b>{title}</b>
    <span className={grab.at === "failed" ? "bad" : ""}>{grab.error ? t(grab.error) : hint}</span>
  </span>
);

/// One row of the list. The whole row is the button; the round one says what
/// a press does and is what the keyboard reaches.
export function Row({ grab, name, onStart, onStop, children }: { grab: Grab; name: string; onStart: () => void; onStop: () => void; children: React.ReactNode }) {
  return (
    <div className={`ep ${isLive(grab) ? "run" : ""}`} onClick={() => press(grab, onStart, onStop)}>
      {children}
      <Act grab={grab} onStart={onStart} onStop={onStop} name={name} />
      <i className="ln" style={{ width: isLive(grab) ? `${grab.percent}%` : 0 }} />
    </div>
  );
}
