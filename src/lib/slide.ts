/// The line under a chosen word glides over from the word chosen before,
/// in every group of choices at once: the styles only say where it ends.

const ON = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"]';

export function slideLines() {
  // Capture: the old choice has to be read before the click changes it.
  document.addEventListener("click", (e) => {
    const group = (e.target as Element).closest?.('[role="radiogroup"], [role="tablist"], .sts');
    const was = group && place(group.querySelector(ON));
    if (!was || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    requestAnimationFrame(() => {
      const el = group.querySelector(ON);
      const now = place(el);
      // On another row a line sliding across would cross the words between.
      if (!now || el === was.el || Math.abs(now.top - was.top) > 2) return;
      el!.animate(
        [
          { translate: `${was.left - now.left}px 0`, width: `${was.width}px` },
          { translate: "0 0", width: `${now.width}px` },
        ],
        { duration: 260, easing: "cubic-bezier(.32,.72,0,1)", pseudoElement: "::after" }
      );
    });
  }, true);
}

function place(el: Element | null) {
  if (!el) return null;
  const line = getComputedStyle(el, "::after");
  if (line.content === "none" || line.position !== "absolute") return null;
  const box = el.getBoundingClientRect();
  return { el, top: box.top, left: box.left + parseFloat(line.left), width: parseFloat(line.width) };
}
