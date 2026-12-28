import { useCallback, useEffect, useState } from "react";
import { browserLabel, detectedBrowsers, findWorkingBrowser, getSettings, onLoginProbing, PLATFORM_LABELS, saveSettings, siteLogins, siteLogout, type Browser, type Platform, type ProbeStep } from "@/lib/api";
import { BROWSER } from "@/lib/browser";
import { useLogin } from "@/lib/login";
import { t } from "@/lib/i18n";
import { TABS } from "@/components/SourceRail";
import { Ico } from "@/screens/kit";
import { Btn, Line } from "@/screens/settings/parts";

export const LOGINS: [Platform, string][] = [
  ["instagram", "Stories, and posts only followers can see"],
  ["tiktok", "Posts hidden from visitors"],
  ["twitter", "Posts marked sensitive"],
  ["youtube", "Age-restricted and members-only videos"],
  ["twitch", "Streams for subscribers"],
];

export default function Accounts({ onLogin }: { onLogin: (site: Platform) => void }) {
  const [on, setOn] = useState<ReadonlySet<Platform>>(new Set());
  const [more, setMore] = useState(!BROWSER);
  const read = useCallback(() => void siteLogins().then((l) => setOn(new Set(l.filter((x) => x.signedIn).map((x) => x.site))), () => {}), []);
  // Again when a sign-in ends: this page stays open under it.
  const login = useLogin();
  useEffect(read, [read, login]);
  return (
    <>
      <p className="t2 lead">{t("Most things need no login. When one does, sign in here once. You sign in on the site itself, yt2mp never sees your password.")}</p>
      {BROWSER
        ? LOGINS.map(([site, why]) => {
            const Icon = TABS.find((x) => x.id === site)!.icon;
            return (
              <div key={site} className="s2r acc">
                <span className="lg1">
                  <Icon />
                </span>
                <div className="gr">
                  <b>{PLATFORM_LABELS[site]}</b>
                  <small className={on.has(site) ? "yes" : ""}>{on.has(site) ? t("Signed in") : t(why)}</small>
                </div>
                {on.has(site) ? <Btn onClick={() => void siteLogout(site).then(read, read)}>{t("Sign out")}</Btn> : <Btn onClick={() => onLogin(site)}>{t("Sign in")}</Btn>}
              </div>
            );
          })
        : null}
      {BROWSER ? (
        <button type="button" className="nw t2 more" aria-expanded={more} onClick={() => setMore(!more)}>
          {t("Already signed in in another browser?")}
          <Ico n="more" w={16} />
        </button>
      ) : null}
      {more ? <Borrow /> : null}
    </>
  );
}

/// The login of a browser already on this computer. Asking "which one are you
/// signed in with?" is a question most people can't answer, so there is a
/// button that tries them all.
function Borrow() {
  const [found, setFound] = useState<Browser[] | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [steps, setSteps] = useState<ProbeStep[]>([]);
  const [trying, setTrying] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([getSettings(), detectedBrowsers()]).then(
      ([s, list]) => {
        setFrom(s.cookiesFrom);
        setFound(list);
        if (s.cookiesFrom) void browserLabel(s.cookiesFrom).then((l) => setLabel(l ?? ""));
      },
      () => setNote("Could not read the current settings.")
    );
  }, []);

  async function choose(next: string | null) {
    setSteps([]);
    setNote("");
    try {
      const s = await saveSettings({ cookiesFrom: next });
      setFrom(s.cookiesFrom);
      setLabel(s.cookiesFrom ? ((await browserLabel(s.cookiesFrom)) ?? "") : "");
    } catch (err) {
      setNote(typeof err === "string" ? err : "Could not save that.");
    }
  }

  async function check() {
    setNote("");
    setSteps([]);
    setTrying("");
    const stop = onLoginProbing((name) => setTrying(name ?? ""));
    try {
      const all = await findWorkingBrowser();
      const good = all.find((s) => s.outcome.status === "works");
      setSteps(all);
      setFrom(good?.arg ?? null);
      setLabel(good?.label ?? "");
    } catch (err) {
      setNote(typeof err === "string" ? err : "The check could not run.");
    } finally {
      stop();
      setTrying(null);
    }
  }

  const say = (o: ProbeStep["outcome"]) =>
    o.status === "works" ? t("Signed in to Instagram, works")
    : o.status === "notsignedin" ? t("Not signed in to Instagram")
    : o.status === "locked" ? t("Close it first, its login can't be read while it's open")
    : o.status === "signedinbutblocked" ? t("Signed in, but Instagram is blocking downloads right now")
    : t(o.reason);

  return (
    <>
      <Line
        name={t("Use the login from")}
        bad={!!note}
        hint={note ? t(note) : trying !== null ? (trying ? t("Trying {name}", { name: trying }) : t("Checking")) : label || (found && !found.length ? t("No browser found on this computer.") : t("Browsers found on this computer"))}
      >
        <Btn disabled={trying !== null || !found?.length} onClick={() => void check()}>
          {t("Find it for me")}
        </Btn>
      </Line>
      <div className="brs" role="radiogroup" aria-label={t("Use the login from")}>
        <button type="button" role="radio" className="un" aria-checked={!from} onClick={() => void choose(null)}>
          {t("Off")}
        </button>
        {found?.map((b) => (
          <button key={b.arg} type="button" role="radio" className="un" aria-checked={from === b.arg} onClick={() => void choose(b.arg)}>
            {b.label}
          </button>
        ))}
      </div>
      {steps.map((s) => (
        <p key={s.arg} className="t2 step">
          <Ico n={s.outcome.status === "works" ? "ok" : "stop"} w={15} />
          <b>{s.label}</b> {say(s.outcome)}
        </p>
      ))}
    </>
  );
}
