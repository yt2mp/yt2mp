/// What comes along with a video: its picture, description, tags, chapters,
/// subtitles. Each saves on its own or all together into a folder named after
/// the video.

import { useState } from "react";
import { formatDuration, saveImage, saveSubs, saveText, type VideoInfo } from "@/lib/api";
import { IDLE, type Grab } from "@/lib/grabs";
import { getLang, t } from "@/lib/i18n";

export interface Extra {
  key: string;
  label: string;
  hint: string;
  run: (folder: string) => Promise<string>;
}

const date = (raw: string) => (/^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : "");
const chapters = (info: VideoInfo) => info.details.chapters.map((c) => `${formatDuration(c.start)} ${c.title}`).join("\n");

function sheet(info: VideoInfo): string {
  const d = info.details;
  return [
    info.title,
    "",
    info.uploader && `${t("Channel")}: ${info.uploader}`,
    d.channelUrl && `${t("Channel link")}: ${d.channelUrl}`,
    `${t("Link")}: ${info.webpageUrl}`,
    date(d.uploadDate) && `${t("Published")}: ${date(d.uploadDate)}`,
    info.duration > 0 && `${t("Length")}: ${formatDuration(info.duration)}`,
    d.views != null && `${t("Views")}: ${d.views.toLocaleString(getLang())}`,
    d.likes != null && `${t("Likes")}: ${d.likes.toLocaleString(getLang())}`,
    d.categories.length > 0 && `${t("Categories")}: ${d.categories.join(", ")}`,
    d.tags.length > 0 && `${t("Tags")}: ${d.tags.join(", ")}`,
    d.chapters.length > 0 && `\n${t("Chapters")}:\n${chapters(info)}`,
    d.description && `\n${t("Description")}:\n${d.description}`,
  ]
    .filter((l): l is string => typeof l === "string")
    .join("\n");
}

export function useExtras(info: VideoInfo) {
  const [rows, setRows] = useState<Record<string, Grab>>({});
  const d = info.details;
  const subs = d.subtitles;
  const [lang, setLang] = useState(() => {
    const speaks = (l: string) => subs.find((s) => s.code.split("-")[0] === l)?.code;
    return speaks(getLang()) ?? speaks("en") ?? subs[0]?.code ?? "";
  });
  const page = info.webpageUrl;

  const list: Extra[] = [];
  if (info.thumbnail) list.push({ key: "pic", label: t("Thumbnail"), hint: "JPG", run: (f) => saveImage(info.thumbnail, page, f) });
  if (d.description) list.push({ key: "desc", label: t("Description"), hint: "TXT", run: (f) => saveText(f, "Description", d.description) });
  if (d.tags.length) list.push({ key: "tags", label: t("Tags"), hint: `${d.tags.length}, TXT`, run: (f) => saveText(f, "Tags", d.tags.join(", ")) });
  if (d.chapters.length) list.push({ key: "chap", label: t("Chapters"), hint: `${d.chapters.length}, TXT`, run: (f) => saveText(f, "Chapters", chapters(info)) });
  list.push({ key: "sheet", label: t("Info sheet"), hint: t("All of it in one TXT"), run: (f) => saveText(f, "Info", sheet(info)) });

  const subExtra = (key: string, of: typeof subs): Extra => ({
    key,
    label: t("Subtitles"),
    hint: "SRT",
    run: (f) => saveSubs(page, f, of.map((s) => s.code).join(","), of.some((s) => s.auto)),
  });
  const sub = subs.length ? subExtra(`sub-${lang}`, subs.filter((s) => s.code === lang)) : null;
  const allSubs = subs.length ? subExtra("sub-all", subs) : null;

  async function save(x: Extra): Promise<string | null> {
    const put = (g: Partial<Grab>) => setRows((r) => ({ ...r, [x.key]: { ...IDLE, ...g } }));
    put({ at: "running", stage: "Saving" });
    try {
      const path = await x.run(info.title || "video");
      put({ at: "done", percent: 100, path });
      return path;
    } catch (err) {
      const error = typeof err === "string" ? err : "That didn't save.";
      put(error === "Save cancelled" ? {} : { at: "failed", error });
      return null;
    }
  }

  /// Every extra still missing, one after another, as one row of its own.
  const saveAll = () =>
    save({
      key: "all",
      label: "",
      hint: "",
      run: async () => {
        let last: string | null = null;
        for (const x of allSubs ? [...list, allSubs] : list) last = (rows[x.key]?.at === "done" ? rows[x.key].path : await save(x)) ?? last;
        if (!last) throw "That didn't save.";
        return last;
      },
    });

  return {
    list,
    sub,
    allSubs,
    subs,
    lang,
    setLang,
    get: (key: string) => rows[key] ?? IDLE,
    save,
    saveAll,
    busy: Object.values(rows).some((g) => g.at === "running"),
  };
}
