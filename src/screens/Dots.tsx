/// Thousands of dots: a slow ball while waiting, a storm while looking, and
/// then they land as the picture of what was found. While it downloads they
/// come loose again and settle from left to right.

import { useEffect, useRef } from "react";

const COLS = 59;
const ROWS = 90;
/// How much of the pane the found picture takes, from the right.
export const SHARE = 0.564;

const HUES = [
  [255, 94, 58],
  [255, 45, 146],
  [175, 82, 222],
  [72, 120, 255],
  [60, 210, 255],
  [255, 170, 60],
];
function hue(at: number): number[] {
  const x = (at - Math.floor(at)) * HUES.length;
  const i = Math.floor(x) % HUES.length;
  const next = HUES[(i + 1) % HUES.length];
  return HUES[i].map((v, k) => v + (next[k] - v) * (x - Math.floor(x)));
}

interface Dot {
  a: number; // angle on the ball
  y: number; // height on the ball
  r: number;
  n: number; // two fixed random numbers, so each dot has its own temper
  m: number;
  px: number;
  py: number;
  s: number;
  c: number[];
  pic?: number[];
}

export type DotState = "ball" | "storm" | "picture" | "down";

export default function Dots({ state, src, percent }: { state: DotState; src?: string; percent: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ state, percent, since: 0 });
  if (now.current.state !== state) now.current.since = 0;
  now.current.state = state;
  now.current.percent = percent;
  const dots = useRef<Dot[]>([]);

  // The picture's own colours, one per dot.
  useEffect(() => {
    if (!src) return;
    let on = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const box = canvas.current;
      if (!on || !box) return;
      const small = document.createElement("canvas");
      small.width = COLS;
      small.height = ROWS;
      const g = small.getContext("2d", { willReadFrequently: true })!;
      const pw = box.clientWidth * SHARE;
      const ph = box.clientHeight;
      const k = Math.max(pw / img.width, ph / img.height);
      const w = pw / k;
      const h = ph / k;
      g.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, COLS, ROWS);
      try {
        const d = g.getImageData(0, 0, COLS, ROWS).data;
        dots.current.forEach((p, i) => (p.pic = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]));
      } catch {
        /* A site that keeps its pixels: the dots stay dark, the picture still comes. */
      }
    };
    img.src = src;
    return () => void (on = false);
  }, [src]);

  useEffect(() => {
    const box = canvas.current!;
    const g = box.getContext("2d")!;
    const total = COLS * ROWS;
    dots.current = Array.from({ length: total }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / total;
      return { a: i * 2.399963, y, r: Math.sqrt(1 - y * y), n: ((i * 7919) % 1000) / 1000, m: ((i * 104729) % 997) / 997, px: box.clientWidth / 2, py: box.clientHeight / 3, s: 0, c: [0, 0, 0] };
    });
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let turn = 0;
    let last = 0;

    function draw(ms: number) {
      frame = requestAnimationFrame(draw);
      const t = calm ? 0 : ms / 1000;
      // The same speed on a 60 and a 144 Hz screen.
      const step = Math.min(3, last ? (ms - last) / 16.7 : 1);
      last = ms;
      const { state: at, percent: done } = now.current;
      now.current.since ||= ms;
      const dt = (ms - now.current.since) / 1000;
      // Landed: the picture itself covers them, so there is nothing to draw.
      if (at === "picture" && dt > 3) return;

      const W = box.clientWidth;
      const H = box.clientHeight;
      const dpr = Math.min(1.5, devicePixelRatio || 1);
      if (box.width !== Math.round(W * dpr) || box.height !== Math.round(H * dpr)) {
        box.width = Math.round(W * dpr);
        box.height = Math.round(H * dpr);
      }
      const light = document.documentElement.dataset.theme === "light";
      const landed = at === "picture" || at === "down";
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = landed || light ? "source-over" : "lighter";

      const storm = at === "storm" && !calm;
      const grow = storm ? Math.min(1, dt / 0.8) : 0;
      turn += (storm ? 0.012 + 0.05 * grow : 0.006) * (calm ? 0 : step);
      const size = Math.min(1, H / 720, W / 560);
      const pw = W * SHARE;
      const cw = pw / COLS;
      const ch = H / ROWS;
      const move = (k: number) => 1 - Math.pow(1 - k, step);

      dots.current.forEach((p, i) => {
        let x: number, y: number, s: number, c: number[];
        let k = 0.12;
        if (landed) {
          const col = i % COLS;
          const loose = at === "down" && (col / COLS) * 100 > done;
          x = W - pw + col * cw + (loose ? Math.sin(t * 2.1 + p.n * 40) * 16 * p.m : 0);
          y = Math.floor(i / COLS) * ch + (loose ? Math.cos(t * 1.7 + p.m * 40) * 16 * p.n : 0);
          s = loose ? 2.4 + 3 * p.m : Math.max(cw, ch) + 0.4;
          c = p.pic ?? [40, 40, 44];
          if (loose) {
            const grey = ((c[0] + c[1] + c[2]) / 3) * 0.35;
            c = [c[0] * 0.35 + grey, c[1] * 0.35 + grey, c[2] * 0.35 + grey + 20];
          }
          k = at === "picture" ? 0.05 + 0.11 * p.n : 0.16;
        } else {
          const R = (storm ? 118 + 22 * Math.sin(t * 5 + p.y * 5) : 132 + 5 * Math.sin(t * 1.4)) * size;
          const wide = storm ? 1 + grow * (0.25 + 1.05 * p.n ** 3) : 1 + 0.035 * Math.sin(p.a * 3 + t * 2);
          const A = p.a + turn * (storm ? 1 + p.m * 0.5 : 1);
          const x3 = Math.cos(A) * p.r;
          const z3 = Math.sin(A) * p.r;
          const near = p.y * Math.sin(0.42) + z3 * Math.cos(0.42);
          x = W / 2 + x3 * R * wide * (1 + grow * 0.55 * p.n);
          y = H * 0.314 + (p.y * Math.cos(0.42) - z3 * Math.sin(0.42)) * R * (1 - grow * 0.35 * p.n) * wide;
          s = (near + 1.5) * 1.05 * Math.max(0.7, size);
          const glow = light ? 0.95 - 0.25 * (near + 1) : 0.2 + 0.3 * (near + 1);
          c = hue(p.y * 0.28 + x3 * 0.22 + t * (storm ? 0.35 : 0.08)).map((v) => v * glow);
        }
        const go = move(k);
        const tint = move(0.14);
        p.px += (x - p.px) * go;
        p.py += (y - p.py) * go;
        p.s += (s - p.s) * go;
        for (let j = 0; j < 3; j++) p.c[j] += (c[j] - p.c[j]) * tint;
        g.fillStyle = `rgb(${p.c[0] | 0},${p.c[1] | 0},${p.c[2] | 0})`;
        g.fillRect(p.px, p.py, p.s, p.s);
      });
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvas} className="dotcv" aria-hidden="true" />;
}
