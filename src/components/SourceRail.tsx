import { t } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import type { Platform } from "@/lib/api";
import StyleGlyph, { hasStyled } from "@/components/StyleGlyph";
import { useIconSet } from "@/lib/iconSet";
import { savePrefs, usePrefs } from "@/lib/prefs";
import {
  DeezerLogo,
  InstagramLogo,
  TikTokLogo,
  SpotifyLogo,
  TwitchLogo,
  XLogo,
  YouTubeLogo,
} from "@/components/BrandLogos";

/// The source picker, as a vertical rail down the left edge.
///
/// It used to be a horizontal tab strip in a second row of window chrome.
/// Seven tabs need real width to stay readable, so that row cost 42px of
/// height on every screen — which is fine at 1080p and not fine on a 768px
/// laptop, where the app has ~700px of usable height to begin with. Moving
/// the picker to the side trades horizontal space (there is plenty; the
/// content column is capped anyway) for vertical space (there is never
/// enough).
///
/// "ai" and "convert" are not platforms — one is the free-text search entry
/// point, the other takes files already on disk and never touches the network.
/// Both belong in the same rail because from the user's point of view they are
/// just other ways to start, and a separate control would mean competing mode
/// switches on one screen.
export type TabId = Platform | "ai" | "convert" | "scan" | "images" | "history";

interface TabDef {
  id: TabId;
  label: string;
  /// What the rail shows under the icon. "Instagram" does not fit a 60px
  /// rail at a readable size, and a truncated word is worse than a short
  /// one that was chosen on purpose.
  short: string;
  /// The site's own logo in its own colours (see BrandLogos.tsx), or for the
  /// entries that are not a site, a tile of the app's own (see `Tile`).
  icon: () => React.ReactElement;
}

/// The entries that are not a site have no logo to borrow, so they get one
/// of their own built to sit beside the real ones: a filled tile in the tab's
/// colour with a white mark, the same weight and footprint as a brand icon.
/// A thin grey line glyph next to five full-colour logos read as a smaller,
/// lesser kind of item.
function Tile({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill={color} />
      <g
        transform="translate(4.5 4.5) scale(0.625)"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </g>
    </svg>
  );
}

function LinkIcon() {
  return (
    <Tile color="#2563EB">
      <path d="M10 14a4.6 4.6 0 0 0 6.5 0l3.2-3.2a4.6 4.6 0 0 0-6.5-6.5l-1.3 1.3" />
      <path d="M14 10a4.6 4.6 0 0 0-6.5 0l-3.2 3.2a4.6 4.6 0 0 0 6.5 6.5l1.3-1.3" />
    </Tile>
  );
}

function SparkIcon() {
  return (
    <Tile color="#C026D3">
      <path
        fill="#fff"
        stroke="none"
        d="M12 2l2.2 6.1L20.4 10l-6.2 2.2L12 18.4 9.8 12.2 3.6 10l6.2-1.9L12 2zm6.6 12.2l1 2.7 2.8 1-2.8 1-1 2.8-1-2.8-2.7-1 2.7-1 1-2.7z"
      />
    </Tile>
  );
}

/// Two arrows passing each other: one thing becoming another. This is the
/// one tab that never goes near the network, so it is not another link or
/// download mark.
function ConvertIcon() {
  return (
    <Tile color="#16A34A">
      <path d="M3.5 8h15.5M15 4l4 4-4 4" />
      <path d="M20.5 16H5M9 12l-4 4 4 4" />
    </Tile>
  );
}

/// A magnifier: looking inside a page for what it holds.
function ScanIcon() {
  return (
    <Tile color="#0891B2">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </Tile>
  );
}

/// A framed landscape: the picture tab.
function ImagesIcon() {
  return (
    <Tile color="#DB2777">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" />
    </Tile>
  );
}

/// A clock face: what you did before. Not a site and not a way to start, so
/// it sits last, apart from the tools above it.
function HistoryIcon() {
  return (
    <Tile color="#D97706">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Tile>
  );
}

