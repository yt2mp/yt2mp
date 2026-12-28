/// Every web address in a piece of text: one per line, separated by spaces or
/// commas, or run together, which is what a single-line box makes of pasted
/// lines. Repeats are dropped, order kept.
export function linksIn(text: string): string[] {
  const found = text.match(/https?:\/\/.+?(?=https?:\/\/|[\s,;<>"']|$)/g) ?? [];
  return [...new Set(found)];
}

/// "vimeo.com/123": a site written the way people say it, a dot followed by a
/// plausible top-level domain before any path.
export const bareSite = (text: string) => /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text);

/// "vimeo.com", for showing where a link goes.
export function hostName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^(www|m)\./, "");
  } catch {
    return "";
  }
}

/// One key per video, whichever of its addresses it was linked with: with or
/// without www, a slash at the end, share tags or a start time.
export function sameVideo(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const yt =
    host === "youtu.be" ? u.pathname.slice(1)
    : /^youtube(-nocookie)?\.com$/.test(host) ? (u.searchParams.get("v") ?? /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(u.pathname)?.[1])
    : null;
  if (yt) return `youtube:${yt.replace(/\/$/, "")}`;
  const vimeo = /^(?:player\.)?vimeo\.com$/.test(host) && /(\d{5,})/.exec(u.pathname)?.[1];
  if (vimeo) return `vimeo:${vimeo}`;
  for (const k of [...u.searchParams.keys()]) if (/^(utm_\w+|fbclid|gclid|si|feature|ref|ref_src|t)$/.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return `${host}${u.pathname.replace(/\/+$/, "")}${u.search}`;
}
