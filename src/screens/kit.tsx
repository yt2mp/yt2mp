/// The parts every download screen is built from.

import { useEffect, useRef, useState } from "react";
import { fetchInfo, formatBytes, formatEta, formatSpeed, revealFile } from "@/lib/api";
import { lookAhead } from "@/lib/ahead";
import { isLive, type Grab, type Grabs } from "@/lib/grabs";
import { t } from "@/lib/i18n";
import { linksIn } from "@/lib/links";
import { savePrefs, usePrefs, type Mp3Kbps } from "@/lib/prefs";

const PATHS = {
  down: "M12 4v12M7 11l5 5 5-5M5 20h14",
  stop: "M7 7l10 10M17 7L7 17",
  ok: "M5 12.5l4.5 4.5L19 7.5",
  back: "M15 5l-7 7 7 7",
  fwd: "M9 5l7 7-7 7",
  more: "M6 9l6 6 6-6",
  plus: "M12 5v14M5 12h14",
  play: "M8 5v14l11-7z",
  retry: "M19 12a7 7 0 1 1-2-5M19 4v4h-4",
  menu: "M4 6h16M4 12h16M4 18h9",
  note: "M9 18V5l11-2v13M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  video: "M5.5 5h8A2.5 2.5 0 0 1 16 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5M16 10l5-3v10l-5-3",
  picture: "M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4M10.8 10a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0M21 16l-5-5-9 9",
  tune: "M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
};

export function Ico({ n, w = 18 }: { n: keyof typeof PATHS; w?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={w} height={w} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[n]} />
    </svg>
  );
}

/// A picture that fills its box; a missing one leaves the box empty.
export function Pic({ src, className = "", style }: { src?: string; className?: string; style?: React.CSSProperties }) {
  return (
    <span className={`pic ${className}`} style={style} aria-hidden="true">
      {src ? <img key={src} src={src} alt="" loading={className.includes("th") ? "lazy" : "eager"} draggable={false} referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = "none")} /> : null}
    </span>
  );
}

/// The same picture twice: grey while it downloads, in colour as far as it got.
export function Two({ src, grab, className = "", style, children }: { src?: string; grab?: { live: boolean; percent: number }; className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  return (
    <div className={`two ${grab?.live ? "live" : ""} ${className}`} style={{ ...style, "--q": `${grab?.percent ?? 100}%` } as React.CSSProperties}>
      <Pic src={src} className="g" />
      <Pic src={src} className="k" />
      {children}
    </div>
  );
}

/// The round button at the end of a row, showing where its download stands.
export function Act({ grab, onStart, onStop, name, idle = "down" }: { grab: Grab; onStart: () => void; onStop: () => void; name: string; idle?: keyof typeof PATHS }) {
  const live = isLive(grab);
  const label = live ? t("Stop") : grab.at === "done" ? t("Show in folder") : grab.at === "failed" ? t("Try again") : t("Download");
  return (
    <button
      type="button"
      className={`ic is-${grab.at}`}
      aria-label={`${label}: ${name}`}
      title={grab.error ? t(grab.error) : label}
      onClick={(e) => {
        e.stopPropagation();
        press(grab, onStart, onStop);
      }}
    >
      <Ico n={live ? "stop" : grab.at === "done" ? "ok" : grab.at === "failed" ? "retry" : idle} />
    </button>
  );
}

/// What a press on a row or its button means in each state.
export function press(grab: Grab, onStart: () => void, onStop: () => void) {
  if (isLive(grab)) onStop();
  else if (grab.at === "done" && grab.path) void revealFile(grab.path).catch(onStart);
  else onStart();
}

export function New({ onClick, children }: { onClick: () => void; children?: React.ReactNode }) {
  return (
    <button type="button" className="nw" onClick={onClick}>
      <Ico n="back" />
      {children ?? t("New link")}
    </button>
  );
}

export function Kbps({ disabled, unit = "kbps" }: { disabled?: boolean; unit?: string }) {
  const { mp3Kbps } = usePrefs();
  const hint: Record<Mp3Kbps, string> = {
    128: t("Small"),
    192: t("Good for nearly everything"),
    320: t("Hardly better than 192, the source is already compressed"),
  };
  return (
    <span className="kb" role="radiogroup" aria-label={t("MP3 quality")} onClick={(e) => e.stopPropagation()}>
      {([128, 192, 320] as const).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={mp3Kbps === k} title={hint[k]} disabled={disabled} onClick={() => savePrefs({ mp3Kbps: k })}>
          {k}
        </button>
      ))}
      {unit}
    </span>
  );
}

