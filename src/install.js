import { createHash } from "node:crypto";
import { access, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withLock } from "./lock.js";
import { changedAt, installedFor } from "./packages.js";
import { permissionsOf, savePermissions } from "./permissions.js";
import { execute, git } from "./workspace.js";

// Installs packages for one run. The command is always Everdawn's own, never the AI's. It runs in the sandbox, in a folder
// that holds only the lists of packages, with the internet but without any code of the project or of a package being run.
// What arrived is checked before the AI's commands can see it. The owner's folder does not change.
const sandboxScript = fileURLToPath(new URL("./sandbox.sh", import.meta.url));
const DAY = 24 * 3600_000;
export const RULES = { packageDays: 90, versionDays: 7, downloads: 10_000 }; // what may be installed without a question
const LISTS = /^(package(-lock)?\.json|npm-shrinkwrap\.json|go\.(mod|sum|work|work\.sum)|Cargo\.(toml|lock)|requirements[\w.-]*\.txt|pyproject\.toml)$/;
export const isList = (file) => LISTS.test(path.basename(file));
// The name git gives to this content.
const blob = (data) => createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
const exists = (file) => access(file).then(() => true, () => false);

const NAMES = { npm: /^(@[a-z\d~][a-z\d._~-]*\/)?[a-z\d~][a-z\d._~-]*$/i, pip: /^[a-z\d]([a-z\d._-]*[a-z\d])?$/i, go: /^[a-z\d][a-z\d-]*(\.[a-z\d-]+)+(\/[\w.~-]+)*$/i, cargo: /^[a-z][\w-]*$/i };
const ECOSYSTEMS = { npm: "npm", pip: "PyPI", go: "Go", cargo: "crates.io" };

async function json(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "user-agent": "everdawn", ...options.headers }, redirect: "error", signal: AbortSignal.timeout(20_000) }).catch((error) => { throw new Error(`${new URL(url).host} cannot be reached, so the package could not be checked (${error.cause?.code ?? error.name})`); });
  if (response.status === 404 || response.status === 410) return undefined;
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}

// "zod", "zod@3.25.1", "@scope/kit@1.0.0", "numpy==2.1.0" -> name and version
export function parsePackage(manager, text) {
  const [, name, version] = /^(@?[^@=\s]+)(?:(?:@|==)(v?\d[\w.+-]*))?$/.exec(String(text).trim()) ?? [];
  if (!name || name.length > 200 || name.split("/").includes("..") || !NAMES[manager].test(name)) throw new Error(`"${String(text).slice(0, 80)}" is not a package name. Use a name, or a name with an exact version such as ${manager === "pip" ? "numpy==2.1.0" : "zod@3.25.1"}; addresses and folders are not installed`);
  return { name, version };
}

