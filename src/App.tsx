import { setLang, systemLang, t } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import {
  fetchInfo,
  linkBrief,
  onAiLimit,
  setTray,
  startDownload,
  type Mode,
  type PlaylistEntry,
  type InfoResult,
  type PlaylistInfo,
  type Post,
  type SearchHit,
  type VideoInfo,
} from "@/lib/api";
import {
  HISTORY_CHANGED,
  clearHistory,
  loadHistory,
  removeHistory,
  type HistoryItem,
} from "@/lib/history";
import AiScreen from "@/screens/AiScreen";
import ConvertScreen, { type ConvertPage } from "@/screens/ConvertScreen";
import FindScreen from "@/screens/FindScreen";
import ImagesScreen from "@/screens/ImagesScreen";
import HistoryScreen from "@/screens/HistoryScreen";
import { lookUp } from "@/lib/ahead";
import SettingsScreen, { type SettingsPage } from "@/screens/SettingsScreen";
import Trouble from "@/screens/Trouble";
import { startLogin } from "@/lib/login";
import LinkTab from "@/screens/LinkTab";
import SourceRail, { type TabId } from "@/components/SourceRail";
import WindowControls from "@/components/WindowControls";
import StyleGlyph, { hasStyled } from "@/components/StyleGlyph";
import { useIconSet } from "@/lib/iconSet";
import FirstRun from "@/components/FirstRun";
import AppLogo from "@/components/AppLogo";
import Toaster from "@/components/Toaster";
import BrowserStrip from "@/components/BrowserStrip";
import BrowserView from "@/components/BrowserView";
import { toolsStatus, type ToolsStatus } from "@/lib/api";
import { asksYouTube, isMatched, tabForUrl, type DownloadTarget } from "@/lib/sources";
import {
  activate as activateTab,
  BROWSER,
  closeTab,
  cycle as cycleTabs,
  focusAddress,
  getBrowser,
  newTab,
  onTabKey,
  reopenClosed,
  startBrowser,
  useBrowser,
  type KeyName,
} from "@/lib/browser";

/// The browser's shortcuts, read from a key press in the app's own window.
/// A press inside a page is read in Rust (tabs.rs) and arrives as a name.
function shortcutOf(e: KeyboardEvent): KeyName | null {
  const k = e.key.toLowerCase();
  if (e.ctrlKey && e.shiftKey && k === "t") return "reopen";
  if (e.ctrlKey && k === "t") return "new";
  if (e.ctrlKey && (k === "w" || k === "f4")) return "close";
  if ((e.ctrlKey && k === "l") || (e.altKey && k === "d") || k === "f6") return "address";
  if (e.ctrlKey && k === "tab") return e.shiftKey ? "prev" : "next";
  if (e.ctrlKey && k === "pageup") return "prev";
  if (e.ctrlKey && k === "pagedown") return "next";
  return null;
}
import { look } from "@/lib/updater";
import { linksIn } from "@/lib/links";
import { BOT_CHECK, takeUnfinished, useTransferring } from "@/lib/queue";
import DownloadsButton from "@/components/DownloadsPanel";
import { offerUpdate } from "@/lib/updateFlow";
import { loadPrefs, usePrefs } from "@/lib/prefs";
import { dismissToast, toast } from "@/lib/toast";
import {
  apply as applyTheme,
  loadPref,
  onSystemChange,
  resolve as resolveTheme,
  savePref,
  type ThemePref,
} from "@/lib/theme";

