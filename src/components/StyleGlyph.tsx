import { styledIcon } from "@/lib/iconSet";
import type { IconStyle } from "@/lib/prefs";

/// An icon from the chosen set (Fluent, KDE Breeze, GNOME Adwaita), or nothing
/// when the style is the default one, the set has no such icon, or the set is
/// still loading: the caller then draws its own. Pair with `useIconSet`.
export function hasStyled(style: IconStyle, name: string): boolean {
  return !!styledIcon(style, name);
}

export default function StyleGlyph({
  style,
  name,
  size = 16,
}: {
  style: IconStyle;
  name: string;
  size?: number;
}) {
  const icon = styledIcon(style, name);
  return icon ? (
    <svg
      viewBox={icon.v}
      width={size}
      height={size}
      aria-hidden="true"
      style={style === "cachyos" ? { color: "var(--cachy)" } : undefined}
      dangerouslySetInnerHTML={{ __html: icon.b }}
    />
  ) : null;
}
