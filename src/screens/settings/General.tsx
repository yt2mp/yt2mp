import { useState } from "react";
import { getLang, LANGS, t, type Lang } from "@/lib/i18n";
import { resetPrefs, savePrefs, usePrefs } from "@/lib/prefs";
import type { ThemePref } from "@/lib/theme";
import { TABS } from "@/components/SourceRail";
import { Ico, useMenu } from "@/screens/kit";
import { Btn, Line, PrefLine } from "@/screens/settings/parts";

const files = import.meta.glob<string>("@/assets/flags/*.svg", { eager: true, query: "?url", import: "default" });
const flag = (code: Lang) => Object.entries(files).find(([path]) => path.endsWith(`/${code}.svg`))?.[1];

const Flag = ({ code }: { code: Lang }) => <img className="flag" src={flag(code)} alt="" width={20} height={20} />;

export default function General({ theme, onTheme }: { theme: ThemePref; onTheme: (t: ThemePref) => void }) {
  const { language, startTab } = usePrefs();
  const menu = useMenu();
  const [sure, setSure] = useState(false);
  const now = LANGS.find(([code]) => code === getLang())!;
  const pick = (code: Lang | "") => {
    savePrefs({ language: code });
    menu.setOpen(false);
  };
  return (
    <>
      <Line name={t("Language")}>
        <div className="menu" ref={menu.box}>
          <Btn aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
            <Flag code={now[0]} />
            {now[1]}
            <Ico n="more" w={16} />
          </Btn>
          <div className={`lgs ${menu.open ? "open" : ""}`} inert={!menu.open} role="listbox" aria-label={t("Language")}>
              <button type="button" role="option" aria-selected={!language} onClick={() => pick("")}>
                {t("Same as computer")}
                {language ? null : <Ico n="ok" />}
              </button>
              {LANGS.map(([code, name], i) => (
                <button key={code} type="button" role="option" aria-selected={language === code} lang={code} style={{ "--i": i + 1 } as React.CSSProperties} onClick={() => pick(code)}>
                  <Flag code={code} />
                  <span className="gr">{name}</span>
                  {language === code ? <Ico n="ok" /> : null}
                </button>
              ))}
          </div>
        </div>
      </Line>
      <div className="s2r stack">
        <b>{t("Theme")}</b>
        <div className="thms">
          {(
            [
              ["light", "Light"],
              ["dark", "Dark"],
              ["system", "Same as computer"],
            ] as const
          ).map(([id, name]) => (
            <button key={id} type="button" className="thm" aria-pressed={theme === id} onClick={() => onTheme(id)}>
              <span className={`tw ${id}`}>
                <i />
                <u />
                <u />
                <u />
              </span>
              {t(name)}
            </button>
          ))}
        </div>
      </div>
      <div className="s2r stack">
        <b>{t("Open on")}</b>
        <div className="sts">
          {TABS.filter((x) => x.id !== "history").map((x) => (
            <button key={x.id} type="button" className="st1" title={t(x.label)} aria-label={t(x.label)} aria-pressed={startTab === x.id} onClick={() => savePrefs({ startTab: x.id })}>
              <x.icon />
            </button>
          ))}
        </div>
      </div>
      <PrefLine name="Keep running when closed" hint="Stays beside the clock, so downloads finish" pref="closeToTray" />
      <PrefLine name="Tell me when a download finishes" pref="notifyWhenDone" />
      <Line name={t("Reset all settings")} hint={sure ? t("Your downloads and history stay.") : undefined}>
        {sure ? <Btn onClick={() => setSure(false)}>{t("Keep them")}</Btn> : null}
        <Btn
          main={sure}
          onClick={() => {
            if (sure) resetPrefs();
            setSure(!sure);
          }}
        >
          {t("Reset")}
        </Btn>
      </Line>
    </>
  );
}
