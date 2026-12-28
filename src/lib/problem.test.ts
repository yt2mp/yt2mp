import { expect, test } from "bun:test";
import { loginSite, LOGIN_TAIL, troubleOf, WORDS } from "./problem";

test("the wording matched here is the wording Rust sends", async () => {
  const rust = (await Bun.file(new URL("../../src-tauri/src/platform.rs", import.meta.url)).text()).replace(/\\\r?\n\s*/g, "");
  for (const words of Object.values(WORDS)) expect(rust).toContain(words);
  expect(rust).toContain(LOGIN_TAIL.trim());
});

test("each message gets its own screen", () => {
  expect(troubleOf(`Instagram${LOGIN_TAIL}`)).toBe("login");
  expect(loginSite(`Instagram${LOGIN_TAIL}`)).toBe("instagram");
  expect(troubleOf(WORDS.locked)).toBe("locked");
  expect(troubleOf("Something nobody foresaw.")).toBe("other");
});
