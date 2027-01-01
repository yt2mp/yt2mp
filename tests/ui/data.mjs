// Answers the way the Rust side words them.
const yt = (id) => `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
const details = { description: "", tags: [], chapters: [], uploadDate: "", views: null, likes: null, channelUrl: "", categories: [], subtitles: [] };
const q = (height, h264, av1) => ({ height, lines: height, estimatedBytes: h264 ?? av1, h264Bytes: h264, av1Bytes: av1 });

export const video = (more = {}) => ({
  kind: "video",
  video: {
    id: "WhWc3b3KhnY", title: "Spring - Blender Open Movie", thumbnail: yt("WhWc3b3KhnY"), duration: 464, uploader: "Blender Studio",
    availableHeights: [1440, 1080, 720, 480], audioEstimatedBytes: 7.5e6,
    qualities: [q(1440, null, 81e6), q(1080, 83.5e6, 51.1e6), q(720, 32.2e6, 41.3e6), q(480, 21.9e6, 18.8e6)],
    audioFormats: [{ format: "m4a", estimatedBytes: 7.5e6 }, { format: "opus", estimatedBytes: 8e6 }],
    platform: "youtube", canEmbed: true, webpageUrl: "https://www.youtube.com/watch?v=WhWc3b3KhnY",
    details: { ...details, description: "A film.", tags: ["blender", "spring"], uploadDate: "20190404", views: 1e6, subtitles: [{ code: "en", name: "English", auto: false }, { code: "tr", name: "Turkish", auto: true }], chapters: [{ title: "Start", start: 0 }, { title: "End", start: 300 }] },
    ...more,
  },
});

const NAMES = [["Spring: Allegro", 211], ["Spring: Largo", 163], ["Summer: Allegro non molto", 322], ["Summer: Adagio", 134], ["Autumn: Allegro", 305], ["Autumn: Adagio molto", 152], ["Winter: Allegro non molto", 208], ["Winter: Largo", 121]];
export const songs = (site = "spotify", kind = "playlist", n = NAMES.length) => ({
  kind: "playlist",
  playlist: {
    id: `${site}-${kind}`, title: kind === "album" ? "The Four Seasons" : "Slow Sunday",
    entries: NAMES.slice(0, n).map(([title, duration], i) => ({ id: `t${i}`, title, duration, uploader: "Antonio Vivaldi", url: `https://${site === "spotify" ? "open.spotify.com" : "www.deezer.com"}/track/${1000 + i}`, thumbnail: `https://picsum.photos/id/${kind === "album" ? 82 : [122, 95, 82, 50, 49, 45, 77, 106][i]}/400` })),
  },
});
export const song = (site = "spotify") => {
  const v = video({ title: "Spring: Allegro", uploader: "Antonio Vivaldi", duration: 211, platform: site, canEmbed: false, thumbnail: "https://picsum.photos/id/82/400", sourceUrl: `https://${site === "spotify" ? "open.spotify.com" : "www.deezer.com"}/track/1000` });
  return v;
};
export const clips = () => ({
  kind: "playlist",
  playlist: { id: "PL1", title: "Blender films", entries: ["WhWc3b3KhnY", "aqz-KE-bpKQ", "eRsGyueVLvQ"].map((id, i) => ({ id, title: ["Spring", "Big Buck Bunny", "Sintel"][i], url: `https://www.youtube.com/watch?v=${id}`, duration: 464 + i * 60, uploader: "Blender", thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` })) },
});
export const tall = (platform = "tiktok", more = {}) =>
  video({ title: "Found this behind the campsite. Nobody else was there.", uploader: "trail.notes", duration: 34, platform, canEmbed: false, thumbnail: "https://picsum.photos/id/15/607/1080", webpageUrl: "https://www.tiktok.com/@trail.notes/video/7412", qualities: [q(1080, 14.8e6, null), q(720, 7.1e6, null), q(540, 4.2e6, null)], audioFormats: [], details: { ...details, description: "x" }, ...more });
export const tiktokPhotos = (n = 1) => ({
  kind: "post",
  post: {
    site: "tiktok", id: "T1", url: "https://www.tiktok.com/@trail.notes/photo/7412", owner: "trail.notes", avatar: "https://picsum.photos/id/106/80", caption: "Camp, before the rain.", story: false,
    items: [49, 45, 77].slice(0, n).map((id) => ({ video: false, url: `https://cdn.example/${id}`, thumb: `https://picsum.photos/id/${id}/736/491`, width: 736, height: 491, duration: 0, taken: 0 })),
    sound: { url: "https://www.tiktok.com/@trail.notes/video/7412", duration: 16 },
  },
});
export const post = (story = false) => ({
  kind: "post",
  post: {
    site: "instagram", id: story ? "S1" : "P1", url: `https://www.instagram.com/${story ? "stories/slow.mornings/1" : "p/P1"}/`, owner: "slow.mornings", avatar: "https://picsum.photos/id/106/80", caption: story ? "" : "Five from the coast. Two of them move.", story,
    items: [[49, 1], [45, 0], [77, 1], [106, 0], [102, 0]].slice(0, story ? 4 : 5).map(([id, v], i) => ({ video: !!v, url: `https://cdn.example/${id}`, thumb: `https://picsum.photos/id/${id}/${story ? "607/1080" : "800/1000"}`, width: 1080, height: story ? 1920 : 1350, duration: v ? 18 : 0, taken: story ? Math.floor(Date.now() / 1000) - 3600 * (5 - i) : 0 })),
  },
});
