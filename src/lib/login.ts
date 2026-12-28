/// Signing in to a site in the app's own browser: open its page, wait for the
/// cookie that says it worked, then hand back to where the person was. The
/// password is typed on the site's own page; yt2mp never sees it.

import { useEffect, useState } from "react";
import { siteLogins, type Platform } from "@/lib/api";
import { activate, closeTab, getBrowser, openTab } from "@/lib/browser";

const PAGES: Partial<Record<Platform, string>> = {
  instagram: "https://www.instagram.com/accounts/login/",
  tiktok: "https://www.tiktok.com/login",
  twitter: "https://x.com/i/flow/login",
  youtube: "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F",
  twitch: "https://www.twitch.tv/login",
};

interface Login {
  site: Platform;
  tab: string;
  ok: boolean;
}

let now: Login | null = null;
const CHANGED = "yt2mp:login";
function set(next: Login | null) {
  now = next;
  window.dispatchEvent(new Event(CHANGED));
}

export const canLogin = (site: Platform) => site in PAGES;

export function startLogin(site: Platform, done: () => void) {
  const url = PAGES[site];
  if (!url) return;
  const mine: Login = { site, tab: openTab(url), ok: false };
  set(mine);
  const look = async () => {
    if (now?.tab !== mine.tab) return;
    // Closing the tab is a "no".
    if (!getBrowser().tabs.some((t) => t.id === mine.tab)) return set(null);
    const all = await siteLogins().catch(() => []);
    if (now?.tab !== mine.tab) return;
    if (!all.some((l) => l.site === site && l.signedIn)) return void setTimeout(look, 1500);
    set({ ...mine, ok: true });
    // Long enough to read that it worked.
    setTimeout(() => {
      if (now?.tab !== mine.tab) return;
      leave();
      done();
    }, 1200);
  };
  setTimeout(look, 1500);
}

/// Back to the app, the sign-in page closed.
function leave() {
  if (!now) return;
  const { tab } = now;
  set(null);
  activate(null);
  closeTab(tab);
}
export const cancelLogin = leave;

export function useLogin() {
  const [login, setLogin] = useState(now);
  useEffect(() => {
    const on = () => setLogin(now);
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, []);
  return login;
}
