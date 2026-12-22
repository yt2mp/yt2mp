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
const { runQueued, cancelQueued, takeUnfinished } = await import("./queue");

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
