# Packages and permissions

[README](../README.md) · [Commands](commands.md) · [Packages and permissions](packages.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

## What the agents can use

Commands in the sandbox use what you have installed already:

| Language | What they see |
|---|---|
| JavaScript | `node_modules`, also in the folders of a monorepo and from pnpm; `vendor` |
| Python | environments such as `.venv` |
| Go | the module cache and the build cache |
| Rust | the crates and git checkouts of Cargo, and your `target` folder; never `credentials.toml` or your Cargo settings |
| Any | a Node, Python, Go or Rust from a version manager |

- **Your files stay as they are.** What a command writes into these folders lands in memory and is gone afterwards.
- **No internet.** Commands cannot download anything. `/install` can.
- **Servers can be tested.** The sandbox has a `localhost` of its own, which reaches neither your computer nor the internet.

Not supported yet: Yarn Plug'n'Play, and tests that start a browser or a database outside the project. On Linux before 5.11 packages can only be read, which stops Vite.

## Install a package

```text
› /install zod                       the newest version that is at least 7 days old
› /install vitest@4.0.0 --dev        one version, only for development
› /install serde --in crates/api     in a folder of the project
› /install                           everything the project lists, for a fresh download
```

It works for npm, pip, Go and Cargo. If a folder uses more than one, add `--with pip`. With pnpm, Yarn, Bun, uv or Poetry you install yourself; Everdawn shows the command.

The AI can ask for a package too. It only names it. Everdawn checks it, and then you decide, or your rule does.

**What is checked**

| Check | If it fails |
|---|---|
| The name is a name in the public registry, not an address, a folder or an option | refused |
| The package exists. AI models invent names, and attackers register them | refused |
| It is not known to be malicious ([osv.dev](https://osv.dev)) | refused |
| It is at least 90 days old, and the version at least 7 days. Attacks with stolen accounts are mostly found within days | you are asked |
| It is used at least 10,000 times a week (npm, PyPI, crates.io; Go does not count) | you are asked |
| It has no known security problem, and its authors still support it | you are asked |
| The same for everything that comes along with it: malware, security problems, the age of the version (not for Go, which never picks the newest by itself), the source | refused, or you are asked |
| Nobody wrote another new package into the lists. It gets the full check as well | refused, or you are asked |

**How it is installed.** Everdawn writes the command, never the AI. It runs in a sandbox of its own that has the internet, but holds only the lists of packages: not your code, your keys or your `.npmrc`. Programs inside the packages do not run during the installation.

**Where it goes.** The packages belong to this session. The lists (`package.json`, `go.mod` …) change in the agents' copy and reach your project with `/apply`. Then run the command that Everdawn shows, for example `npm install`, to update your own folder. Outside Everdawn that command can run the packages' install programs.

Only the names and versions of packages are sent to the registries and to osv.dev.

## Work without questions

Without rules, Everdawn asks before each installation and before your files change. `/auto` changes that, for one project:

```text
› /auto install on     packages without any concern need no question
› /auto apply on       work that passed its checks goes into your files
› /auto                show the rules, and the packages you approved
› /auto off            always ask again, and forget the approved packages
```

These always ask, or are not done by themselves:

- a pull request
- a package with a concern, and more than 10 packages in one session
- work that was not checked and accepted, so nothing in the mode `solo`
- deleted files
- files that programs run or obey by themselves, such as `.vscode/` or CI
- lists of packages that were changed without `/install`, and build settings such as `build.rs` and `.npmrc`

Fixed rules decide, not another AI, so text in a project cannot talk them into something. The rules are stored outside the project, in Everdawn's folder, which no agent can reach. Every decision is in the log, and `/undo` takes applied changes out of your files again.

## Limits

- The checks know what is public. A new attack that nobody has reported, in a package that is popular and older than a week, passes.
- The code of a package runs when your tests use it: for the agents in the sandbox, for you on your computer.
- Private registries are not supported.
