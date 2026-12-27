import { beforeEach, expect, test } from "bun:test";
import { canLookAhead, lookAhead, lookUp } from "./ahead";

let calls = 0;
let fail = false;
const read = () => {
  calls++;
  return fail
    ? Promise.reject("no")
    : Promise.resolve({ kind: "playlist" as const, playlist: { id: "a", title: "", entries: [] } });
};

const video = (id: string) => `https://www.youtube.com/watch?v=${id}`;
beforeEach(() => {
  calls = 0;
  fail = false;
});

test("unknown sites, short redirects and Spotify are never read early", () => {
  expect(canLookAhead("https://x.com/a/status/1")).toBe(true);
  for (const u of ["https://a.com/confirm?k=1", "https://t.co/abc", "https://open.spotify.com/track/abc", "https://www.deezer.com/track/3135556", "lofi"])
    expect(canLookAhead(u)).toBe(false);
});

test("two links in one string are never read as one", () => {
  expect(canLookAhead(`${video("a")} ${video("b")}`)).toBe(false);
  expect(canLookAhead(video("a") + video("b"))).toBe(false);
});

test("Fetch reuses the early look once, another link does not", () => {
  lookAhead(video("b"), read);
  lookAhead(video("b"), read);
  lookUp(video("b"), read);
  expect(calls).toBe(1);
  lookUp(video("b"), read);
  expect(calls).toBe(2);
  lookAhead(video("c"), read);
  lookUp(video("d"), read);
  expect(calls).toBe(4);
});

test("a failed early look is asked again", async () => {
  fail = true;
  lookAhead(video("e"), read);
  await Bun.sleep(1);
  fail = false;
  await lookUp(video("e"), read);
  expect(calls).toBe(2);
});
