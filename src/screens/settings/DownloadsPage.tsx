import { useEffect, useState } from "react";
import { chooseDownloadDir, forgetDownloadDir, getSettings } from "@/lib/api";
import { t } from "@/lib/i18n";
import { Btn, Line, PrefLine } from "@/screens/settings/parts";

export default function DownloadsPage() {
  const [dir, setDir] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => void getSettings().then((s) => setDir(s.downloadDir), () => {}), []);
  const run = (work: Promise<{ downloadDir: string | null } | null>) => {
    setError("");
    work.then((s) => s && setDir(s.downloadDir), (err) => setError(typeof err === "string" ? err : "Couldn't use that folder"));
  };
  return (
    <>
      <Line name={t("Folder")} hint={error ? t(error) : (dir ?? t("Asks at the next download, then keeps it"))} bad={!!error}>
        {dir ? <Btn onClick={() => run(forgetDownloadDir())}>{t("Ask again")}</Btn> : null}
        <Btn onClick={() => run(chooseDownloadDir())}>{dir ? t("Change") : t("Choose")}</Btn>
      </Line>
      <PrefLine name="A folder for each channel" pref="folderByChannel" />
      <PrefLine name="One folder for a list" hint="Playlists, albums and several links at once" pref="bulkAsFolder" />
      <PrefLine name="Show the file when it's done" pref="openWhenDone" />
      <PrefLine name="Offer the link I copied" hint="Read on this computer only" pref="offerClipboard" />
      <PrefLine name="Skip sponsors" hint="YouTube only. Cuts out the ads creators read themselves" pref="skipSponsors" />
    </>
  );
}
