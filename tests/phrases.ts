/// Every English phrase the interface can show through t(), read out of the
/// source: what is written inside t(...), and the lists and messages that
/// reach it by name. The language files are checked against this.
import { Glob } from "bun";
import { PATTERNS } from "../src/lib/i18n";

const root = `${import.meta.dir}/..`;
const STR = /"((?:[^"\\]|\\.)*)"/g;
const plain = (s: string) => JSON.parse(`"${s.replace(/\\'/g, "'").replace(/\\\n\s*/g, "")}"`) as string;
/// Comparisons and icon names inside t(...) are not words on screen.
const isPhrase = (s: string) => /[A-Za-z]{2}/.test(s) && (/^[A-Z0-9{]/.test(s) || s.includes(" "));

/// The inside of the brackets that open at `at`, strings skipped over.
function inside(src: string, at: number): string {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (c === '"') while (src[++i] !== '"') if (src[i] === "\\") i++;
    if (c === "(") depth++;
    if (c === ")" && --depth === 0) return src.slice(at + 1, i);
  }
  return "";
}

/// Handed to t() somewhere else than where they are written.
const NAMED = [
  "components/SourceRail.tsx", "lib/formats.ts", "lib/problem.ts", "lib/converter.ts", "lib/find.ts", "lib/extras.ts", "lib/queue.ts",
  "screens/AiScreen.tsx", "screens/FindScreen.tsx", "screens/ImagesScreen.tsx", "screens/QrPage.tsx", "screens/ListScreen.tsx", "screens/SettingsScreen.tsx",
  "screens/settings/Accounts.tsx", "screens/settings/AiPage.tsx", "screens/settings/BrowserPage.tsx", "screens/settings/DownloadsPage.tsx",
  "screens/settings/General.tsx", "screens/settings/Look.tsx", "screens/settings/UpdatesPage.tsx", "components/FirstRun.tsx",
];
/// Names, not words: the same in every language, or only for the code.
const SAME = /^(AI|MKV|WebM|MOV|AVI|TS|WMV|FLV|3gp|3GP|OGV|APNG|WAV|FLAC|ALAC|OGG|AAC|WMA|AIFF|AC3|MP2|AMR|AVIF|BMP|TIFF|ICO|VP[89]|HEVC|PCM|JPEG|Ungoogled Chromium|Windows Media|Dolby Digital|Opus|Vorbis|Theora|Windows|KDE|GNOME|Google|DuckDuckGo|Bing|Brave|Perplexity|CachyOS|Escape|Enter|Spotify|Deezer|TikTok|Instagram|Insta|X|Twitch|YouTube|JPG|TXT|SRT|WebP|MP[34].*|H\.26.*|PNG|GIF|SVG|Tab|Info|Started|Progress|Finished|Arrow\w+|QR|QR \$.*|image\/.*|Groq|HTMLButtonElement|AV1|MPEG.*|ProRes.*|Animated WebP|gsk_.*)$/;

/// Said only to a caller that got something wrong, never to a person.
const INNER = /YouTube search query|Merging formats|No fallback server|tab id|conversion id|No probe ran|Unknown (action|site)|Format must be|needs Windows|Windows-only|Only Windows has|folder to convert into|Writing video subtitles to/;

export async function phrases(): Promise<string[]> {
  const found = new Set<string>();
  const add = (s: string) => isPhrase(s) && !SAME.test(s) && !INNER.test(s) && found.add(s);
  for await (const file of new Glob("src/**/*.{ts,tsx}").scan(root)) {
    const path = file.replaceAll("\\", "/").slice(4);
    if (path.includes(".test.") || path === "lib/i18n.ts") continue;
    const src = await Bun.file(`${root}/${file}`).text();
    for (const m of src.matchAll(/\bt\(/g)) {
      // Values for {n} come after the phrase.
      const arg = inside(src, m.index + 1).replace(/,\s*\{[\s\S]*$/, "");
      for (const s of arg.matchAll(STR)) add(plain(s[1]));
    }
    if (NAMED.includes(path))
      for (const line of src.split("\n"))
        if (!/^\s*(\/\/|\*|import |className|\{\/\*)/.test(line))
          for (const s of line.replace(/className=("[^"]*"|\{`[^`]*`\})/g, "").matchAll(STR)) if (/^[A-Z0-9]/.test(s[1]) && !/^\d+$|^M\d|^\d\d? /.test(s[1])) add(plain(s[1]));
  }
  for await (const file of new Glob("src-tauri/src/*.rs").scan(root)) {
    const src = (await Bun.file(`${root}/${file}`).text())
      .replaceAll("\r", "")
      .split("#[cfg(test)]\nmod ")[0]
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/r#"[\s\S]*?"#|'\\?"'/g, "0");
    for (const m of src.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)) {
      const s = m[1].replace(/\\\n\s*/g, "");
      if (/^[A-Z][^{}<>\\=]{8,}[a-z)][.!?]$/.test(s) && s.includes(" ")) add(plain(s));
      else if (/^[A-Z][a-z]+ing\b[a-zA-Z -]*$/.test(s)) add(s);
    }
  }
  for (const p of PATTERNS) found.add(p);
  return [...found];
}

if (import.meta.main) for (const p of await phrases()) console.log(p);