export default function App() {
  const iconStyle = usePrefs().iconStyle;
  // Before anything below is drawn, so nothing flashes in English.
  setLang(usePrefs().language || systemLang());
  useIconSet(iconStyle);
  const [tab, setTab] = useState<TabId>(() => loadPrefs().startTab);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingPhrase, setLoadingPhrase] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<VideoInfo | null>(null);
  /// What else an AI search may have meant, for when the first isn't it.
  const [others, setOthers] = useState<SearchHit[]>([]);
  const [playlist, setPlaylist] = useState<PlaylistInfo | null>(null);
  const [post, setPost] = useState<Post | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("general");
  const [theme, setTheme] = useState<ThemePref>(loadPref);
  // null while the first check is in flight — the window stays empty for that
  // moment rather than flashing the main UI and then covering it.
  const [tools, setTools] = useState<ToolsStatus | null>(null);
  // A conversion runs in Rust the same way a download does, so it has to block
  // the same things: switching tabs away from its Stop button, and installing
  // an update that would kill the process.
  const [converting, setConverting] = useState(false);
  const [convertPage, setConvertPage] = useState<ConvertPage>("files");
  const [qrSeed, setQrSeed] = useState<{ text: string; name: string } | null>(null);
  useEffect(() => {
    const show = (e: Event) => {
      setQrSeed((e as CustomEvent<{ text: string; name: string }>).detail);
      setConvertPage("qr");
      setTab("convert");
    };
    window.addEventListener("yt2mp:qr", show);
    return () => window.removeEventListener("yt2mp:qr", show);
  }, []);
  // Downloads started from the page scanner and from a playlist. Each screen
  // owns its own rows, so each reports whether any of them is still running.
  // Kept apart from `converting` so the message names the right thing: the
  // scanner used to share that flag, and told people to finish a
  // "conversion" while they were downloading.
  // Set by the browser's Download button on a page no source recognises: the
  // scan screen then reads that tab. `n` makes a repeat of the same tab count.
  const [liveScan, setLiveScan] = useState<{ id: string; n: number } | null>(null);

  // A web page in front covers the app's own screen, which stays mounted
  // underneath so a running download or conversion keeps its row.
  const { tabs: webTabs, active: webActive } = useBrowser();
  const webTab = webTabs.find((t) => t.id === webActive) ?? null;
  const browsing = webTab !== null;

  // AI is the one tab that isn't a site — it takes free text rather than a URL.
  const mode: Mode = tab === "ai" ? "ai" : "link";

  useEffect(() => {
    const read = () => setHistory(loadHistory());
    read();
    window.addEventListener(HISTORY_CHANGED, read);
    return () => window.removeEventListener(HISTORY_CHANGED, read);
  }, []);

  // Downloads the last run was closed in the middle of go back in the line.
  const ready = tools?.ready ?? false;
  useEffect(() => {
    if (!ready) return;
    const left = takeUnfinished();
    if (left.length === 0) return;
    for (const args of left) startDownload({ ...args, id: crypto.randomUUID() }).catch(() => {});
    toast({
      id: "resumed",
      tone: "info",
      title: t(left.length === 1 ? "Picking up 1 unfinished download" : "Picking up {n} unfinished downloads", { n: left.length }),
      body: t("They're in the Downloads list at the top."),
    });
  }, [ready]);

  const { closeToTray } = usePrefs();
  useEffect(() => {
    if (BROWSER) setTray(closeToTray).catch(() => {});
  }, [closeToTray]);

  // Are the external binaries there? On a fresh install they are not, and the
  // first-run screen takes over until they are.
  useEffect(() => {
    toolsStatus()
      .then(setTools)
      // A failure here means the check itself broke, not that the tools are
      // missing. Assume ready rather than blocking a working app behind a
      // download screen it does not need.
      .catch(() => setTools({ ready: true, missing: [], ytdlpVersion: null }));
  }, []);

  // Look for a new version, a few seconds after launch. Deliberately not on
  // mount: opening the app should never wait on the network, and someone who
  // launched it to grab one video will be done before this ever fires.
  useEffect(() => {
    if (!loadPrefs().checkOnLaunch) return;
    const timer = setTimeout(() => {
      look()
        .then((found) => {
          if (found) offerUpdate(found, () => busyRef.current);
        })
        .catch(() => {});
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  // The shared AI keys give each install a small daily allowance. When it
  // runs out the feature keeps working without the model, so say so once,
  // instead of leaving the person to wonder why results got worse.
  useEffect(
    () =>
      onAiLimit((kind) =>
        toast({
          id: `ai-${kind}`,
          tone: "warn",
          sticky: true,
          title:
            kind === "search"
              ? t("Daily AI search limit reached")
              : t("Song matches are not being checked by AI"),
          body:
            kind === "search"
              ? t("Searching with your exact words instead. Add your own key in Settings, AI, for no limit.")
              : t("Today's AI checks are used up, so songs are matched without them and a few may be the wrong version. Add your own key in Settings, AI, for no limit."),
        })
      ),
    []
  );

  // Paint the resolved theme, and keep following the OS while the preference
  // is "system" — someone whose desktop switches to dark at sunset should see
  // the app switch with it, without restarting.
  useEffect(() => {
    applyTheme(resolveTheme(theme));
    savePref(theme);
    if (theme !== "system") return;
    return onSystemChange(() => applyTheme(resolveTheme("system")));
  }, [theme]);

  // Tab shortcuts, from the app's window and from inside pages.
  useEffect(() => {
    if (!BROWSER) return;
    startBrowser();
    const run = (key: KeyName, from?: string) => {
      const { active } = getBrowser();
      if (key === "new") newTab();
      else if (key === "reopen") reopenClosed();
      else if (key === "next") cycleTabs(1);
      else if (key === "prev") cycleTabs(-1);
      else if (key === "close") {
        const id = from ?? active;
        if (id) closeTab(id);
      } else if (key === "address" && active) focusAddress();
    };
    onTabKey(run);
    const onKey = (e: KeyboardEvent) => {
      const key = shortcutOf(e);
      if (!key) return;
      e.preventDefault();
      run(key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Which fetch the screen belongs to; an answer to an older one is dropped.
  const fetchRun = useRef(0);

  async function loadInfo(targetUrl: string, targetMode: Mode) {
    const clean = targetUrl.trim();
    const run = ++fetchRun.current;
    setLoading(false);
    setError(null);
    setInfo(null);
    setPlaylist(null);
    setPost(null);
    if (!clean) return;

    // Several links make one list, downloaded the way a playlist is.
    const links = targetMode === "ai" ? [] : linksIn(clean);
    if (links.length > 1) {
      loadLinks(links, targetMode);
      return;
    }

    setLoading(true);
    setLoadingPhrase(0);

    // AI mode genuinely takes longer — step the phrase forward so the button
    // visibly progresses instead of sitting on one word for the whole wait.
    const phraseTimer =
      targetMode === "ai"
        ? setInterval(() => {
            setLoadingPhrase((p) => Math.min(p + 1, 3));
          }, 2500)
        : null;

    try {
      const data = await (targetMode === "ai" ? fetchInfo(clean, "ai") : lookUp(clean, fetchInfo));
      if (run !== fetchRun.current) return;
      if (data.kind === "playlist") {
        setPlaylist(data.playlist);
      } else if (data.kind === "video") {
        setInfo(data.video);
        setOthers(data.others ?? []);
      } else setPost(data.post);
    } catch (err) {
      if (run !== fetchRun.current) return;
      setError(typeof err === "string" ? err : "Something went wrong.");
    } finally {
      if (phraseTimer) clearInterval(phraseTimer);
      if (run === fetchRun.current) setLoading(false);
    }
  }

  /// "Not it?": another of the AI's finds takes the place of the one shown,
  /// which joins the others. The words stay as they were typed.
  async function showOther(hit: SearchHit) {
    if (!info) return;
    const run = ++fetchRun.current;
    const back: SearchHit = { id: info.id, title: info.title, channel: info.uploader, duration: info.duration };
    setLoading(true);
    setLoadingPhrase(3);
    setInfo(null);
    try {
      const data = await fetchInfo(`https://www.youtube.com/watch?v=${hit.id}`, "link");
      if (run !== fetchRun.current || data.kind !== "video") return;
      setInfo(data.video);
      setOthers((l) => l.map((o) => (o.id === hit.id ? back : o)));
    } catch (err) {
      if (run === fetchRun.current) setError(typeof err === "string" ? err : "Something went wrong.");
    } finally {
      if (run === fetchRun.current) setLoading(false);
    }
  }

  /// Shows the list at once, each row under its address, and fills in titles
  /// as the links answer. Rows are read without their formats; a row works
  /// those out when it is downloaded. A link that is itself a playlist or
  /// album opens out into its tracks. Spotify and Deezer go the long way: yt-dlp cannot
  /// read them. YouTube, which their songs come from too, is asked two at a
  /// time with a breath between, and no more at all once it doubts us.
  function loadLinks(links: string[], targetMode: Mode) {
    const id = `links-${Date.now()}`;
    const run = fetchRun.current;
    setPlaylist({
      id,
      title: t("{n} links", { n: links.length }),
      entries: links.map((url) => ({ id: url, title: url, url, duration: 0, uploader: "", thumbnail: "" })),
    });
    const fill = (url: string, entries: (e: PlaylistEntry) => PlaylistEntry[]) =>
      setPlaylist((p) =>
        p?.id === id ? { ...p, entries: p.entries.flatMap((e) => (e.url === url ? entries(e) : [e])) } : p
      );
    const reader = async (waiting: string[], pause: number) => {
      while (waiting.length > 0 && run === fetchRun.current) {
        const url = waiting.shift()!;
        try {
          if (isMatched(tabForUrl(url))) {
            const data = await fetchInfo(url, targetMode);
            fill(url, (e) =>
              data.kind === "video"
                ? [{ ...e, title: data.video.title, duration: data.video.duration, uploader: data.video.uploader }]
                : data.kind === "playlist"
                  ? data.playlist.entries
                  : [e]
            );
          } else {
            const rows = await linkBrief(url);
            fill(url, (e) => (rows.length === 1 ? [{ ...rows[0], id: e.id, url: rows[0].url || e.url }] : rows));
          }
        } catch (err) {
          if (err === BOT_CHECK) {
            waiting.length = 0;
            toast({ id: "robot", tone: "warn", title: t("YouTube stopped answering"), body: t(BOT_CHECK) });
            return;
          }
          fill(url, (e) => [{ ...e, uploader: typeof err === "string" ? err : "Couldn't read this link." }]);
        }
        await new Promise((r) => setTimeout(r, pause));
      }
    };
    const slow = links.filter(asksYouTube);
    const rest = links.filter((l) => !asksYouTube(l));
    for (let i = 0; i < 2; i++) void reader(slow, 500);
    for (let i = 0; i < 4; i++) void reader(rest, 0);
  }

  /// True while any transfer is still running. Two things check it: switching
  /// tabs (which would hide a live download's Stop button) and installing an
  /// update (which would kill the transfer outright). A local conversion
  /// counts for both reasons, so it is folded in here rather than checked
  /// separately at each call site.
  const transferring = useTransferring();
  const downloadInProgress = converting || transferring;

  // The update toast outlives this render, so it asks through a ref.
  const busyRef = useRef(downloadInProgress);
  busyRef.current = downloadInProgress;

  function switchTab(next: TabId) {
    if (next === tab) return;

    fetchRun.current++;
    setLoading(false);
    setTab(next);
    setUrl("");
    setError(null);
    setInfo(null);
    setPlaylist(null);
    setPost(null);
  }

  /// Typing or pasting a link from another site moves to that site's tab.
  /// The tab is a label for what you're doing, not a filter that rejects
  /// links — being told "wrong tab" for a URL the app can clearly handle
  /// would be pure friction.
  function handleUrlChange(next: string) {
    setUrl(next);
    if (tab === "ai") return; // AI takes prose, not URLs
    if (tab === "other" && linksIn(next).length > 1) return; // a mixed list stays where it is

    const detected = tabForUrl(next);
    // "other" is the catch-all; don't yank someone off a specific tab for it.
    if (detected && detected !== "other" && detected !== tab) {
      setTab(detected);
      setError(null);
    }
  }

  function replayHistory(item: HistoryItem) {
    // History stores resolved page URLs whichever tab found them, so a replay
    // always goes through link mode — landing on the tab the item came from.
    setTab(item.platform ?? tabForUrl(item.url) ?? "other");
    setUrl(item.url);
    setError(null);
    setInfo(null);
    setPlaylist(null);
    setPost(null);
    loadInfo(item.url, "link");
  }

  /// The browser's Download button: back to the app, to the source the page
  /// belongs to, with the page's address fetched straight away.
  function downloadFromPage(target: DownloadTarget) {
    activateTab(null);
    setSettingsOpen(false);
    if (target.tab === "other" && target.pageTab) {
      setTab("scan");
      setLiveScan((prev) => ({ id: target.pageTab!, n: (prev?.n ?? 0) + 1 }));
      return;
    }
    setTab(target.tab);
    setUrl(target.url);
    setError(null);
    setInfo(null);
    setPlaylist(null);
    setPost(null);
    loadInfo(target.url, "link");
  }

  /// A link copied elsewhere, offered when the window comes back to the
  /// front. Each copy is offered once, restarts included; one already in the
  /// box is not.
  const offerCopied = useRef<() => void>(() => {});
  offerCopied.current = async () => {
    if (!loadPrefs().offerClipboard || needsTools) return;
    let text = "";
    try {
      const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
      text = (await readText()) ?? "";
    } catch {
      return; // Empty, or a picture: nothing to offer.
    }
    const links = linksIn(text.slice(0, 20000)).filter((l) => tabForUrl(l));
    const key = links.join(" ");
    if (!links.length || window.localStorage.getItem("yt2mp.offered") === key || url.includes(links[0])) return;
    window.localStorage.setItem("yt2mp.offered", key);
    toast({
      id: "clipboard",
      tone: "info",
      title: links.length === 1 ? t("Download the copied link?") : t("Download the {n} copied links?", { n: links.length }),
      body: links.length === 1 ? links[0] : links.slice(0, 2).join("\n") + (links.length > 2 ? "\n…" : ""),
      sticky: true,
      actions: [
        {
          label: t("Fetch"),
          primary: true,
          enter: true,
          onClick: () => {
            dismissToast("clipboard");
            activateTab(null);
            setSettingsOpen(false);
            setTab(tabForUrl(links[0]) ?? "other");
            setUrl(key);
            setError(null);
            setInfo(null);
            setPlaylist(null);
            setPost(null);
            loadInfo(key, "link");
          },
        },
        { label: t("Not now"), onClick: () => dismissToast("clipboard") },
      ],
    });
  };
  useEffect(() => {
    const onFocus = () => void offerCopied.current();
    window.addEventListener("focus", onFocus);
    const first = window.setTimeout(onFocus, 1500);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearTimeout(first);
    };
  }, []);

  // Before the tools exist there is nothing the app can actually do, so the
  // first-run screen replaces the UI rather than sitting on top of it. The
  // chrome stays, because the window still needs to be movable and closable.
  const needsTools = tools !== null && !tools.ready;

  // Nothing fetched: the screen is otherwise a bare input in a black field,
  // so it gets a heading naming the active source and a line saying what that
  // source takes. Once there is a result on screen the page has its own
  // subject and the heading would just be a second one competing with it.
  // The converter is never "bare": its own list is the subject of the screen
  // from the first file on, and centring it would move the whole list every
  // time a file was added.

  /// Back to the empty box, on the same tab.
  function reset(words = "") {
    fetchRun.current++;
    setLoading(false);
    setUrl(words);
    setError(null);
    setInfo(null);
    setPlaylist(null);
    setPost(null);
  }
  const link = { url, busy: loading, onUrl: handleUrlChange, onSubmit: () => loadInfo(url, mode) };
  const result: InfoResult | null = post ? { kind: "post", post } : playlist ? { kind: "playlist", playlist } : info ? { kind: "video", video: info } : null;
  const screen =
    tab === "history" ? (
      <HistoryScreen history={history} onReplay={replayHistory} onRemove={(id) => setHistory(removeHistory(id))} onClear={() => setHistory(clearHistory())} />
    ) :
    error ? (
      <Trouble error={error} tab={tab} onRetry={() => loadInfo(url, mode)} onNew={() => reset(tab === "ai" ? url : "")} onLogin={(site) => startLogin(site, () => loadInfo(url, mode))} />
    ) : tab === "ai" ? (
      <AiScreen link={link} step={loadingPhrase} info={info} others={others} onOther={showOther} onAgain={() => reset(url)} />
    ) : (
      <LinkTab tab={tab} result={result} link={link} onNew={() => reset()} />
    );

  return (
    // The tab sets --accent for the whole window. Surfaces stay neutral in
    // every tab; only the controls that carry meaning take the colour.
    <div className={`page page-${tab}${BROWSER ? "" : " page-edged"}`}>
      {/* One title bar across the top, source rail down the left. The rail
          used to be a second chrome row, which cost 42px of height on every
          screen — the thing a 768px laptop has least of. */}
      <div className="chrome">
        <div className="chrome-bar">
          {/* Empty space drags the window. It has to come before the buttons
              so a click on one is never swallowed by the drag handler. */}
          {BROWSER ? (
            <>
              <BrowserStrip />
              <div className="chrome-drag chrome-drag-min" data-tauri-drag-region />
            </>
          ) : (
            <div className="chrome-drag" data-tauri-drag-region>
              <span className="chrome-title">
                <AppLogo size={18} />
                yt2mp
              </span>
            </div>
          )}
        <DownloadsButton onOpen={() => browsing && activateTab(null)} />
        <button
          type="button"
          className="chrome-btn"
          aria-label={
            resolveTheme(theme) === "dark" ? t("Switch to light theme") : t("Switch to dark theme")
          }
          title={resolveTheme(theme) === "dark" ? t("Light theme") : t("Dark theme")}
          // Flips what is on screen, every click. It used to cycle
          // system → light → dark → system, and on a dark desktop the
          // dark → system step changed nothing visible, so going from dark
          // to light took two clicks. "Follow the system" is still one pick
          // away in Settings.
          onClick={() => setTheme(resolveTheme(theme) === "dark" ? "light" : "dark")}
        >
          {hasStyled(iconStyle, resolveTheme(theme) === "dark" ? "moon" : "sun") ? (
            <StyleGlyph style={iconStyle} name={resolveTheme(theme) === "dark" ? "moon" : "sun"} size={17} />
          ) : resolveTheme(theme) === "dark" ? (
            <MoonIcon />
          ) : (
            <SunIcon />
          )}
        </button>
        <button
          type="button"
          className={`chrome-btn${settingsOpen && !browsing ? " chrome-btn-on" : ""}`}
          aria-label={t("Settings")}
          title={t("Settings")}
          onClick={() => {
            // Settings open on the app's screen, which a page would cover.
            if (browsing) {
              activateTab(null);
              setSettingsOpen(true);
            } else {
              setSettingsOpen((v) => !v);
            }
          }}
        >
          {hasStyled(iconStyle, "settings") ? (
            <StyleGlyph style={iconStyle} name="settings" size={17} />
          ) : (
            <GearIcon />
          )}
          </button>
          <WindowControls />
        </div>
      </div>

      {/* The rail is hidden while the tools are still downloading: it is a
          source picker for a form that cannot run yet. */}
      {webTab ? <BrowserView tab={webTab} onDownload={downloadFromPage} /> : null}
      <div className={`body${browsing ? " body-away" : ""}`}>
        {needsTools ? null : (
          <SourceRail active={tab} onSelect={switchTab} />
        )}

        <div className="body-main">
      {settingsOpen ? (
        <div className="set-box">
        <SettingsScreen
          start={settingsPage}
          onClose={() => {
            setSettingsOpen(false);
            // The history's size and contents are set in there.
            setHistory(loadHistory());
          }}
          theme={theme}
          onTheme={setTheme}
          busy={downloadInProgress}
          onLogin={(site) =>
            startLogin(site, () => {
              setSettingsPage("accounts");
              setSettingsOpen(true);
            })
          }
        />
        </div>
      ) : null}

      {needsTools ? <FirstRun onReady={setTools} /> : null}

      {/* The link screens are not merely hidden while the tools download:
          their field takes the caret, and it can't work yet. */}
      {/* Stays mounted, so a running conversion survives a look at another tab. */}
      <div className="pane" hidden={tab !== "convert" || needsTools}>
        <ConvertScreen active={tab === "convert" && !settingsOpen} page={convertPage} onPage={setConvertPage} seed={qrSeed} onBusy={setConverting} />
      </div>
      <div className="pane" hidden={tab !== "scan" || needsTools}>
        <FindScreen live={liveScan} active={tab === "scan" && !settingsOpen} />
      </div>
      <div className="pane" hidden={tab !== "images" || needsTools}>
        <ImagesScreen />
      </div>
      {needsTools || tab === "convert" || tab === "scan" || tab === "images" ? null : <div key={tab} className="pane">{screen}</div>}
        </div>
      </div>
      {/* Nothing drawn here shows over a page, so toasts wait for the app's
          screen; the app's tab in the strip says one is there. */}
      {browsing ? null : <Toaster />}
    </div>
  );
}

/// The title bar's three glyphs, drawn as one set: same 24 grid, same
/// 1.8 stroke, round caps, so they sit beside the window controls as equals.
function ChromeIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function SunIcon() {
  return (
    <ChromeIcon>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </ChromeIcon>
  );
}

function MoonIcon() {
  return (
    <ChromeIcon>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </ChromeIcon>
  );
}

function GearIcon() {
  return (
    <ChromeIcon>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </ChromeIcon>
  );
}
