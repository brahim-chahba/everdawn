# Conventions

- Errors are thrown only with fail(code, message) from src/errors.js. Every code is listed in CODES there and in the table in docs/errors.md.
- src/index.js exports every function that shop code may use.
- A function never modifies its arguments. A call that throws leaves everything as it was.
- Every visible change gets a line under "Unreleased" in CHANGELOG.md.
- No dependencies. Tests are plain scripts in test/, run with `node test/<name>.test.js`.
