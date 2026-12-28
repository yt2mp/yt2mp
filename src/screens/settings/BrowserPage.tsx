import { useState } from "react";
import { BROWSER, clearBrowsingData } from "@/lib/browser";
import { clearHistory } from "@/lib/history";
import { t } from "@/lib/i18n";
import { savePrefs, usePrefs } from "@/lib/prefs";
import { Btn, Line, Pick, PrefLine } from "@/screens/settings/parts";

export default function BrowserPage() {
  const { searchEngine, historyKeep } = usePrefs();
  const [gone, setGone] = useState({ history: false, pages: false });
  return (
    <>
      {BROWSER ? (
        <>
          <Line name={t("Search with")}>
            <Pick
              label={t("Search with")}
              value={searchEngine}
              list={[
                ["google", "Google"],
                ["duckduckgo", "DuckDuckGo"],
                ["bing", "Bing"],
                ["brave", "Brave"],
                ["perplexity", "Perplexity"],
              ]}
              onPick={(v) => savePrefs({ searchEngine: v })}
            />
          </Line>
          <PrefLine name="Recent pages on a new tab" pref="startHistory" />
        </>
      ) : null}
      <Line name={t("Downloads to remember")}>
        <Pick
          label={t("Downloads to remember")}
          value={historyKeep}
          list={[
            [0, t("None")],
            [25, "25"],
            [50, "50"],
            [100, "100"],
          ]}
          onPick={(v) => savePrefs({ historyKeep: v })}
        />
      </Line>
      <PrefLine name="Pictures in History" pref="historyThumbs" />
      <Line name={t("Download history")} hint={gone.history ? t("Cleared") : t("The files stay where they are")}>
        <Btn
          disabled={gone.history}
          onClick={() => {
            clearHistory();
            setGone({ ...gone, history: true });
          }}
        >
          {t("Clear")}
        </Btn>
      </Line>
      {BROWSER ? (
        <Line name={t("Pages, cookies and cache")} hint={gone.pages ? t("Cleared") : t("Signs you out of every site. Also helps when a site says Access denied")}>
          <Btn
            disabled={gone.pages}
            onClick={() => {
              clearBrowsingData();
              setGone({ ...gone, pages: true });
            }}
          >
            {t("Clear")}
          </Btn>
        </Line>
      ) : null}
    </>
  );
}
