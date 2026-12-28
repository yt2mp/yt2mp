/// Every download in the app, from any screen, in one line: one transfer at a
/// time, the rest waiting their turn. Kept outside React so a download goes on
/// when the screen that started it is gone (another tab, a new fetch), and the
/// title bar's Downloads list can still show and stop it.

import { t } from "@/lib/i18n";
import { useSyncExternalStore } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import type { DownloadProgress, StartDownloadArgs } from "@/lib/api";
import { loadPrefs } from "@/lib/prefs";
import { asksYouTube } from "@/lib/sources";

export type JobState = "waiting" | "running" | "done" | "failed" | "stopped";

export interface Job extends StartDownloadArgs {
  state: JobState;
  progress: DownloadProgress;
  filePath: string | null;
  error: string | null;
}

/// One at a time: several transfers to the same site get the address
/// throttled, and then every one of them fails instead of one.
const AT_ONCE = 1;
export const WAITING = "Waiting in line";
/// YouTube doubts this connection; the same words as BOT_CHECK in platform.rs.
/// Every further request makes it last longer.
export const BOT_CHECK =
  "YouTube is asking this connection to prove it's not a robot. Wait a while, then try again.";

let jobs: Job[] = [];
const starts = new Map<string, () => void>();
const cancels = new Map<string, (why?: string) => void>();
let running = 0;
/// Finished since the last notice, for the one notice when the line empties.
let finished: Job[] = [];
const listeners = new Set<() => void>();

/// The line survives the app closing: what was running or waiting is written
/// down at every change and picked up again at the next start.
const KEY = "yt2mp.queue.v1";
let unfinished: StartDownloadArgs[] = (() => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
})();

function changed(next: Job[]) {
  jobs = next;
  for (const l of listeners) l();
}

/// Set before the window starts over: what is stopped for that is unfinished,
/// not stopped, so the list on disk is left as it stands.
let frozen = false;
export function freeze(): Job[] {
  frozen = true;
  return jobs.filter((j) => j.state === "running");
}

function save() {
  if (frozen) return;
  const live = jobs
    .filter((j) => j.state === "waiting" || j.state === "running")
    .map(({ state: _s, progress: _p, filePath: _f, error: _e, ...args }) => args);
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...unfinished, ...live]));
  } catch {
    // Storage full or blocked: the line then lasts as long as the window.
  }
}

/// What the last run left undone, handed over once.
export function takeUnfinished(): StartDownloadArgs[] {
  const left = unfinished;
  unfinished = [];
  return left;
}

function set(id: string, change: Partial<Job>) {
  changed(jobs.map((j) => (j.id === id ? { ...j, ...change } : j)));
  if (change.state) save();
}

listen<{ id: string } & DownloadProgress>("download:progress", ({ payload }) => {
  const job = jobs.find((j) => j.id === payload.id);
  if (job?.state === "running") {
    set(job.id, { progress: { percent: payload.percent, stage: payload.stage, transfer: payload.transfer } });
  }
}).catch(() => {});

function pump() {
  while (!frozen && running < AT_ONCE) {
    const next = jobs.find((j) => j.state === "waiting" && starts.has(j.id));
    if (!next) break;
    const go = starts.get(next.id)!;
    starts.delete(next.id);
    running++;
    go();
  }
}

/// The download already in line for the same file, if there is one. Another
/// quality of the same video is another file.
export function inLine(want: Pick<Job, "url" | "format" | "quality" | "codec">): Job | undefined {
  const same = <T>(a: T | undefined, b: T | undefined) => (a ?? b) === (b ?? a);
  return jobs.find(
    (j) =>
      (j.state === "waiting" || j.state === "running") &&
      j.url === want.url &&
      j.format === want.format &&
      same(j.quality, want.quality) &&
      same(j.codec, want.codec)
  );
}

