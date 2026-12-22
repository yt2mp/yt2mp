/// The small picture at the start of a list row. A missing or broken one
/// leaves its empty box, so the titles beside it stay in one line.
export default function Thumb({ src }: { src?: string }) {
  return (
    <span className="history-thumb" aria-hidden="true">
      {src ? (
        <img
          key={src}
          src={small(src)}
          alt=""
          loading="lazy"
          onError={(e) => (e.currentTarget.style.display = "none")}
        />
      ) : null}
    </span>
  );
}

/// YouTube's lists name the full-size picture; 200 of those is a lot of
/// megabytes for a box this small.
function small(src: string): string {
  const id = /^https:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\//.exec(src)?.[1];
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : src;
}
