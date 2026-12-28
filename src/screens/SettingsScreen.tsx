/// Settings: the whole window, seven headings on the left and plain rows on
/// the right.

import { useEffect, useState } from "react";
import type { Platform } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { ThemePref } from "@/lib/theme";
import { Ico } from "@/screens/kit";
import Accounts from "@/screens/settings/Accounts";
import AiPage from "@/screens/settings/AiPage";
import BrowserPage from "@/screens/settings/BrowserPage";
import DownloadsPage from "@/screens/settings/DownloadsPage";
import General from "@/screens/settings/General";
import Look from "@/screens/settings/Look";
import UpdatesPage from "@/screens/settings/UpdatesPage";

export type SettingsPage = "general" | "look" | "downloads" | "accounts" | "browser" | "ai" | "updates";
const PAGES: [SettingsPage, string][] = [
  ["general", "General"],
  ["look", "Look"],
  ["downloads", "Downloads"],
  ["accounts", "Accounts"],
  ["browser", "Browser and history"],
  ["ai", "AI"],
  ["updates", "Updates"],
];

export default function SettingsScreen({ start = "general", theme, onTheme, busy, onClose, onLogin }: { start?: SettingsPage; theme: ThemePref; onTheme: (t: ThemePref) => void; busy: boolean; onClose: () => void; onLogin: (site: Platform) => void }) {
  const [page, setPage] = useState(start);
  useEffect(() => {
    // An open menu takes the key first (useMenu marks it handled).
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="p set" role="dialog" aria-label={t("Settings")}>
      <nav>
        <button type="button" className="nw" onClick={onClose}>
          <Ico n="back" />
          yt2mp
        </button>
        <h1>{t("Settings")}</h1>
        <div>
          {PAGES.map(([id, name]) => (
            <button key={id} type="button" className="nv" aria-current={id === page ? "page" : undefined} onClick={() => setPage(id)}>
              {t(name)}
            </button>
          ))}
        </div>
      </nav>
      <div className="sc" key={page}>
        {page === "general" ? <General theme={theme} onTheme={onTheme} />
        : page === "look" ? <Look />
        : page === "downloads" ? <DownloadsPage />
        : page === "accounts" ? <Accounts onLogin={onLogin} />
        : page === "browser" ? <BrowserPage />
        : page === "ai" ? <AiPage />
        : <UpdatesPage busy={busy} />}
      </div>
    </div>
  );
}
