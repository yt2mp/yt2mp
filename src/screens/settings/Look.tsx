import { useEffect, useRef, useState } from "react";
import { revealFile, saveText } from "@/lib/api";
import { iconFromFile } from "@/lib/iconImage";
import { t } from "@/lib/i18n";
import { exportPrefs, parsePrefs, savePrefs, usePrefs } from "@/lib/prefs";
import { orderedTabs, type TabId } from "@/components/SourceRail";
import { Ico } from "@/screens/kit";
import { Btn, FileBtn, Line, Pick } from "@/screens/settings/parts";

export default function Look() {
  const { iconStyle, railOrder, customIcons } = usePrefs();
  const [note, setNote] = useState("");
  // Held by the pointer, not by HTML drag and drop: the window takes that
  // for files.
  const held = useRef<{ id: TabId; moved: boolean } | null>(null);
  const [drag, setDrag] = useState<TabId | null>(null);
  useEffect(() => {
    const up = () => setDrag(null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);
  const tabs = orderedTabs(railOrder);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<TabId | null>(null);

  function over(id: TabId) {
    const h = held.current;
    if (!drag || !h || h.id === id) return;
    h.moved = true;
    const ids = tabs.map((x) => x.id);
    const to = ids.indexOf(id);
    ids.splice(to, 0, ...ids.splice(ids.indexOf(h.id), 1));
    savePrefs({ railOrder: ids });
  }

  function clear(id: TabId) {
    const next = { ...customIcons };
    delete next[id];
    savePrefs({ customIcons: next });
  }

  return (
    <>
      <Line name={t("Icons")} hint={t("The sites' own logos never change")}>
        <Pick
          label={t("Icons")}
          value={iconStyle}
          list={[
            ["brand", t("Default")],
            ["fluent", "Windows"],
            ["kde", "KDE"],
            ["gnome", "GNOME"],
            ["cachyos", "CachyOS"],
          ]}
          onPick={(v) => savePrefs({ iconStyle: v })}
        />
      </Line>
      <div className="s2r stack">
        <b>{t("Order and pictures")}</b>
        <small>{t("Drag to move. Click one to give it your own picture.")}</small>
        <div className="ord">
          {tabs.map((x) => (
            <div key={x.id} className={drag === x.id ? "held" : ""}>
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.button) return;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                  held.current = { id: x.id, moved: false };
                  setDrag(x.id);
                }}
                onPointerEnter={() => over(x.id)}
                onClick={() => {
                  if (held.current?.moved) return;
                  target.current = x.id;
                  input.current?.click();
                }}
              >
                {customIcons[x.id] ? <img src={customIcons[x.id]} alt="" draggable={false} /> : <x.icon />}
                <span>{t(x.short)}</span>
              </button>
              {customIcons[x.id] ? (
                <button type="button" className="rm" aria-label={`${t("Back to its own picture")}: ${x.short}`} onClick={() => clear(x.id)}>
                  <Ico n="stop" w={13} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            const id = target.current;
            e.target.value = "";
            // A file the window can't read as a picture changes nothing.
            if (file && id) iconFromFile(file).then((url) => savePrefs({ customIcons: { ...customIcons, [id]: url } }), () => {});
          }}
        />
        {railOrder.length ? (
          <button type="button" className="nw t2" onClick={() => savePrefs({ railOrder: [] })}>
            {t("Back to the usual order")}
          </button>
        ) : null}
      </div>
      <Line name={t("Take your look with you")} hint={note ? t(note) : t("One file with the order, pictures and settings")}>
        <Btn
          onClick={() =>
            void saveText("yt2mp", "yt2mp-settings", exportPrefs()).then(
              (path) => {
                setNote("Saved.");
                void revealFile(path).catch(() => {});
              },
              (err) => setNote(typeof err === "string" ? err : "Couldn't save the file.")
            )
          }
        >
          {t("Save")}
        </Btn>
        <FileBtn
          accept=".txt,.json,text/plain,application/json"
          onFile={(f) =>
            void f.text().then((text) => {
              try {
                savePrefs(parsePrefs(text));
                setNote("Loaded.");
              } catch {
                setNote("That isn't a yt2mp settings file.");
              }
            })
          }
        >
          {t("Load")}
        </FileBtn>
      </Line>
    </>
  );
}
