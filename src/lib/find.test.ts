import { expect, test } from "bun:test";
import { sameVideo } from "./links";

test("one video, one key, however it was linked", () => {
  const same = [
    ["https://www.youtube.com/watch?v=abc123&t=40s", "https://youtu.be/abc123?si=x", "https://www.youtube-nocookie.com/embed/abc123?rel=0", "https://youtube.com/shorts/abc123/"],
    ["https://vimeo.com/1234567", "https://player.vimeo.com/video/1234567?h=ff"],
    ["https://www.site.org/clip/9/?utm_source=x#top", "https://site.org/clip/9"],
  ];
  for (const urls of same) expect(new Set(urls.map(sameVideo)).size).toBe(1);
  // What tells two videos apart must stay.
  expect(sameVideo("https://site.org/play?id=1")).not.toBe(sameVideo("https://site.org/play?id=2"));
});
