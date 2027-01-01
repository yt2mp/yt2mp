// Clicks through the whole interface in a real browser, with the Rust side
// answered by fake.js. `bun run test:ui`, or `bun run test:ui <word>` for the
// checks whose name has that word. A failure prints what was on screen.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LANGS } from "../../src/lib/i18n";
import { open, wait } from "./chrome.mjs";
import * as data from "./data.mjs";

const URL_ = "http://localhost:5173/";
const PANE = ".pane:not([hidden])";
const WATCH = "https://www.youtube.com/watch?v=WhWc3b3KhnY";
const js = JSON.stringify;

function ok(yes, what) {
  if (!yes) throw new Error(what);
}

/// The steps most checks share.
function app(b) {
  const calls = (cmd) => b.ev(`fake.calls.filter((c) => c[0] === ${js(cmd)}).map((c) => c[1])`);
  return {
    ...b,
    calls,
    started: async (n) => {
      await b.until(`fake.count("start_download") === ${n}`, `${n} download(s) started`);
      return calls("start_download");
    },
    paste: async (tab, link, answer) => {
      if (answer !== undefined) await b.answer("fetch_info", answer);
      await b.click(tab);
      await b.type(`${PANE} input, ${PANE} textarea`, link);
      await b.ev(`document.querySelector(${js(`${PANE} form`)}).requestSubmit()`);
    },
    quality: async (q) => {
      const row = `[...document.querySelectorAll(${js(`${PANE} .ep`)})].find((e) => e.textContent.startsWith(${js(q)}))`;
      await b.until(row, `a row for ${q}`);
      await b.ev(`(${row}.querySelector("button") ?? ${row}).click()`);
    },
    fail: (cmd, why) => b.ev(`fake.on(${js(cmd)}, () => Promise.reject(${js(why)}))`),
    prefs: async (more) => {
      await b.ev(`(() => { const k = "yt2mp.prefs.v1"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), ...${js(more)} })); })()`);
      await b.goto();
    },
  };
}

const found = (n, how = "linked") => ({ url: `https://vimeo.com/${n}`, title: `Film number ${n}`, duration: 60 + n, uploader: "Desert Films", site: "Vimeo", how, thumbnail: "" });

const checks = {
  "youtube: one video, one quality": async (a) => {
    await a.paste("YouTube", WATCH, data.video());
    await a.see("Spring - Blender Open Movie");
    await a.quality("1080p");
    const [one] = await a.started(1);
    ok(one.quality === 1080, `asked for ${js(one)}`);
    await a.ev("fake.step(43)");
    await a.see("43");
    await a.ev("fake.finish()");
    await a.click("History");
    await a.see("Spring - Blender Open Movie");
  },
  "youtube: two qualities of one video are two downloads": async (a) => {
    await a.paste("YouTube", WATCH, data.video());
    await a.quality("1080p");
    await a.quality("720p");
    await a.ev("fake.finish()");
    await wait(300);
    await a.ev("fake.finish()");
    const got = (await a.started(2)).map((c) => c.quality).sort().join();
    ok(got === "1080,720", got);
  },
  "youtube: a playlist": async (a) => {
    await a.paste("YouTube", "https://www.youtube.com/playlist?list=PL1", data.clips());
    await a.see("Blender films");
  },
  "spotify and deezer: a list of songs": async (a) => {
    await a.paste("Spotify", "https://open.spotify.com/playlist/37i9dQZF1DX", data.songs());
    await a.see("Spring: Largo");
    await a.paste("Deezer", "https://www.deezer.com/album/302127", data.songs("deezer", "album"));
    await a.see("The Four Seasons");
  },
  "tiktok, x, twitch and link: one video each": async (a) => {
    for (const [tab, link, site] of [
      ["TikTok", "https://www.tiktok.com/@trail.notes/video/7300000000000000000", "tiktok"],
      ["X", "https://x.com/trail/status/1800000000000000000", "twitter"],
      ["Twitch", "https://www.twitch.tv/videos/2000000000", "twitch"],
      ["Link", "https://vimeo.com/76979871", "other"],
    ]) {
      await a.paste(tab, link, data.tall(site));
      await a.see("Found this behind the campsite");
    }
  },
  "instagram: a post with photos and videos": async (a) => {
    await a.paste("Insta", "https://www.instagram.com/p/P1/", data.post());
    await a.see("slow.mornings");
  },
  "tiktok: a photo post, its picture and its sound": async (a) => {
    await a.paste("TikTok", "https://vt.tiktok.com/ZS1/", data.tiktokPhotos());
    await a.see("Camp, before the rain.");
    await a.click("Download: MP3");
    const [sound] = await a.started(1);
    ok(sound.format === "mp3" && sound.url.endsWith("/video/7412"), JSON.stringify(sound));
    await a.ev("fake.finish()");
    await wait(300);
    await a.click("Save");
    const photo = (await a.started(2))[1];
    ok(photo.format === "photo" && photo.url === "https://cdn.example/49", JSON.stringify(photo));
  },
  "every refusal is said in plain words": async (a) => {
    for (const [why, said] of [
      ["Instagram needs you to be logged in for this post.", "This one needs a login."],
      ["Instagram is blocking downloads right now. It's not your account, and signing in again won't help.", "Instagram is saying no."],
      ["That post doesn't exist any more, or the link is wrong.", "That post is gone."],
      ["Couldn't reach the internet. Check your connection and try again.", "No internet."],
      ["This video is protected by the site (DRM), so it can't be downloaded.", "This video is locked."],
    ]) {
      await a.goto();
      await a.fail("fetch_info", why);
      await a.paste("Insta", "https://www.instagram.com/p/P1/");
      await a.see(said);
    }
  },
  "find: rows appear while it is still looking": async (a) => {
    await a.answer("scan_page_quick", []);
    await a.answer("tab_scan", []);
    await a.ev(`fake.on("scan_page_deep", (x) => new Promise((done) => { window.found = (f) => x.onFound.onmessage(f); window.done = done; }))`);
    await a.paste("Find", "https://desertfilms.org/films");
    await a.until("window.found", "the search starts");
    await a.ev(`found(${js(found(1))})`);
    await a.see("Film number 1");
    ok(!(await a.text()).includes("Film number 2"), "too early");
    await a.ev(`done(${js([found(1), found(2)])})`);
    await a.see("Film number 2");
    ok((await a.ev("document.querySelectorAll('.fr').length")) === 2, "the same video twice");
  },
  "convert: a link becomes a QR code": async (a) => {
    await a.click("Convert");
    await a.click("QR code");
    const code = `document.querySelector(${js(`${PANE} svg[role=img] path`)})?.getAttribute("d")`;
    ok(await a.ev(`document.querySelector(${js(`${PANE} svg[role=img]`)})?.getAttribute("aria-label").endsWith("https://yt2mp.albis.dev")`), "our own site first");
    const ours = await a.ev(code);
    await a.type(`${PANE} input, ${PANE} textarea`, WATCH);
    await a.until(`document.querySelector(${js(`${PANE} svg[role=img] path, ${PANE} svg[role=img] rect`)})`, "the code");
    ok((await a.ev(code)) !== ours, "the code didn't change with the link");
  },
  "updates: on Linux GitHub is offered, unless the system brings them": async (a) => {
    for (const bySystem of [false, true]) {
      await a.goto();
      await a.ev(`window.__TAURI_OS_PLUGIN_INTERNALS__.platform = "linux"`);
      await a.answer("plugin:updater|check", { rid: 1, currentVersion: "1.0.0", version: "9.9.9" });
      await a.answer("updated_by_system", bySystem);
      await a.see("Version 9.9.9 is " + (bySystem ? "out. It comes with your system updates." : "on GitHub."));
      ok((await a.ev(`document.body.innerText.includes("Open GitHub")`)) === !bySystem, "the wrong button");
    }
  },
  "a broken answer shows the crash screen, not a blank window": async (a) => {
    await a.paste("YouTube", WATCH, { kind: "video", video: { ...data.video().video, qualities: 5, title: null } });
    await a.see("Something broke.");
    a.errors.length = 0;
  },
  "the chosen language and theme stay": async (a) => {
    await a.prefs({ language: "tr" });
    await a.see("Bir link yapıştır.");
    await a.css("[aria-label='Açık temaya geç']");
    await a.goto();
    ok((await a.ev("document.documentElement.dataset.theme")) === "light", "the theme was forgotten");
    await a.see("Bir link yapıştır.");
  },
};

