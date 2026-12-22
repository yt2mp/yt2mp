import { useState } from "react";
import {
  formatDuration,
  saveImage,
  saveSubs,
  saveText,
  type VideoInfo,
} from "@/lib/api";
import { Select } from "@/components/ConvertSettings";
import DownloadRow, { type RowState } from "@/components/DownloadRow";

/// The extras of a video: its picture, description, tags, chapters and
/// subtitles, each saved on its own or all together into one folder named
/// after the video. Closed until asked for, because most people only want
/// the file.

interface Extra {
  key: string;
  label: string;
  tags: string[];
  run: (folder: string) => Promise<string>;
}

function date(raw: string): string {
  return /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : "";
}

function count(n: number | null): string {
  return n == null ? "" : n.toLocaleString();
}

function sheet(info: VideoInfo): string {
  const d = info.details;
  const lines = [
    info.title,
    "",
    info.uploader && `Channel: ${info.uploader}`,
    d.channelUrl && `Channel link: ${d.channelUrl}`,
    `Link: ${info.webpageUrl}`,
    date(d.uploadDate) && `Published: ${date(d.uploadDate)}`,
    info.duration > 0 && `Length: ${formatDuration(info.duration)}`,
    d.views != null && `Views: ${count(d.views)}`,
    d.likes != null && `Likes: ${count(d.likes)}`,
    d.categories.length > 0 && `Categories: ${d.categories.join(", ")}`,
    d.tags.length > 0 && `Tags: ${d.tags.join(", ")}`,
    d.chapters.length > 0 && `\nChapters:\n${chapterText(info)}`,
    d.description && `\nDescription:\n${d.description}`,
  ];
  return lines.filter((l): l is string => l !== false).join("\n");
}

function chapterText(info: VideoInfo): string {
  return info.details.chapters.map((c) => `${formatDuration(c.start)} ${c.title}`).join("\n");
}

/// `children` are the format choices most people never need, first in line
/// because they are the reason to open this for those who do.
export default function AdvancedPanel({
  info,
  children,
}: {
  info: VideoInfo;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const d = info.details;
  const folder = info.title || "video";

  const extras: Extra[] = [];
  if (info.thumbnail) {
    extras.push({
      key: "thumb",
      label: "Thumbnail",
      tags: ["Image"],
      run: (f) => saveImage(info.thumbnail, info.webpageUrl, f),
    });
  }
  if (d.description) {
    extras.push({
      key: "desc",
      label: "Description",
      tags: ["TXT"],
      run: (f) => saveText(f, "Description", d.description),
    });
  }
  if (d.tags.length > 0) {
    extras.push({
      key: "tags",
      label: "Tags",
      tags: ["TXT", `${d.tags.length}`],
      run: (f) => saveText(f, "Tags", d.tags.join(", ")),
    });
  }
  if (d.chapters.length > 0) {
    extras.push({
      key: "chap",
      label: "Chapters",
      tags: ["TXT", `${d.chapters.length}`],
      run: (f) => saveText(f, "Chapters", chapterText(info)),
    });
  }
  extras.push({
    key: "sheet",
    label: "Info sheet",
    tags: ["TXT", "Everything above in one file"],
    run: (f) => saveText(f, "Info", sheet(info)),
  });
  // One row for every language: the picked one, or all of them together.
  const subs = d.subtitles;
  const [picked, setPicked] = useState(() => {
    const own = navigator.language.split("-")[0];
    const speaks = (l: string) => subs.find((s) => s.code.split("-")[0] === l)?.code;
    return speaks(own) ?? speaks("en") ?? subs[0]?.code ?? "";
  });
  const subsExtra = (key: string, codes: typeof subs): Extra => ({
    key,
    label: "Subtitles",
    tags: ["SRT"],
    run: (f) =>
      saveSubs(info.webpageUrl, f, codes.map((s) => s.code).join(","), codes.some((s) => s.auto)),
  });
  const oneSub = subsExtra(`sub-${picked}`, subs.filter((s) => s.code === picked));
  const allSubs = subsExtra("sub-all", subs);
  // The row shows whichever of the two was asked for last.
  const [subRow, setSubRow] = useState("");

  async function save(x: Extra) {
    setRows((r) => ({ ...r, [x.key]: { at: "running", progress: { percent: 0, stage: "Saving" } } }));
    try {
      const path = await x.run(folder);
      setRows((r) => ({ ...r, [x.key]: { at: "done", filePath: path } }));
    } catch (err) {
      const error = typeof err === "string" ? err : "That didn't save.";
      setRows((r) => ({
        ...r,
        [x.key]: error === "Save cancelled" ? { at: "idle" } : { at: "failed", error },
      }));
    }
  }

  async function saveAll() {
    if (subs.length > 0) setSubRow(allSubs.key);
    for (const x of subs.length > 0 ? [...extras, allSubs] : extras)
      if (rows[x.key]?.at !== "done") await save(x);
  }

  const busy = Object.values(rows).some((r) => r.at === "running");
  const meta = [
    date(d.uploadDate),
    d.views != null ? `${count(d.views)} views` : "",
    d.likes != null ? `${count(d.likes)} likes` : "",
    d.categories.join(", "),
  ].filter(Boolean);

  return (
    <div className="adv">
      <button
        type="button"
        className="adv-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`adv-chevron${open ? " is-open" : ""}`} aria-hidden="true">
          ›
        </span>
        Advanced
      </button>

      {open ? (
        <div className="adv-body">
          {children}
          {meta.length > 0 ? <p className="adv-meta">{meta.join(" · ")}</p> : null}
          {d.tags.length > 0 ? (
            <ul className="adv-tags" aria-label="Tags">
              {d.tags.slice(0, 14).map((t) => (
                <li key={t}>{t}</li>
              ))}
              {d.tags.length > 14 ? <li className="adv-more">+{d.tags.length - 14}</li> : null}
            </ul>
          ) : null}
          {d.description ? <p className="adv-desc">{d.description}</p> : null}

          <div className="adv-head">
            <span className="format-group-label">Save extras</span>
            <button type="button" className="scan-deeper-btn" onClick={saveAll} disabled={busy}>
              Save all to a folder
            </button>
          </div>
          <div className="dllist">
            {extras.map((x) => (
              <DownloadRow
                key={x.key}
                label={x.label}
                tags={x.tags}
                state={rows[x.key] ?? { at: "idle" }}
                onStart={() => save(x)}
                onCancel={() => {}}
                locked={busy}
              />
            ))}
            {subs.length > 0 ? (
              <DownloadRow
                label="Subtitles"
                state={rows[subRow] ?? { at: "idle" }}
                onStart={() => {
                  // A failed "all" is tried again as "all".
                  const x = subRow === allSubs.key ? allSubs : oneSub;
                  setSubRow(x.key);
                  void save(x);
                }}
                onCancel={() => {}}
                locked={busy}
                control={
                  <>
                    <Select
                      ariaLabel="Subtitle language"
                      value={picked}
                      onChange={(code) => {
                        setPicked(code);
                        setSubRow("");
                      }}
                      options={subs.map((s) => [s.code, s.name])}
                      disabled={busy}
                    />
                    {subs.length > 1 ? (
                      <button
                        type="button"
                        className="scan-deeper-btn"
                        disabled={busy}
                        onClick={() => {
                          setSubRow(allSubs.key);
                          void save(allSubs);
                        }}
                      >
                        Download all {subs.length}
                      </button>
                    ) : null}
                  </>
                }
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
