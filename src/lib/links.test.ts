import { expect, test } from "bun:test";
import { bareSite, linksIn } from "./links";

test("lines, spaces, commas and run-together links all split", () => {
  const a = "https://www.youtube.com/watch?v=c0COohKlznU";
  const b = "https://youtu.be/A2uDu4I7i14?t=3";
  expect(linksIn(`${a}\n${b}\r\n`)).toEqual([a, b]);
  expect(linksIn(`${a} , ${b}`)).toEqual([a, b]);
  expect(linksIn(a + b)).toEqual([a, b]);
});

test("one link, repeats and plain words", () => {
  expect(linksIn("https://x.com/a/status/1")).toEqual(["https://x.com/a/status/1"]);
  expect(linksIn("https://a.com/v https://a.com/v")).toEqual(["https://a.com/v"]);
  expect(linksIn("lofi beats to study")).toEqual([]);
});

test("a site typed without https is known from plain words", () => {
  for (const u of ["yt2mp.albis.dev", "youtube.com/watch?v=1", "a-b.co.uk"]) expect(bareSite(u)).toBe(true);
  for (const u of ["https://a.com", "hello", "me@a.com", "see a.com now", "3.14", ""]) expect(bareSite(u)).toBe(false);
});
