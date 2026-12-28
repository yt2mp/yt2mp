/// Which kind of trouble a message is. Rust words them in platform.rs; the
/// words are checked against that file by problem.test.ts.

import { BOT_CHECK } from "@/lib/queue";
import { PLATFORM_LABELS, type Platform } from "@/lib/api";

export type Trouble = "login" | "blocked" | "gone" | "offline" | "robot" | "locked" | "other";

export const LOGIN_TAIL = " needs you to be logged in for this post.";
export const WORDS = {
  blocked: "Instagram is blocking downloads right now. It's not your account, and signing in again won't help.",
  gone: "That post doesn't exist any more, or the link is wrong.",
  offline: "Couldn't reach the internet. Check your connection and try again.",
  locked: "This video is protected by the site (DRM), so it can't be downloaded.",
};

export function troubleOf(message: string): Trouble {
  if (message.endsWith(LOGIN_TAIL)) return "login";
  if (message === BOT_CHECK) return "robot";
  for (const [kind, words] of Object.entries(WORDS)) if (message === words) return kind as Trouble;
  if (message === "That story is gone. Stories disappear after 24 hours.") return "gone";
  return "other";
}

/// The site a login message is about.
export function loginSite(message: string): Platform | null {
  const name = message.slice(0, -LOGIN_TAIL.length);
  const found = Object.entries(PLATFORM_LABELS).find(([, label]) => label === name);
  return found && found[0] !== "other" ? (found[0] as Platform) : null;
}
