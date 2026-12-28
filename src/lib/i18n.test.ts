import { expect, test } from "bun:test";
import { phrases } from "../../tests/phrases";
import { LANGS, setLang, systemLang, t } from "./i18n";

const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

test("every phrase exists in every language, with the same blanks", async () => {
  const all = await phrases();
  expect(all.length).toBeGreaterThan(500);
  for (const [lang] of LANGS) {
    if (lang === "en") continue;
    const dict: Record<string, string> = (await import(`./lang/${lang}.json`)).default;
    expect({ lang, missing: all.filter((p) => !dict[p]) }).toEqual({ lang, missing: [] });
    expect({ lang, unused: Object.keys(dict).filter((p) => !all.includes(p)) }).toEqual({ lang, unused: [] });
    expect({ lang, blanks: all.filter((p) => names(p) !== names(dict[p])) }).toEqual({ lang, blanks: [] });
  }
});

test("a name inside a message survives translation", () => {
  setLang("tr");
  expect(t("Save {n}", { n: 3 })).toBe("3 tane kaydet");
  expect(t("Instagram needs you to be logged in for this post.")).toBe("Instagram bu gönderi için giriş istiyor.");
  expect(t("my (1) song.mp3 has no sound in it.")).toBe("my (1) song.mp3 dosyasında ses yok.");
  expect(t("Nobody translated this")).toBe("Nobody translated this");
  setLang("en");
  expect(t("Save {n}", { n: 3 })).toBe("Save 3");
});

test("the computer's language, or English", () => {
  expect(systemLang(["pt-BR", "en"])).toBe("pt");
  expect(systemLang(["nl-NL", "de-AT"])).toBe("de");
  expect(systemLang(["nl"])).toBe("en");
});
