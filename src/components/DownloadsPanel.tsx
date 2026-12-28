import { useEffect, useRef, useState } from "react";
import { formatSpeed, revealFile, startDownload, stopDownload } from "@/lib/api";
import { t } from "@/lib/i18n";
import { Ico, Two } from "@/screens/kit";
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
        aria-label={live ? `${t("Downloads")}, ${live}` : t("Downloads")}
        aria-expanded={open}
        title={t("Downloads")}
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
        <div className="p dlp" role="dialog" aria-label={t("Downloads")}>
          <header>
            <h2>{t("Downloads")}</h2>
            {jobs.length > live ? (
              <button type="button" className="nw t2" onClick={clearFinished}>
                {t("Clear finished")}
              </button>
            ) : null}
          </header>
          <ul className="sc">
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
  const live = state === "running" || state === "waiting";
  return (
    <li className="dr">
      <Two src={job.record?.thumbnail} grab={{ live, percent: state === "running" ? progress.percent : 0 }} />
      <div className="gr">
        <b className="el" title={job.title}>
          {job.title}
        </b>
        <small className={state === "failed" ? "bad" : ""} title={job.error ?? undefined}>
          {state === "failed" ? t(job.error ?? "That download failed.") : [kind(job), line(job)].filter(Boolean).join(" · ")}
        </small>
      </div>
      {live ? (
        <button type="button" className="ic" aria-label={`${t(state === "waiting" ? "Remove" : "Stop")}: ${job.title}`} onClick={() => void stopDownload(job.id)}>
          <Ico n="stop" />
        </button>
      ) : state === "done" && job.filePath ? (
        <button type="button" className="nw t2" onClick={() => void revealFile(job.filePath!).catch(() => {})}>
          {t("Show")}
        </button>
      ) : (
        <button
          type="button"
          className="nw"
          onClick={() => {
            const { state: _s, progress: _p, filePath: _f, error: _e, ...args } = job;
            forget(job.id);
            startDownload({ ...args, id: crypto.randomUUID() }).catch(() => {});
          }}
        >
          {t("Try again")}
        </button>
      )}
    </li>
  );
}

const kind = (j: Job) => (j.format === "photo" ? t("Photo") : `${j.format.toUpperCase()}${j.quality ? ` ${j.lines ?? j.quality}${j.format === "mp3" ? "" : "p"}` : ""}`);

function line(job: Job): string {
  if (job.state === "waiting") return t("waiting in line");
  if (job.state === "done") return t("saved");
  if (job.state === "stopped") return t("stopped");
  const { percent, stage, transfer } = job.progress;
  if (percent <= 0) return t(stage || "Starting");
  return [`${Math.floor(percent)}%`, transfer?.speed ? formatSpeed(transfer.speed) : ""].filter(Boolean).join(" · ");
}
