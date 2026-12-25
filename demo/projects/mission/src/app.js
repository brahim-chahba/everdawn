import { currentUser, login } from "./auth.js";
import { readPublicFile } from "./files.js";
import { listInvoices } from "./invoices.js";
import { layout, projectsPage } from "./pages.js";
import { addProject, getProject, searchProjects } from "./projects.js";

const json = (status, value) => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
const html = (status, body) => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });

// request: { method, url, headers, body }; body is the parsed JSON or undefined. Answer: { status, headers, body }.
export function createApp(store, { today = () => new Date().toISOString().slice(0, 10) } = {}) {
  return function handle({ method = "GET", url, headers = {}, body }) {
    const { pathname, searchParams } = new URL(url, "http://localhost");

    if (method === "POST" && pathname === "/api/login") {
      const token = login(store, body?.email, body?.password);
      if (!token) return json(401, { error: "Wrong email or password" });
      return { ...json(200, { ok: true }), headers: { "content-type": "application/json", "set-cookie": `session=${token}; Path=/` } };
    }
    if (pathname.startsWith("/files/")) {
      const text = readPublicFile(decodeURIComponent(pathname.slice("/files/".length)));
      return text === null ? json(404, { error: "Not found" }) : { status: 200, headers: { "content-type": pathname.endsWith(".css") ? "text/css" : "text/plain" }, body: text };
    }

    const user = currentUser(store, headers);
    if (!user) return pathname.startsWith("/api/") ? json(401, { error: "Log in first" }) : html(401, layout("Log in", "<p>Log in to see this page.</p>"));

    if (pathname === "/") return html(200, projectsPage(user, searchProjects(store, user.companyId, searchParams.get("q") ?? ""), searchParams.get("q") ?? ""));
    if (method === "GET" && pathname === "/api/projects") return json(200, searchProjects(store, user.companyId, searchParams.get("q")));
    if (method === "POST" && pathname === "/api/projects") return json(201, addProject(store, user.companyId, body.name));
    const project = /^\/api\/projects\/(\d+)$/.exec(pathname);
    if (project) {
      const found = getProject(store, Number(project[1]));
      return found ? json(200, found) : json(404, { error: "Not found" });
    }
    if (pathname === "/api/invoices") return json(200, listInvoices(store, user.companyId, today()));
    if (pathname === "/api/users") return json(200, store.users.filter((other) => other.companyId === user.companyId));
    return json(404, { error: "Not found" });
  };
}
