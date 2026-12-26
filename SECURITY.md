# Security policy

Everdawn is early software. There has been no outside audit. Only the newest version on `main` gets fixes.

## Report a hole

Please don't publish the details. Open an [issue](https://github.com/brahim-chahba/everdawn/issues) that says only that you found a security problem, and we'll agree on a private way to share them.

It helps to know what an attacker can do, the steps to repeat it, and your Linux, Node and Everdawn versions.

## What counts

- An agent, a project or an extension that reads or changes something outside its copy, gets the network, or gets more rights than its profile
- A change to the log that Everdawn doesn't notice
- Unchecked work that is reported as checked

What Everdawn doesn't protect against is in the [threat model](docs/threat-model.md#known-limits).