export function Check({ on, onClick, disabled, children, label }: { on: boolean; onClick: () => void; disabled?: boolean; children?: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      className="ck"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <span className="bx">
        <Ico n="ok" w={14} />
      </span>
      {children}
    </button>
  );
}

export function FolderCheck({ disabled }: { disabled?: boolean }) {
  const { bulkAsFolder } = usePrefs();
  return (
    <Check on={bulkAsFolder} disabled={disabled} onClick={() => savePrefs({ bulkAsFolder: !bulkAsFolder })}>
      {t("As a folder")}
    </Check>
  );
}

export const size = (bytes?: number | null) => (bytes ? formatBytes(bytes) : "");

/// "MP4 1080p · 12.3 MB of 83.5 MB · 9.4 MB/s · 8s left"
export function progressLine(label: string, now: Grabs["now"], total?: number | null, eta = true): string {
  const run = now.running;
  if (!run) return `${label} · ${t(now.waiting ? "Waiting in line" : "Starting")}`;
  const { transfer, stage, percent } = run;
  if (!transfer || (stage !== "Downloading" && stage !== "Audio")) return `${label} · ${t(stage || "Starting")}`;
  const got = total ? (total * now.percent) / 100 : transfer.downloaded;
  const known = total && got <= total;
  return [
    label,
    known ? t("{got} of {total}", { got: formatBytes(got), total: formatBytes(total) }) : formatBytes(got),
    transfer.speed ? formatSpeed(transfer.speed) : "",
    eta && transfer.eta != null && percent > 0 ? formatEta(transfer.eta) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export const Big = ({ percent }: { percent: number }) => (
  <div className="big" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(percent)}>
    <span>{Math.floor(percent)}</span>
    <small>%</small>
  </div>
);

export const Reveal = ({ path }: { path: string | null }) =>
  path ? (
    <button type="button" className="lk" onClick={() => void revealFile(path).catch(() => {})}>
      {t("Show in folder")}
    </button>
  ) : null;

/// What a link screen is handed by the app.
export interface LinkProps {
  url: string;
  busy: boolean;
  onUrl: (next: string) => void;
  onSubmit: () => void;
}

/// The link box and its button. Several pasted links are split here, while
/// their line breaks are still in the clipboard.
export function LinkField({ url, busy, onUrl, onSubmit, placeholder, go = t("Fetch") }: LinkProps & { placeholder: string; go?: string }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <form
      className="fld"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <input
        ref={box}
        aria-label={t("Link")}
        placeholder={placeholder}
        value={url}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onUrl(e.target.value)}
        onPaste={(e) => {
          const links = linksIn(e.clipboardData.getData("text"));
          if (links.length > 1) {
            e.preventDefault();
            onUrl(links.join(" "));
          } else if (links.length === 1) lookAhead(links[0], fetchInfo);
        }}
      />
      <Go busy={busy}>{go}</Go>
    </form>
  );
}

/// The white button; the word gives way to a spinner without a change of size.
export function Go({ busy, children, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button type="submit" className={`wb ${busy ? "is-busy" : ""} ${className}`} aria-busy={busy} {...rest}>
      <span>{children}</span>
      {busy ? <i className="spin" aria-hidden="true" /> : null}
    </button>
  );
}

/// A small menu opened by its button, closed by a click elsewhere or Escape.
export function useMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The screen under the menu has its own Escape; this one was for the menu.
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  return { open, setOpen, box };
}
