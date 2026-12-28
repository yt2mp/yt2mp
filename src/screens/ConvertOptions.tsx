/// Everything about how a file is converted, one line each. Only what the
/// picked formats can use is shown.

import { useEffect, useState } from "react";
import type { ConvertOptions, ConvertTarget, VideoCodec } from "@/lib/api";
import { CODEC_LABELS, isAnimation, isAudio, isImage, isVideo, videoCodecs } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { Check, Go } from "@/screens/kit";

type Choice = [string, string];
const nums = (list: number[], unit: string): Choice[] => list.map((n) => [String(n), `${n}${unit}`]);

export default function ConvertOptionsPage({ options: o, onChange, targets, format, onDone }: { options: ConvertOptions; onChange: (next: ConvertOptions) => void; targets: ConvertTarget[]; format: ConvertTarget | null; onDone: () => void }) {
  const set = (change: Partial<ConvertOptions>) => onChange({ ...o, ...change });
  const picture = targets.some((x) => isVideo(x) || isAnimation(x));
  const video = targets.some(isVideo);
  const sound = targets.some((x) => isVideo(x) || isAudio(x));
  const image = targets.some(isImage);
  const timed = targets.some((x) => !isImage(x));
  const codecs = format && isVideo(format) ? videoCodecs(format) : [];

  const pick = (label: string, value: string | number | null | undefined, first: string, list: Choice[], put: (v: string) => void) => (
    <label className="sr">
      <span>{label}</span>
      <select value={String(value ?? "")} onChange={(e) => put(e.target.value)}>
        <option value="">{first}</option>
        {list.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  const num = (v: string) => (v ? Number(v) : null);
  const original = t("Original");

  return (
    <>
      <div className="op-cols">
        <div>
          <h2>{t("Picture")}</h2>
          {pick(
            t("Quality"),
            o.quality === "auto" ? "" : o.quality,
            original,
            [
              ["high", t("High")],
              ["medium", t("Medium")],
              ["small", t("Small file")],
            ],
            (v) => set({ quality: (v || "auto") as ConvertOptions["quality"] })
          )}
          {picture && codecs.length > 1
            ? pick(t("Video codec"), o.videoCodec, CODEC_LABELS[codecs[0]], codecs.slice(1).map((c) => [c, CODEC_LABELS[c]]), (v) => set({ videoCodec: (v || null) as VideoCodec | null }))
            : null}
          {picture ? pick(t("Resolution"), o.height, original, nums([2160, 1440, 1080, 720, 480, 360, 240], "p"), (v) => set({ height: num(v) })) : null}
          {picture ? pick(t("Frame rate"), o.fps, original, nums([60, 30, 25, 24, 15, 10], " fps"), (v) => set({ fps: num(v) })) : null}
          {picture
            ? pick(
                t("Rotate"),
                o.rotate,
                t("No"),
                [
                  ["90", t("90° right")],
                  ["270", t("90° left")],
                  ["180", t("Upside down")],
                ],
                (v) => set({ rotate: num(v) as ConvertOptions["rotate"] })
              )
            : null}
          {image ? pick(t("Picture size, longest side"), o.imageSize, original, nums([4096, 2048, 1920, 1024, 512, 256, 128, 64], " px"), (v) => set({ imageSize: num(v) })) : null}
          {timed ? <Time label={t("Start at")} empty="0:00" value={o.start ?? null} onChange={(start) => set({ start })} /> : null}
          {timed ? <Time label={t("End at")} empty={t("To the end")} value={o.end ?? null} onChange={(end) => set({ end })} /> : null}
        </div>
        {sound ? (
          <div>
            <h2>{t("Sound")}</h2>
            {pick(t("Audio bitrate"), o.audioBitrate, t("Automatic"), nums([320, 256, 192, 160, 128, 96, 64], " kbps"), (v) => set({ audioBitrate: num(v) }))}
            {pick(
              t("Channels"),
              o.channels,
              original,
              [
                ["2", t("Stereo")],
                ["1", t("Mono")],
              ],
              (v) => set({ channels: num(v) as ConvertOptions["channels"] })
            )}
            {pick(t("Sample rate"), o.sampleRate, original, [48000, 44100, 32000, 22050, 16000].map((n) => [String(n), `${n / 1000} kHz`]), (v) => set({ sampleRate: num(v) }))}
            <div className="sr">
              <span>{t("Even out the volume")}</span>
              <Check on={!!o.normalize} onClick={() => set({ normalize: !o.normalize })} label={t("Even out the volume")} />
            </div>
            {video ? (
              <div className="sr">
                <span>{t("Remove the sound")}</span>
                <Check on={!!o.mute} onClick={() => set({ mute: !o.mute })} label={t("Remove the sound")} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <footer>
        <button type="button" className="nw t2" onClick={() => onChange({})}>
          {t("Reset everything")}
        </button>
        <Go type="button" className="s" onClick={onDone}>
          {t("Done")}
        </Go>
      </footer>
    </>
  );
}

export function clock(seconds: number): string {
  const s = Math.round(seconds * 10) / 10;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const sec = (rest < 10 ? "0" : "") + (Number.isInteger(rest) ? rest : rest.toFixed(1));
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/// "90", "1:30", "1:02:03" → seconds; null for empty or nonsense.
export function parseClock(text: string): number | null {
  const s = text.trim().replace(",", ".");
  if (!s) return null;
  const parts = s.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p) || p < 0) || parts.length > 3) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function Time({ label, empty, value, onChange }: { label: string; empty: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : clock(value));
  useEffect(() => setText(value === null ? "" : clock(value)), [value]);
  const wrong = !!text.trim() && parseClock(text) === null;
  return (
    <label className="sr">
      <span>{label}</span>
      <input
        value={text}
        placeholder={empty}
        aria-invalid={wrong}
        className={wrong ? "bad" : ""}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (wrong ? setText(value === null ? "" : clock(value)) : onChange(parseClock(text)))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </label>
  );
}