// Longest words and tallest letters: nothing may be cut or stick out.
for (const [lang] of LANGS) {
  checks[`layout: ${lang}`] = async (a) => {
    await a.prefs({ language: lang });
    const look = async (where) => {
      const bad = [
        ...(await a.spills()),
        ...(await a.ev("[...document.querySelectorAll('.pane:not([hidden]) button,.set-box button')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).textOverflow !== 'ellipsis').map((e) => 'cut: ' + e.textContent.slice(0, 40))")),
      ];
      ok(!bad.length, `${where}: ${bad.join(" | ")}`);
    };
    for (const [w, h] of [[900, 760], [560, 480]]) {
      await a.view(w, h);
      await a.goto();
      const tabs = await a.ev("document.querySelectorAll('.rail-item').length");
      for (let i = 0; i < tabs; i++) {
        await a.ev(`document.querySelectorAll('.rail-item')[${i}].click()`);
        await wait(60);
        await look(`${w} wide, tab ${i + 1}`);
      }
      await a.ev("document.querySelectorAll('.rail-item')[0].click()");
      await a.answer("fetch_info", data.video());
      await a.type(`${PANE} input`, WATCH);
      await a.ev(`document.querySelector(${js(`${PANE} form`)}).requestSubmit()`);
      await a.see("Blender Studio");
      await look(`${w} wide, a video`);
      await a.ev("[...document.querySelectorAll('.chrome-btn')].at(-1).click()");
      await a.until("document.querySelectorAll('.nv').length === 7", "settings");
      for (let i = 0; i < 7; i++) {
        await a.ev(`document.querySelectorAll('.nv')[${i}].click()`);
        await wait(60);
        await look(`${w} wide, settings ${i + 1}`);
      }
    }
  };
}

const up = () => fetch(URL_).then((r) => r.ok, () => false);
let server;
if (!(await up())) {
  const vite = fileURLToPath(new URL("../../node_modules/vite/bin/vite.js", import.meta.url));
  server = spawn(process.execPath, [vite, "--port", "5173", "--strictPort"], { stdio: "ignore", cwd: fileURLToPath(new URL("../..", import.meta.url)) });
  for (let i = 0; i < 100 && !(await up()); i++) await wait(150);
}

const word = process.argv[2] ?? "";
const queue = Object.entries(checks).filter(([name]) => name.includes(word));
let failed = 0;
async function worker() {
  for (let next; (next = queue.shift()); ) {
    const [name, check] = next;
    const b = await open(URL_);
    try {
      await b.goto();
      await check(app(b));
      ok(!b.errors.length, `the page reported an error: ${b.errors[0]}`);
      console.log(`ok    ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}\n      ${e.message.replaceAll("\n", "\n      ")}`);
    }
    await b.close();
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
server?.kill();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
