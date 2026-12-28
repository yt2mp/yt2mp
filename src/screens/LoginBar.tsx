/// Above a site's own sign-in page: why it is open, and the way back.

import { PLATFORM_LABELS } from "@/lib/api";
import { t } from "@/lib/i18n";
import { cancelLogin, useLogin } from "@/lib/login";
import { Ico } from "@/screens/kit";

export default function LoginBar({ tab }: { tab: string }) {
  const login = useLogin();
  if (!login || login.tab !== tab) return null;
  const site = PLATFORM_LABELS[login.site];
  return (
    <div className="p lgb" role="status">
      {login.ok ? (
        <>
          <Ico n="ok" />
          <b>{t("Signed in to {site}.", { site })}</b>
          <span className="t2">{t("Going back")}</span>
        </>
      ) : (
        <>
          <b>{t("Sign in to {site}", { site })}</b>
          <span className="t2 gr">{t("This is {site}'s own page. yt2mp goes back by itself when you're in.", { site })}</span>
          <button type="button" className="nw" onClick={cancelLogin}>
            {t("Cancel")}
          </button>
        </>
      )}
    </div>
  );
}
