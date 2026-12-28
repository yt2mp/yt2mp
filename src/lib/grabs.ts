/// The downloads one screen has started, looked up by the row they belong to.
/// Their state is read from the line (queue.ts) and kept here once they end,
/// so clearing the Downloads list does not un-save a row.

import { useEffect, useState } from "react";
import { downloadFolder, revealFile, startDownload, stopDownload, type StartDownloadArgs, type Transfer } from "@/lib/api";
import { inLine, useJobs, type Job } from "@/lib/queue";
import { loadPrefs } from "@/lib/prefs";

export interface Grab {
  at: "idle" | "waiting" | "running" | "done" | "failed";
  percent: number;
  stage: string;
  transfer?: Transfer;
  path: string | null;
  error: string | null;
}

export const IDLE: Grab = { at: "idle", percent: 0, stage: "", path: null, error: null };

export type Want = Omit<StartDownloadArgs, "id">;

export function grabOf(job: Job): Grab {
  const base = { ...IDLE, percent: job.progress.percent, stage: job.progress.stage, transfer: job.progress.transfer };
  switch (job.state) {
    case "running":
    case "waiting":
      return { ...base, at: job.state };
    case "done":
      return { ...base, at: "done", percent: 100, path: job.filePath };
    // Closing the folder dialog ends as "failed" without a reason.
    case "failed":
      return job.error ? { ...base, at: "failed", error: job.error } : IDLE;
    default:
      return IDLE;
  }
}

export const isLive = (g: Grab) => g.at === "running" || g.at === "waiting";

/// Several downloads as one: what the big number and the line under it show.
export function together(all: Grab[]) {
  const live = all.some(isLive);
  const done = all.filter((g) => g.at === "done");
  const failed = all.filter((g) => g.at === "failed");
  const running = all.find((g) => g.at === "running");
  const sum = all.reduce((n, g) => n + (g.at === "failed" ? 100 : g.percent), 0);
  return {
    phase: live ? ("down" as const) : done.length ? ("done" as const) : failed.length ? ("failed" as const) : ("ready" as const),
    percent: all.length ? sum / all.length : 0,
    running,
    waiting: live && !running,
    done: done.length,
    failed: failed.length,
    error: failed[0]?.error ?? null,
    path: done[0]?.path ?? null,
  };
}

export function useGrabs() {
  const jobs = useJobs();
  const [own, setOwn] = useState<Record<string, { id: string; end?: Grab }>>({});
  /// What was started last, together: the subject of the screen's big number.
  const [focus, setFocus] = useState<string[]>([]);

  useEffect(() => {
    setOwn((all) => {
      let next = all;
      for (const [key, o] of Object.entries(all)) {
        const job = o.end ? undefined : jobs.find((j) => j.id === o.id);
        if (job && job.state !== "running" && job.state !== "waiting") next = { ...next, [key]: { ...o, end: grabOf(job) } };
      }
      return next;
    });
  }, [jobs]);

  function get(key: string): Grab {
    const o = own[key];
    if (!o) return IDLE;
    const job = jobs.find((j) => j.id === o.id);
    return o.end ?? (job ? grabOf(job) : IDLE);
  }

  function put(key: string, want: Want): Promise<string> {
    // Already in the line from an earlier visit: follow that one.
    const same = inLine(want);
    const id = same?.id ?? crypto.randomUUID();
    setOwn((all) => ({ ...all, [key]: { id } }));
    return same ? Promise.reject("Already downloading") : startDownload({ ...want, id });
  }

  function start(key: string, want: Want) {
    setFocus([key]);
    put(key, want).then(
      (path) => void (loadPrefs().openWhenDone && revealFile(path).catch(() => {})),
      () => {}
    );
  }

  /// The folder is asked for once, before anything starts; closing that
  /// dialog means "no".
  async function startAll(list: [string, Want][]) {
    const dir = await downloadFolder().catch(() => null);
    if (!dir || list.length === 0) return;
    setFocus(list.map(([key]) => key));
    for (const [key, want] of list) put(key, { ...want, intoDir: dir }).catch(() => {});
  }

  function stop(...keys: string[]) {
    const mine = jobs.filter((j) => keys.some((k) => own[k]?.id === j.id));
    // The waiting ones first, or stopping the running one starts the next.
    for (const state of ["waiting", "running"]) for (const j of mine) if (j.state === state) void stopDownload(j.id);
  }

  // While the last pick still waits, the number belongs to the one that runs.
  const at = (key: string) => get(key).at;
  const ahead = focus.some((k) => at(k) === "waiting") && !focus.some((k) => at(k) === "running") ? Object.keys(own).find((k) => at(k) === "running") : undefined;
  const shown = ahead ? [ahead] : focus;

  return { get, start, startAll, stop, focus: shown, setFocus, now: together(shown.map(get)) };
}

export type Grabs = ReturnType<typeof useGrabs>;