/// Order matters: the sites people reach for most sit at the top. "Any link"
/// is near the end because it is the catch-all, and AI search sits beside it
/// since both are "I don't have a specific site in mind" entry points.
/// "Convert" is last: it is the only entry that takes no link at all, so it
/// belongs after everything that does rather than interrupting that run.
export const TABS: TabDef[] = [
  { id: "youtube", label: "YouTube", short: "YouTube", icon: YouTubeLogo },
  { id: "spotify", label: "Spotify", short: "Spotify", icon: SpotifyLogo },
  { id: "deezer", label: "Deezer", short: "Deezer", icon: DeezerLogo },
  { id: "tiktok", label: "TikTok", short: "TikTok", icon: TikTokLogo },
  { id: "instagram", label: "Instagram", short: "Insta", icon: InstagramLogo },
  { id: "twitter", label: "X", short: "X", icon: XLogo },
  { id: "twitch", label: "Twitch", short: "Twitch", icon: TwitchLogo },
  { id: "other", label: "Any link", short: "Link", icon: LinkIcon },
  { id: "ai", label: "AI search", short: "AI", icon: SparkIcon },
  { id: "convert", label: "Convert", short: "Convert", icon: ConvertIcon },
  { id: "scan", label: "Find on page", short: "Find", icon: ScanIcon },
  { id: "images", label: "Images", short: "Images", icon: ImagesIcon },
  { id: "history", label: "History", short: "History", icon: HistoryIcon },
];

interface SourceRailProps {
  active: TabId;
  onSelect: (id: TabId) => void;
  /// Sources whose downloads are known to be failing right now, marked with a
  /// warning dot. Being honest up front beats letting someone paste a link
  /// and hit a wall.
  degraded?: Partial<Record<TabId, string>>;
}

/// The rail in the user's order: what they dragged first, then anything
/// they have never placed (a tab added by a newer version) in the usual
/// order.
export function orderedTabs(order: TabId[]): TabDef[] {
  const placed = order
    .map((id) => TABS.find((t) => t.id === id))
    .filter((t): t is TabDef => !!t);
  return [...placed, ...TABS.filter((t) => !placed.includes(t))];
}

/// The sites' own logos: whatever icon style is chosen, these stay.
const BRAND = new Set<TabId>(["youtube", "spotify", "deezer", "tiktok", "instagram", "twitter", "twitch"]);

/// How far a lifted entry has moved, the slot it would land in, and whether
/// it has been let go and is settling into that slot.
interface Drag {
  from: number;
  dy: number;
  over: number;
  settling: boolean;
}

