import { c, wrap } from "./screen.js";

// Every command: what follows it, one line about it, and for /help <command> examples and what else to know.
export const COMMANDS = {
  help: ["[command or topic]", "how to use Everdawn", ["/help install", "/help permissions"]],
  open: ["<owner/name, address or folder>", "work on another project; downloads it from GitHub if needed", ["/open express/express", "/open ~/projects/shop"]],
  create: ["<folder>", "start a new, empty project on this computer", ["/create ~/projects/my-app"]],
  ask: ["<question>", "ask about the project; nothing is changed", ["/ask how are prices calculated?"], "The AI can only read while it answers."],
  mode: ["[solo|review|team|parallel]", "how many agents work, and who checks", ["/mode review", "/mode team"], "Solo is the cheapest and checks nothing. Review runs your tests and a fresh reviewer. Team adds a planner and a tester. Parallel splits large work over up to 3 writers."],
  model: ["[provider:model]", "which AI does the work", ["/model claude:claude-sonnet-5-5", "/model codex"]],
  hive: ["[command]", "work on this project with other people", ["/hive create", "/hive status", "/hive check"], "Everybody uses their own AI. Everdawn notices when two people do the same thing or break each other's work."],
  critic: ["[provider:model|off]", "which AI checks the finished work, by running it", ["/critic codex", "/critic off"], "Another AI than the writer sees other mistakes. Its use counts on that account."],
  login: ["[claude|codex]", "sign in to that AI", ["/login claude"]],
  tests: ["[command]", "the command that must pass, for example npm test", ["/tests npm run check", "/tests none"], "Everdawn finds it for most npm, Go, Rust and pytest projects."],
  install: ["[names] [--dev] [--in folder]", "add packages, checked first; without names, what the project lists", ["/install zod", "/install vitest --dev", "/install httpx==0.28.1", "/install github.com/google/uuid", "/install serde --in crates/api", "/install"], "For npm, pip, Go and Cargo. Everdawn looks at the age, the use and the known problems of a package and of everything that comes with it. Malicious and invented packages are refused. Programs inside a package do not run during the installation. The packages belong to this session; the lists reach your project with /apply."],
  auto: ["[on|off] or [install|apply] [on|off]", "what Everdawn may do without asking you", ["/auto", "/auto install on", "/auto apply on", "/auto off"], "Install: packages without any concern. Apply: work that passed its checks, if it deletes nothing and touches no file that programs run or obey by themselves. Everything else still asks. It counts for this project only, and only you can change it: the setting is outside the project, where no AI can write."],
  issue: ["<address, number or file>", "solve an issue and prepare a branch", ["/issue 12", "/issue notes/bug.md"]],
  diff: ["", "what changed so far", []],
  apply: ["", "put the changes into your project's files", [], "Nothing is committed. /undo takes it back."],
  branch: ["[name]", "put the changes on a new branch of your project", ["/branch fix-prices"]],
  pr: ["", "push that branch and open a pull request on GitHub", [], "Only for checked work. It always asks, also with /auto on."],
  undo: ["", "throw all changes of this session away, also applied ones", []],
  demo: ["<name>", "show what Everdawn can do, on example projects", ["/demo escape"]],
  watch: ["", "open Mission Control in the browser", []],
  runs: ["", "earlier sessions of this project", []],
  resume: ["<number>", "continue an earlier session", ["/resume 2"], "The numbers are in /runs."],
  new: ["", "start a new session from the project's last commit", []],
  exit: ["", "leave", []],
};

const GROUPS = {
  "Choose a project": ["open", "create"],
  "Work with the AI": ["ask", "issue", "mode", "model", "critic", "login", "tests"],
  "Packages and permissions": ["install", "auto"],
  "Use the result": ["diff", "apply", "branch", "pr", "undo"],
  "Sessions": ["watch", "runs", "resume", "new", "demo", "help", "exit"],
  "Other people": ["hive"],
};

export const TOPICS = {
  start: ["your first change, step by step", [
    "1. Describe the change in your own words, for example: add a search field to the product page.",
    "2. Watch the agents. Ctrl+C stops them; what is done stays.",
    "3. /diff shows what changed. Say what should be different, as often as you like.",
    "4. /apply puts it into your files, or /branch makes a branch, or /pr opens a pull request.",
    "5. /undo takes everything back.",
    "The agents start from your last commit, so commit your own work first.",
  ]],
  safety: ["what the AI can and cannot do", [
    "It works on a private copy. Your files change only with /apply, /branch, /pr, or the rule /auto apply.",
    "Its commands run in a sandbox: no internet, no other folders, none of your keys.",
    "Every action passes fixed rules before it happens and is written to a log that shows later changes.",
    "The sandbox shares the kernel of your computer. For code from an enemy, use a virtual machine.",
  ]],
  packages: ["packages your project needs", [
    "What you installed already is there for the AI, read-only: node_modules, Python environments, Go modules and Cargo crates.",
    "/install adds a package. The AI can ask for one too, and then you decide, or your rule does.",
    "With pnpm, yarn, bun, uv or Poetry you install yourself; Everdawn shows the command.",
  ]],
  permissions: ["what happens without a question", [
    "Without rules, Everdawn asks before each installation and before your files change.",
    "/auto install on: packages that are at least 90 days old, in a version at least 7 days old, used at least 10,000 times a week where that is counted, and without a known problem. Ten in one session, then it asks again.",
    "/auto apply on: work that passed its checks goes into your files.",
    "Never without a question: a pull request, a package with a concern, unchecked work, deleted files, and files that programs run or obey by themselves.",
    "/auto shows the rules and the packages you approved. /auto off removes both.",
  ]],
  problems: ["when something does not work", [
    "The tests cannot run: look with /tests. If packages are missing, type /install.",
    "The AI does not see a change of yours: commit it, then type /new.",
    "\"The changes do not fit your files\": you changed the same lines. Use /branch and merge.",
    "The sandbox does not start: leave with /exit and type everdawn doctor.",
  ]],
};

export function help(subject = "") {
  const name = subject.trim().replace(/^\//, "").toLowerCase();
  if (!name) {
    const lines = Object.entries(GROUPS).flatMap(([title, names]) => [`  ${c.white(title)}`, ...names.map((one) => { const [args, text] = COMMANDS[one]; return `    ${c.sky(`/${one}`.padEnd(9))} ${c.light(args.padEnd(38))} ${c.dim(text)}`; }), ""]);
    return [...lines, `  ${c.white("Learn more")}`, ...Object.entries(TOPICS).map(([one, [text]]) => `    ${c.sky(`/help ${one}`.padEnd(18))} ${c.dim(text)}`), `    ${c.sky("/help install".padEnd(18))} ${c.dim("one command, with examples; works for each")}`].join("\n");
  }
  if (Object.hasOwn(TOPICS, name)) return [`  ${c.white(TOPICS[name][0].replace(/^./, (letter) => letter.toUpperCase()))}`, ...TOPICS[name][1].map((line) => wrap(line, "    "))].join("\n");
  if (Object.hasOwn(COMMANDS, name)) {
    const [args, text, examples, more] = COMMANDS[name];
    return [`  ${c.sky(`/${name}`)} ${c.light(args)}`, wrap(text.replace(/^./, (letter) => letter.toUpperCase()), "    "), ...(more ? ["", wrap(more, "    ")] : []), ...(examples.length ? ["", ...examples.map((line) => `    ${c.light(line)}`)] : [])].join("\n");
  }
  throw new Error(`There is no help about "${name.slice(0, 40)}". Topics: ${Object.keys(TOPICS).join(", ")}; or name a command`);
}
