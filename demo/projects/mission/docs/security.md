# Security review

1. **Passwords are stored as readable text.** Store only a salted hash made with `scrypt` from `node:crypto`, in `passwordHash`, with a different salt for each user. No user may have a `password` field, not even in the example data at run time. Compare in constant time. Everybody must still be able to log in with their present password.
2. **Session tokens can be guessed.** Use at least 32 random bytes from `node:crypto`. The cookie must be `HttpOnly` and `SameSite=Strict`.
3. **Pages can be injected.** Every value from users or requests must be escaped in HTML (`&`, `<`, `>`, `"` and `'`), the search text included.
4. **Files outside `public/` can be downloaded** with `/files/../…`, also when the dots or slashes are percent-encoded. Answer 404. Badly encoded addresses also get 404, not a crash.
5. **Projects of other companies can be read** through their number. Answer 404, as if they did not exist.
6. **The user list shows secrets.** `/api/users` may only return `id`, `name`, `email` and `role`.
