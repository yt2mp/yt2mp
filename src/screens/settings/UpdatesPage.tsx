import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { appVersion, checkYtdlp, toolsStatus, updateYtdlp } from "@/lib/api";
import { t } from "@/lib/i18n";
import { look, type Available } from "@/lib/updater";
import { installUpdate } from "@/lib/updateFlow";
import ytdlp from "@/assets/yt-dlp.png";
import { GitHubLogo } from "@/components/BrandLogos";
import AppLogo from "@/components/AppLogo";
import { Btn, Line, PrefLine } from "@/screens/settings/parts";

const REPO = "yt2mp/yt2mp";

export default function UpdatesPage({ busy }: { busy: boolean }) {
  const [version, setVersion] = useState("");
  const [found, setFound] = useState<Available | null>(null);
  const [app, setApp] = useState<"" | "busy" | "newest" | "offline">("");
  const [dl, setDl] = useState<string | null>(null);
  const [newer, setNewer] = useState<string | null>(null);
  const [part, setPart] = useState<{ busy?: boolean; note?: string; bad?: boolean }>({});
  useEffect(() => {
    appVersion().then(setVersion, () => {});
    toolsStatus().then((s) => setDl(s.ytdlpVersion), () => {});
  }, []);

  async function check() {
    setApp("busy");
    try {
      const next = await look();
      setFound(next);
      setApp(next ? "" : "newest");
    } catch {
      setApp("offline");
    }
  }
  async function install(next: Available) {
    setApp("busy");
    if (!(await installUpdate(next, () => busy))) setApp("");
  }

  // Looks first and only then offers: the old button fetched 17 MB to find
  // out nothing had changed.
  async function checkPart() {
    setPart({ busy: true });
    try {
      const s = await checkYtdlp();
      if (s.current) setDl(s.current);
      setNewer(s.updateAvailable ? s.latest : null);
      setPart(s.updateAvailable ? {} : s.latest ? { note: "You have the newest one." } : { note: "Couldn't read the newest version.", bad: true });
    } catch (err) {
      setPart({ note: typeof err === "string" ? err : "Couldn't reach the internet. Check your connection and try again.", bad: true });
    }
  }
  async function updatePart() {
    setPart({ busy: true });
    try {
      const s = await updateYtdlp();
      setDl(s.ytdlpVersion);
      setNewer(null);
      setPart({ note: "Updated." });
    } catch (err) {
      setPart({ note: typeof err === "string" ? err : "It didn't update. Try again in a moment.", bad: true });
    }
  }

  const wait = busy ? t("Finish your download first, then update.") : undefined;
  return (
    <>
      <div className="upd">
        <span className="biglg">
          <AppLogo size={72} />
        </span>
        <div className="gr">
          <h1>yt2mp {version}</h1>
          <p className={app === "offline" ? "bad" : "t2"}>
            {found ? t(found.bySystem ? "Version {v} is out. It comes with your system updates." : "Version {v} is out.", { v: found.version }) : app === "newest" ? t("You have the newest one.") : app === "offline" ? t("Couldn't reach the internet. Check your connection and try again.") : t("Free and open source.")}
          </p>
        </div>
        {found?.bySystem ? null : found ? (
          <Btn main disabled={app === "busy" || (busy && found.canInstall)} title={found.canInstall ? wait : undefined} onClick={() => void install(found)}>
            {app === "busy" ? t("Updating") : found.canInstall ? t("Update") : t("Get it from GitHub")}
          </Btn>
        ) : (
          <Btn main disabled={app === "busy"} onClick={() => void check()}>
            {app === "busy" ? t("Checking") : app === "newest" ? t("Up to date") : t("Check")}
          </Btn>
        )}
      </div>
      <Line mark={<img src={ytdlp} alt="" width={26} height={26} />} name={`yt-dlp ${dl ?? ""}`} hint={part.note ? t(part.note) : t("The part that fetches videos. Update it if a site stops working")} bad={part.bad}>
        {newer ? (
          <Btn disabled={part.busy || busy} title={wait} onClick={() => void updatePart()}>
            {part.busy ? t("Updating") : t("Update to {v}", { v: newer })}
          </Btn>
        ) : (
          <Btn disabled={part.busy} onClick={() => void checkPart()}>
            {part.busy ? t("Checking") : t("Check")}
          </Btn>
        )}
      </Line>
      <PrefLine name="Check when yt2mp opens" pref="checkOnLaunch" />
      <Line mark={<GitHubLogo />} name={t("Source code")} hint={`github.com/${REPO}`}>
        <Btn onClick={() => void openUrl(`https://github.com/${REPO}`)}>{t("Open")}</Btn>
      </Line>
    </>
  );
}
