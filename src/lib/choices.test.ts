import { expect, test } from "bun:test";
import type { VideoInfo } from "@/lib/api";
import { videos } from "@/lib/choices";

test("a tall video is named by its short side and asked for by its height", () => {
  const info = {
    id: "1", title: "Tall", platform: "tiktok", webpageUrl: "https://www.tiktok.com/@a/video/1", duration: 10,
    qualities: [{ height: 1280, lines: 720, estimatedBytes: 1000, h264Bytes: 1000, av1Bytes: null, hasH264: true }],
  } as unknown as VideoInfo;
  const [q] = videos(info, "h264");
  expect(q.name).toBe("720p");
  expect(q.want).toMatchObject({ quality: 1280, lines: 720 });
});
