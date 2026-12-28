import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { aiUsage, setGroqKey, type AiUsage } from "@/lib/api";
import { getLang, t } from "@/lib/i18n";
import { Btn, Line } from "@/screens/settings/parts";

function timeLeft(secs: number): string {
  const say = (n: number, unit: string) => new Intl.NumberFormat(getLang(), { style: "unit", unit, unitDisplay: "short" }).format(n);
  const min = Math.max(1, Math.ceil(secs / 60));
  return min < 60 ? say(min, "minute") : [say(Math.floor(min / 60), "hour"), min % 60 ? say(min % 60, "minute") : ""].filter(Boolean).join(" ");
}

export default function AiPage() {
  const [use, setUse] = useState<AiUsage | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => void aiUsage().then(setUse, () => {}), []);

  async function put(next: string | null) {
    setBusy(true);
    setError("");
    try {
      setUse(await setGroqKey(next));
      setKey("");
    } catch (err) {
      setError(typeof err === "string" ? err : "That key did not work");
    } finally {
      setBusy(false);
    }
  }

  if (!use) return null;
  const meters: [string, number][] = [
    ["AI searches", use.searchUsed],
    ["Song checks", use.verifyUsed],
  ];
  return (
    <>
      <div className="meters">
        {meters.map(([name, used]) => {
          const left = Math.max(0, use.limit - used);
          return (
            <div key={name}>
              <div className="big">
                {use.ownKey ? "∞" : left} <span className="t3">{use.ownKey ? t("no limit") : t("of {n} left", { n: use.limit })}</span>
              </div>
              <div className="mt">
                <i style={{ width: use.ownKey ? "100%" : `${(left / use.limit) * 100}%` }} />
              </div>
              <p className="t2">{t(name)}</p>
            </div>
          );
        })}
      </div>
      <Line name={t("Starts again in")}>
        <span className="t2">{use.ownKey ? t("Never runs out") : use.resetsIn > 0 ? timeLeft(use.resetsIn) : t("Nothing used yet")}</span>
      </Line>
      {use.ownKey ? (
        <Line name={t("Your Groq key")} hint={error ? t(error) : t("Ends in {end}. Only sent to Groq", { end: (use.keyHint ?? "").replace(/^\W+/, "") })} bad={!!error}>
          <Btn disabled={busy} onClick={() => void put(null)}>
            {t("Remove")}
          </Btn>
        </Line>
      ) : (
        <form
          className="s2r stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim()) void put(key.trim());
          }}
        >
          <b>{t("Your own Groq key")}</b>
          <small className={error ? "bad" : ""}>{error ? t(error) : t("Free, and takes the limit away. Stays on this computer.")}</small>
          <div className="keyrow">
            <input className="in2" type="password" placeholder="gsk_" aria-label={t("Your own Groq key")} autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
            <Btn type="submit" disabled={busy || !key.trim()}>
              {busy ? t("Checking") : t("Save")}
            </Btn>
            <Btn onClick={() => void openUrl("https://console.groq.com/keys")}>{t("Get a key")}</Btn>
          </div>
        </form>
      )}
    </>
  );
}
