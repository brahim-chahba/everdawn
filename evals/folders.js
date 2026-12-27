import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

function readTree(directory) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(files.map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(directory, file).split(path.sep).join("/"), readFileSync(file, "utf8")];
  }).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Reads a set of tasks that live in folders: task.txt, before/ (what the agent gets), after/ (the files a
// correct solution changes) and accept.js (the hidden check). `flaws` has known mistakes for some of them.
export function readSet(set, flaws = {}) {
  const root = path.join(import.meta.dirname, set);
  return readdirSync(root).sort().map((name) => {
    const directory = path.join(root, name);
    const files = readTree(path.join(directory, "before"));
    const solution = Object.fromEntries(Object.entries(readTree(path.join(directory, "after"))).filter(([file, text]) => files[file] !== text));
    return {
      id: `${set}-${name}`,
      task: readFileSync(path.join(directory, "task.txt"), "utf8").trim(),
      maxSteps: 40,
      files,
      accept: readFileSync(path.join(directory, "accept.js"), "utf8"),
      solution,
      flawed: (flaws[name] ?? []).map(({ bug, names, file, from, to }) => {
        const text = solution[file] ?? files[file];
        if (text.split(from).length !== 2) throw new Error(`Flaw does not apply: ${name}: ${bug}`);
        return { bug, names, files: { ...solution, [file]: text.replace(from, () => to) } };
      }),
    };
  });
}
