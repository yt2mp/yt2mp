/// The interface's language. The English text is the key, so a phrase nobody
/// translated yet still reads as English instead of as a code.

import tr from "@/lib/lang/tr.json";
import de from "@/lib/lang/de.json";
import fr from "@/lib/lang/fr.json";
import es from "@/lib/lang/es.json";
import pt from "@/lib/lang/pt.json";
import ru from "@/lib/lang/ru.json";
import zh from "@/lib/lang/zh.json";
import ja from "@/lib/lang/ja.json";
import ko from "@/lib/lang/ko.json";

type Dict = Record<string, string>;

export const LANGS = [
  ["en", "English"],
  ["tr", "Türkçe"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["es", "Español"],
  ["pt", "Português"],
  ["ru", "Русский"],
  ["zh", "中文"],
  ["ja", "日本語"],
  ["ko", "한국어"],
] as const;

export type Lang = (typeof LANGS)[number][0];

const dicts: Partial<Record<Lang, Dict>> = { tr, de, fr, es, pt, ru, zh, ja, ko };
let lang: Lang = "en";

/// The computer's language when it is one of ours, English otherwise.
export function systemLang(all: readonly string[] = navigator.languages): Lang {
  for (const l of all) {
    const found = LANGS.find(([code]) => code === l.toLowerCase().split("-")[0]);
    if (found) return found[0];
  }
  return "en";
}

export function setLang(next: Lang) {
  lang = next;
  if (typeof document !== "undefined") document.documentElement.lang = next;
}

export const getLang = () => lang;

/// Messages from Rust with a name already in them. The name is taken out, the
/// sentence translated, and the name put back.
export const PATTERNS = [
  "{site} needs you to be logged in for this post.",
  "Couldn't connect to {site}'s video servers. Try again, or use a different network or a VPN.",
  "{site} refused the download. Check for updates in Settings, that usually fixes it.",
  "{site} changed something on their end. Check for updates in Settings, or try again later.",
  "Couldn't fetch that {site} link.",
  "Couldn't find \"{name}\" on YouTube Music. It may not be there, or only as a cover or a live version.",
  "Groq answered with an error ({code}). Try again in a moment.",
  "{name} is not a file any more.",
  "{name} has no sound or picture to convert.",
  "{name} isn't a media file this can read.",
  "{name} was moved or deleted.",
  "Windows wouldn't let this read {name}.",
  "{name} has no sound in it.",
  "Nothing in {name} could be converted.",
  "Could not convert {name} to {format}.",
  "This copy of the converter can't make {format}s.",
  "There isn't enough free space to save the {format}.",
  "Converting {name} took too long.",
  "Took too long to read {name}.",
  "Saved {n} of {total}. The site held back the rest, try again in a minute.",
  "Downloading {name}",
  "Unpacking {name}",
];
const shapes = PATTERNS.map((p) => [p, new RegExp(`^${p.replace(/[.()?]/g, "\\$&").replace(/\{(\w+)\}/g, "(?<$1>.+?)")}$`)] as const);

/// `t("Download {n}", { n: 5 })`
export function t(text: string, vars?: Record<string, string | number>): string {
  const dict = dicts[lang];
  let out = dict?.[text];
  if (dict && out === undefined && !vars)
    for (const [p, shape] of shapes) {
      const m = shape.exec(text);
      if (m && dict[p]) {
        out = dict[p];
        vars = m.groups;
        break;
      }
    }
  out ??= text;
  return vars ? out.replace(/\{(\w+)\}/g, (all, k) => String(vars![k] ?? all)) : out;
}
