/// A link as a QR code: typed on one side, on the other the code itself,
/// big enough to scan straight off the screen.

import { useEffect, useMemo, useState } from "react";
import { revealFile, saveDrawing } from "@/lib/api";
import { t } from "@/lib/i18n";
import { bareSite, hostName } from "@/lib/links";
import { base64, qr, QR_MAX, qrPath, qrPng, qrSvg } from "@/lib/qr";
import { Go } from "@/screens/kit";

/// What the page shows before anything is typed: a real code, to our own site.
const SITE = "https://yt2mp.albis.dev";

export default function QrPage({ seed }: { seed: { text: string; name: string } | null }) {
  const [text, setText] = useState(seed?.text ?? "");
  const [said, setSaid] = useState<{ words: string; path?: string; bad?: boolean } | null>(null);
  useEffect(() => {
    if (seed) setText(seed.text);
  }, [seed]);
  useEffect(() => setSaid(null), [text]);

  const typed = text.trim();
  // Without the https in front a phone takes it for words and searches for it.
  const clean = !typed ? SITE : bareSite(typed) ? `https://${typed}` : typed;
  const cells = useMemo(() => qr(clean), [clean]);
  const path = useMemo(() => (cells ? qrPath(cells) : ""), [cells]);
  const name = `QR ${seed && seed.text === typed && seed.name ? seed.name : hostName(clean) || clean.slice(0, 40)}`;

  async function run(work: () => Promise<{ words: string; path?: string }>) {
    try {
      setSaid(await work());
    } catch (err) {
      if (err !== "Save cancelled") setSaid({ words: typeof err === "string" ? err : "Couldn't save the image.", bad: true });
    }
  }
  const png = () => run(async () => ({ words: "Saved.", path: await saveDrawing(name, "png", await base64(await qrPng(cells!))) }));
  const svg = () => run(async () => ({ words: "Saved.", path: await saveDrawing(name, "svg", await base64(new Blob([qrSvg(cells!)]))) }));
  const copy = () =>
    run(async () => {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": await qrPng(cells!) })]).catch(() => {
        throw "Couldn't copy the picture. Save it instead.";
      });
      return { words: "Copied. Paste it anywhere." };
    });

  return (
    <div className="qr">
      <div className={`qr-card ${cells ? "" : "none"}`}>
        {cells ? (
          <svg viewBox={`0 0 ${cells.length} ${cells.length}`} shapeRendering="crispEdges" role="img" aria-label={`${t("QR code")}: ${clean}`}>
            <path d={path} />
          </svg>
        ) : null}
      </div>
      <div className="qr-side">
        <h1>{t("Point a phone at it.")}</h1>
        <textarea
          className="sc"
          rows={4}
          spellCheck={false}
          autoFocus
          aria-label={t("Link or text")}
          placeholder={t("Paste a link, or write anything")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className={clean.length > QR_MAX || said?.bad ? "bad" : "t3"} role="status">
          {clean.length > QR_MAX ? (
            t("Too long for one code. Keep it under {n} letters.", { n: QR_MAX })
          ) : said ? (
            <>
              {t(said.words)}{" "}
              {said.path ? (
                <button type="button" className="lk" onClick={() => void revealFile(said.path!).catch(() => {})}>
                  {t("Show in folder")}
                </button>
              ) : null}
            </>
          ) : !typed ? (
            t("This one opens yt2mp's website. Write your own link to change it.")
          ) : (
            t("Made on this computer. The link isn't sent anywhere.")
          )}
        </p>
        <div className="qr-do">
          <Go type="button" className="s" disabled={!cells} onClick={() => void png()}>
            {t("Save picture")}
          </Go>
          <button type="button" className="gh" disabled={!cells} onClick={() => void copy()}>
            {t("Copy")}
          </button>
          <button type="button" className="gh" disabled={!cells} title={t("Stays sharp at any size, for printing")} onClick={() => void svg()}>
            SVG
          </button>
        </div>
      </div>
    </div>
  );
}
