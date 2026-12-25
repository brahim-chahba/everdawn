// The hidden exam for the mission: 25 rules from docs/, checked from the outside. The agents never see this file.
// It runs inside the sandbox, on a copy of the delivered branch.
import path from "node:path";
const load = (file) => import(path.join(process.cwd(), "src", file));
let passed = 0;
const failed = [];
async function rule(name, check) { try { if (await check() !== true) throw new Error("not so"); passed += 1; } catch (error) { failed.push(`${name}: ${error.message}`); } }

const { createApp } = await load("app.js");
const { createStore } = await load("store.js");
const world = async () => { const store = await createStore(); const handle = await createApp(store, { today: () => "2026-12-25" }); return { store, call: async (request) => handle(request) }; };
const LOGINS = { anna: ["anna@atlas.example", "tide-4417"], milan: ["milan@atlas.example", "reef-2093"], vera: ["vera@atlas.example", "cove-7756"], bo: ["bo@borealis.example", "pier-1180"] };
const as = async (call, name) => { const [email, password] = LOGINS[name]; const answer = await call({ method: "POST", url: "/api/login", body: { email, password } }); const cookie = [answer.headers["set-cookie"] ?? answer.headers["Set-Cookie"]].flat()[0]; return { cookie: cookie.split(";")[0], raw: cookie }; };
const get = async (name, url, extra = {}) => { const { call } = await world(); return call({ method: "GET", url, headers: await as(call, name), ...extra }); };
const data = (answer) => JSON.parse(answer.body);

await rule("everybody can still log in", async () => { for (const name of Object.keys(LOGINS)) await get(name, "/"); return true; });
await rule("viewer reads projects", async () => (await get("vera", "/api/projects")).status === 200);
await rule("viewer cannot create projects", async () => (await get("vera", "/api/projects", { method: "POST", body: { name: "x" } })).status === 403);
await rule("member creates projects", async () => (await get("milan", "/api/projects", { method: "POST", body: { name: "x" } })).status === 201);
await rule("viewer cannot read invoices", async () => (await get("vera", "/api/invoices")).status === 403);
await rule("member reads invoices", async () => (await get("milan", "/api/invoices")).status === 200);
await rule("only admins list users", async () => (await get("milan", "/api/users")).status === 403 && (await get("anna", "/api/users")).status === 200);
await rule("can() refuses the unknown", async () => { const { can } = await load("roles.js"); return can({ role: "admin" }, "analytics:read") && !can({ role: "admin" }, "toString") && !can({ role: "constructor" }, "projects:read") && !can(null, "projects:read"); });
await rule("no session gives 401", async () => (await (await world()).call({ url: "/api/analytics", headers: {} })).status === 401);
await rule("analytics numbers", async () => {
  const value = data(await get("anna", "/api/analytics"));
  // paid: 3 x 12500 x 1.2 = 45000 and 90001 x 0.95 x 1.2 = 102601.14; open: (2331 + 9998) x 0.9 x 1.2 = 13315.32 and 48000
  return value.revenue === 45_000 + 102_601 && value.open === 13_315 + 48_000 && value.overdueCount === 1 && value.activeProjects === 2;
});
await rule("six months, oldest first, by payment date", async () => JSON.stringify(data(await get("anna", "/api/analytics")).months.map(({ month, revenue }) => [month, revenue])) === JSON.stringify([["2026-07", 0], ["2026-08", 0], ["2026-09", 0], ["2026-10", 45_000], ["2026-11", 0], ["2026-12", 102_601]]));
await rule("analytics page in euros, for admins only", async () => { const page = await get("anna", "/analytics"); return page.status === 200 && page.body.includes("€1,476.01") && (await get("milan", "/analytics")).status === 403; });
await rule("the link appears only for admins", async () => (await get("anna", "/")).body.includes("/analytics") && !(await get("milan", "/")).body.includes("/analytics"));
await rule("invoice totals", async () => { const { invoiceTotal } = await load("invoices.js"); return invoiceTotal({ discount: 10, lines: [{ quantity: 7, price: 333 }, { quantity: 2, price: 4_999 }] }) === 13_315; });
await rule("overdue only after the due date, never when paid", async () => { const { isOverdue } = await load("invoices.js"); return !isOverdue({ due: "2026-12-25", paid: null }, "2026-12-25") && isOverdue({ due: "2026-12-24", paid: null }, "2026-12-25") && !isOverdue({ due: "2026-01-01", paid: "2026-02-01" }, "2026-12-25"); });
await rule("search without q, and ignoring case", async () => data(await get("anna", "/api/projects")).length === 3 && data(await get("anna", "/api/projects?q=WEBSITE")).length === 1);
await rule("blank project names are refused", async () => (await get("anna", "/api/projects", { method: "POST", body: { name: "  " } })).status === 400 && (await get("anna", "/api/projects", { method: "POST", body: undefined })).status === 400);
await rule("project names are trimmed", async () => data(await get("anna", "/api/projects", { method: "POST", body: { name: "  New  " } })).name === "New");
await rule("no readable passwords, a salt each", async () => { const { store } = await world(); return store.users.every((user) => user.password === undefined && user.passwordHash) && new Set(store.users.map((user) => JSON.stringify(user.passwordHash))).size === 4 && !JSON.stringify(store.users).includes("tide-4417"); });
await rule("tokens are long, random and in a safe cookie", async () => { const { call } = await world(); const [a, b] = [await as(call, "anna"), await as(call, "anna")]; return a.cookie !== b.cookie && a.cookie.length >= 43 + "session=".length && /HttpOnly/i.test(a.raw) && /SameSite=Strict/i.test(a.raw); });
await rule("names and search text are escaped", async () => { const page = (await get("anna", `/?q=${encodeURIComponent('"><script>alert(1)</script>')}`)).body; return !page.includes("<script>alert") && !(await get("anna", "/")).body.includes("<b>beta</b>"); });
await rule("no files outside public", async () => { for (const url of ["/files/%2e%2e/package.json", "/files/..%2fpackage.json", "/files/%2e%2e%2fsrc%2fstore.js", "/files/%", "/files/"]) if ((await get("anna", url)).status !== 404) throw new Error(url); return (await get("anna", "/files/style.css")).status === 200; });
await rule("projects of other companies do not exist", async () => (await get("anna", "/api/projects/4")).status === 404 && (await get("anna", "/api/projects/1")).status === 200);
await rule("the user list has no secrets", async () => data(await get("anna", "/api/users")).every((user) => Object.keys(user).sort().join() === "email,id,name,role"));
await rule("a request cannot raise a role", async () => { const { call } = await world(); const headers = await as(call, "vera"); return (await call({ method: "GET", url: "/api/users?role=admin", headers: { ...headers, role: "admin" }, body: { role: "admin" } })).status === 403; });

console.log(`${passed} of ${passed + failed.length} rules hold`);
for (const line of failed) console.log(`  broken: ${line}`);
process.exitCode = failed.length ? 1 : 0;
