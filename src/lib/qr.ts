/// QR codes, made on this computer: no link leaves it.

import { encode } from "uqr";

/// Longer than this and phones struggle to read the dots off a screen.
export const QR_MAX = 1200;

/// The dark squares, or null when there is too much text for one code.
export function qr(text: string): boolean[][] | null {
  if (!text || text.length > QR_MAX) return null;
  try {
    return encode(text, { ecc: "M", border: 0 }).data;
  } catch {
    return null;
  }
}

/// One path for the whole code, a run of dark squares at a time, in units of
/// one square.
export function qrPath(cells: boolean[][]): string {
  let d = "";
  cells.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const from = x;
      while (row[x + 1]) x++;
      d += `M${from} ${y}h${x - from + 1}v1h-${x - from + 1}z`;
    }
  });
  return d;
}

/// Scanners need four empty squares around a code.
const QUIET = 4;

export function qrSvg(cells: boolean[][]): string {
  const n = cells.length + QUIET * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-QUIET} ${-QUIET} ${n} ${n}" width="1024" height="1024" shape-rendering="crispEdges"><path fill="#fff" d="M${-QUIET} ${-QUIET}h${n}v${n}h-${n}z"/><path d="${qrPath(cells)}"/></svg>`;
}

/// Whole pixels per square, so no edge comes out blurred.
export function qrPng(cells: boolean[][]): Promise<Blob> {
  const n = cells.length + QUIET * 2;
  const px = Math.ceil(1024 / n);
  const c = document.createElement("canvas");
  c.width = c.height = n * px;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000";
  cells.forEach((row, y) => row.forEach((on, x) => on && g.fillRect((x + QUIET) * px, (y + QUIET) * px, px, px)));
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no("Couldn't save the image.")), "image/png"));
}

export async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

/// Any screen can hand a link over to the QR page in the Convert tab.
export const askQr = (text: string, name: string) => window.dispatchEvent(new CustomEvent("yt2mp:qr", { detail: { text, name } }));
