import { savePrefs, usePrefs, type Mp3Kbps } from "@/lib/prefs";

const CHOICES: [Mp3Kbps, string][] = [
  [128, "Small file"],
  [192, "Good for nearly everything"],
  [320, "Biggest file. The source is already compressed, so it hardly sounds better than 192"],
];

/// How big an MP3 comes out, in kbps. One choice for the whole app, kept.
export default function Mp3Quality({ disabled }: { disabled?: boolean }) {
  const { mp3Kbps } = usePrefs();
  return (
    <div className="seg seg-small" role="radiogroup" aria-label="MP3 quality, kbps">
      {CHOICES.map(([kbps, hint]) => (
        <button
          key={kbps}
          type="button"
          role="radio"
          aria-checked={mp3Kbps === kbps}
          className={`seg-btn${mp3Kbps === kbps ? " is-on" : ""}`}
          title={hint}
          disabled={disabled}
          onClick={() => savePrefs({ mp3Kbps: kbps })}
        >
          {kbps}
        </button>
      ))}
      <span className="seg-unit">kbps</span>
    </div>
  );
}
