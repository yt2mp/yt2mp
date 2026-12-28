import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { Btn } from "@/screens/settings/parts";
import { ensureTools, onToolsProgress, type ToolsStatus } from "@/lib/api";

/// Recovery screen for a broken install.
///
/// The three binaries yt2mp drives ship inside the installer, so a normal
/// install never reaches this — `tools::status()` finds them next to the exe
/// and the app goes straight to the main window. This is what happens when
/// they are genuinely absent: a partial install, an antivirus quarantine, or
/// a user who deleted them.
///
/// It stays because the alternative is an app that silently cannot work. The
/// same download path also backs "Update yt-dlp", which is how a site that
/// stops working gets fixed without shipping a new release.
export default function FirstRun({
  onReady,
}: {
  onReady: (status: ToolsStatus) => void;
}) {
  const [percent, setPercent] = useState(0);
  const [stage, setStage] = useState("Starting");
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setError(null);
    setPercent(0);
    setStage("Starting");
    try {
      const status = await ensureTools();
      onReady(status);
    } catch (err) {
      setError(typeof err === "string" ? err : "The download did not finish.");
    }
  }

  useEffect(() => {
    const stop = onToolsProgress((p) => {
      setPercent(p.percent);
      setStage(p.stage);
    });
    start();
    return stop;
    // Deliberately runs once: this component is only mounted when the tools
    // are missing, and start() is re-invoked by the retry button instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="pane">
      <div className="p trb">
        <div>
          <h1>{t("Fixing yt2mp")}</h1>
          <p className="t2">{t("Some parts are missing, usually because an antivirus removed them. Getting them back, about 120 MB.")}</p>
          {error ? (
            <>
              <p className="bad" role="alert">
                {t(error)}
              </p>
              <div className="acts">
                <Btn main onClick={start}>
                  {t("Try again")}
                </Btn>
              </div>
            </>
          ) : (
            <>
              <div className="mt">
                <i style={{ width: `${Math.max(percent, 2)}%` }} />
              </div>
              <p className="t3" role="status">
                {Math.floor(percent)}% · {t(stage)}
              </p>
            </>
          )}
          <p className="t3">{t("If this keeps happening, tell your antivirus to leave yt2mp alone.")}</p>
        </div>
      </div>
    </div>
  );
}
