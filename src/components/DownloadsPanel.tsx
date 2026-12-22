import { useEffect, useRef, useState } from "react";
import { formatBytes, revealFile, startDownload, stopDownload } from "@/lib/api";
import Thumb from "@/components/Thumb";
import { clearFinished, forget, useJobs, type Job } from "@/lib/queue";

/// The title bar's Downloads button: every download from every tab, the one
/// running and the ones waiting their turn, each with its own Stop. Hidden
/// until the first download of the session.
export default function DownloadsButton({ onOpen }: { onOpen: () => void }) {
  const jobs = useJobs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (jobs.length === 0) return null;

  const live = jobs.filter((j) => j.state === "running" || j.state === "waiting").length;
  const running = jobs.find((j) => j.state === "running");

  return (
    <div className="dlq" ref={box}>
      <button
        type="button"
        className={`chrome-btn dlq-btn${open ? " chrome-btn-on" : ""}`}
        aria-label={live ? `Downloads, ${live} going` : "Downloads"}
        aria-expanded={open}
        title="Downloads"
        onClick={() => {
          onOpen();
          setOpen((v) => !v);
        }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4v11" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 20h14" />
        </svg>
        {live ? <span className="dlq-badge">{live}</span> : null}
        {running ? (
          <span className="dlq-ring" style={{ "--p": `${Math.round(running.progress.percent)}%` } as React.CSSProperties} />
        ) : null}
      </button>

      {open ? (
        <div className="dlq-panel" role="dialog" aria-label="Downloads">
          <div className="dlq-head">
            <span className="dlq-title">Downloads</span>
            {jobs.length > live ? (
              <button type="button" className="dlq-clear" onClick={clearFinished}>
                Clear finished
              </button>
            ) : null}
          </div>
          <ul className="dlq-list">
            {[...jobs].reverse().map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function JobRow({ job }: { job: Job }) {
  const { state, progress } = job;
  return (
    <li className={`dlq-row dlq-${state}`}>
      <Thumb src={job.record?.thumbnail} />
      <div className="dlq-row-main">
        <span className="dlq-name" title={job.title}>
          {job.title}
        </span>
        <span className="dlq-meta">
          {job.format.toUpperCase()} · {line(job)}
        </span>
        {state === "running" ? (
          <span className="dlq-bar">
            <span style={{ width: `${Math.max(2, progress.percent)}%` }} />
          </span>
        ) : null}
      </div>
      {state === "running" || state === "waiting" ? (
        <button type="button" className="dlq-act" onClick={() => void stopDownload(job.id)}>
          {state === "waiting" ? "Remove" : "Stop"}
        </button>
      ) : state === "done" && job.filePath ? (
        <button type="button" className="dlq-act" onClick={() => void revealFile(job.filePath!)}>
          Show
        </button>
      ) : (
        <button
          type="button"
          className="dlq-act"
          onClick={() => {
            const { state: _s, progress: _p, filePath: _f, error: _e, ...args } = job;
            forget(job.id);
            startDownload({ ...args, id: crypto.randomUUID() }).catch(() => {});
          }}
        >
          Try again
        </button>
      )}
    </li>
  );
}

function line(job: Job): string {
  switch (job.state) {
    case "waiting":
      return "Waiting in line";
    case "done":
      return "Saved";
    case "stopped":
      return "Stopped";
    case "failed":
      return job.error ?? "Failed";
    default: {
      const t = job.progress.transfer;
      const pct = `${Math.round(job.progress.percent)}%`;
      return t ? `${pct} · ${formatBytes(t.downloaded)}` : `${pct} · ${job.progress.stage}`;
    }
  }
}
