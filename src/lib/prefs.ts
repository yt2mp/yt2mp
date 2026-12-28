// Preferences that only the window cares about, kept in localStorage like the
// theme and the history. Anything the Rust side has to act on (the download
// folder, the login source, the AI key) lives in its own settings instead.

import { useEffect, useState } from "react";
import type { TabId } from "@/components/SourceRail";
import type { DownloadCodec } from "@/lib/api";
import { LANGS, type Lang } from "@/lib/i18n";

export type IconStyle = "brand" | "fluent" | "kde" | "gnome" | "cachyos";

/** The kbps an MP3 is made at. */
export type Mp3Kbps = 128 | 192 | 320;

export type SearchEngine = "google" | "duckduckgo" | "bing" | "brave" | "perplexity";

export interface Prefs {
  /** The interface's language; empty follows the computer. */
  language: Lang | "";
  /** The tab the app opens on. */
  startTab: TabId;
  /** Show the video's picture beside each row of the history. */
  historyThumbs: boolean;
  /** How many past downloads to keep; 0 keeps none. */
  historyKeep: number;
  /** Show the finished file in its folder as soon as a download ends. */
  openWhenDone: boolean;
  /** Look for a new version a few seconds after launch. */
  checkOnLaunch: boolean;
  /** What the browser's address bar searches with. */
  searchEngine: SearchEngine;
  /** Show the recent pages under the shortcuts on a new tab. */
  startHistory: boolean;
  /** The picture format MP4 downloads take when YouTube offers both. */
  videoCodec: DownloadCodec;
  /** How big MP3 downloads come out. */
  mp3Kbps: Mp3Kbps;
  /** The order of the source rail, as the user dragged it. Tabs missing here
   *  (a newer version added one) follow in their usual order. */
  railOrder: TabId[];
  /** The set the non-brand icons come from. The sites' own logos never change. */
  iconStyle: IconStyle;
  /** A picture the user chose for a rail entry, as a small data URL. */
  customIcons: Partial<Record<TabId, string>>;
  /** Save each download into a folder named after its channel. */
  folderByChannel: boolean;
  /** A Windows notice when downloads finish while yt2mp is in the background. */
  notifyWhenDone: boolean;
  /** Offer a link found on the clipboard when the window comes to the front. */
  offerClipboard: boolean;
  /** Cut sponsor talk out of YouTube downloads (asks SponsorBlock). */
  skipSponsors: boolean;
  /** Closing the window leaves yt2mp running beside the clock. */
  closeToTray: boolean;
  /** Bulk downloads go into one folder named after the list. */
  bulkAsFolder: boolean;
}

const DEFAULTS: Prefs = {
  language: "",
  startTab: "youtube",
  historyThumbs: true,
  historyKeep: 100,
  openWhenDone: false,
  checkOnLaunch: true,
  searchEngine: "google",
  startHistory: true,
  videoCodec: "h264",
  mp3Kbps: 192,
  railOrder: [],
  iconStyle: "brand",
  customIcons: {},
  folderByChannel: false,
  notifyWhenDone: true,
  offerClipboard: true,
  skipSponsors: false,
  closeToTray: false,
  bulkAsFolder: false,
};

const KEY = "yt2mp.prefs.v1";

export function loadPrefs(): Prefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    // Blocked or corrupt storage: the defaults are always safe.
  }
  return { ...DEFAULTS };
}

export function savePrefs(change: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...change };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not persisting is not worth interrupting anyone; it holds this session.
  }
  window.dispatchEvent(new Event(CHANGED));
  return next;
}

const CHANGED = "yt2mp:prefs";

/// The window's preferences as text, for a backup file. Keys, passwords and
/// the download folder live elsewhere and are not in it.
export function exportPrefs(): string {
  return JSON.stringify({ yt2mp: "settings", ...loadPrefs() }, null, 2);
}

/// Reads a backup made by `exportPrefs`. Unknown keys and values of the wrong
/// kind are dropped one by one, so a hand-edited or newer file cannot break
/// anything; throws when it isn't a settings file at all.
export function parsePrefs(text: string): Partial<Prefs> {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || raw.yt2mp !== "settings") throw new Error("Not a settings file.");
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(DEFAULTS)) {
    const v = raw[key];
    if (v === undefined || typeof v !== typeof def || Array.isArray(v) !== Array.isArray(def)) continue;
    out[key] = v;
  }
  if (!["brand", "fluent", "kde", "gnome", "cachyos"].includes(out.iconStyle as string)) delete out.iconStyle;
  if (!LANGS.some(([code]) => code === out.language)) delete out.language;
  if (Array.isArray(out.railOrder)) out.railOrder = out.railOrder.filter((x) => typeof x === "string");
  if (out.customIcons) {
    out.customIcons = Object.fromEntries(
      Object.entries(out.customIcons as Record<string, unknown>).filter(
        ([, u]) => typeof u === "string" && u.startsWith("data:image/") && u.length < 200_000,
      ),
    );
  }
  return out as Partial<Prefs>;
}

/// The current preferences, kept current when another part of the window
/// saves one: the rail redraws while the settings are still open over it.
export function usePrefs(): Prefs {
  const [prefs, setPrefs] = useState(loadPrefs);
  useEffect(() => {
    const on = () => setPrefs(loadPrefs());
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, []);
  return prefs;
}

/// Back to the defaults. The theme and the history are not preferences and
/// stay as they are.
export function resetPrefs(): Prefs {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing stored that could be removed.
  }
  window.dispatchEvent(new Event(CHANGED));
  return { ...DEFAULTS };
}