// The versions of a package with their dates, and how much it is used. undefined: there is no such package.
const LOOKUP = {
  async npm(name) {
    const [info, use] = await Promise.all([json(`https://registry.npmjs.org/${name.replace("/", "%2f")}`), json(`https://api.npmjs.org/downloads/point/last-week/${name}`).catch(() => undefined)]);
    if (!info?.versions) return undefined;
    return { latest: info["dist-tags"]?.latest, downloads: use?.downloads, versions: Object.entries(info.versions).map(([version, { hasInstallScript, deprecated }]) => ({ version, time: info.time?.[version], scripts: hasInstallScript === true, deprecated })) };
  },
  async pip(name) {
    const [info, use] = await Promise.all([json(`https://pypi.org/pypi/${name}/json`), json(`https://pypistats.org/api/packages/${name.toLowerCase().replace(/[._-]+/g, "-")}/recent`).catch(() => undefined)]);
    if (!info?.releases) return undefined;
    return { latest: info.info.version, downloads: use?.data?.last_week, versions: Object.entries(info.releases).filter(([, files]) => files.some((file) => !file.yanked)).map(([version, files]) => ({ version, time: files[0].upload_time_iso_8601, source: !files.some((file) => file.packagetype === "bdist_wheel") })) };
  },
  async cargo(name) {
    const info = await json(`https://crates.io/api/v1/crates/${name}`);
    if (!info?.crate) return undefined;
    return { latest: info.crate.max_stable_version ?? info.crate.max_version, downloads: Math.round(info.crate.recent_downloads / 13), versions: info.versions.filter((one) => !one.yanked).map((one) => ({ version: one.num, time: one.created_at })) };
  },
  async go(name) {
    const at = `https://proxy.golang.org/${name.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`)}`;
    const latest = await json(`${at}/@latest`);
    if (!latest) return undefined;
    const list = (await (await fetch(`${at}/@v/list`, { signal: AbortSignal.timeout(20_000) })).text()).split("\n").filter(Boolean);
    const versions = [...new Map([latest.Version, ...list].map((version) => [version, { version }])).values()];
    const sorted = versions.filter((one) => /^v\d+\.\d+\.\d+$/.test(one.version)).sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }));
    for (const one of new Set([sorted[0], ...sorted.slice(-3)].filter(Boolean))) one.time = (await json(`${at}/@v/${one.version}.info`))?.Time;
    versions.find((one) => one.version === latest.Version).time = latest.Time;
    return { latest: latest.Version, versions }; // Go does not count downloads
  },
};

const plain = (version) => /^v?\d+(\.\d+)*$/.test(version);
const newest = (versions) => versions.toSorted((a, b) => a.version.localeCompare(b.version, "en", { numeric: true })).at(-1);

// What speaks against a package: `blocked` is final, `concerns` are for the owner to weigh.
export async function reviewPackage(manager, text, { now = Date.now(), lookup = LOOKUP[manager], advisories = knownProblems } = {}) {
  const asked = parsePackage(manager, text);
  const info = await lookup(asked.name);
  if (!info || !info.versions.length) return { ...asked, blocked: `there is no package called ${asked.name}`, concerns: [] };
  const age = (time) => (now - new Date(time ?? NaN)) / DAY; // a date as text or as a number
  const old = info.versions.filter((one) => plain(one.version) && age(one.time) >= RULES.versionDays);
  const latest = info.versions.find((one) => one.version === info.latest);
  // Attacks with stolen accounts are mostly found within days, so a fresh version is only taken when it is asked for.
  const chosen = asked.version ? info.versions.find((one) => one.version.replace(/^v/, "") === asked.version.replace(/^v/, "")) : latest && age(latest.time) >= RULES.versionDays ? latest : newest(old) ?? latest;
  if (!chosen) return { ...asked, blocked: `${asked.name} has no version ${asked.version}`, concerns: [] };
  const first = Math.min(...info.versions.map((one) => Date.parse(one.time)).filter(Number.isFinite));
  const concerns = [];
  const days = (value) => `${Math.floor(value)} day${Math.floor(value) === 1 ? "" : "s"}`;
  if (!Number.isFinite(first)) concerns.push("its age is unknown");
  else if (age(first) < RULES.packageDays) concerns.push(`it is new: ${days(age(first))} old`);
  if (!chosen.time) concerns.push("the age of this version is unknown");
  else if (age(chosen.time) < RULES.versionDays) concerns.push(`this version is only ${days(age(chosen.time))} old`);
  if (info.downloads === undefined) { if (manager !== "go") concerns.push("how much it is used is unknown"); } else if (info.downloads < RULES.downloads) concerns.push(`few people use it: ${info.downloads.toLocaleString("en")} downloads a week; check the spelling`);
  if (chosen.deprecated) concerns.push(`its authors say: ${String(chosen.deprecated).replace(/\s+/g, " ").slice(0, 160)}`);
  if (chosen.scripts) concerns.push("it wants to run a program while it is installed; Everdawn does not run it, so it may not work");
  if (chosen.source) concerns.push("it must be built on this computer, which Everdawn does not do");
  const problems = await advisories(manager, [{ name: asked.name, version: chosen.version }]);
  const blocked = problems.find((problem) => problem.malicious);
  concerns.push(...problems.filter((problem) => !problem.malicious).map(({ text: words }) => words));
  return { name: asked.name, version: chosen.version, downloads: info.downloads, fresh: !(age(chosen.time) >= RULES.versionDays), concerns, ...(blocked ? { blocked: blocked.text } : {}) };
}

// When exactly these versions were published, for what came along with a package. npm gets a latest date itself, and Go
// takes the oldest version that fits, never a fresh one.
const PUBLISHED = {
  pip: async ({ name, version }) => (await json(`https://pypi.org/pypi/${name}/${version}/json`))?.urls?.[0]?.upload_time_iso_8601,
  async cargo({ name, version }) {
    const low = name.toLowerCase();
    const folder = low.length < 4 ? `${low.length}${low.length === 3 ? `/${low[0]}` : ""}` : `${low.slice(0, 2)}/${low.slice(2, 4)}`;
    const response = await fetch(`https://index.crates.io/${folder}/${low}`, { headers: { "user-agent": "everdawn" }, signal: AbortSignal.timeout(20_000) });
    return response.ok ? (await response.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line)).find((one) => one.vers === version)?.pubtime : undefined;
  },
};
export async function freshOnes(manager, packages, { now = Date.now(), published = PUBLISHED[manager] } = {}) {
  const fresh = [];
  if (published) for (let start = 0; start < packages.length; start += 10) await Promise.all(packages.slice(start, start + 10).map(async (one) => {
    const time = Date.parse(await published(one));
    if (!(now - time >= RULES.versionDays * DAY)) fresh.push(`${one.name} ${one.version} came along and is ${Number.isFinite(time) ? `only ${Math.floor((now - time) / DAY)} days old` : "of unknown age"}`);
  }));
  return fresh;
}

