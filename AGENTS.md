# Instructions for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: it has the map of the code and the rules.

- Make the smallest complete change. Add no dependency, option or abstraction that nobody asked for.
- Run `npm run check && npm test` before you say that you are done, and report failures as they are.
- Never weaken a test, the gate or the sandbox to make something pass.
- Tests must not call a real AI. Live runs cost tokens, so ask first.
- Work on a branch and open a pull request.
