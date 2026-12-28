/// The converter's list: any number of files in, each to the format picked
/// for it, one after another, then downloaded.
///
/// Files are converted one at a time, in the order they were added. Running
/// several ffmpeg processes at once would make them fight for the same
/// processor and finish no sooner. Files dropped while the queue is running
/// join the end of it.
///
/// A converted file waits in the app's own folder until Download is pressed,
/// so converting to three formats to compare them leaves behind only the one
/// that was kept.

import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  convertFile,
  discardConverted,
  fileSize,
  onDownloadProgress,
  pickMediaFiles,
  probeFiles,
  saveConverted,
  stopDownload,
  type ConvertOptions,
  type ConvertTarget,
  type PickedFile,
  type SourceInfo,
  type Transfer,
} from "@/lib/api";
import { firstPick, natural } from "@/lib/formats";

export type Status = "idle" | "queued" | "running" | "done" | "failed" | "stopped";

export interface Row {
  key: string;
  path: string;
  name: string;
  /// Null when the file could not be read; `error` says why.
  info: SourceInfo | null;
  target: ConvertTarget | null;
  status: Status;
  runId: string | null;
  progress: { percent: number; stage: string; transfer?: Transfer } | null;
  result: { path: string; name: string; sizeBytes: number | null; target: ConvertTarget; savedTo: string | null } | null;
  error: string | null;
  saving: boolean;
}

const OPTIONS_KEY = "yt2mp.convert.options.v1";
const FORMAT_KEY = "yt2mp.convert.format.v1";

function loadOptions(): ConvertOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}");
    // Trimming is about one file, not a preference to keep for the next.
    return raw && typeof raw === "object" ? { ...raw, start: null, end: null } : {};
  } catch {
    return {};
  }
}

function loadFormat(): ConvertTarget | null {
  try {
    return (localStorage.getItem(FORMAT_KEY) as ConvertTarget | null) || null;
  } catch {
    return null;
  }
}

function newKey() {
  return crypto.randomUUID();
}

