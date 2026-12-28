import { useEffect, useState } from "react";
import type { IconStyle } from "@/lib/prefs";

export type StyledSet = Record<string, { v: string; b: string }>;

/// Each set is its own chunk (about 30 KB), fetched only when its style is
/// chosen, so the default look pays nothing for the other two.
const loaders = {
  fluent: () => import("@/lib/icons/fluent"),
  kde: () => import("@/lib/icons/kde"),
  gnome: () => import("@/lib/icons/gnome"),
  // CachyOS ships KDE's own set; StyleGlyph draws it in its turquoise.
  cachyos: () => import("@/lib/icons/kde"),
};

const loaded: Partial<Record<IconStyle, StyledSet>> = {};

export function styledIcon(style: IconStyle, name: string) {
  return style === "brand" ? undefined : loaded[style]?.[name];
}

/// Call in any component that draws styled icons: it starts the load and
/// re-renders the component once the set is there. Until then the caller's
/// own icons show.
export function useIconSet(style: IconStyle) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (style === "brand" || loaded[style]) return;
    let live = true;
    loaders[style]().then((m) => {
      loaded[style] = m.default;
      if (live) bump((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [style]);
}
