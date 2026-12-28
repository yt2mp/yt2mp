import { expect, mock, test } from "bun:test";

// The line only needs somewhere to write and an event bus that says nothing.
const disk = new Map<string, string>();
Object.assign(globalThis, {
  window: {
    localStorage: {
      getItem: (k: string) => disk.get(k) ?? null,
      setItem: (k: string, v: string) => disk.set(k, v),
    },
  },
  document: { hasFocus: () => true },
});
mock.module("@tauri-apps/api/event", () => ({ emit: async () => {}, listen: async () => () => {} }));

const KEY = "yt2mp.queue.v1";
const left = { id: "old", url: "u0", title: "Left over", format: "mp3" as const };
disk.set(KEY, JSON.stringify([left]));
const { BOT_CHECK, runQueued, cancelQueued, stoppable, takeUnfinished } = await import("./queue");

const saved = () => JSON.parse(disk.get(KEY)!).map((j: { id: string }) => j.id);
const job = (id: string, url = id) => ({ id, url, title: id, format: "mp3" as const });

test("one at a time, in order, and what is unfinished is written down", async () => {
  const log: string[] = [];
  let finishA!: (path: string) => void;
  const a = runQueued(job("a"), () => new Promise((r) => { log.push("a"); finishA = r; }));
  const b = runQueued(job("b"), async () => { log.push("b"); return "b.mp3"; });
  const c = runQueued(job("c"), async () => { log.push("c"); return "c.mp3"; });
  expect(log).toEqual(["a"]);
  // The last run's leftovers stay on disk until someone takes them.
  expect(saved()).toEqual(["old", "a", "b", "c"]);

  expect(runQueued(job("a2", "a"), async () => "x")).rejects.toBe("Already downloading");
  cancelQueued("c");
  expect(c).rejects.toBe("Download stopped");
  expect(saved()).toEqual(["old", "a", "b"]);

  expect(takeUnfinished()).toEqual([left]);
  expect(takeUnfinished()).toEqual([]);

  finishA("a.mp3");
  expect(await a).toBe("a.mp3");
  expect(await b).toBe("b.mp3");
  expect(log).toEqual(["a", "b"]);
  expect(saved()).toEqual([]);
});

test("a failed download lets the next one through", async () => {
  const bad = runQueued(job("bad"), async () => { throw "No luck"; });
  const next = runQueued(job("next"), async () => "next.mp3");
  expect(bad).rejects.toBe("No luck");
  expect(await next).toBe("next.mp3");
});

test("a robot check ends the waiting YouTube ones, and only those", async () => {
  const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;
  const ran: string[] = [];
  const first = runQueued(job("y1", yt("1")), async () => { throw BOT_CHECK; });
  const second = runQueued(job("y2", yt("2")), async () => { ran.push("y2"); return ""; });
  const other = runQueued(job("tt", "https://www.tiktok.com/@a/video/1"), async () => { ran.push("tt"); return ""; });
  const ends = await Promise.allSettled([first, second, other]);
  expect(ends.map((e) => e.status)).toEqual(["rejected", "rejected", "fulfilled"]);
  expect((ends[1] as PromiseRejectedResult).reason).toBe(BOT_CHECK);
  expect(ran).toEqual(["tt"]);
});

test("Stop works while a link is still being looked up", async () => {
  let reached = false;
  const run = runQueued(job("slow"), async () => {
    await stoppable("slow", new Promise(() => {}));
    reached = true;
    return "";
  });
  expect(cancelQueued("slow")).toBe(true);
  expect(run).rejects.toBe("Download stopped");
  await Bun.sleep(1);
  expect(reached).toBe(false);
  // Once the look is over, stopping is Rust's job again.
  const quick = runQueued(job("quick"), async () => {
    await stoppable("quick", Promise.resolve(1));
    await Bun.sleep(1);
    expect(cancelQueued("quick")).toBe(false);
    return "ok";
  });
  expect(await quick).toBe("ok");
});

test("another quality of the same video is another download", async () => {
  let finish!: (path: string) => void;
  const at = (id: string, quality: number) => ({ id, url: "v", title: id, format: "mp4" as const, quality });
  const big = runQueued(at("big", 1080), () => new Promise((r) => { finish = r; }));
  const small = runQueued(at("small", 720), async () => "small.mp4");
  expect(runQueued(at("again", 720), async () => "x")).rejects.toBe("Already downloading");
  finish("big.mp4");
  expect(await big).toBe("big.mp4");
  expect(await small).toBe("small.mp4");
});