export default function SourceRail({ active, onSelect, degraded }: SourceRailProps) {
  const prefs = usePrefs();
  useIconSet(prefs.iconStyle);
  const tabs = orderedTabs(prefs.railOrder);
  const [drag, setDrag] = useState<Drag | null>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  // The distance between two neighbours' tops, measured when a drag starts.
  const pitch = useRef(0);
  // A drag ends in a click on the item it started on; that one is not a choice.
  const dragged = useRef(false);

  // Pointer events rather than the browser's drag and drop: the window takes
  // file drops for the converter, which keeps native drag events from
  // reaching the page. The lifted entry follows the pointer one to one, the
  // others slide aside to open its slot, and on release it settles into it.
  function start(e: React.PointerEvent, from: number) {
    if (e.button !== 0 || drag) return;
    const y0 = e.clientY;
    const n = tabs.length;
    const rects = items.current.map((el) => el?.getBoundingClientRect());
    pitch.current = rects[1] && rects[0] ? rects[1].top - rects[0].top : (rects[0]?.height ?? 0);
    const step = pitch.current;
    let moving = false;
    let over = from;
    let dy = 0;

    const move = (ev: PointerEvent) => {
      if (!moving && Math.abs(ev.clientY - y0) < 6) return;
      moving = true;
      dy = Math.max(-from * step, Math.min((n - 1 - from) * step, ev.clientY - y0));
      over = Math.round(from + dy / step);
      setDrag({ from, dy, over, settling: false });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!moving) return;
      dragged.current = true;
      // The click that follows a drop arrives right after; later ones are real.
      setTimeout(() => (dragged.current = false), 0);
      setDrag({ from, dy: (over - from) * step, over, settling: true });
      setTimeout(() => {
        const ids = tabs.map((t) => t.id);
        const [moved] = ids.splice(from, 1);
        ids.splice(over, 0, moved);
        savePrefs({ railOrder: ids });
        setDrag(null);
      }, 200);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  // Alt+Up / Alt+Down moves the focused entry one place; focus follows it.
  function nudge(e: React.KeyboardEvent, i: number) {
    const to = i + (e.key === "ArrowUp" ? -1 : 1);
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || to < 0 || to >= tabs.length) return;
    e.preventDefault();
    const ids = tabs.map((t) => t.id);
    [ids[i], ids[to]] = [ids[to], ids[i]];
    savePrefs({ railOrder: ids });
    requestAnimationFrame(() => items.current[to]?.focus());
  }

  /// Where entry `i` sits relative to its resting place while a drag is on.
  function shift(i: number): number {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    const step = pitch.current;
    if (drag.from < drag.over && i > drag.from && i <= drag.over) return -step;
    if (drag.from > drag.over && i >= drag.over && i < drag.from) return step;
    return 0;
  }

  const at = tabs.findIndex((tab) => tab.id === active);
  // A long way takes a little longer, or the colour only blinks from one end
  // to the other.
  const last = useRef(at);
  const far = Math.abs(at - last.current);
  useEffect(() => {
    last.current = at;
  }, [at]);

  return (
    <nav
      className="rail"
      role="tablist"
      aria-label={t("Source")}
      aria-orientation="vertical"
    >
      <div className="rail-in" style={{ "--n": tabs.length } as React.CSSProperties}>
      {at >= 0 ? (
        <span
          aria-hidden="true"
          className={`rail-glider${drag && !drag.settling ? " rail-glider-held" : ""}`}
          style={{ transform: `translateY(calc(${at * 100}% + ${shift(at)}px))`, transitionDuration: far ? `${Math.min(520, 260 + far * 24)}ms` : undefined }}
        />
      ) : null}
      {tabs.map((tab, i) => {
        const Icon = tab.icon;
        const isActive = tab.id === active;
        const warning = degraded?.[tab.id];
        const custom = prefs.customIcons[tab.id];
        const lifted = drag?.from === i;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              items.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            // The full name lives in the tooltip and the accessible name, so
            // the short label under the icon never has to carry it alone.
            title={warning ? `${t(tab.label)}: ${warning}` : t(tab.label)}
            aria-label={t(tab.label)}
            className={`rail-item rail-${tab.id}${isActive ? " rail-item-active" : ""}${
              lifted ? " rail-lifted" : ""
            }${drag && !lifted ? " rail-making-room" : ""}${
              lifted && drag?.settling ? " rail-settling" : ""
            }`}
            style={drag ? { transform: `translateY(${shift(i)}px)${lifted ? " scale(1.06)" : ""}` } : undefined}
            onPointerDown={(e) => start(e, i)}
            onKeyDown={(e) => nudge(e, i)}
            onClick={() => {
              if (dragged.current) return;
              onSelect(tab.id);
            }}
          >
            <span className="rail-icon">
              {custom ? (
                <img className="rail-custom" src={custom} alt="" draggable={false} />
              ) : !BRAND.has(tab.id) && hasStyled(prefs.iconStyle, tab.id) ? (
                <StyleGlyph style={prefs.iconStyle} name={tab.id} size={20} />
              ) : (
                <Icon />
              )}
              {warning ? (
                <span className="rail-warn" aria-hidden="true">
                  !
                </span>
              ) : null}
            </span>
            <span className="rail-name">{t(tab.short)}</span>
          </button>
        );
      })}
      </div>
    </nav>
  );
}
