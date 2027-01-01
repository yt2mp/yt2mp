// Stands in for the Rust side, so the interface runs in a plain browser.
// `fake.on(command, fn)` answers a command, `fake.emit(event, payload)` sends
// an event. Downloads run until `fake.step(percent)` or `fake.finish()`.
(() => {
  localStorage.setItem("yt2mp.offered", "x");
  const handlers = {}, callbacks = new Map(), listeners = {}, calls = [];
  let n = 1;
  const emit = (event, payload) => (listeners[event] ?? []).forEach((id) => callbacks.get(id)?.({ event, id, payload }));
  const live = new Map();
  const fake = (window.fake = {
    calls, emit, live,
    on: (cmd, fn) => (handlers[cmd] = typeof fn === "function" ? fn : () => fn),
    count: (cmd) => calls.filter((c) => c[0] === cmd).length,
    step: (percent, stage = "Downloading") =>
      live.forEach((_, id) => emit("download:progress", { id, percent, stage, transfer: { downloaded: percent * 4e5, speed: 9.4e6, eta: Math.round((100 - percent) / 4) } })),
    finish: (error) => {
      const all = [...live];
      live.clear();
      all.forEach(([, d]) => (error ? d.reject(error) : d.resolve("D:\\Videos\\yt2mp-file.mp4")));
    },
  });
  const run = (_id, extra = {}) => new Promise((resolve, reject) => live.set(_id, { resolve, reject, ...extra }));
  Object.assign(handlers, {
    tools_status: () => ({ ready: true, missing: [], ytdlp_version: "2026.12.20" }),
    app_version: () => "1.0.0",
    updated_by_system: () => false,
    download_folder: () => "D:\\Videos",
    start_download: (a) => run(a.id, a),
    convert_file: (a) => run(a.id, a),
    stop_download: ({ id }) => {
      live.get(id)?.reject("Download stopped");
      live.delete(id);
    },
    save_image: () => "D:\\Videos\\yt2mp-picture.jpg",
    save_text: () => "D:\\Videos\\yt2mp-text.txt",
    save_subs: () => "D:\\Videos\\yt2mp-subs.srt",
    get_settings: () => ({ cookies_from: null, download_dir: "D:\\Videos" }),
    ai_usage: () => ({ limit: 50, search_used: 36, verify_used: 19, resets_in: 18720, own_key: false, key_hint: null }),
    site_logins: () => ["instagram", "tiktok", "twitter", "youtube", "twitch"].map((site) => ({ site, signedIn: false })),
    detected_browsers: () => [],
    "plugin:clipboard-manager|read_text": () => "",
    "plugin:event|listen": ({ event, handler }) => ((listeners[event] ??= []).push(handler), handler),
    "plugin:event|unlisten": ({ event, eventId }) => void (listeners[event] = (listeners[event] ?? []).filter((x) => x !== eventId)),
    "plugin:event|emit": ({ event, payload }) => emit(event, payload),
  });
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (fn) => (callbacks.set(++n, fn), n),
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (p) => p,
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      return handlers[cmd] ? handlers[cmd](args ?? {}) : null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (event, id) => (listeners[event] = (listeners[event] ?? []).filter((x) => x !== id)) };
  window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "windows", os_type: "windows", eol: "\r\n", family: "windows", version: "11", arch: "x86_64", exe_extension: "exe" };
  window.isTauri = true;
})();
