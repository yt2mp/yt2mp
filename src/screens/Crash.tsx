/// Instead of an empty window when a screen breaks. The download line
/// is kept and picked up again; nothing is sent anywhere by itself.

import { Component } from "react";
import { freeze } from "@/lib/queue";
import { appVersion, stopDownload } from "@/lib/api";
import { t } from "@/lib/i18n";
import WindowControls from "@/components/WindowControls";
import { Btn } from "@/screens/settings/parts";

export default class Crash extends Component<{ children: React.ReactNode }, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  copy = async () => {
    const { error } = this.state;
    const version = await appVersion().catch(() => "?");
    // Addresses and folder names can say who somebody is; the place in the
    // code can't.
    const text = `${error?.message}\n${error?.stack ?? ""}`.replace(/https?:\/\/(?!localhost|tauri)[^\s)]+/g, "(link)").replace(/[A-Z]:\\[^\s)]+/g, "(path)");
    await navigator.clipboard.writeText(`yt2mp ${version}, ${navigator.userAgent}\n\n${text}`).catch(() => {});
    this.setState({ copied: true });
  };

  // Anything still running would otherwise be fetched a second time next to
  // itself when the line is picked up again.
  again = async () => {
    await Promise.allSettled(freeze().map((j) => stopDownload(j.id)));
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="chrome">
          <div className="chrome-bar">
            <div className="chrome-drag" data-tauri-drag-region />
            <WindowControls />
          </div>
        </div>
        <div className="body">
          <div className="pane">
          <div className="p trb" role="alert">
            <div>
              <h1>{t("Something broke.")}</h1>
              <p className="t2">{t("That's on us. Unfinished downloads are kept.")}</p>
              <div className="acts">
                <Btn main onClick={() => void this.again()}>
                  {t("Open yt2mp again")}
                </Btn>
                <Btn onClick={() => void this.copy()}>{this.state.copied ? t("Copied") : t("Copy the details")}</Btn>
              </div>
              <p className="t3 selectable">{t("Nothing is sent by itself. Paste the details at github.com/yt2mp/yt2mp and we can fix it.")}</p>
            </div>
          </div>
          </div>
        </div>
      </div>
    );
  }
}
