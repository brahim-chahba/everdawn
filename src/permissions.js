import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

// What the owner allowed Everdawn to do without a question, for each project. Fixed rules decide whether a case is
// clear enough; no AI is asked, and no text in the project can change it, because this file is outside the project.
export const PERMISSIONS = {
  install: "install packages that pass the check",
  apply: "put accepted work into your files",
};
const store = (home) => path.join(home, "permissions.json");
const readAll = (home) => readFile(store(home), "utf8").then((text) => { const all = JSON.parse(text); return all && typeof all === "object" && !Array.isArray(all) ? all : {}; }).catch(() => ({}));

export async function permissionsOf(home, project) {
  const saved = (await readAll(home))[project] ?? {};
  return { install: saved.install === true, apply: saved.apply === true, packages: Array.isArray(saved.packages) ? saved.packages.filter((name) => typeof name === "string") : [] };
}

export async function savePermissions(home, project, values) {
  await mkdir(home, { recursive: true });
  const all = { ...await readAll(home), [project]: values };
  await writeFile(`${store(home)}.new`, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
  await rename(`${store(home)}.new`, store(home));
}

// Lists of packages, and settings that decide where packages come from or what runs while they are built.
const BUILD = /(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pnpmfile\.cjs|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|uv\.(lock|toml)|poetry\.lock|Pipfile(\.lock)?|pip\.conf|setup\.(py|cfg)|build\.rs|rust-toolchain(\.toml)?|\.cargo\/.*)$/;
export const decidesPackages = (name) => BUILD.test(name);

// Why work does not go into the owner's files by itself. Nothing: it may.
export function whyAskToApply({ verified, automation = [], deleted = [], lists = [] }) {
  const some = (names) => `${names.slice(0, 3).join(", ")}${names.length > 3 ? " …" : ""}`;
  return [
    !verified && "it was not checked and accepted",
    automation.length > 0 && `programs run or obey ${some(automation)} by themselves`,
    deleted.length > 0 && `it deletes ${some(deleted)}`,
    lists.length > 0 && `${some(lists)} was changed without /install`,
  ].filter(Boolean);
}