/// Runs `start` when the download's turn comes. Until then the screen that
/// asked hears "Waiting in line" as its progress, the same way it hears Rust.
export function runQueued(
  job: StartDownloadArgs,
  start: () => Promise<string>
): Promise<string> {
  // The same song twice in a row is a double click or a run started again
  // after leaving its screen, never a wish for "name (2).mp3".
  if (inLine(job)) {
    return Promise.reject("Already downloading");
  }
  changed([
    ...jobs,
    { ...job, state: "waiting", progress: { percent: 0, stage: WAITING }, filePath: null, error: null },
  ]);
  save();

  return new Promise<string>((resolve, reject) => {
    cancels.set(job.id, (why) => {
      starts.delete(job.id);
      cancels.delete(job.id);
      set(job.id, why ? { state: "failed", error: why } : { state: "stopped" });
      reject(why ?? "Download stopped");
    });
    starts.set(job.id, async () => {
      cancels.delete(job.id);
      set(job.id, { state: "running", progress: { percent: 0, stage: "Starting" } });
      try {
        const filePath = await start();
        set(job.id, { state: "done", filePath, progress: { percent: 100, stage: "Saved" } });
        resolve(filePath);
      } catch (err) {
        const error = typeof err === "string" ? err : "Download failed.";
        set(job.id, {
          state: error === "Download stopped" ? "stopped" : "failed",
          error: error === "Download stopped" || error === "Save cancelled" ? null : error,
        });
        reject(err);
        // The rest of the line would only be refused too. They end as failed,
        // which keeps them on screen with "Try again".
        if (error === BOT_CHECK) {
          for (const j of jobs) {
            if (j.state === "waiting" && asksYouTube(j.url)) cancels.get(j.id)?.(BOT_CHECK);
          }
        }
      } finally {
        running--;
        const ended = jobs.find((j) => j.id === job.id);
        if (ended) finished.push(ended);
        pump();
        if (running === 0 && !jobs.some((j) => j.state === "waiting")) void tellWhenAway();
      }
    });
    pump();
    // Said only when it really waits: sent after it started, the event would
    // land after Rust's first one and stick "Waiting" on a running row.
    if (starts.has(job.id)) void emit("download:progress", { id: job.id, percent: 0, stage: WAITING });
  });
}

/// Work a running download does before Rust knows about it. Stop ends the wait
/// at once; the answer, when it comes, is dropped.
export function stoppable<T>(id: string, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    cancels.set(id, () => {
      cancels.delete(id);
      reject("Download stopped");
    });
    work.then(resolve, reject).finally(() => cancels.delete(id));
  });
}

/// Fills in what a job was missing when it joined the line.
export function describe(id: string, what: Pick<Job, "title" | "record">) {
  changed(jobs.map((j) => (j.id === id ? { ...j, ...what } : j)));
}

/// Takes a download out of the line before it starts. False once it runs:
/// then Rust is the one to stop it.
export function cancelQueued(id: string): boolean {
  const cancel = cancels.get(id);
  cancel?.();
  return Boolean(cancel);
}

export function clearFinished() {
  changed(jobs.filter((j) => j.state === "waiting" || j.state === "running"));
}

/// Takes one ended download off the list, when it is about to be tried again.
export function forget(id: string) {
  changed(jobs.filter((j) => j.id !== id));
}

/// A Windows notice when the line empties while the window is not in front:
/// one for the batch, not one per song of a 40-song mix.
async function tellWhenAway() {
  const batch = finished;
  finished = [];
  if (document.hasFocus() || !loadPrefs().notifyWhenDone) return;
  const saved = batch.filter((j) => j.state === "done");
  const failed = batch.filter((j) => j.state === "failed");
  if (saved.length === 0 && failed.length === 0) return;
  try {
    const n = await import("@tauri-apps/plugin-notification");
    let allowed = await n.isPermissionGranted();
    if (!allowed) allowed = (await n.requestPermission()) === "granted";
    if (!allowed) return;
    n.sendNotification({
      title:
        saved.length === 1 && failed.length === 0
          ? t("Download finished")
          : t(saved.length === 1 ? "1 download finished" : "{n} downloads finished", { n: saved.length }),
      body:
        saved.length === 1 && failed.length === 0
          ? saved[0].title
          : failed.length > 0
            ? t("{n} didn't download. Open yt2mp to see why.", { n: failed.length })
            : saved.map((j) => j.title).slice(0, 3).join(", "),
    });
  } catch {
    // No notice is no loss: the list in the window says the same.
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const getJobs = () => jobs;

export function useJobs(): Job[] {
  return useSyncExternalStore(subscribe, () => jobs);
}

/// True while anything is running or waiting. A plain yes or no, so whoever
/// only asks this is not redrawn at every percent.
export function useTransferring(): boolean {
  return useSyncExternalStore(subscribe, () =>
    jobs.some((j) => j.state === "waiting" || j.state === "running")
  );
}
