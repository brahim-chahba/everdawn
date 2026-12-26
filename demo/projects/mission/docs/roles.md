# Roles

Every user has a `role`: `admin`, `member` or `viewer`. In the example data Anna and Bo are admins, Milan is a member and Vera is a viewer.

| Action | admin | member | viewer |
|---|---|---|---|
| `projects:read` | yes | yes | yes |
| `projects:write` | yes | yes | no |
| `invoices:read` | yes | yes | no |
| `users:read` | yes | no | no |
| `analytics:read` | yes | no | no |

- `src/roles.js` exports `can(user, action)`, which returns `true` or `false`. An unknown role, an unknown action or a missing user gives `false`.
- `GET /` and `GET /api/projects…` need `projects:read`, `POST /api/projects` needs `projects:write`, `GET /api/invoices` needs `invoices:read`, `GET /api/users` needs `users:read`.
- Without a valid session the answer is 401. With a session but without the right it is 403.
- The role in the store decides. Nothing in a request can change it.
