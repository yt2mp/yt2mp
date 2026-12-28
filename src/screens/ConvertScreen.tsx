/// Convert: the files on the left, one question on the right: what should
/// they become? Its second page turns a link into a QR code.

import { useEffect, useState } from "react";
import { fileThumb, formatBytes, formatDuration, revealFile, type ConvertTarget, type FileKind } from "@/lib/api";
import { useConverter, type Row } from "@/lib/converter";
import { accepts, codecName, formatHint, formatLabel, groupsFor } from "@/lib/formats";
import { t } from "@/lib/i18n";
import ConvertOptionsPage from "@/screens/ConvertOptions";
import QrPage from "@/screens/QrPage";
import { Go, Ico, Two } from "@/screens/kit";

const FIRST: Record<FileKind, ConvertTarget[]> = {
  video: ["mp4", "mp3", "gif", "mov"],
  audio: ["mp3", "m4a", "wav", "flac"],
  image: ["jpg", "png", "webp", "avif"],
};

export type ConvertPage = "files" | "qr";

export default function ConvertScreen({ active, page, onPage, seed, onBusy }: { active: boolean; onBusy: (busy: boolean) => void; page: ConvertPage; onPage: (p: ConvertPage) => void; seed: { text: string; name: string } | null }) {
  const c = useConverter(active && page === "files");
  const [over, setOver] = useState<"" | "formats" | "options">("");
  const { rows, running } = c;

  // An update must not close the app over a running conversion.
  useEffect(() => onBusy(running), [running, onBusy]);

  const readable = rows.filter((r) => r.info);
  const kind = readable[0]?.info?.kind ?? null;
  const target = c.format;
  const todo = rows.filter((r) => r.info && r.target && ["idle", "stopped", "failed"].includes(r.status));
  const done = rows.filter((r) => r.result);
  const unsaved = done.filter((r) => !r.result!.savedTo);
  const mine = readable.map((r) => r.target).filter((x): x is ConvertTarget => !!x);
  const live = rows.filter((r) => r.status === "running" || r.status === "queued" || r.status === "done");
  const percent = live.length ? live.reduce((n, r) => n + (r.status === "done" ? 100 : (r.progress?.percent ?? 0)), 0) / live.length : 0;

  const quick = FIRST[kind ?? "video"];
  const shown = target && !quick.includes(target) ? [...quick.slice(0, 3), target] : quick;
  const groups = groupsFor(kind);
  const count = groups.reduce((n, g) => n + g.formats.length, 0);

  return (
    <div className="p conv" data-s={running ? "down" : "ready"}>
      <header className="hd">
        <h1>{t("Convert")}</h1>
        <span role="tablist">
          {(
            [
              ["files", t("Files")],
              ["qr", t("QR code")],
            ] as const
          ).map(([id, name]) => (
            <button key={id} type="button" role="tab" className="un" aria-selected={page === id} onClick={() => onPage(id)}>
              {name}
            </button>
          ))}
        </span>
        <i className="gr" />
        {page === "files" && rows.length ? (
          <button type="button" className="nw" onClick={() => void c.choose()} disabled={c.reading}>
            <Ico n="plus" />
            {t("Add files")}
          </button>
        ) : null}
      </header>

      {page === "qr" ? (
        <QrPage seed={seed} />
      ) : rows.length === 0 ? (
        <div className={`dropbox ${c.dragging ? "over" : ""}`}>
          <span className="t3">
            <Ico n="video" />
            <Ico n="note" />
            <Ico n="picture" />
          </span>
          <h1>{c.dragging ? t("Let go") : t("Drop files here")}</h1>
          <p className="t2">{t("Videos, songs or pictures")}</p>
          <Go type="button" busy={c.reading} onClick={() => void c.choose()}>
            {t("Choose files")}
          </Go>
          {c.error ? <p className="bad">{t(c.error)}</p> : null}
        </div>
      ) : (
        <>
          <div className="conv-body">
            <div className="sc conv-files">
              {rows.map((r) => (
                <File key={r.key} row={r} c={c} />
              ))}
              {c.error ? <p className="bad">{t(c.error)}</p> : null}
            </div>
            <fieldset className="conv-to sc" disabled={running}>
              <p className="t2">{t(rows.length === 1 ? "Turn it into" : "Turn them into")}</p>
              {shown.map((f) => (
                <button key={f} type="button" className="cq" aria-pressed={target === f} onClick={() => c.pickFormat(f)}>
                  <span className="gr">
                    <b>{formatLabel(f)}</b>
                    <small>{t(f === "mp3" && kind === "video" ? "Only the sound" : formatHint(f))}</small>
                  </span>
                  <Ico n="ok" />
                </button>
              ))}
              <button type="button" className="cq more" onClick={() => setOver("formats")}>
                <span className="gr">
                  <b>{t("All formats")}</b>
                  <small>{t("{n} of them", { n: count })}</small>
                </span>
                <Ico n="fwd" />
              </button>
            </fieldset>
          </div>
          <footer className="ft">
            <button type="button" className="nw" disabled={running} onClick={() => setOver("options")}>
              <Ico n="tune" w={20} />
              {t("Quality, size, cut")}
            </button>
            {done.length && !running ? (
              <button type="button" className="nw t2" onClick={c.clearFinished}>
                {t("Clear finished")}
              </button>
            ) : null}
            <i className="gr" />
            {running ? <span className="t2">{Math.floor(percent)}%</span> : null}
            <Go
              type="button"
              className="s"
              busy={c.savingAll}
              disabled={!running && !unsaved.length && !todo.length}
              onClick={() => (running ? c.stopAll() : todo.length ? c.convertAll() : void c.downloadAll())}
            >
              {running
                ? t("Stop")
                : todo.length
                  ? new Set(mine).size === 1
                    ? t("Convert to {format}", { format: formatLabel(mine[0]) })
                    : t("Convert")
                  : unsaved.length === 1
                    ? t("Download")
                    : unsaved.length
                      ? t("Download all")
                      : t("Saved")}
            </Go>
          </footer>
        </>
      )}

      {over === "formats" ? (
        <Page title={t("All formats")} onClose={() => setOver("")}>
          <div className="fm-cols">
            {groups.map((g) => (
              <div key={g.id}>
                <h2>{t(g.title)}</h2>
                {g.formats.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="fm"
                    aria-pressed={target === f.id}
                    disabled={!readable.some((r) => accepts(f.id, r.info!))}
                    onClick={() => {
                      c.pickFormat(f.id);
                      // Asked for by name: also files it isn't usual for.
                      for (const r of readable) if (r.target !== f.id && r.status !== "running" && accepts(f.id, r.info!) && readable.length === 1) c.setTarget(r, f.id);
                      setOver("");
                    }}
                  >
                    <b>{f.label}</b>
                    <small>{t(f.hint)}</small>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </Page>
      ) : over === "options" ? (
        <Page title={t("Quality, size, cut")} onClose={() => setOver("")}>
          <ConvertOptionsPage options={c.options} onChange={c.setOptions} targets={mine} format={target} onDone={() => setOver("")} />
        </Page>
      ) : null}
    </div>
  );
}

export function Page({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="full sc" role="dialog" aria-label={title}>
      <header>
        <h1>{title}</h1>
        <button type="button" aria-label={t("Close")} onClick={onClose}>
          <Ico n="stop" w={22} />
        </button>
      </header>
      {children}
    </div>
  );
}

function File({ row: r, c }: { row: Row; c: ReturnType<typeof useConverter> }) {
  const [thumb, setThumb] = useState("");
  useEffect(() => {
    if (r.info) fileThumb(r.path).then((x) => x && setThumb(x), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.path]);

  const kind = r.info?.kind;
  const percent = r.status === "done" ? 100 : (r.progress?.percent ?? 0);
  const about =
    r.error ? t(r.error)
    : r.status === "running" ? (percent > 0 ? `${Math.floor(percent)}%` : t(r.progress?.stage ?? "Starting"))
    : r.status === "queued" ? t("Waiting")
    : r.result ? [r.result.sizeBytes ? formatBytes(r.result.sizeBytes) : "", r.result.savedTo ? t("Saved") : t("Ready")].filter(Boolean).join(" · ")
    : r.info
      ? [
          r.info.duration !== null && kind !== "image" ? formatDuration(r.info.duration) : "",
          r.info.width && r.info.height && kind !== "audio" ? `${r.info.width} × ${r.info.height}` : "",
          kind === "audio" ? codecName(r.info.audioCodec) : "",
          r.info.sizeBytes !== null ? formatBytes(r.info.sizeBytes) : "",
        ].filter(Boolean).join(" · ")
      : "";
  const odd = r.target && c.format && r.target !== c.format && r.status !== "done";
  return (
    <div className="cf">
      <Two src={thumb} grab={{ live: r.status === "running" || r.status === "queued", percent }}>
        {thumb || !kind ? null : (
          <span className="t3 kindic">
            <Ico n={kind === "audio" ? "note" : kind === "image" ? "picture" : "video"} w={24} />
          </span>
        )}
      </Two>
      <span className="gr">
        <b className="el" title={r.name}>
          {r.result?.name ?? r.name}
        </b>
        <span className={r.error ? "bad" : "t3"}>
          {about}
          {odd ? ` · ${t("becomes {format}", { format: formatLabel(r.target!) })}` : ""}
        </span>
      </span>
      {r.result ? (
        <button
          type="button"
          className={`ic ${r.result.savedTo ? "is-done" : ""}`}
          disabled={r.saving}
          aria-label={`${r.result.savedTo ? t("Show in folder") : t("Download")}: ${r.result.name}`}
          onClick={() => (r.result!.savedTo ? void revealFile(r.result!.savedTo).catch(() => {}) : void c.download(r))}
        >
          <Ico n={r.result.savedTo ? "ok" : "down"} />
        </button>
      ) : null}
      <button type="button" className="rm" aria-label={`${t("Remove")}: ${r.name}`} disabled={r.status === "running"} onClick={() => c.remove(r)}>
        <Ico n="stop" />
      </button>
    </div>
  );
}
