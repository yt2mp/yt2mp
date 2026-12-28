/// When something didn't work: what happened in one sentence, and the one
/// thing to do about it.

import { useEffect } from "react";
import { PLATFORM_LABELS, type Platform } from "@/lib/api";
import { BROWSER } from "@/lib/browser";
import { t } from "@/lib/i18n";
import { canLogin } from "@/lib/login";
import { loginSite, troubleOf } from "@/lib/problem";
import { TABS, type TabId } from "@/components/SourceRail";
import { New } from "@/screens/kit";
import { Btn } from "@/screens/settings/parts";

/// Splits "What happened. What to do."
export function split(message: string): [string, string] {
  const m = /^(.+?[.!?])\s+(\S[\s\S]*)$/.exec(message.trim());
  return m ? [m[1], m[2]] : [message, ""];
}

/// In the place of the title, when a download from this screen failed. Its
/// row keeps the button to try again.
export function Failed({ error }: { error: string }) {
  const [what, then] = split(t(error));
  return (
    <div role="alert">
      <h1 className="fail">{what}</h1>
      {then ? <div className="meta selectable">{then}</div> : null}
    </div>
  );
}

/// The whole screen, when a link could not be read at all.
export default function Trouble({ error, tab, onRetry, onNew, onLogin }: { error: string; tab: TabId; onRetry: () => void; onNew: () => void; onLogin: (site: Platform) => void }) {
  const kind = troubleOf(error);
  const site = kind === "login" ? loginSite(error) : null;
  const name = site ? PLATFORM_LABELS[site] : "";
  const Icon = TABS.find((x) => x.id === (site ?? tab))?.icon;
  const signIn = site && BROWSER && canLogin(site);

  // The link is still here: ask again the moment the connection is back.
  useEffect(() => {
    if (kind !== "offline") return;
    window.addEventListener("online", onRetry);
    return () => window.removeEventListener("online", onRetry);
  }, [kind, onRetry]);

  const [what, then] = split(t(error));
  const [head, body] =
    kind === "login" ? [t("This one needs a login."), t("{site} shows it only to people who are signed in.", { site: name })]
    : kind === "blocked" ? [t("Instagram is saying no."), t("It's blocking downloads right now. Your account is fine, and signing in again won't help.")]
    : kind === "gone" ? [t("That post is gone."), t("It was deleted, or the link is missing a piece.")]
    : kind === "offline" ? [t("No internet."), t("Your link is still here. yt2mp tries again when you're back online.")]
    : kind === "robot" ? [t("YouTube wants a pause."), t("It asks this connection to prove it's not a robot. Wait a while, then try again.")]
    : kind === "locked" ? [t("This video is locked."), t("The site protects it against copying, like Netflix does, so it can only be watched there.")]
    : [what, then];
  const again = kind !== "gone" && kind !== "locked";

  return (
    <div className="p trb" role="alert">
      <New onClick={onNew}>{tab === "ai" ? t("Change the words") : t("Another link")}</New>
      <div>
        {Icon && kind !== "offline" ? (
          <span className="msl">
            <Icon />
          </span>
        ) : null}
        <h1 className={head.length > 60 ? "long" : ""}>{head}</h1>
        {body ? <p className="t2 selectable">{body}</p> : null}
        <div className="acts">
          {signIn ? (
            <Btn main onClick={() => onLogin(site)}>
              {t("Sign in to {site}", { site: name })}
            </Btn>
          ) : null}
          {again ? (
            <Btn main={!signIn} onClick={onRetry}>
              {t("Try again")}
            </Btn>
          ) : (
            <Btn main onClick={onNew}>
              {t("Paste another")}
            </Btn>
          )}
        </div>
        {signIn ? <p className="t3">{t("Opens {site} inside yt2mp. You do this once, and we never see your password.", { site: name })}</p> : null}
      </div>
    </div>
  );
}
