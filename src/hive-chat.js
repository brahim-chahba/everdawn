import { gh } from "./deliver.js";
import { ago, fingerprint, githubSlug, openHive } from "./hive.js";
import { c, clean, wrap } from "./screen.js";
import { git } from "./workspace.js";

const HELP = [
  ["", "who does what, the rules, and what needs attention"],
  ["create", "start a hive for this project; you decide about its rules"],
  ["invite <GitHub name>", "give somebody access and show what they have to type"],
  ["join [name]", "join the hive of this project"],
  ["plan <goal>", "the AI splits a goal into tasks, you approve them"],
  ["task <text>", "add a task yourself; end with \"after 1,2\" if it has to wait"],
  ["work <number>", "take a task and let your AI do it"],
  ["claim <number>", "take a task to do it yourself"],
  ["done <number> [note]", "finished; the note tells the others what they can use"],
  ["free <number>", "give a task back"],
  ["rule <text>", "propose how the team builds things"],
  ["vote <number> yes|no", "your opinion about a proposed rule"],
  ["approve <number> [no]", "the creator decides about a rule"],
  ["check", "put everybody's unfinished work together and run the tests"],
  ["fix <name|main>", "let your AI fit your work to somebody else's"],
  ["leave", "leave the hive"],
  ["remove <name>", "the creator removes somebody"],
];
const number = (text) => { const value = Number(/^#?(\d+)$/.exec(text ?? "")?.[1]); if (!value) throw new Error("Add the number, for example 3; /hive shows the numbers"); return value; };
const slugged = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 39);
const short = (text, max = 90) => { const line = clean(text).replace(/\s+/g, " "); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };
// The lines of a test output that say what went wrong; if none do, its end.
export const essence = (output) => {
  const lines = output.split("\n").map((line) => line.replace(/^[#\s]+/, "")).filter((line) => /^not ok|^✖|\w*Error\b.*:|^(expected|actual):|^FAIL|^Not installed/.test(line));
  return lines.length ? [...new Set(lines)].slice(0, 6).join("\n") : output.slice(-600);
};

// The chat's side of a hive. The rest comes from the chat: say, ask, request (let the AI work), plan (split a goal),
// command (the tests), current (the AI's session, if there is one), renew (the next request starts a new session).
export async function hiveChat(project, home, { say, ask, request, plan, command, current, renew }) {
  const hive = await openHive(project, home);
  let view;
  let lastSummary = "";
  const yes = async (question) => /^y(es)?$/i.test(await ask(`  ${question} [y/N] `) ?? "");
  const look = async () => { view = await hive.look(); if (view.offline) say(c.warn(`  No connection to the hive, this is the last known state: ${clean(view.offline)}`)); return view; };
  const joined = async () => { await look(); if (!view.me) throw new Error(view.state.creator ? "You are not in this hive yet; join it with /hive join" : "This project has no hive yet; start one with /hive create"); return view; };

  async function myName(given) {
    if (given) return given.toLowerCase();
    const login = githubSlug(hive.url) ? await gh(["api", "user", "--jq", ".login"]).catch(() => "") : "";
    const name = slugged(login || await git(project, ["config", "user.name"], false));
    if (!name) throw new Error("Add a name: /hive join ana");
    return name;
  }

  function show({ state, me, live, behind, ignored }) {
    say(`  ${c.white("Hive")} ${[...state.members].map(([name]) => `${name}${name === state.creator ? c.dim(" (creator)") : ""}${name === me ? c.dim(" (you)") : ""}`).join(", ")}`);
    if (ignored) say(c.warn(`  ${ignored} entr${ignored > 1 ? "ies" : "y"} in the log broke the rules or had a wrong signature, and ${ignored > 1 ? "were" : "was"} ignored`));
    if (state.tasks.length) say(`\n  ${c.light("Tasks")}`);
    for (const task of state.tasks) {
      const waits = task.status === "open" ? task.needs.filter((id) => state.tasks[id - 1].status !== "done") : [];
      const status = task.status === "done" ? c.good(`done by ${task.owner}`) : task.status === "taken" ? c.sky(`${task.owner}, ${ago(task.touched)}`) : c.dim(waits.length ? `waits for ${waits.join(", ")}` : "free");
      say(`  ${String(task.id).padStart(3)}  ${short(task.text, 70).padEnd(40)}  ${status}`);
    }
    if (state.rules.length) say(`\n  ${c.light("Rules")}`);
    for (const rule of state.rules.filter(({ status }) => status !== "rejected")) {
      const votes = [...rule.votes].filter(([name]) => state.members.has(name));
      say(`  ${String(rule.id).padStart(3)}  ${short(rule.text, 300)}  ${rule.status === "approved" ? c.good("agreed") : c.warn(`proposed by ${rule.by}: ${votes.filter(([, vote]) => vote).length} yes, ${votes.filter(([, vote]) => !vote).length} no`)}`);
    }
    const busy = live.filter(({ files }) => files.length);
    if (busy.length) say(`\n  ${c.light("Being changed now")}`);
    for (const { name, files, time, commit } of busy) say(`  ${name.padEnd(12)} ${files.slice(0, 5).map((file) => short(file, 60)).join(", ")}${files.length > 5 ? ` and ${files.length - 5} more` : ""}  ${c.dim(`${ago(time)}${commit ? "" : ", names only"}`)}`);
    if (behind) say(c.warn(`\n  The main branch has ${behind} newer commit${behind > 1 ? "s" : ""}. Bring them in with git pull.`));
    if (!state.tasks.length) say(c.dim("  No tasks yet: /hive plan <goal> or /hive task <text>"));
  }

  // Shares my changes and looks for trouble with main and with everybody.
  async function inspect() {
    const own = await hive.mine(view, current());
    if (own?.clash) say(c.warn("  Your files and the AI's copy changed the same lines, so only your files were compared. /new starts a fresh copy from your last commit."));
    const shared = await hive.share(view, own);
    if (shared.skipped) say(c.warn(`  Your changes were not shared with the team: ${clean(shared.skipped)}`));
    const results = await hive.check(view, own, command(), { onStart: (name) => say(c.dim(`  Testing your work together with ${name === "main" ? "the main branch" : `${name}'s`} …`)) });
    for (const { with: other, kind, files, output } of results) {
      const whose = other === "main" ? "The main branch" : other;
      const list = files.slice(0, 6).map(clean).join(", ");
      if (kind === "lines") say(c.bad(`  ✖ ${whose} and you changed the same lines: ${list}`));
      if (kind === "files") say(c.warn(`  ! ${whose} is changing the same files: ${list}. Talk to each other; the code is not shared, so it could not be compared.`));
      if (kind === "tests") say(`${c.bad(`  ✖ Your work and ${other === "main" ? "the main branch" : `${other}'s`} pass the tests alone, but fail together:`)}\n${c.dim(wrap(essence(clean(output)), "    "))}`);
      if (kind === "theirs") say(c.dim(`  ${whose} does not pass the tests on its own yet, so nothing can be said about the combination.`));
      if (["lines", "tests"].includes(kind)) say(c.dim(`    /hive fix ${other} lets your AI fit your work to it. ${other === "main" ? "" : `${other} sees this warning with their next request or /hive check.`}`));
    }
    if (results.some(({ kind }) => kind === "own")) say(c.warn("  Your own changes do not pass the tests yet, so nothing can be said about the combination."));
    return results;
  }

  // The AI works on a copy of the last commit. Before a team task, makes sure that this copy is not an outdated one.
  async function freshCopy() {
    const own = await hive.mine(view, current());
    if (!own || (current() && own.session === own.tree)) return true;
    if (own.tree !== own.head) return false;
    renew();
    return true;
  }
  const BEHIND = "Your project has changes that the AI's copy does not have, because it starts from your last commit";

  async function take(text) {
    await joined();
    const id = number(text);
    const task = view.state.tasks[id - 1];
    if (!task) throw new Error(`There is no task ${id}`);
    if (!(task.owner === view.me && task.status === "taken")) await hive.add({ type: "claim", task: id });
    say(c.good(`  ✔ Task ${id} is yours`));
    return task;
  }

  const actions = {
    async ""() {
      await look();
      if (!view.state.creator) { say("  This project has no hive yet. A hive lets several people work on it at the same time, each with their own AI.\n"); actions.help(); return; }
      show(view);
      if (!view.me) say(c.dim("\n  You are not in it yet: /hive join"));
    },
    help() { for (const [name, text] of HELP) say(`  ${c.sky(`/hive ${name}`.padEnd(30))} ${c.dim(text)}`); },
    async create(text) {
      const [name] = text.split(/\s+/).filter(Boolean);
      await look();
      if (view.state.creator) throw new Error("This project has a hive already; use /hive join");
      if (!view.main) throw new Error("Push your main branch first, so that everybody starts from the same version");
      const visible = await hive.visibility();
      let share = ["private", "internal"].includes(visible) ? "code" : "names";
      if (visible === "public") say("  This repository is public, so the team sees only which files and functions you are changing, not the unfinished code.\n  Tasks, rules and names of a hive can be read by anyone here.");
      else if (share === "code") say("  This repository is private. Teammates see your unfinished code, so that Everdawn can test everybody's work together.");
      else if (!githubSlug(hive.url)) share = await yes("Is this repository private, and may the team see unfinished code? It is needed to test everybody's work together.") ? "code" : "names";
      const by = await myName(name);
      if (!await yes(`Start the hive as ${by}? This adds the team's log to ${clean(hive.url.replace(/\/\/[^@/]*@/, "//"))}.`)) return;
      await hive.add({ type: "create", by, key: hive.key, share });
      say(c.good("  ✔ Your hive is ready"));
      say(c.dim("  /hive invite <GitHub name> brings somebody in, /hive plan <goal> splits the work."));
    },
    async invite(text) {
      await joined();
      const slug = githubSlug(hive.url);
      const person = text.replace(/^@/, "");
      if (slug) {
        if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(person)) throw new Error("Add the person's GitHub name: /hive invite octocat");
        if (!await yes(`Give ${person} the right to change the repository ${slug}, and let GitHub send the invitation?`)) return;
        const answer = await gh(["api", "--method", "PUT", `repos/${slug}/collaborators/${person}`]);
        say(c.good(answer ? `  ✔ GitHub invited ${person}` : `  ✔ ${person} has access already`));
      } else say("  Give the person the right to push to this repository on your git server.");
      say(`  Send them this:\n\n    npm install -g github:brahim-chahba/everdawn\n    everdawn join ${slug ?? "<folder of their clone>"}\n\n  The hive was created by ${view.state.creator}, key ${fingerprint(view.state.members.get(view.state.creator).key)}. They should see the same key.`);
    },
    async join(text) {
      await look();
      if (!view.state.creator) throw new Error("This project has no hive yet; start one with /hive create");
      if (!view.me) {
        const by = await myName(text);
        say(`  This hive was created by ${view.state.creator}, key ${fingerprint(view.state.members.get(view.state.creator).key)}. ${view.state.share === "code" ? "Members see each other's unfinished code." : "Members see which files the others are changing."}`);
        if (!await yes(`Join as ${by}?`)) return;
        await hive.add({ type: "join", by, key: hive.key });
        say(c.good(`  ✔ Welcome, ${by}\n`));
      }
      show(await look());
    },
    async plan(text) {
      if (!text) throw new Error("Add the goal: /hive plan a shop where customers can order and pay");
      await joined();
      if (view.me !== view.state.creator) throw new Error(`${view.state.creator} plans for the team; you can add a task with /hive task <text>`);
      await freshCopy();
      const parts = await plan(text, view);
      if (!parts) return;
      say();
      for (const [index, part] of parts.entries()) say(`${wrap(`${index + 1}. ${clean(part.text)}`, "  ")}\n${c.dim(`     files: ${part.files.map(clean).join(", ")}${part.after.length ? `   waits for ${part.after.join(", ")}` : ""}`)}`);
      say();
      if (!await yes(`Give these ${parts.length} tasks to the team?`)) { say(c.dim("  Nothing was added.")); return; }
      await hive.add({ type: "tasks", tasks: parts.map(({ text: words, files, after }) => ({ text: words, files, after })) });
      show(await look());
    },
    async task(text) {
      const [, words, after] = /^([^]*?)(?:\s+after\s+([\d,\s]+))?$/.exec(text);
      const state = await hive.add({ type: "tasks", tasks: [{ text: words, needs: after ? after.split(/[\s,]+/).filter(Boolean).map(Number) : [] }] });
      say(c.good(`  ✔ Task ${state.tasks.length} added`));
    },
    async claim(text) { say(wrap(clean((await take(text)).text))); },
    async work(text) {
      await joined();
      const task = view.state.tasks[number(text) - 1];
      if (!task) throw new Error(`There is no task ${text}`);
      // From here on it is a task for the agent, so the owner of this computer reads it first.
      say(`${wrap(clean(task.text))}\n${c.dim(`  written by ${task.by}`)}`);
      if (task.by !== view.me && !await yes("Give this task to your AI?")) return;
      if (!await freshCopy() && !await yes(`${BEHIND}. Go on without them?`)) return;
      await take(text);
      await request(task.text);
      say(c.dim(`  When it is merged or ready for the others: /hive done ${task.id}`));
    },
    async done(text) {
      const [, id, note] = /^(\S*)\s*([^]*)$/.exec(text);
      const task = number(id);
      const words = (note || lastSummary).slice(0, 1000) || await ask("  What can the others use now, in one sentence? ");
      if (!note && lastSummary) say(c.dim(wrap(`The team will read: ${clean(words)}`)));
      await hive.add({ type: "done", task, note: words ?? "" });
      say(c.good(`  ✔ Task ${task} is done`));
    },
    async free(text) { await hive.add({ type: "free", task: number(text) }); say(c.good("  ✔ The task is free again")); },
    async rule(text) {
      const state = await hive.add({ type: "rule", text });
      const rule = state.rules.at(-1);
      say(c.good(`  ✔ Rule ${rule.id} is ${rule.status}`) + (rule.status === "proposed" ? c.dim(`   everybody can vote: /hive vote ${rule.id} yes; ${state.creator} decides`) : ""));
    },
    async vote(text) {
      const [id, answer] = text.split(/\s+/);
      if (!/^(yes|no)$/i.test(answer ?? "")) throw new Error("Say yes or no: /hive vote 2 yes");
      await hive.add({ type: "vote", rule: number(id), yes: /^yes$/i.test(answer) });
      say(c.good("  ✔ Your vote counts"));
    },
    async approve(text) {
      const [id, answer = "yes"] = text.split(/\s+/);
      if (!/^(yes|no)$/i.test(answer)) throw new Error("Say /hive approve 2, or /hive approve 2 no");
      await hive.add({ type: "approve", rule: number(id), yes: /^yes$/i.test(answer) });
      say(c.good(`  ✔ Rule ${number(id)} is ${/^yes$/i.test(answer) ? "agreed" : "rejected"}`));
    },
    async check() {
      await joined();
      if (!(await inspect()).some(({ kind }) => kind !== "fine")) say(c.good("  ✔ Nothing found between your work and the others'"));
      if (!command()) say(c.dim("  No tests ran, because this project names no test command: /tests <command>"));
    },
    async fix(text) {
      await joined();
      const name = text.toLowerCase();
      const diff = await hive.changesOf(view, name);
      if (!diff) throw new Error(`There is no unfinished work of "${clean(text)}" that can be read. Use a name from /hive, or main`);
      if (!await freshCopy()) throw new Error(`${BEHIND}. Use /apply if something waits there, commit, then try again`);
      await request(`My unfinished changes and the work of ${name === "main" ? "the team's main branch" : `my teammate ${name}`} do not fit together: both change the same lines, or the tests fail once both are combined. That work is shown in the team block and is not in this copy. Adapt only my changes, so that both keep doing what they are meant to do and can be merged without conflicts.`, { name, diff });
    },
    async leave() {
      await joined();
      if (!await yes("Leave this hive? Your tasks become free.")) return;
      const { me } = view;
      await hive.add({ type: "remove", who: me });
      await hive.stopSharing(me);
      say("  You left the hive.");
    },
    async remove(text) {
      await joined();
      const who = text.toLowerCase();
      if (!view.state.members.has(who)) throw new Error(`${clean(text)} is not in this hive`);
      if (!await yes(`Remove ${who} from the hive?`)) return;
      await hive.add({ type: "remove", who });
      say(c.good(`  ✔ ${who} is removed`) + c.dim("   The right to push stays until you take it away on the git server."));
    },
  };

  return {
    async run(text) {
      const [, name, rest] = /^(\S*)\s*([^]*)$/.exec(text);
      if (!Object.hasOwn(actions, name)) throw new Error(`There is no /hive ${clean(name)}; /hive help lists everything`);
      await actions[name](rest.trim());
    },
    // Before the AI starts: what it should know about the team. Only for projects whose hive was used here before.
    async before(focus) {
      if (!hive.known()) return undefined;
      await look();
      if (!view.me) return undefined;
      if (view.behind) say(c.warn(`  The main branch has ${view.behind} newer commit${view.behind > 1 ? "s" : ""}; your AI works without them until you bring them in with git pull.`));
      return { state: view.state, me: view.me, live: view.live, behind: view.behind, focus };
    },
    async after(summary) {
      lastSummary = summary ?? "";
      if (!hive.known() || !view?.me) return;
      await look();
      await inspect();
    },
  };
}
export const HIVE_VALUES = HELP.map(([name, text]) => [name.replace(/[<[].*/, ""), text, name]);
