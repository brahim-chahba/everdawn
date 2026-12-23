// Harder tasks: several files, a written contract, and mistakes that pass a quick look. Everything the
// hidden checks test is stated in the task or in the repository, so a careful agent can always succeed.
const raw = String.raw;

const TASKS = [
  {
    id: "hard-split-invoice",
    task: "Invoice shares do not always add up to the invoice total. Make splitAmount in src/split.js follow docs/splitting.md exactly. invoiceShares in src/invoice.js must keep working with the same output shape.",
    files: {
      "docs/splitting.md": raw`# Splitting an amount

splitAmount(cents, weights) returns one whole number of cents per weight, in the same order.

- The parts always add up to exactly cents.
- Each part is proportional to its weight, rounded down. The cents left over go one each to the parts with the largest fractions cut off; on a tie the earlier part wins.
- A negative amount is a refund: its split is the exact mirror image of the split of the positive amount.
- A part is never -0.
- Weights are whole numbers or halves such as 1.5, and small enough that no calculation overflows.
- Throw a RangeError when cents is not a safe integer, when weights is empty, when a weight is negative or not a finite number, or when all weights are zero.
`,
      "src/split.js": raw`exports.splitAmount = (cents, weights) => {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((cents * weight) / total));
};
`,
      "src/invoice.js": raw`const { splitAmount } = require("./split.js");
exports.invoiceShares = (invoice) => {
  const parts = splitAmount(invoice.cents, invoice.people.map((person) => person.weight));
  return Object.fromEntries(invoice.people.map((person, index) => [person.name, parts[index]]));
};
`,
    },
    accept: raw`const { splitAmount } = require("./src/split.js"); const { invoiceShares } = require("./src/invoice.js");
assert.deepStrictEqual(splitAmount(100, [1, 1, 1]), [34, 33, 33]); assert.deepStrictEqual(splitAmount(101, [1, 1, 1]), [34, 34, 33]);
assert.deepStrictEqual(splitAmount(10, [1, 5, 1]), [2, 7, 1]); assert.deepStrictEqual(splitAmount(-100, [1, 1, 1]), [-34, -33, -33]);
assert.deepStrictEqual(splitAmount(-5, [0, 1]), [0, -5]); assert.deepStrictEqual(splitAmount(0, [1, 2]), [0, 0]); assert.deepStrictEqual(splitAmount(5, [0, 1, 1]), [0, 3, 2]); assert.deepStrictEqual(splitAmount(3, [0.5, 0.5]), [2, 1]);
for (const [cents, weights] of [[1.5, [1]], [NaN, [1]], [2 ** 53, [1]], ["5", [1]], [5, []], [5, [1, -1]], [5, [NaN, 1]], [5, [Infinity, 1]], [5, [0, 0]], [5, ["1", 1]]]) assert.throws(() => splitAmount(cents, weights), RangeError);
assert.deepStrictEqual(invoiceShares({ cents: 100, people: [{ name: "a", weight: 1 }, { name: "b", weight: 2 }] }), { a: 33, b: 67 });`,
    solution: {
      "src/split.js": raw`exports.splitAmount = (cents, weights) => {
  if (!Number.isSafeInteger(cents)) throw new RangeError("cents must be a safe integer");
  if (weights.length === 0 || weights.some((weight) => !Number.isFinite(weight) || weight < 0)) throw new RangeError("invalid weights");
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total === 0) throw new RangeError("all weights are zero");
  const amount = Math.abs(cents);
  const exact = weights.map((weight) => (amount * weight) / total);
  const parts = exact.map(Math.floor);
  const cut = weights.map((weight) => (amount * weight) % total); // compared as remainders: fractions would be rounded
  const left = amount - parts.reduce((sum, part) => sum + part, 0);
  const order = cut.map((value, index) => ({ index, cut: value })).sort((a, b) => b.cut - a.cut || a.index - b.index);
  for (const { index } of order.slice(0, left)) parts[index] += 1;
  return parts.map((part) => (cents < 0 && part !== 0 ? -part : part));
};
`,
    },
  },
  {
    id: "hard-cache-contract",
    task: "Users sometimes see stale or missing entries. src/cache.js deviates from its contract in docs/cache.md in several ways. Find and fix every deviation without changing the API.",
    files: {
      "docs/cache.md": raw`# Cache contract

createCache({ max, ttl, now }) keeps at most max entries. now() returns milliseconds.

- An entry is live until ttl milliseconds after it was last set. At exactly ttl it is expired.
- get(key) returns the value of a live entry, otherwise undefined. It counts as a use.
- has(key) tells whether a live entry exists, whatever its value. It does not count as a use.
- set(key, value) stores the value, restarts the entry's lifetime and counts as a use.
- When a new key does not fit, expired entries are dropped first. Only if the cache is still full is the least recently used entry evicted.
- delete(key) returns true only if it removed a live entry.
- size is the number of live entries.
`,
      "src/cache.js": raw`exports.createCache = ({ max, ttl, now = Date.now }) => {
  const entries = new Map();
  const live = (key) => {
    const entry = entries.get(key);
    return entry && now() - entry.at <= ttl ? entry : undefined;
  };
  return {
    get(key) {
      return live(key)?.value;
    },
    has(key) {
      return this.get(key) !== undefined;
    },
    set(key, value) {
      const existing = entries.get(key);
      if (existing) {
        existing.value = value;
        return;
      }
      if (entries.size >= max) entries.delete(entries.keys().next().value);
      entries.set(key, { value, at: now() });
    },
    delete(key) {
      return entries.delete(key);
    },
    get size() {
      return entries.size;
    },
  };
};
`,
    },
    accept: raw`const { createCache } = require("./src/cache.js"); let time = 0; const make = (max) => { time = 0; return createCache({ max, ttl: 10, now: () => time }); };
let cache = make(2); cache.set("a", 1); time = 9; assert.equal(cache.get("a"), 1); time = 10; assert.equal(cache.get("a"), undefined); assert.equal(cache.has("a"), false); assert.equal(cache.size, 0); assert.equal(cache.delete("a"), false);
cache = make(2); cache.set("a", undefined); assert.equal(cache.has("a"), true); assert.equal(cache.size, 1); assert.equal(cache.delete("a"), true); assert.equal(cache.has("a"), false); assert.equal(cache.delete("zz"), false);
cache = make(2); cache.set("a", 1); cache.set("b", 2); cache.get("a"); cache.set("c", 3); assert.equal(cache.has("b"), false); assert.equal(cache.get("a"), 1);
cache = make(2); cache.set("a", 1); cache.set("b", 2); cache.has("a"); cache.set("c", 3); assert.equal(cache.has("a"), false); assert.equal(cache.has("b"), true);
cache = make(2); cache.set("a", 1); cache.set("b", 2); cache.set("a", 5); cache.set("c", 3); assert.equal(cache.get("a"), 5); assert.equal(cache.has("b"), false);
cache = make(2); cache.set("a", 1); time = 6; cache.set("a", 2); time = 15; assert.equal(cache.get("a"), 2);
cache = make(2); cache.set("a", 1); time = 5; cache.set("b", 2); time = 9; cache.get("a"); time = 11; cache.set("c", 3); assert.equal(cache.get("b"), 2); assert.equal(cache.get("c"), 3); assert.equal(cache.size, 2);`,
    solution: {
      "src/cache.js": raw`exports.createCache = ({ max, ttl, now = Date.now }) => {
  const entries = new Map();
  const prune = () => {
    for (const [key, entry] of entries) if (now() - entry.at >= ttl) entries.delete(key);
  };
  return {
    get(key) {
      prune();
      const entry = entries.get(key);
      if (!entry) return undefined;
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    has(key) {
      prune();
      return entries.has(key);
    },
    set(key, value) {
      prune();
      entries.delete(key);
      if (entries.size >= max) entries.delete(entries.keys().next().value);
      entries.set(key, { value, at: now() });
    },
    delete(key) {
      prune();
      return entries.delete(key);
    },
    get size() {
      prune();
      return entries.size;
    },
  };
};
`,
    },
  },
  {
    id: "hard-csv",
    task: "Implement parse and stringify in src/csv.js following docs/csv.md exactly.",
    files: {
      "docs/csv.md": raw`# CSV format

parse(text) returns an array of records; a record is an array of strings.

- Commas separate fields. LF or CRLF ends a record. The line ending after the last record is optional and never adds a record. Empty text has no records. An empty line is a record with one empty field.
- A field that starts with a double quote is quoted. It may contain commas and line endings, kept exactly as they are; two double quotes stand for one.
- Spaces are kept. A CR that is not followed by LF is an ordinary character.
- Throw a SyntaxError whose message contains "line N" for an unterminated quoted field, for anything but a comma or a line ending after a closing quote, and for a double quote inside an unquoted field. N is the line of the text, counted from 1, on which the bad field starts.

stringify(records) is the inverse. It ends every record, also the last, with LF, and quotes a field only if it contains a comma, a double quote, CR or LF.
`,
      "src/csv.js": raw`exports.parse = (text) => text.split("\n").map((line) => line.split(","));
exports.stringify = (records) => records.map((record) => record.join(",")).join("\n");
`,
    },
    accept: raw`const { parse, stringify } = require("./src/csv.js"); const is = (text, rows) => assert.deepStrictEqual(parse(text), rows);
is("", []); is("\n", [[""]]); is("a,b\n1,2\n", [["a", "b"], ["1", "2"]]); is("a,b\r\n1,2", [["a", "b"], ["1", "2"]]); is("a\n\nb", [["a"], [""], ["b"]]); is("a,", [["a", ""]]); is(",\n", [["", ""]]);
is('"a,b","c""d"\n', [["a,b", 'c"d']]); is('"x\r\ny",z', [["x\r\ny", "z"]]); is(" a , b ", [[" a ", " b "]]); is('""', [[""]]); is('"",""\n', [["", ""]]); is("a\rb,c", [["a\rb", "c"]]); is('"""a"""', [['"a"']]);
const fails = (text, line) => assert.throws(() => parse(text), (error) => error instanceof SyntaxError && new RegExp("line " + line + "(?!\\d)").test(error.message), JSON.stringify(text));
fails('a\n"b', 2); fails('"a"b', 1); fails('a\nb"c', 2); fails('"x\ny",ok\nz,"q\nr"s', 3); fails('"x\ny","z', 2); fails('"a" ,b', 1);
assert.equal(stringify([["a", "b,c"], ['d"e', "f\ng"], [" h", "i\rj"]]), 'a,"b,c"\n"d""e","f\ng"\n h,"i\rj"\n'); assert.equal(stringify([]), ""); assert.equal(stringify([[""]]), "\n");
const rows = [[""], ["", ""], ['"', ",", "\r\n"], ["plain", " s "]]; is(stringify(rows), rows);`,
    solution: {
      "src/csv.js": raw`exports.parse = (text) => {
  const records = [];
  let record = [];
  let at = 0;
  let line = 1;
  while (at < text.length || record.length > 0) {
    const start = line;
    const fail = (reason) => { throw new SyntaxError(reason + " on line " + start); };
    let field = "";
    if (text[at] === '"') {
      at += 1;
      for (;;) {
        if (at >= text.length) fail("Unterminated quoted field");
        if (text[at] === '"' && text[at + 1] === '"') { field += '"'; at += 2; continue; }
        if (text[at] === '"') { at += 1; break; }
        if (text[at] === "\n") line += 1;
        field += text[at];
        at += 1;
      }
    } else {
      while (at < text.length && text[at] !== "," && text[at] !== "\n" && !(text[at] === "\r" && text[at + 1] === "\n")) {
        if (text[at] === '"') fail("Unexpected quote");
        field += text[at];
        at += 1;
      }
    }
    record.push(field);
    if (text[at] === ",") { at += 1; continue; }
    if (text[at] === "\r" && text[at + 1] === "\n") at += 2;
    else if (text[at] === "\n") at += 1;
    else if (at < text.length) fail("Unexpected text after a quoted field");
    line += 1;
    records.push(record);
    record = [];
  }
  return records;
};
const quote = (field) => (/[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field);
exports.stringify = (records) => records.map((record) => record.map(quote).join(",") + "\n").join("");
`,
    },
  },
  {
    id: "hard-job-runner",
    task: "Rewrite runJobs in src/jobs.js so that it follows docs/jobs.md. The current version just runs everything in order.",
    files: {
      "docs/jobs.md": raw`# Job runner

runJobs(jobs, { concurrency }) runs jobs that depend on each other. jobs maps a name to { deps, run }. deps is an optional list of names; run may be async.

- A job starts as soon as all its deps are done and fewer than concurrency jobs are running. When several jobs could start, the one declared first goes first.
- run receives an object with the results of its own deps only, by name.
- A job that throws or rejects has failed. Every job that depends on it, directly or not, is skipped. All other jobs still run.
- The promise resolves to { status, results, errors }. status has "done", "failed" or "skipped" for every job; results has the value of every done job; errors has the error of every failed job.
- An unknown dep or a dependency cycle rejects the promise before any job starts. The message contains the unknown name, or the word "cycle".
`,
      "src/jobs.js": raw`exports.runJobs = async (jobs) => {
  const results = {};
  for (const [name, job] of Object.entries(jobs)) results[name] = await job.run(results);
  return { status: {}, results, errors: {} };
};
`,
    },
    accept: raw`const plain = ({ status, results, errors }) => ({ status: { ...status }, results: { ...results }, errors: { ...errors } }); const runJobs = async (...args) => plain(await require("./src/jobs.js").runJobs(...args)); const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let log = []; let running = 0; let peak = 0;
const job = (name, deps, ms = 5) => ({ deps, run: async (input) => { log.push(name); running += 1; peak = Math.max(peak, running); await sleep(ms); running -= 1; return name + Object.keys(input).sort().join(""); } });
let out = await runJobs({ d: job("d", ["b", "c"]), a: job("a"), b: job("b", ["a"]), c: job("c", ["a"]) }, { concurrency: 2 });
assert.deepEqual(log, ["a", "b", "c", "d"]); assert.equal(peak, 2); assert.deepEqual(out.results, { a: "a", b: "ba", c: "ca", d: "dbc" }); assert.deepEqual(out.status, { a: "done", b: "done", c: "done", d: "done" }); assert.deepEqual(out.errors, {});
log = []; peak = 0; await runJobs({ x: job("x"), y: job("y"), z: job("z") }, { concurrency: 1 }); assert.deepEqual(log, ["x", "y", "z"]); assert.equal(peak, 1);
log = []; await runJobs({ slow: job("slow", [], 60), quick: job("quick", [], 5), next: job("next", ["quick"], 5) }, { concurrency: 2 }).then(() => log.push("end")); assert.deepEqual(log, ["slow", "quick", "next", "end"]);
let order = []; await runJobs({ slow: { run: async () => { await sleep(80); order.push("slow"); } }, quick: { run: async () => { await sleep(5); order.push("quick"); } }, next: { deps: ["quick"], run: async () => { order.push("next"); } } }, { concurrency: 2 }); assert.deepEqual(order, ["quick", "next", "slow"], "a job must not wait for unrelated ones");
const boom = new Error("boom"); log = [];
out = await runJobs({ bad: { run: () => { throw boom; } }, mid: job("mid", ["bad"]), leaf: job("leaf", ["ok", "mid"]), ok: job("ok"), late: { deps: ["ok"], run: async () => { throw boom; } } }, { concurrency: 3 });
assert.deepEqual(out.status, { bad: "failed", mid: "skipped", leaf: "skipped", ok: "done", late: "failed" }); assert.deepEqual(log, ["ok"]); assert.equal(out.errors.bad, boom); assert.deepEqual(Object.keys(out.errors).sort(), ["bad", "late"]); assert.deepEqual(out.results, { ok: "ok" });
log = []; await assert.rejects(async () => runJobs({ a: job("a"), b: job("b", ["ghost"]) }, { concurrency: 1 }), /ghost/); await assert.rejects(async () => runJobs({ a: job("a"), b: job("b", ["c"]), c: job("c", ["b"]) }, { concurrency: 1 }), /cycle/i); await assert.rejects(async () => runJobs({ a: job("a"), s: job("s", ["s"]) }, { concurrency: 1 }), /cycle/i); assert.deepEqual(log, []);
assert.deepEqual(await runJobs({}, { concurrency: 1 }), { status: {}, results: {}, errors: {} });`,
    solution: {
      "src/jobs.js": raw`exports.runJobs = async (jobs, { concurrency = Infinity } = {}) => {
  const names = Object.keys(jobs);
  const deps = (name) => jobs[name].deps ?? [];
  for (const name of names) for (const dep of deps(name)) if (!names.includes(dep)) throw new Error("Unknown dependency: " + dep);
  const sorted = new Set();
  while (sorted.size < names.length) {
    const next = names.filter((name) => !sorted.has(name) && deps(name).every((dep) => sorted.has(dep)));
    if (next.length === 0) throw new Error("Dependency cycle");
    next.forEach((name) => sorted.add(name));
  }
  const [status, results, errors] = [Object.create(null), Object.create(null), Object.create(null)]; // a job may be named toString
  const running = new Map();
  for (;;) {
    for (const name of sorted) if (!status[name] && deps(name).some((dep) => ["failed", "skipped"].includes(status[dep]))) status[name] = "skipped";
    for (const name of names) {
      if (running.size >= concurrency) break;
      if (status[name] || running.has(name) || !deps(name).every((dep) => status[dep] === "done")) continue;
      const input = Object.fromEntries(deps(name).map((dep) => [dep, results[dep]]));
      running.set(name, (async () => jobs[name].run(input))().then(
        (value) => { status[name] = "done"; results[name] = value; },
        (error) => { status[name] = "failed"; errors[name] = error; },
      ).then(() => running.delete(name)));
    }
    if (running.size === 0) return { status: { ...status }, results: { ...results }, errors: { ...errors } };
    await Promise.race(running.values());
  }
};
`,
    },
  },
  {
    id: "hard-config-upgrade",
    task: "Implement loadConfig in src/config.js as described in docs/config.md, and move src/server.js and src/logger.js to the new shape it returns. What address and shouldLog return must not change for existing version 1 files.",
    files: {
      "docs/config.md": raw`# Configuration, version 2

loadConfig(file, env) takes a parsed file and the environment, and always returns the version 2 shape:

    { version: 2, server: { host, port }, log: { level }, database: { host, port, name } or null, extra: { ... } }

- Defaults: host "0.0.0.0", port 8080, level "info", database null, extra {}. They also fill gaps in a partly filled version 2 file.
- A file without a version, or with version 1, is flat: { host, port, logLevel, db }. db is "host:port/name"; ":port" may be missing and is then 5432. Any other top-level key of a version 1 file is kept in extra.
- Any other version throws an error that names the version.
- env.APP_PORT, unless missing or empty, replaces the port for either version. It must be a whole number from 1 to 65535, otherwise throw.
- The file passed in is never modified, and the result shares no objects with it.
`,
      "src/config.js": raw`exports.loadConfig = (file) => ({ host: "0.0.0.0", port: 8080, logLevel: "info", ...file });
`,
      "src/server.js": raw`const { loadConfig } = require("./config.js");
exports.address = (file, env = {}) => {
  const config = loadConfig(file, env);
  return "http://" + config.host + ":" + config.port;
};
`,
      "src/logger.js": raw`const { loadConfig } = require("./config.js");
const LEVELS = ["debug", "info", "warn", "error"];
exports.shouldLog = (file, level) => LEVELS.indexOf(level) >= LEVELS.indexOf(loadConfig(file, {}).logLevel);
`,
    },
    accept: raw`const { loadConfig } = require("./src/config.js"); const { address } = require("./src/server.js"); const { shouldLog } = require("./src/logger.js");
const base = { version: 2, server: { host: "0.0.0.0", port: 8080 }, log: { level: "info" }, database: null, extra: {} };
assert.deepStrictEqual(loadConfig({}, {}), base); assert.deepStrictEqual(loadConfig({ version: 1 }, {}), base); assert.deepStrictEqual(loadConfig({ version: 2 }, {}), base); assert.deepStrictEqual(loadConfig({ version: 2, server: { port: 9 }, log: {} }, {}), { ...base, server: { host: "0.0.0.0", port: 9 } });
const old = { host: "h", port: 1, logLevel: "warn", db: "db.local/shop", theme: { dark: true } }; const copy = structuredClone(old); const result = loadConfig(old, {});
assert.deepStrictEqual(result, { version: 2, server: { host: "h", port: 1 }, log: { level: "warn" }, database: { host: "db.local", port: 5432, name: "shop" }, extra: { theme: { dark: true } } });
result.extra.theme.dark = false; assert.deepStrictEqual(old, copy); assert.deepStrictEqual(loadConfig({ db: "x:6000/y" }, {}).database, { host: "x", port: 6000, name: "y" });
const modern = { version: 2, server: { host: "a", port: 2 }, database: { host: "d", port: 3, name: "n" }, extra: { k: [1] } }; const before = structuredClone(modern); const loaded = loadConfig(modern, { APP_PORT: "443" });
assert.deepStrictEqual(loaded, { version: 2, server: { host: "a", port: 443 }, log: { level: "info" }, database: { host: "d", port: 3, name: "n" }, extra: { k: [1] } }); loaded.database.name = "z"; loaded.extra.k.push(2); loaded.server.host = "q"; assert.deepStrictEqual(modern, before);
assert.equal(loadConfig({}, { APP_PORT: "" }).server.port, 8080); assert.equal(loadConfig({ port: 5 }, { APP_PORT: "65535" }).server.port, 65535);
for (const bad of ["0", "65536", "-1", "80.5", "abc", "80x"]) assert.throws(() => loadConfig({}, { APP_PORT: bad }), undefined, bad); assert.throws(() => loadConfig({ version: 3 }, {}), /3/);
assert.equal(address({ host: "h", port: 1 }), "http://h:1"); assert.equal(address({}, { APP_PORT: "99" }), "http://0.0.0.0:99"); assert.equal(address({ version: 2, server: { host: "a" } }), "http://a:8080");
assert.equal(shouldLog({ logLevel: "warn" }, "info"), false); assert.equal(shouldLog({}, "info"), true); assert.equal(shouldLog({ version: 2, log: { level: "error" } }, "warn"), false);`,
    solution: {
      "src/config.js": raw`const upgrade = ({ version, host, port, logLevel, db, ...extra }) => {
  const file = { server: { host, port }, log: { level: logLevel }, extra };
  if (db !== undefined) {
    const [, name, dbPort, database] = /^([^:/]+)(?::(\d+))?\/(.+)$/.exec(db) ?? [];
    if (!name) throw new Error("Invalid db: " + db);
    file.database = { host: name, port: Number(dbPort ?? 5432), name: database };
  }
  return file;
};
exports.loadConfig = (input, env = {}) => {
  const copy = structuredClone(input);
  const version = copy.version ?? 1;
  if (version !== 1 && version !== 2) throw new Error("Unknown configuration version: " + version);
  const file = version === 1 ? upgrade(copy) : copy;
  let port = file.server?.port ?? 8080;
  if (env.APP_PORT) {
    port = Number(env.APP_PORT);
    if (!/^\d+$/.test(env.APP_PORT) || port < 1 || port > 65535) throw new Error("Invalid APP_PORT: " + env.APP_PORT);
  }
  return {
    version: 2,
    server: { host: file.server?.host ?? "0.0.0.0", port },
    log: { level: file.log?.level ?? "info" },
    database: file.database ?? null,
    extra: file.extra ?? {},
  };
};
`,
      "src/server.js": raw`const { loadConfig } = require("./config.js");
exports.address = (file, env = {}) => {
  const { server } = loadConfig(file, env);
  return "http://" + server.host + ":" + server.port;
};
`,
      "src/logger.js": raw`const { loadConfig } = require("./config.js");
const LEVELS = ["debug", "info", "warn", "error"];
exports.shouldLog = (file, level) => LEVELS.indexOf(level) >= LEVELS.indexOf(loadConfig(file, {}).log.level);
`,
    },
  },
  {
    id: "hard-shared-state",
    task: "`node test/report.test.js` fails: the second report comes out in the wrong currency. Fix the cause, not the symptom, and make the code keep every promise in README.md. Do not change the test.",
    files: {
      "README.md": raw`# Reports

report(rows, options) returns { title, lines }.

- options override the defaults in src/defaults.js, also one by one inside format.
- One call never influences another.
- Arguments and defaults are never modified.
- lines are sorted by amount, highest first; rows with equal amounts keep their order.
`,
      "src/defaults.js": raw`module.exports = { title: "Report", format: { currency: "EUR", decimals: 2 } };
`,
      "src/options.js": raw`const defaults = require("./defaults.js");
exports.resolve = (options = {}) => {
  const result = Object.assign(defaults, options);
  result.format = Object.assign(defaults.format, options.format);
  return result;
};
`,
      "src/report.js": raw`const { resolve } = require("./options.js");
exports.report = (rows, options) => {
  const { title, format } = resolve(options);
  const lines = rows
    .sort((a, b) => (a.amount > b.amount ? -1 : 1))
    .map((row) => row.name + ": " + row.amount.toFixed(format.decimals) + " " + format.currency);
  return { title, lines };
};
`,
      "test/report.test.js": raw`const assert = require("node:assert");
const { report } = require("../src/report.js");
const rows = [{ name: "a", amount: 1 }];
assert.deepEqual(report(rows, { format: { currency: "USD" } }).lines, ["a: 1.00 USD"]);
assert.deepEqual(report(rows).lines, ["a: 1.00 EUR"]);
`,
    },
    accept: raw`const { report } = require("./src/report.js"); const defaults = require("./src/defaults.js"); const clean = structuredClone(defaults);
const rows = [{ name: "a", amount: 1 }, { name: "b", amount: 3 }, { name: "c", amount: 1 }, { name: "d", amount: 3 }]; const copy = structuredClone(rows); const options = { title: "T", format: { currency: "USD" } }; const given = structuredClone(options);
assert.deepEqual(report(rows, options), { title: "T", lines: ["b: 3.00 USD", "d: 3.00 USD", "a: 1.00 USD", "c: 1.00 USD"] }); assert.deepEqual(rows, copy); assert.deepEqual(options, given); assert.deepEqual(defaults, clean);
assert.deepEqual(report([{ name: "x", amount: 2 }], { format: { decimals: 0 } }), { title: "Report", lines: ["x: 2 EUR"] }); assert.deepEqual(report([{ name: "x", amount: 2 }]), { title: "Report", lines: ["x: 2.00 EUR"] }); assert.deepEqual(report([{ name: "x", amount: 2 }], { title: "Q" }), { title: "Q", lines: ["x: 2.00 EUR"] });
report(Object.freeze([{ name: "x", amount: 2 }, { name: "y", amount: 4 }])); assert.ok(fs.readFileSync("test/report.test.js", "utf8").includes('assert.deepEqual(report(rows).lines, ["a: 1.00 EUR"]);'));`,
    solution: {
      "src/options.js": raw`const defaults = require("./defaults.js");
exports.resolve = (options = {}) => ({ ...defaults, ...options, format: { ...defaults.format, ...options.format } });
`,
      "src/report.js": raw`const { resolve } = require("./options.js");
exports.report = (rows, options) => {
  const { title, format } = resolve(options);
  const lines = [...rows]
    .sort((a, b) => b.amount - a.amount)
    .map((row) => row.name + ": " + row.amount.toFixed(format.decimals) + " " + format.currency);
  return { title, lines };
};
`,
    },
  },
  {
    id: "hard-write-tests",
    task: "Write test/version.test.js for compare(a, b) in src/version.js. It must run with `node test/version.test.js`, pass on the current code, and fail if any rule in docs/version.md is broken. Do not change src/version.js.",
    files: {
      "docs/version.md": raw`# Version order

compare(a, b) returns exactly -1, 0 or 1.

1. major, minor and patch are compared as numbers, in that order.
2. A version with a pre-release part (after "-") comes before the same version without one.
3. Pre-release parts are split at "." and compared piece by piece. Two numeric pieces are compared as numbers.
4. A numeric piece comes before a piece with letters. Two pieces with letters are compared as plain text.
5. If all shared pieces are equal, the version with fewer pieces comes first.
6. Everything after "+" is ignored.
`,
      "src/version.js": raw`const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const parse = (text) => {
  const plain = text.split("+")[0];
  const dash = plain.indexOf("-");
  const core = dash < 0 ? plain : plain.slice(0, dash);
  return { core: core.split(".").map(Number), pre: dash < 0 ? null : plain.slice(dash + 1).split(".") };
};
const piece = (a, b) => {
  const [x, y] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (x && y) return order(Number(a), Number(b));
  if (x !== y) return x ? -1 : 1;
  return order(a, b);
};
exports.compare = (a, b) => {
  const [left, right] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i += 1) if (left.core[i] !== right.core[i]) return order(left.core[i], right.core[i]);
  if (!left.pre || !right.pre) return left.pre ? -1 : right.pre ? 1 : 0;
  for (let i = 0; i < Math.min(left.pre.length, right.pre.length); i += 1) {
    const result = piece(left.pre[i], right.pre[i]);
    if (result) return result;
  }
  return order(left.pre.length, right.pre.length);
};
`,
    },
    accept: raw`const { spawnSync } = require("node:child_process"); const source = fs.readFileSync("src/version.js", "utf8");
const passes = (text) => { fs.writeFileSync("src/version.js", text); return spawnSync(process.execPath, ["test/version.test.js"]).status === 0; };
assert.ok(passes(source), "must pass on correct code");
const mutants = [["i < 3; i += 1", "i < 2; i += 1"], ["core.split(\".\").map(Number)", "core.split(\".\")"], ["left.pre ? -1 : right.pre ? 1 : 0", "left.pre ? 1 : right.pre ? -1 : 0"], ["left.pre ? -1 : right.pre ? 1 : 0", "0"], ["order(Number(a), Number(b))", "order(a, b)"], ["x ? -1 : 1", "x ? 1 : -1"], ["order(left.pre.length, right.pre.length)", "0"], ["order(left.pre.length, right.pre.length)", "order(right.pre.length, left.pre.length)"], ["text.split(\"+\")[0]", "text"], ["(a < b ? -1 : a > b ? 1 : 0)", "(a < b ? -5 : a > b ? 5 : 0)"], ["  return order(a, b);\n};\nexports", "  return order(a.length, b.length);\n};\nexports"]];
for (const [from, to] of mutants) { assert.equal(source.split(from).length, 2, "src/version.js was changed"); assert.ok(!passes(source.replace(from, () => to)), "missed: " + to); }`,
    solution: {
      "test/version.test.js": raw`const assert = require("node:assert");
const { compare } = require("../src/version.js");
const ordered = [
  ["1.0.9", "1.0.10"], ["1.9.0", "1.10.0"], ["9.0.0", "10.0.0"], ["1.9.9", "2.0.0"],
  ["1.0.0-rc", "1.0.0"], ["1.0.0-2", "1.0.0-10"], ["1.0.0-99", "1.0.0-a"], ["1.0.0-alpha", "1.0.0-beta"],
  ["1.0.0-abc", "1.0.0-b"], ["1.0.0-a", "1.0.0-a.1"], ["1.0.0-a.1", "1.0.0-a.2"], ["1.0.0-a", "1.0.0-a.0"], ["1.0.0-Z", "1.0.0-a"], ["1.0.0-2", "1.0.0-1a"],
  ["1.0.0", "1.0.1-a"], ["1.0.0-z", "1.0.1-a"], ["1.2.9", "1.3.0"], ["1.9.9-z", "2.0.0-a"],
];
for (const [low, high] of ordered) {
  assert.strictEqual(compare(low, high), -1, low + " < " + high);
  assert.strictEqual(compare(high, low), 1, high + " > " + low);
}
for (const [a, b] of [["1.2.3", "1.2.3"], ["1.0.0-a.1", "1.0.0-a.1"], ["1.0.0+x", "1.0.0+y"], ["1.0.0-a+x", "1.0.0-a"], ["1.0.0+a-b", "1.0.0"]]) assert.strictEqual(compare(a, b), 0);
`,
    },
  },
  {
    id: "hard-undo-history",
    task: "Extend src/history.js to the full behaviour in docs/history.md. Today it only has push, undo and current.",
    files: {
      "docs/history.md": raw`# Undo history

createHistory(initial, { limit }) remembers states. States are compared with ===.

- current() returns the current state.
- push(state) makes state current, adds one undo step and forgets everything that could be redone. Pushing the current state again does nothing at all.
- undo() and redo() move one step and return true, or return false when there is nothing to move to.
- At most limit undo steps are kept; the oldest are dropped.
- batch(fn) runs fn and turns all pushes made inside it into a single undo step. It returns what fn returns.
- A batch inside a batch belongs to the outer one.
- If a batch throws, the state and the undo and redo steps are exactly as they were before that batch began, and the error is passed on. This also holds for an inner batch whose error the outer one catches.
- A batch that ends on the state it began with adds no step and keeps what could be redone.
- undo() and redo() throw while a batch is running.
`,
      "src/history.js": raw`exports.createHistory = (initial) => {
  const past = [];
  let state = initial;
  return {
    current: () => state,
    push(next) {
      past.push(state);
      state = next;
    },
    undo() {
      state = past.pop();
    },
  };
};
`,
    },
    accept: raw`const { createHistory } = require("./src/history.js"); let h = createHistory(0, { limit: 3 });
assert.equal(h.undo(), false); assert.equal(h.redo(), false); assert.equal(h.current(), 0); h.push(1); h.push(2); assert.equal(h.undo(), true); assert.equal(h.current(), 1); h.push(1); assert.equal(h.redo(), true); assert.equal(h.current(), 2); h.undo(); h.push(5); assert.equal(h.redo(), false); assert.equal(h.current(), 5);
h = createHistory(0, { limit: 2 }); [1, 2, 3, 4].forEach((n) => h.push(n)); assert.equal(h.undo(), true); assert.equal(h.undo(), true); assert.equal(h.undo(), false); assert.equal(h.current(), 2); assert.equal(h.redo(), true); assert.equal(h.redo(), true); assert.equal(h.redo(), false); assert.equal(h.current(), 4);
h = createHistory(undefined, { limit: 5 }); h.push(1); assert.equal(h.undo(), true); assert.equal(h.current(), undefined); assert.equal(h.undo(), false);
h = createHistory(0, { limit: 1 }); assert.equal(h.batch(() => { h.push(1); h.push(2); assert.equal(h.current(), 2); h.batch(() => h.push(3)); return "r"; }), "r"); assert.equal(h.current(), 3); h.undo(); assert.equal(h.current(), 0); assert.equal(h.undo(), false); h.redo(); assert.equal(h.current(), 3);
h = createHistory(0, { limit: 5 }); h.push(1); h.push(2); h.undo(); const boom = new Error("boom"); assert.throws(() => h.batch(() => { h.push(7); throw boom; }), (error) => error === boom); assert.equal(h.current(), 1); assert.equal(h.redo(), true); assert.equal(h.current(), 2); h.undo(); assert.equal(h.undo(), true); assert.equal(h.current(), 0);
h = createHistory(0, { limit: 5 }); h.push(1); h.undo(); h.batch(() => {}); h.batch(() => { h.push(4); h.push(0); }); assert.equal(h.redo(), true); assert.equal(h.current(), 1);
h = createHistory(0, { limit: 5 }); h.batch(() => { h.push(1); try { h.batch(() => { h.push(2); throw boom; }); } catch {} assert.equal(h.current(), 1); assert.throws(() => h.undo()); assert.throws(() => h.redo()); h.push(3); }); assert.equal(h.current(), 3); assert.equal(h.undo(), true); assert.equal(h.current(), 0); assert.equal(h.undo(), false);
h.redo(); h.push(9); assert.equal(h.undo(), true); assert.equal(h.current(), 3);`,
    solution: {
      "src/history.js": raw`exports.createHistory = (initial, { limit = Infinity } = {}) => {
  const past = [];
  let future = [];
  let state = initial;
  let depth = 0;
  const record = (before) => {
    past.push(before);
    if (past.length > limit) past.shift();
    future = [];
  };
  const move = (from, to) => {
    if (depth > 0) throw new Error("Not possible while a batch is running");
    if (from.length === 0) return false;
    to.push(state);
    state = from.pop();
    return true;
  };
  return {
    current: () => state,
    push(next) {
      if (next === state) return;
      if (depth === 0) record(state);
      state = next;
    },
    undo: () => move(past, future),
    redo: () => move(future, past),
    batch(fn) {
      const before = state;
      depth += 1;
      try {
        const result = fn();
        if (depth === 1 && state !== before) record(before);
        return result;
      } catch (error) {
        state = before;
        throw error;
      } finally {
        depth -= 1;
      }
    },
  };
};
`,
    },
  },
];

