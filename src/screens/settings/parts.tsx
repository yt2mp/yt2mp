/// The pieces every settings page is made of.

import { t } from "@/lib/i18n";
import { savePrefs, usePrefs, type Prefs } from "@/lib/prefs";

export function Line({ name, hint, bad, children, tall, mark }: { name: string; mark?: React.ReactNode; hint?: React.ReactNode; bad?: boolean; children?: React.ReactNode; tall?: boolean }) {
  return (
    <div className={`s2r ${tall ? "tall" : ""}`}>
      {mark ? <span className="lg1">{mark}</span> : null}
      <div className="gr">
        <b>{name}</b>
        {hint ? <small className={bad ? "bad" : ""}>{hint}</small> : null}
      </div>
      {children}
    </div>
  );
}

export function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className="sw" role="switch" aria-checked={on} aria-label={label} onClick={onClick}>
      <i />
    </button>
  );
}

/// A row with a switch for one yes-or-no preference.
export function PrefLine({ name, hint, pref }: { name: string; hint?: string; pref: { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs] }) {
  const on = usePrefs()[pref];
  return (
    <Line name={t(name)} hint={hint ? t(hint) : undefined}>
      <Switch on={on} label={t(name)} onClick={() => savePrefs({ [pref]: !on })} />
    </Line>
  );
}

export function Pick<V extends string | number>({ value, list, label, onPick }: { value: V; list: readonly (readonly [V, string])[]; label: string; onPick: (v: V) => void }) {
  return (
    <span className="pk2" role="radiogroup" aria-label={label}>
      {list.map(([v, name]) => (
        <button key={v} type="button" role="radio" className="un" aria-checked={v === value} onClick={() => onPick(v)}>
          {name}
        </button>
      ))}
    </span>
  );
}

export function Btn({ main, className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { main?: boolean }) {
  return <button type="button" className={`${main ? "wb s" : "gh"} b2 ${className}`} {...rest} />;
}

/// A button that opens the file dialog.
export function FileBtn({ accept, onFile, children, className = "gh b2" }: { accept: string; onFile: (f: File) => void; children: React.ReactNode; className?: string }) {
  return (
    <label className={className}>
      {children}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
