/// The pictures and videos of an Instagram post or story, or a TikTok photo
/// post, as list rows.

import { PLATFORM_LABELS, type Post, type PostItem } from "@/lib/api";
import type { Track } from "@/lib/list";

/// The caption's first line, or whose post it is; the same as in Rust.
export function postTitle(post: Post): string {
  const line = post.caption.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line ? [...line].slice(0, 80).join("").trimEnd() : `${post.owner} on ${PLATFORM_LABELS[post.site]}`;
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
        record: { videoId: `${post.id}-${i}`, url: post.url, thumbnail: item.thumb, platform: post.site },
      },
    };
  });
}

/// The music under a photo post, kept as an MP3.
export const soundTrack = (post: Post): Track | null =>
  post.sound
    ? {
        id: `${post.id}-sound`,
        title: postTitle(post),
        url: post.sound.url,
        duration: post.sound.duration,
        uploader: post.owner,
        thumbnail: post.items[0].thumb,
      }
    : null;

/// "1080p"; nothing when the site didn't say.
export const sizeName = (i: PostItem) => (i.width && i.height ? `${Math.min(i.width, i.height)}p` : "");