export function useConverter(active: boolean) {
  const [rows, setRows] = useState<Row[]>([]);
  const [format, setFormat] = useState<ConvertTarget | null>(loadFormat);
  const [options, setOptions] = useState<ConvertOptions>(loadOptions);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [savingAll, setSavingAll] = useState(false);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const formatRef = useRef(format);
  formatRef.current = format;
  const runnerRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
      if (format) localStorage.setItem(FORMAT_KEY, format);
    } catch {
      // Remembering settings is a convenience.
    }
  }, [options, format]);

  function patch(key: string, change: Partial<Row>) {
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }

  /// New files join the list. While the queue is running they join the
  /// queue too: dropping more files onto a running converter means "these
  /// as well".
  function add(picked: PickedFile[]) {
    const joinQueue = runnerRef.current;
    const fresh: Row[] = [];
    const known = new Set(rowsRef.current.filter((r) => r.status !== "done").map((r) => r.path));
    for (const file of picked) {
      const path = file.kind === "ok" ? file.info.path : file.path;
      if (known.has(path)) continue;
      known.add(path);
      if (file.kind === "bad") {
        fresh.push({
          key: newKey(), path, name: file.name, info: null, target: null, status: "failed",
          runId: null, progress: null, result: null, error: file.reason, saving: false,
        });
        continue;
      }
      const wanted = formatRef.current;
      const target = wanted && natural(wanted, file.info) ? wanted : firstPick(file.info);
      fresh.push({
        key: newKey(), path, name: file.info.name, info: file.info, target,
        status: joinQueue && target ? "queued" : "idle",
        runId: null, progress: null, result: null, error: null, saving: false,
      });
    }
    if (!fresh.length) return;
    setRows((list) => [...list, ...fresh]);
    // A first file sets the list's format if none was chosen yet.
    if (!formatRef.current) {
      const first = fresh.find((r) => r.target);
      if (first) setFormat(first.target);
    }
  }

  async function choose() {
    setError(null);
    setReading(true);
    try {
      add(await pickMediaFiles());
    } catch (err) {
      setError(typeof err === "string" ? err : "Could not open the file picker.");
    } finally {
      setReading(false);
    }
  }

  // Files dropped anywhere on the window while this tab is open.
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        const e = event.payload;
        if (!activeRef.current) return;
        if (e.type === "enter" || e.type === "over") {
          setDragging(true);
        } else if (e.type === "leave") {
          setDragging(false);
        } else if (e.type === "drop") {
          setDragging(false);
          if (e.paths.length === 0) return;
          setError(null);
          setReading(true);
          try {
            add(await probeFiles(e.paths));
          } catch (err) {
            setError(typeof err === "string" ? err : "Could not read those files.");
          } finally {
            setReading(false);
          }
        }
      })
      .then((fn) => {
        if (gone) fn();
        else stop = fn;
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /// Picking a format for the list sets it on every file that can take it
  /// and isn't busy. A finished file picked for a new format goes back to
  /// waiting, and its unsaved result is thrown away.
  function pickFormat(next: ConvertTarget) {
    setFormat(next);
    setRows((list) =>
      list.map((r) => {
        if (!r.info || r.status === "running" || r.status === "queued" || !natural(next, r.info)) return r;
        if (r.target === next) return r;
        return retarget(r, next);
      })
    );
  }

  function retarget(r: Row, next: ConvertTarget): Row {
    if (r.result && !r.result.savedTo) discardConverted(r.result.path).catch(() => {});
    return { ...r, target: next, status: "idle", result: null, error: null, progress: null };
  }

  async function convertRow(row: Row) {
    if (!row.info || !row.target) return;
    const id = crypto.randomUUID();
    const target = row.target;
    if (row.result && !row.result.savedTo) discardConverted(row.result.path).catch(() => {});
    patch(row.key, { status: "running", runId: id, error: null, result: null, progress: { percent: 0, stage: "Starting" } });
    const unsubscribe = onDownloadProgress(id, (p) =>
      patch(row.key, { progress: { percent: p.percent, stage: p.stage, transfer: p.transfer } })
    );
    try {
      const path = await convertFile({
        id,
        path: row.path,
        target,
        options: optionsRef.current,
        duration: row.info.duration,
      });
      const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
      patch(row.key, {
        status: "done",
        runId: null,
        progress: null,
        result: {
          path,
          name: path.slice(cut + 1),
          sizeBytes: await fileSize(path).catch(() => null),
          target,
          savedTo: null,
        },
      });
    } catch (err) {
      const message = typeof err === "string" ? err : "Conversion failed.";
      const stopped = message === "Conversion stopped";
      patch(row.key, {
        status: stopped ? "stopped" : "failed",
        runId: null,
        progress: null,
        error: stopped ? null : message,
      });
    } finally {
      unsubscribe();
    }
  }

  /// Works through the queue, one file at a time, until nothing is queued.
  /// Reads the list afresh each turn, so files added or removed while it
  /// runs are seen.
  async function runQueue() {
    if (runnerRef.current) return;
    runnerRef.current = true;
    setRunning(true);
    // Each queued file is taken once. The list is read afresh every turn,
    // but a finished file's new status may not have landed in it yet.
    const taken = new Set<string>();
    try {
      for (;;) {
        const next = rowsRef.current.find((r) => r.status === "queued" && !taken.has(r.key));
        if (!next) break;
        taken.add(next.key);
        await convertRow(next);
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      runnerRef.current = false;
      setRunning(false);
    }
  }

  function queue(keys: string[]) {
    const set = new Set(keys);
    const list = rowsRef.current.map((r) =>
      set.has(r.key) && r.info && r.target && r.status !== "running" ? { ...r, status: "queued" as Status } : r
    );
    rowsRef.current = list;
    setRows(list);
    runQueue();
  }

  function convertAll() {
    queue(
      rowsRef.current
        .filter((r) => r.info && r.target && (r.status === "idle" || r.status === "stopped" || (r.status === "failed" && r.info)))
        .map((r) => r.key)
    );
  }

  /// Stops the file converting now and takes everything else off the queue.
  function stopAll() {
    const list = rowsRef.current.map((r) => (r.status === "queued" ? { ...r, status: "idle" as Status } : r));
    rowsRef.current = list;
    setRows(list);
    const current = list.find((r) => r.status === "running");
    if (current?.runId) stopDownload(current.runId);
  }

  function remove(row: Row) {
    if (row.status === "running") return;
    if (row.result && !row.result.savedTo) discardConverted(row.result.path).catch(() => {});
    setRows((list) => list.filter((r) => r.key !== row.key));
  }

  async function download(row: Row) {
    if (!row.result) return;
    patch(row.key, { saving: true });
    try {
      const savedTo = await saveConverted(row.result.path);
      const current = rowsRef.current.find((r) => r.key === row.key);
      if (current?.result) patch(row.key, { saving: false, result: { ...current.result, savedTo: savedTo ?? null } });
      else patch(row.key, { saving: false });
    } catch (err) {
      patch(row.key, { saving: false, error: typeof err === "string" ? err : "Couldn't save that file." });
    }
  }

  async function downloadAll() {
    setSavingAll(true);
    try {
      for (const row of rowsRef.current.filter((r) => r.status === "done" && r.result && !r.result.savedTo)) {
        await download(row);
      }
    } finally {
      setSavingAll(false);
    }
  }

  function clearFinished() {
    setRows((list) =>
      list.filter((r) => {
        const finished = r.status === "done" || (r.status === "failed" && !r.info);
        if (finished && r.result && !r.result.savedTo) discardConverted(r.result.path).catch(() => {});
        return !finished;
      })
    );
  }

  return {
    rows, format, options, setOptions, reading, dragging, error, running, savingAll,
    choose, pickFormat, queue, convertAll, stopAll, remove, download, downloadAll, clearFinished,
    /** One file's own format, when it can't or shouldn't take the list's. */
    setTarget: (row: Row, next: ConvertTarget) => patch(row.key, retarget(row, next)),
  };
}
