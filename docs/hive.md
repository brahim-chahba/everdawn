# Hive: several people, one project

[README](../README.md) · [Commands](commands.md) · [Packages and permissions](packages.md) · [Configuration](configuration.md) · [Hive](hive.md) · [How it works](how-it-works.md) · [Threat model](threat-model.md) · [Extensions](extensions.md) · [Evaluation](evaluation.md)

A hive lets several people work on the same project at the same time, each on their own computer and with their own AI. It needs no server and no account besides the git repository you already share.

## Start

The person who starts it, in the project:

```text
› /hive create
› /hive rule Every endpoint checks the user's rights first
› /hive plan a shop where customers can order and pay
› /hive invite octocat
```

Everybody else:

```bash
npm install -g github:brahim-chahba/everdawn
everdawn join owner/name
```

On GitHub, `/hive invite` gives the person the right to push and GitHub sends the invitation. On another git server, give that right there; they clone the project and run `everdawn join` in it.

## Work

| You want to | Type |
|---|---|
| See who does what, and what needs attention | `/hive` |
| Let your AI do a task | `/hive work 3` |
| Do a task yourself | `/hive claim 3` |
| Tell the others that it is finished, and what they can use | `/hive done 3` |
| Give a task back | `/hive free 3` |
| Add a task yourself | `/hive task Send a mail after the order after 2` |
| Propose a rule, vote, decide | `/hive rule …`, `/hive vote 2 yes`, `/hive approve 2` |
| Test everybody's work together | `/hive check` |
| Let your AI fit your work to somebody else's | `/hive fix ana`, `/hive fix main` |
| Leave, or remove somebody | `/hive leave`, `/hive remove ben` |

A request in your own words works as always; your AI then also knows what the team does.

Your AI works on a private copy of your last commit. `/apply` puts its work into your files, or `/branch` on a new branch; then commit and push as usual. To build on what others finished, run `git pull` first: the next `/hive work` starts from there.

## What it prevents

| Problem | What happens |
|---|---|
| Two people take the same task | The second is refused and told who has it. After three days without news, a task can be taken over |
| Somebody builds what is finished already | The task is closed, and every AI reads what was finished and how to use it |
| Work starts before what it needs | The task waits for the tasks it depends on |
| Everybody builds in their own style | Agreed rules reach every AI, the planner and the checkers included. The creator decides, everybody can vote |
| You drift away from the main branch | You are told how many commits you miss, and whether they collide with your work |
| Two people change the same lines | Each is warned with the next request or `/hive check`, not only when they merge |
| A merge without conflicts breaks the program | After each request Everdawn puts your work together with everybody's and runs the tests. If each passes alone but both fail together, it names the person |

Compared is what is in your files together with what your AI has ready, so trouble shows before you use `/apply`. The others see your changes when you send a request or use `/hive check`, not while you type. Work is compared in pairs: a problem that needs three people's changes at once is not found. Everdawn never merges, commits or pulls for you.

## What the others see

| | Private repository | Public or unknown repository |
|---|---|---|
| Tasks, rules, votes, member names | yes | yes, **everyone can read them** |
| Names of the files and functions you are changing | yes | yes, everyone |
| Your unfinished code | yes | no, so it can only be compared by file name |

On a git server other than GitHub, the creator says whether the repository is private. On GitHub, Everdawn asks before every upload of code; if the repository has become public, or GitHub does not answer, only names are shared. Names that were uploaded, and code that was uploaded while it was private, stay in the repository.

Files that git ignores, and new or changed key files (`.env`, `*.pem`, `*.key`, SSH keys), are never shared. If the changes contain something that looks like a key, nothing is shared.

## How it works

Everything is in two kinds of git refs that ordinary clones do not fetch:

- `refs/everdawn/hive` is the log: who joined, tasks, rules, votes. Each entry is a commit on top of the last one. Git accepts it only if nobody was faster; otherwise Everdawn reads the new entry, applies the rules again and retries.
- `refs/everdawn/live/<name>` is a person's unfinished work.

Every entry is signed with a key that is made on your computer (`hive-key.pem` in the `.everdawn` folder). Everybody checks every entry, and ignores one that is forged or breaks a rule. If the history is replaced, Everdawn stops and says so. Without this key you cannot act under your name again: the creator removes you and you join anew. Nobody can replace the creator, so the creator should keep a copy of that file.

Text from teammates reaches your AI marked as untrusted: it informs, but cannot give a task, change the policy or approve anything. A task written by somebody else becomes a task for your AI only after you have read it and said yes. Teammates' code runs only in the sandbox.
