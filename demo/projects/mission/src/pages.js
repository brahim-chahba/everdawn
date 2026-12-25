export function layout(title, body) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="/files/style.css"><nav><a href="/">Projects</a></nav><main><h1>${title}</h1>${body}</main></html>`;
}

export function projectsPage(user, projects, query = "") {
  const list = projects.map((project) => `<li>${project.name} <small>${project.status}</small></li>`).join("");
  return layout(`Projects of ${user.name}`, `<form><input name="q" value="${query}"><button>Search</button></form><ul>${list}</ul>`);
}
