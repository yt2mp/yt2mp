// Points the AUR package at the newest published release: version, checksum
// and .SRCINFO. Run after a release, then push packaging/aur to the AUR.
//
//   bun scripts/aur.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const DIR = path.join(import.meta.dirname, "..", "packaging", "aur");
const fail = (why) => { throw new Error(why); };

const res = await fetch("https://api.github.com/repos/yt2mp/yt2mp/releases/latest");
if (!res.ok) fail(`GitHub answered ${res.status}`);
const release = await res.json();
const version = release.tag_name.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`Unexpected tag ${release.tag_name}`);
const deb = release.assets.find((a) => a.name === `yt2mp_${version}_amd64.deb`) ?? fail(`${release.tag_name} has no .deb`);
const sha = /^sha256:([0-9a-f]{64})$/.exec(deb.digest)?.[1] ?? fail("the .deb has no sha256");

const old = readFileSync(path.join(DIR, "PKGBUILD"), "utf8").replaceAll("\r\n", "\n");
const pkgbuild = old
  .replace(/^pkgver=.*$/m, `pkgver=${version}`)
  .replace(/^pkgrel=.*$/m, (line) => (old.includes(`\npkgver=${version}\n`) ? line : "pkgrel=1"))
  .replace(/^sha256sums=.*$/m, `sha256sums=('${sha}')`);

// The same facts in the form the AUR reads, taken from the PKGBUILD itself.
const one = (key) => new RegExp(`^${key}=["']?([^"'\\n]*)`, "m").exec(pkgbuild)?.[1] ?? fail(`PKGBUILD has no ${key}`);
const list = (key) => [...(new RegExp(`^${key}=\\((.*)\\)$`, "m").exec(pkgbuild)?.[1] ?? fail(`PKGBUILD has no ${key}`)).matchAll(/["']([^"']+)["']/g)].map((m) => m[1].replaceAll("${pkgver}", version));
const lines = [
  `pkgbase = ${one("pkgname")}`,
  ...["pkgdesc", "pkgver", "pkgrel", "url"].map((k) => `\t${k} = ${one(k)}`),
  ...["arch", "license", "depends", "optdepends", "provides", "conflicts", "options", "source", "sha256sums"].flatMap((k) => list(k).map((v) => `\t${k} = ${v}`)),
  "",
  `pkgname = ${one("pkgname")}`,
  "",
];
writeFileSync(path.join(DIR, "PKGBUILD"), pkgbuild);
writeFileSync(path.join(DIR, ".SRCINFO"), lines.join("\n"));
console.log(`AUR package is on ${version}`);
