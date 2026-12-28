/// Which screen a link tab shows: its own start, or what the link turned out
/// to be.

import type { InfoResult } from "@/lib/api";
import type { TabId } from "@/components/SourceRail";
import DeezerScreen, { DeezerStart } from "@/screens/DeezerScreen";
import { InstagramStart, PostScreen, ReelScreen, StoryScreen } from "@/screens/InstagramScreen";
import ListScreen, { SongStart } from "@/screens/ListScreen";
import LinksScreen, { LinksStart } from "@/screens/LinksScreen";
import TikTokScreen, { TikTokStart } from "@/screens/TikTokScreen";
import TwitchScreen, { TwitchStart } from "@/screens/TwitchScreen";
import VideoScreen, { Start } from "@/screens/VideoScreen";
import XScreen, { XStart } from "@/screens/XScreen";
import type { LinkProps } from "@/screens/kit";

const STARTS: Partial<Record<TabId, React.ComponentType<LinkProps>>> = {
  spotify: (p) => <SongStart {...p} site="Spotify" />,
  deezer: DeezerStart,
  tiktok: TikTokStart,
  instagram: InstagramStart,
  twitter: XStart,
  twitch: TwitchStart,
  other: LinksStart,
};

export default function LinkTab({ tab, result, link, onNew }: { tab: TabId; result: InfoResult | null; link: LinkProps; onNew: () => void }) {
  if (!result) {
    const Begin = STARTS[tab] ?? Start;
    return <Begin {...link} />;
  }
  if (result.kind === "post") {
    const Show = result.post.story ? StoryScreen : PostScreen;
    return <Show key={result.post.id} post={result.post} onNew={onNew} />;
  }
  if (result.kind === "playlist") {
    const list = result.playlist;
    if (tab === "deezer") return <DeezerScreen key={list.id} playlist={list} onNew={onNew} />;
    if (tab === "other") return <LinksScreen key={list.id} playlist={list} link={link} />;
    return <ListScreen key={list.id} playlist={list} url={link.url} onNew={onNew} />;
  }
  const info = result.video;
  switch (tab) {
    case "spotify":
      return <ListScreen key={info.id} song={info} url={link.url} onNew={onNew} />;
    case "deezer":
      return <DeezerScreen key={info.id} song={info} onNew={onNew} />;
    case "tiktok":
      return <TikTokScreen key={info.id} info={info} onNew={onNew} />;
    case "instagram":
      return <ReelScreen key={info.id} info={info} onNew={onNew} />;
    case "twitter":
      return <XScreen key={info.id} info={info} onNew={onNew} />;
    case "twitch":
      return <TwitchScreen key={info.id} info={info} onNew={onNew} />;
    default:
      return <VideoScreen key={info.id} info={info} onNew={onNew} />;
  }
}
