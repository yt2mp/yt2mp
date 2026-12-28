/// One video on screen: what it can be saved as, and the download the big
/// number is about.

import type { VideoInfo } from "@/lib/api";
import { mp3, originals, videos } from "@/lib/choices";
import { useExtras } from "@/lib/extras";
import { useGrabs } from "@/lib/grabs";
import { usePrefs } from "@/lib/prefs";

export function useVideo(info: VideoInfo) {
  const { videoCodec, mp3Kbps } = usePrefs();
  const grabs = useGrabs();
  const vids = videos(info, videoCodec);
  const sounds = ([320, 192, 128] as const).map((kbps) => ({ kbps, ...mp3(info, kbps) }));
  const orig = originals(info);

  const key = grabs.focus[0];
  const vid = vids.find((v) => v.key === key);
  const sound = sounds.find((s) => s.key === key);
  const other = orig.find((o) => o.key === key);
  return {
    info,
    grabs,
    now: grabs.now,
    extras: useExtras(info),
    vids,
    sounds,
    orig,
    /** The MP3 in the quality picked last. */
    sound: sounds.find((s) => s.kbps === mp3Kbps)!,
    /** "MP4 1080p", "MP3 192 kbps": what the big number is about. */
    label: vid ? `MP4 ${vid.height ? vid.name : ""}`.trim() : sound ? `MP3 ${sound.kbps} kbps` : (other?.name ?? ""),
    // An MP3 is made after its sound arrives, so the sound's size is what runs.
    total: vid?.bytes ?? other?.bytes ?? (sound ? info.audioEstimatedBytes : null),
  };
}

export type Video = ReturnType<typeof useVideo>;
