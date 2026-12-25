export function searchProjects(store, companyId, query) {
  return store.projects.filter((project) => project.companyId === companyId && project.name.includes(query.trim()));
}

export function getProject(store, id) {
  return store.projects.find((project) => project.id === id) ?? null;
}

export function addProject(store, companyId, name) {
  const project = { id: store.projects.length + 1, companyId, name, status: "active" };
  store.projects.push(project);
  return project;
}
