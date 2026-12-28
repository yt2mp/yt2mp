/// The pictures and videos of an Instagram post or story, as list rows.

import type { Post, PostItem } from "@/lib/api";
import type { Track } from "@/lib/list";

/// The caption's first line, or whose post it is; the same as in Rust.
export function postTitle(post: Post): string {
  const line = post.caption.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line ? [...line].slice(0, 80).join("").trimEnd() : `${post.owner} on Instagram`;
}

/// Each item has its own address, so its file is fetched straight away; the
/// history keeps the post's.
export function postTracks(post: Post): Track[] {
  const name = postTitle(post);
  const many = post.items.length > 1;
  return post.items.map((item, i) => {
    const title = many ? `${name} ${i + 1}` : name;
    return {
      id: `${post.id}-${i}`,
      title,
      url: item.url,
      duration: item.duration,
      uploader: post.owner,
      thumbnail: item.thumb,
      photo: !item.video,
      known: {
        url: item.url,
        page: post.url,
        title,
        uploader: post.owner,
        record: { videoId: `${post.id}-${i}`, url: post.url, thumbnail: item.thumb, platform: "instagram" },
      },
    };
  });
}

/// "1080p"; nothing when the site didn't say.
export const sizeName = (i: PostItem) => (i.width && i.height ? `${Math.min(i.width, i.height)}p` : "");
