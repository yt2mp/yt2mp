/// Every web address in a piece of text: one per line, separated by spaces or
/// commas, or run together, which is what a single-line box makes of pasted
/// lines. Repeats are dropped, order kept.
export function linksIn(text: string): string[] {
  const found = text.match(/https?:\/\/.+?(?=https?:\/\/|[\s,;<>"']|$)/g) ?? [];
  return [...new Set(found)];
}
