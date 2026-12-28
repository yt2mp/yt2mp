// Chrome over its own debugging port: no test library to install.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EXE = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function open(url, { width = 900, height = 760 } = {}) {
  if (!EXE) throw new Error("Chrome or Edge not found; set CHROME to its path.");
  const dir = mkdtempSync(join(tmpdir(), "yt2mp-ui-"));
  const proc = spawn(EXE, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await wait(150);
    // Chrome picks a free port itself and writes it here.
    page = await Promise.resolve().then(() => readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]).then((port) => fetch(`http://127.0.0.1:${port}/json`)).then((r) => r.json()).then((l) => l.find((x) => x.type === "page")).catch(() => null);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) waiting.get(d.id)?.(d), waiting.delete(d.id);
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? "error");
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 400));
  };
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++n, (d) => r(d.result ?? d)), ws.send(JSON.stringify({ id: n, method, params }))));
  await Promise.all([send("Runtime.enable"), send("Page.enable")]);
  const view = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await view(width, height);
  const fake = readFileSync(new URL("./fake.js", import.meta.url), "utf8");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: fake });
  const ev = async (expression) => {
    const d = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (d.exceptionDetails) throw new Error(d.exceptionDetails.exception?.description ?? "evaluate failed");
    return d.result?.value;
  };
  const js = JSON.stringify;
  const until = async (expression, what = expression, ms = 4000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(40)) if (await ev(`!!(${expression})`).catch(() => false)) return;
    throw new Error(`never happened: ${what}\non screen: ${(await ev("document.body.innerText")).slice(0, 400)}`);
  };
  const FIND = `(s)=>[...document.querySelectorAll('button,[role=radio],[role=checkbox],.ep,.row,.li,.tr,.hr,.fr')].filter(e=>e.offsetParent).sort((a,b)=>(b.getAttribute('aria-label')===s)-(a.getAttribute('aria-label')===s)).find(e=>e.getAttribute('aria-label')===s||e.textContent.trim()===s)`;
  const api = {
    ev, until, errors, send, view,
    goto: async (path = "") => (await ev("window.old = 1"), await send("Page.navigate", { url: url + path }), await until("!window.old && document.querySelector('.rail-item')", "the app opens", 15000)),
    text: () => ev("document.body.innerText"),
    see: (s) => until(`document.body.innerText.includes(${js(s)})`, `"${s}" on screen`),
    click: async (s) => (await until(`!!(${FIND})(${js(s)})`, `a button "${s}"`), await ev(`(${FIND})(${js(s)}).click()`)),
    css: async (s) => (await until(`document.querySelector(${js(s)})`), await ev(`document.querySelector(${js(s)}).click()`)),
    type: async (s, text) => {
      await until(`document.querySelector(${js(s)})`);
      await ev(`(()=>{const e=document.querySelector(${js(s)});e.focus();const p=e.tagName=='TEXTAREA'?HTMLTextAreaElement:HTMLInputElement;Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,${js(text)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    },
    submit: () => ev("document.activeElement.form.requestSubmit()"),
    answer: (cmd, value) => ev(`fake.on(${js(cmd)}, ${typeof value === "string" && value.startsWith("=") ? value.slice(1) : js(value)})`),
    shot: async (file) => writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", { format: "jpeg", quality: 88 })).data, "base64")),
    // Anything cut off or spilling out of the pane sideways.
    spills: () => ev(`(()=>{const p=document.querySelector('.pane');if(!p)return[];const b=p.getBoundingClientRect();return[...p.querySelectorAll('button,h1,h2,p,b,span,input,em')].filter(e=>{const r=e.getBoundingClientRect();return e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&r.width&&!e.closest('[data-strip],.cv,.st,.pic')&&(r.right>b.right+1||r.left<b.left-1)}).map(e=>e.tagName+':'+e.textContent.slice(0,30)).slice(0,5)})()`),
    close: async () => (await send("Browser.close"), proc.kill()),
  };
  return api;
}
