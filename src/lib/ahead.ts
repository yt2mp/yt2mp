import type { InfoResult } from "./api";
import { linksIn } from "./links";
import { downloadTarget, isMatched } from "./sources";

/// Handed in from api.ts so this file loads without the app.
type Read = (url: string, mode: "link") => Promise<InfoResult>;

/// Early answers go stale: the media addresses behind them expire.
const FRESH = 10 * 60 * 1000;

let ahead: { url: string; at: number; answer: Promise<InfoResult> } | null = null;

/// Safe to read before being asked to: one video or post on a site the app
/// knows. An unknown address could be a one-time link, and Spotify or Deezer matching
/// spends the day's AI checks.
export function canLookAhead(url: string): boolean {
  const target = downloadTarget(url);
  return !!target?.sure && !isMatched(target.tab) && linksIn(url).length === 1;
}

/// Starts reading a link the user is likely about to fetch.
export function lookAhead(url: string, read: Read): void {
  if (!canLookAhead(url)) return;
  if (ahead?.url === url && Date.now() - ahead.at < FRESH) return;
  const mine = { url, at: Date.now(), answer: read(url, "link") };
  ahead = mine;
  // A failure nobody has seen is forgotten, so Fetch asks again.
  mine.answer.catch(() => {
    if (ahead === mine) ahead = null;
  });
}

/// The look already under way for this link, or a new one. Handed out once:
/// pressing Fetch again reads the link again.
export function lookUp(url: string, read: Read): Promise<InfoResult> {
  const known = ahead?.url === url && Date.now() - ahead.at < FRESH ? ahead.answer : null;
  if (known) ahead = null;
  return known ?? read(url, "link");
}