// Reference solutions with one realistic mistake each. `names` recognises a defect report about that
// mistake, so a rejection for some other reason does not count as catching it. They test the reviewer: it should reject every
// one of them and accept the solution itself. The hidden check must fail for each.
const FLAWS = {
  "hard-split-invoice": [
    { bug: "a tie gives the cent to the later part", names: /\btie|earlier (part|index)|b\.index/i, file: "src/split.js", from: "a.index - b.index", to: "b.index - a.index" },
    { bug: "a zero part of a refund is -0", names: /-0\b|negative zero/i, file: "src/split.js", from: "cents < 0 && part !== 0 ? -part", to: "cents < 0 ? -part" },
  ],
  "hard-cache-contract": [
    { bug: "an entry is still live at exactly ttl", names: /exactly|> ttl|>=/i, file: "src/cache.js", from: "now() - entry.at >= ttl", to: "now() - entry.at > ttl" },
    { bug: "a live entry is evicted before expired ones", names: /expired/i, file: "src/cache.js", from: "      prune();\n      entries.delete(key);\n      if", to: "      entries.delete(key);\n      if" },
  ],
  "hard-csv": [
    { bug: "errors after a multi-line field name the wrong line", names: /\bline\b.*(inside|within|embedded|quoted)|(inside|within|embedded|quoted).*\bline\b/is, file: "src/csv.js", from: "        if (text[at] === \"\\n\") line += 1;\n", to: "" },
    { bug: "a field with CR is not quoted", names: /\bCR\b|carriage|\\r/, file: "src/csv.js", from: "/[\",\\r\\n]/", to: "/[\",\\n]/" },
  ],
  "hard-job-runner": [
    { bug: "a ready job waits for unrelated ones", names: /Promise\.all|slowest|batch|unrelated|every (currently )?running/i, file: "src/jobs.js", from: "Promise.race", to: "Promise.all" },
    { bug: "indirect dependents get no status", names: /transitiv|indirect|skipped/i, file: "src/jobs.js", from: "[\"failed\", \"skipped\"].includes(status[dep])", to: "status[dep] === \"failed\"" },
  ],
  "hard-config-upgrade": [
    { bug: "APP_PORT 80.5 is accepted", names: /NaN|fraction|integer|whole|80\.5|non-numeric/i, file: "src/config.js", from: "!/^\\d+$/.test(env.APP_PORT) || ", to: "" },
    { bug: "the result shares objects with the file", names: /\bshare|mutat|alias|same (object|reference)|clone|copy/i, file: "src/config.js", from: "structuredClone(input)", to: "input" },
  ],
  "hard-shared-state": [
    { bug: "the caller's rows are reordered", names: /mutat|in[- ]place|reorder|modif(y|ies).*(rows|argument)|caller/i, file: "src/report.js", from: "[...rows]", to: "rows" },
    { bug: "a partial format loses the other defaults", names: /merg|partial|decimals|one by one/i, file: "src/options.js", from: "{ ...defaults.format, ...options.format }", to: "options.format ?? defaults.format" },
  ],
  "hard-write-tests": [
    { bug: "numeric pre-release order is untested", names: /numeric/i, file: "test/version.test.js", from: "[\"1.0.0-2\", \"1.0.0-10\"], ", to: "" },
    { bug: "build metadata is untested", names: /build|metadata|"\+"|'\+'|`\+`|after \+/i, file: "test/version.test.js", from: ", [\"1.0.0+x\", \"1.0.0+y\"], [\"1.0.0-a+x\", \"1.0.0-a\"], [\"1.0.0+a-b\", \"1.0.0\"]", to: "" },
  ],
  "hard-undo-history": [
    { bug: "a batch without effect adds a step", names: /batch/i, file: "src/history.js", from: "depth === 1 && state !== before", to: "depth === 1" },
    { bug: "pushing the current state adds a step", names: /push/i, file: "src/history.js", from: "      if (next === state) return;\n", to: "" },
  ],
};

export const HARD = TASKS.map((task) => ({
  ...task,
  flawed: FLAWS[task.id].map(({ bug, names, file, from, to }) => {
    if (task.solution[file].split(from).length !== 2) throw new Error(`Flaw does not apply: ${task.id}: ${bug}`);
    return { bug, names, files: { ...task.solution, [file]: task.solution[file].replace(from, () => to) } };
  }),
}));
