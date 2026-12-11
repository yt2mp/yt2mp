# Stylesheet split

## What changed

- `src/styles.css` (3928 lines) is now an index: the design header comment, then one `@import` per section.
- The rules moved, unchanged, into `src/styles/*.css` (27 files, one per section of the old file).
- `src/components/Toaster.tsx`: the comment that pointed to `.toast-out` now names `styles/toasts.css`.

## Why the order is safe

The cascade depends on order. The imports are listed in the same order as the sections were in the old file, and the parts were cut on exact line ranges with no gaps or overlaps. Reassembling the 27 files in import order gives byte-identical output to the old file's rules (checked with `cmp`).

## Files

| File | Old section |
| --- | --- |
| tokens.css | Root tokens, light and dark themes |
| base.css | Reset, typography, focus ring, tabular figures |
| accents.css | Per-tab accent colours |
| chrome.css | Window and title bar |
| rail.css | Source rail |
| body.css | Body layout |
| browser-strip.css | Browser tab strip |
| browser.css | Browser toolbar, address bar, download button |
| suggest.css | Address suggestions |
| newtab.css | New tab page (includes its responsive rules) |
| wincontrols.css | Window controls |
| shell.css | App shell |
| entry.css | Entry form, submit button, spinner keyframes |
| notices.css | Inline notes |
| toasts.css | Toasts |
| result.css | Result card |
| formats.css | Format picker |
| downloads.css | Download rows |
| history.css | History list |
| converter.css | Converter |
| find.css | Find on page |
| playlist.css | Playlist |
| settings.css | Settings and preferences |
| buttons.css | Shared buttons |
| theme-switch.css | Theme switch |
| firstrun.css | First-run screen |
| probe.css | Probe results |

## Checks

- Reassembled parts match the old rules byte for byte.
- `vite build` passes (`tsc --noEmit` was not run in this pass).
- Not checked: a visual pass in the running app, `cargo test`.

## Open

- Nothing changed in behaviour, so no hand test is needed. A quick look at the app's screens is still worth doing before a release.
- Old file is in git history (`src/styles.css` at commit 228d32a).
