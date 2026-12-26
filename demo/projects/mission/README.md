# Harbor

Harbor lets small companies manage their projects and invoices. Several companies share one server.

- `src/app.js`: `createApp(store, { today })` returns `handle(request)`, which answers one request. It needs no network, so tests call it directly.
- `src/server.js`: connects `handle` to a real HTTP server.
- `src/store.js`: the example data. `src/auth.js`, `src/projects.js`, `src/invoices.js`, `src/files.js`, `src/pages.js`: one job each.
- `docs/`: `roles.md`, `analytics.md`, `bugs.md` and `security.md` are the rules this product must follow.

`npm start` serves http://localhost:3000. `npm test` runs the tests. There are no dependencies.
