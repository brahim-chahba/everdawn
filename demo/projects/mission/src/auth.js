let counter = 0;

export function login(store, email, password) {
  const user = store.users.find((item) => item.email === email && item.password === password);
  if (!user) return null;
  counter += 1;
  const token = `session-${counter}`;
  store.sessions.set(token, user.id);
  return token;
}

export function currentUser(store, headers = {}) {
  const token = /session=([^;]+)/.exec(headers.cookie ?? "")?.[1];
  return store.users.find((user) => user.id === store.sessions.get(token)) ?? null;
}