// Asks the public database osv.dev about exact versions. Only names and versions are sent.
export async function knownProblems(manager, packages, request = json) {
  const problems = [];
  for (let start = 0; start < packages.length; start += 500) {
    const part = packages.slice(start, start + 500);
    const answer = await request("https://api.osv.dev/v1/querybatch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ queries: part.map(({ name, version }) => ({ package: { name, ecosystem: ECOSYSTEMS[manager] }, version: manager === "go" ? version.replace(/^v/, "") : version })) }) });
    if (answer?.results?.length !== part.length) throw new Error("osv.dev gave no complete answer");
    for (const [index, { vulns = [] }] of answer.results.entries()) for (const { id } of vulns) problems.push({ ...part[index], id });
  }
  const details = new Map();
  for (const id of new Set(problems.map((problem) => problem.id))) {
    if (id.startsWith("MAL-")) { details.set(id, { malicious: true }); continue; }
    if (details.size >= 40) break;
    const entry = await request(`https://api.osv.dev/v1/vulns/${id}`);
    details.set(id, { malicious: entry?.database_specific?.cwe_ids?.includes("CWE-506") === true, severity: entry?.database_specific?.severity?.toLowerCase() });
  }
  return problems.map(({ name, version, id }) => {
    const { malicious = false, severity } = details.get(id) ?? {};
    return { name, version, id, malicious, text: malicious ? `${name} ${version} is known to be malicious (${id})` : `${name} ${version} has a known ${severity ? `${severity} ` : ""}security problem (${id})` };
  });
}

// ---- The package managers

// all(read): every package with its exact version, from the files that `read` can open.
// declared(text): the names that somebody wrote into the list, also behind an alias or a replacement.
const REQUIREMENT = /^([a-z\d][\w.-]*)\s*(\[[\w\s,.-]*\])?\s*((===?|[<>~!]=|[<>])\s*[\w.*+!-]+\s*,?\s*)*(;[^#]*)?$/i;
const requirementLines = (text) => text.split("\n").map((line) => line.replace(/(^|\s)#.*/, "").trim()).filter(Boolean);
const lockOf = (text) => Object.entries(JSON.parse(text || "{}").packages ?? {}).filter(([at, one]) => at.includes("node_modules/") && !one.link && one.version)
  .map(([at, one]) => ({ name: one.name ?? at.split("node_modules/").at(-1), version: one.version, from: one.resolved }));
const MANAGERS = {
  npm: {
    list: "package.json",
    async refuse(folder) { for (const [file, name] of [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun"]]) if (await exists(path.join(folder, file))) return `${name} add`; },
    commands: (packages, { dev, locked, until }) => [["npm", packages.length || !locked ? "install" : "ci", ...packages.map(({ name, version }) => `${name}@${version}`), ...(dev ? ["--save-dev"] : []), "--ignore-scripts", ...(until ? [`--before=${until}`] : []), "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org/"]],
    async all(read) { return [...lockOf(await read("package-lock.json")), ...lockOf(await read("node_modules/.package-lock.json"))]; },
    genuine: ({ name, from }) => from.startsWith(`https://registry.npmjs.org/${name}/-/`),
    declared(text) { const lists = JSON.parse(text); return [...Object.keys({ ...lists.dependencies, ...lists.devDependencies, ...lists.optionalDependencies, ...lists.peerDependencies }), ...[...text.matchAll(/"npm:(@?[^@"]+)/g)].map(([, name]) => name)]; },
  },
  pip: {
    list: "requirements.txt",
    async refuse(folder) { for (const [file, command] of [["uv.lock", "uv add"], ["poetry.lock", "poetry add"]]) if (await exists(path.join(folder, file))) return command; },
    commands: (packages) => [["sh", "-c", 'test -x .venv/bin/python || python3 -m venv .venv\nif .venv/bin/python -m pip --version >/dev/null 2>&1; then set -- .venv/bin/python -m pip "$@"; else set -- python3 -m pip --python .venv/bin/python "$@"; fi\nexec "$@"', "sh", "--isolated", "install", "--only-binary=:all:", "--no-input", "--disable-pip-version-check", "--index-url=https://pypi.org/simple", ...(packages.length ? packages.map(({ name, version }) => `${name}==${version}`) : ["-r", "requirements.txt"])]],
    async all(read, folder) {
      const [lib] = folder ? await readdir(path.join(folder, ".venv", "lib")).catch(() => []) : [];
      const entries = lib ? await readdir(path.join(folder, ".venv", "lib", lib, "site-packages")).catch(() => []) : [];
      return entries.flatMap((entry) => { const [, name, version] = /^(.+)-([^-]+)\.dist-info$/.exec(entry) ?? []; return name && !["pip", "setuptools", "wheel"].includes(name) ? [{ name: normal(name), version }] : []; });
    },
    declared: (text) => requirementLines(text).map((line) => normal(REQUIREMENT.exec(line)?.[1] ?? line)),
  },
  go: {
    list: "go.mod",
    commands: (packages) => [...(packages.length ? [["go", "get", ...packages.map(({ name, version }) => `${name}@${version}`)]] : []), ["go", "mod", "download", "all"]],
    async all(read) { return (await read("go.sum")).split("\n").flatMap((line) => { const [name, version] = line.split(" "); return version && !version.endsWith("/go.mod") ? [{ name, version }] : []; }); },
    declared: (text) => [...text.matchAll(/(?:^|=>)[^\S\n]*(?:require[^\S\n]+)?([\w-]+\.[\w./~-]+)[^\S\n]+v\d/gm)].map(([, name]) => name),
  },
  cargo: {
    list: "Cargo.toml",
    commands: (packages, { dev }) => [...(packages.length ? [["cargo", "add", ...(dev ? ["--dev"] : []), ...packages.map(({ name, version }) => `${name}@${version}`)]] : []), ["cargo", "fetch"]],
    async all(read) { return (await read("Cargo.lock")).split("[[package]]").slice(1).flatMap((block) => { const value = (key) => new RegExp(`^${key} = "([^"]*)"`, "m").exec(block)?.[1]; return value("source") ? [{ name: value("name"), version: value("version"), from: value("source") }] : []; }); },
    genuine: ({ from }) => from === "registry+https://github.com/rust-lang/crates.io-index",
    declared: (text) => [...text.split(/^\s*\[/m).filter((part) => /^[^\]\n]*dependencies/.test(part)).flatMap((part) => [/^[^\]\n]*dependencies\.["']?([\w-]+)/.exec(part)?.[1], ...[...part.matchAll(/^\s*["']?([\w-]+)["']?(?:\.[\w.-]+)?\s*=/gm)].map(([, name]) => name)].filter(Boolean)), ...[...text.matchAll(/\bpackage\s*=\s*["']([\w-]+)/g)].map(([, name]) => name)],
  },
};
export const declaredIn = (manager, text) => MANAGERS[manager].declared(text);
const normal = (name) => name.toLowerCase().replace(/[._-]+/g, "-");

export async function managerOf(workspace, folder = ".", wanted) {
  const at = path.join(workspace, folder);
  const found = [];
  for (const name of Object.keys(MANAGERS)) if (await exists(path.join(at, MANAGERS[name].list)) || (name === "pip" && await exists(path.join(at, "pyproject.toml")))) found.push(name);
  if (wanted) { if (!Object.hasOwn(MANAGERS, wanted)) throw new Error(`Package managers: ${Object.keys(MANAGERS).join(", ")}`); return wanted; }
  if (found.length === 1) return found[0];
  throw new Error(found.length ? `This folder uses ${found.join(" and ")}; say which one` : `There is no ${Object.values(MANAGERS).map(({ list }) => list).join(", ")} in ${folder}; create it first or name the folder`);
}

// The lists of packages, as they are in the agents' copy, and empty files for what cargo only looks for by name.
async function copyLists(workspace, target) {
  const root = await realpath(workspace);
  const names = (await git(workspace, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
  for (const name of new Set(names)) {
    const base = path.basename(name);
    if (!LISTS.test(base) && !base.endsWith(".rs")) continue;
    const file = path.join(root, name);
    const stat = await lstat(file).catch(() => undefined);
    if (!stat?.isFile() || stat.size > 20e6 || await realpath(path.dirname(file)) !== path.dirname(file)) continue;
    await mkdir(path.dirname(path.join(target, name)), { recursive: true });
    await writeFile(path.join(target, name), LISTS.test(base) ? await readFile(file) : "");
  }
}

const files = async (folder, inside = "") => (await readdir(path.join(folder, inside), { withFileTypes: true })).reduce(async (all, entry) => [...await all, ...(entry.isDirectory() && !["node_modules", ".venv"].includes(entry.name) ? await files(folder, path.join(inside, entry.name)) : entry.isFile() && isList(entry.name) ? [path.join(inside, entry.name)] : [])], []);

// Adds what one installation brought to what earlier ones did.
async function merge(from, to) {
  if (!await exists(to)) return rename(from, to);
  await execute("chmod", ["-R", "u+w", to]);
  const result = await execute("cp", ["-a", "--remove-destination", `${from}/.`, to]);
  if (result.code !== 0) throw new Error(`The packages could not be stored: ${result.stderr.slice(0, 300)}`);
}

const key = ({ name, version }) => `${name}@${version}`;

// request: { manager, folder, dev, packages: [{ name, version }] }; without packages, everything the lists name.
// `confirm(concerns)` decides about what only shows once everything has arrived.
export async function installPackages(run, { manager, folder = ".", dev = false, packages = [] }, { confirm, by, signal } = {}) {
  const tool = MANAGERS[manager];
  const at = path.normalize(folder);
  if (path.isAbsolute(at) || at.split(path.sep).includes("..")) throw new Error("The folder must be inside the project");
  const other = await tool.refuse?.(path.join(run.source, at)) ?? await tool.refuse?.(path.join(run.workspace, at));
  if (other) throw new Error(`This project uses ${other.split(" ")[0]}, which Everdawn cannot run safely yet. The owner can type in ${path.join(run.source, at)}: ${other} ${packages.map(({ name }) => name).join(" ")}`);
  if (!packages.length && manager === "pip") {
    const text = await readFile(path.join(run.workspace, at, "requirements.txt"), "utf8").catch(() => { throw new Error("There is no requirements.txt to install from"); });
    const strange = requirementLines(text).find((line) => !REQUIREMENT.test(line)); // an option, an address or another file
    if (strange) throw new Error(`Everdawn installs only names and versions from requirements.txt, not "${strange.slice(0, 80)}"`);
  }
  return withLock(path.join(run.directory, "install.lock"), async () => {
    const staging = await mkdtemp(path.join(run.directory, "install-"));
    try {
      const project = path.join(staging, "project");
      const workspace = path.join(staging, "lists");
      await mkdir(workspace);
      await copyLists(run.workspace, workspace);
      const here = path.join(workspace, at);
      await mkdir(here, { recursive: true });
      const settings = await installedFor(run.source, run.packages);
      const copies = []; // start from what is there: nothing is downloaded twice, and what was built stays built
      const wanted = { npm: "node_modules", pip: ".venv" }[manager];
      for (const lines of (settings.EVERDAWN_SANDBOX_LAYERS ?? "").split("\n").reduce((all, line, index) => { if (index % 3 === 0) all.push([]); all.at(-1).push(line); return all; }, [])) {
        const [target, from] = lines;
        const name = target?.startsWith("/workspace/") ? target.slice(11) : "";
        if (!wanted || path.basename(name) !== wanted || !await exists(path.dirname(path.join(workspace, name)))) continue;
        await cp(from, path.join(workspace, name), { recursive: true, verbatimSymlinks: true });
        copies.push(name);
      }
      // What was there before comes from the owner's commit, the folders agents cannot write to, and earlier installations.
      // The lists in the agents' copy do not count: an agent could write a package into them and call it old.
      const earlier = await readFile(path.join(run.packages, "state.json"), "utf8").then((text) => JSON.parse(text).added.filter((one) => one.manager === manager), () => []);
      const committed = async (name) => await git(run.source, ["show", `${run.baseHead}:${name.split(path.sep).join("/")}`], false);
      const places = [...new Set([at, "."])];
      const reader = (read) => async (name) => { for (const place of places) { const text = await read(path.join(place, name)); if (text) return text; } return ""; };
      const copied = (name) => readFile(path.join(workspace, name), "utf8").catch(() => "");
      const present = [...earlier, ...await tool.all(reader((name) => (name.includes("node_modules") ? copied(name) : committed(name))), here)];
      const before = Object.assign(new Set(present.map(key)), { names: new Set(present.map(({ name }) => name)) });
      const shared = { go: "go", cargo: "cargo" }[manager];
      const extra = shared && path.join(staging, shared);
      if (extra) await mkdir(extra);
      const env = (settings.EVERDAWN_SANDBOX_ENV ?? "").split(" ").filter(Boolean);
      const caches = (settings.EVERDAWN_SANDBOX_LAYERS ?? "").split("\n").filter((line, index) => index % 3 === 0);
      const cache = manager === "go" ? env.find((one) => one.startsWith("GOMODCACHE="))?.slice(11) : caches.find((one) => one.endsWith("/registry"));
      const locked = await exists(path.join(here, "package-lock.json"));
      const start = (command) => execute("sh", [sandboxScript, workspace, "allow", "sh", "-c", 'cd "$1" && shift && exec "$@"', "sh", at, ...command], {
        stdio: ["pipe", "pipe", "pipe", "pipe"], maxOutput: 1024 * 1024, signal,
        env: {
          ...process.env, ...settings, EVERDAWN_SANDBOX_TIMEOUT_S: "600", EVERDAWN_SANDBOX_DIRECT: "1", EVERDAWN_SANDBOX_LAYERS: "",
          ...(extra && cache ? { EVERDAWN_SANDBOX_STORE: `${extra}\n${cache}` } : {}),
          EVERDAWN_SANDBOX_ENV: [...env.filter((one) => !/^(GOPROXY|CARGO_NET_OFFLINE)=/.test(one)), ...(manager === "go" ? ["GOPROXY=https://proxy.golang.org", "GOFLAGS=-mod=mod"] : [])].join(" "),
        },
      });
      // Nothing younger than the limit, unless the owner saw that the version itself is fresh.
      const until = packages.some((one) => one.fresh) ? undefined : new Date(Date.now() - RULES.versionDays * DAY).toISOString();
      const fresh = [];
      for (const command of tool.commands(packages, { dev, locked, until })) {
        let result = await start(command);
        if (result.code !== 0 && manager === "npm" && until && /ETARGET|notarget/.test(result.stderr)) {
          fresh.push(`a version younger than ${RULES.versionDays} days is needed: ${/No matching version found for (\S+)/.exec(result.stderr)?.[1]?.replace(/\.$/, "") ?? "see the lists"}`);
          result = await start(tool.commands(packages, { dev, locked })[0]);
        }
        if (result.code !== 0 && /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|Connection refused|connection broken|no such host|dial tcp|Could not resolve host|name resolution/i.test(result.stderr)) throw new Error("The installation failed: the package registry could not be reached. Nothing has changed; try again");
        if (result.code !== 0) throw new Error(`The installation failed: ${`${result.stderr}\n${result.stdout}`.trim().split("\n").filter((line) => /err|cannot|not |fail|no matching/i.test(line)).slice(0, 6).join(" ").slice(0, 700) || result.stderr.slice(-400)}`);
      }
      // Without the code, Go takes the new package for one that only another package needs.
      if (manager === "go" && packages.length) {
        const text = await readFile(path.join(here, "go.mod"), "utf8");
        await writeFile(path.join(here, "go.mod"), text.split("\n").map((line) => (packages.some(({ name, version }) => line.includes(`${name} ${version} //`)) ? line.replace(/ \/\/ indirect$/, "") : line)).join("\n"));
      }
      // pip keeps no list itself.
      const requirements = path.join(here, "requirements.txt");
      if (manager === "pip" && packages.length && await exists(requirements)) {
        const lines = (await readFile(requirements, "utf8")).split("\n").filter((line, index, all) => line || index < all.length - 1);
        const rest = lines.filter((line) => !packages.some(({ name }) => normal(/^\s*([\w.-]*)/.exec(line)[1]) === normal(name)));
        await writeFile(requirements, `${[...rest, ...packages.map(({ name, version }) => `${name}==${version}`)].join("\n")}\n`);
      }
      const added = [...new Map((await tool.all(reader(copied), here)).map((one) => [key(one), one])).values()].filter((one) => !before.has(key(one)));
      // Somebody can write a package into the list and then ask for another one: what the owner did not list is reviewed too.
      const names = async (read) => new Set((await Promise.all((await files(workspace)).filter((name) => path.basename(name) === tool.list).map(read))).flatMap((text) => { try { return tool.declared(text); } catch { return []; } }));
      const owners = await names(committed);
      const asked = new Set(packages.map(({ name }) => (manager === "pip" ? normal(name) : name)));
      const sneaked = new Set([...await names(copied)].filter((name) => !owners.has(name) && !asked.has(name) && !before.names.has(name)));
      const reviews = [];
      for (const one of added.filter(({ name }) => sneaked.has(name))) reviews.push(await reviewPackage(manager, key(one)));
      const refused = reviews.find(({ blocked }) => blocked);
      if (refused) throw new Error(`Nothing was installed: ${refused.blocked}`);
      const problems = await knownProblems(manager, added);
      const malicious = problems.find((problem) => problem.malicious);
      if (malicious) throw new Error(`Nothing was installed: ${malicious.text}`);
      const known = new Set(packages.map((one) => key(manager === "pip" ? { ...one, name: normal(one.name) } : one))); // these were shown already
      fresh.push(...await freshOnes(manager, added.filter((one) => !known.has(key(one)) && !sneaked.has(one.name))));
      const concerns = [...fresh, ...reviews.flatMap(({ name, concerns: some }) => some.map((text) => `${name}: ${text}`)), ...problems.filter((problem) => !known.has(key(problem))).map(({ text }) => text), ...added.filter((one) => tool.genuine && one.from && !tool.genuine(one)).map((one) => `${one.name} does not come from the public registry, but from ${one.from.slice(0, 120)}`)];
      if (concerns.length && !await confirm?.(concerns)) throw Object.assign(new Error(`Nothing was installed: ${concerns.slice(0, 3).join("; ")}`), { concerns });

      // Everything is fine: the lists go into the agents' copy, the packages into the folder of this run.
      const state = await readFile(path.join(run.packages, "state.json"), "utf8").then(JSON.parse, () => ({ folders: {}, lists: {}, added: [] }));
      await mkdir(path.join(run.packages, "project"), { recursive: true });
      const root = await realpath(run.workspace);
      for (const name of await files(workspace)) {
        const target = path.join(root, name);
        const text = await readFile(path.join(workspace, name));
        if (await realpath(path.dirname(target)).catch(() => "") !== path.dirname(target) || (await lstat(target).catch(() => undefined))?.isSymbolicLink()) continue;
        // What an agent wrote into a list before this stays unapproved, so /auto apply still asks.
        const original = await git(run.source, ["rev-parse", "--verify", "--quiet", `${run.baseHead}:${name}`], false);
        const started = await readFile(target).then(blob, () => undefined);
        if (name in state.lists ? state.lists[name] === started : started === undefined || original === started) state.lists[name] = blob(text);
        if (!text.equals(await readFile(target).catch(() => Buffer.alloc(0)))) await writeFile(target, text);
      }
      if (wanted) for (const name of new Set([...copies, path.join(at, wanted)])) {
        if (!await exists(path.join(workspace, name))) continue;
        const target = path.join(run.packages, "project", name);
        await rm(target, { recursive: true, force: true });
        await mkdir(path.dirname(target), { recursive: true });
        await rename(path.join(workspace, name), target);
        state.folders[name] = await changedAt(path.join(run.source, name));
      }
      if (extra) await merge(extra, path.join(run.packages, shared));
      state.added.push(...added.map(({ name, version }) => ({ manager, name, version })));
      await writeFile(path.join(run.packages, "state.json"), JSON.stringify(state), { mode: 0o600 });
      await run.log.append("packages.installed", { manager, folder: at, by, packages: packages.map(key), added: added.map(key).slice(0, 300) });
      return { manager, packages: packages.map(key), added: added.length };
    } finally {
      await execute("chmod", ["-R", "u+w", staging]); // Go makes its folders read-only
      await rm(staging, { recursive: true, force: true });
    }
  }, { wait: 0, purpose: "An installation" });
}

export async function forgetPackages(run) {
  await execute("chmod", ["-R", "u+w", run.packages]); // Go makes its folders read-only
  await rm(run.packages, { recursive: true, force: true });
}

// ---- Who decides

export const AUTOMATIC_LIMIT = 10; // packages that a rule may add in one session, before the owner is asked again

// "/install zod left-pad@1.3.0 --dev --in packages/web --with npm"
export function parseInstall(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const request = { packages: [], dev: false };
  while (words.length) {
    const word = words.shift();
    if (word === "--dev") request.dev = true;
    else if (word === "--in" || word === "--with") { const value = words.shift(); if (!value) throw new Error(`${word} needs a value`); request[word === "--in" ? "folder" : "manager"] = value; }
    else if (word.startsWith("-")) throw new Error(`/install does not know ${word}. It takes --dev, --in <folder> and --with <${Object.keys(MANAGERS).join("|")}>`);
    else request.packages.push(word);
  }
  return request;
}

// One request, from the owner or from an agent. Fixed rules decide, or the owner through `choose(lines)`, which answers
// "yes", "always" (from now on, packages without a concern need no question) or "no".
export async function requestInstall(run, { packages: names = [], folder = ".", dev = false, manager: wanted }, { by, choose, tell = () => {}, signal, review = reviewPackage, install = installPackages }) {
  const manager = await managerOf(run.workspace, folder, wanted);
  names.forEach((name) => parsePackage(manager, name)); // before anything is sent out
  tell(names.length ? `Checking ${names.join(", ")}` : "Checking what the project lists");
  const packages = await Promise.all([...new Set(names)].map((name) => review(manager, name)));
  const blocked = packages.find((one) => one.blocked);
  const log = (allowed, reason) => run.log.append("install.decided", { manager, by, packages: packages.map(key), allowed, reason });
  if (blocked) { await log(false, blocked.blocked); throw new Error(`Not installed: ${blocked.blocked}`); }

  const permissions = await permissionsOf(run.home, run.source);
  const approved = (one) => permissions.packages.includes(`${manager}:${key(one)}`);
  const open = packages.filter((one) => !approved(one));
  const concerns = open.flatMap((one) => one.concerns.map((text) => `${key(one)}: ${text}`));
  const automatic = (await run.log.read()).filter((event) => event.type === "packages.installed" && event.data.by === "rule").reduce((sum, event) => sum + event.data.packages.length, 0);
  let decidedBy = by === "owner" ? "owner" : "rule";
  const tired = automatic + packages.length > AUTOMATIC_LIMIT;
  const ask = concerns.length > 0 || (by !== "owner" && (tired || (!permissions.install && (open.length > 0 || !names.length))));
  const use = ({ downloads }) => (downloads === undefined ? "" : `, ${downloads.toLocaleString("en")} downloads a week`);
  const remember = async (also = {}) => savePermissions(run.home, run.source, { ...await permissionsOf(run.home, run.source), packages: [...new Set([...permissions.packages, ...packages.map((one) => `${manager}:${key(one)}`)])], ...also });
  if (ask) {
    const answer = await choose?.([
      `${by === "owner" ? "Install" : "The AI wants to install"} ${names.length ? "" : `everything listed in ${MANAGERS[manager].list}`}${packages.map((one) => `${key(one)}${use(one)}`).join("; ")}`,
      ...concerns,
      ...(tired && !concerns.length ? [`${automatic} packages were installed without a question in this session already`] : []),
    ], { always: !permissions.install && !concerns.length && by !== "owner" }) ?? "no";
    if (answer === "no") { await log(false, "the owner said no"); throw new Error(by === "owner" ? "Nothing was installed" : "The owner does not want this package. Work without it, or explain in your summary why it is needed"); }
    decidedBy = "owner";
    await remember(answer === "always" ? { install: true } : {});
  } else if (by === "owner" && open.length) await remember();
  await log(true, decidedBy === "owner" ? "the owner" : open.length ? "no concern, and the owner allows such packages" : "the owner approved exactly this before");
  tell(names.length ? `Installing ${packages.map(key).join(", ")}` : "Installing what the project lists");
  return install(run, { manager, folder, dev, packages }, {
    by: decidedBy, signal,
    confirm: async (found) => (await choose?.(["What arrived needs your decision:", ...found.slice(0, 12), ...(found.length > 12 ? [`and ${found.length - 12} more`] : [])], {}) ?? "no") !== "no",
  });
}

// The command that brings the owner's own folder up to date after /apply.
export const OWNER_COMMAND = { npm: "npm install", pip: "python3 -m pip install -r requirements.txt", go: "go mod download", cargo: "cargo fetch" };
