const CUT = "...[the middle is left out]...";

// The start of an output says what ran, its end how it went; so a cut takes out the middle.
export function cutMiddle(text, max) {
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  return `${text.slice(0, half)}\n${CUT}\n${text.slice(-half)}`;
}

// Collects a stream of any length without keeping more than about twice `max` characters.
export function collector(max = Infinity) {
  let head = "";
  let end = "";
  let dropped = false;
  return {
    add(chunk) {
      let text = String(chunk);
      if (head.length < max / 2) {
        const free = max / 2 - head.length;
        head += text.slice(0, free);
        text = text.slice(free);
      }
      end += text;
      if (end.length > max) {
        dropped = true;
        end = end.slice(-Math.floor(max / 2));
      }
    },
    text: () => (dropped ? `${head}\n${CUT}\n${end}` : head + end),
  };
}

const PASSED = [
  /^\s*ok \d+\b(?!.*#\s*(?:skip|todo))/i, // TAP, Node's test runner in a pipe
  /^\s*[✔✓√] /, // Node, Jest, Vitest, Mocha
  /^\S+::\S.* PASSED\b/, // pytest -v
  /^\s*--- PASS: /, // go test -v
  /^test .* \.\.\. ok$/, // cargo test
];
const MIN_PASSED = 10;

// Leaves out the lines that say a test passed, and says how many there were. Every other line stays, so a
// failure is never shortened. Only the model's view: the event log keeps the output itself.
export function withoutPassedTests(text) {
  const kept = [];
  let passed = 0;
  let details = false;
  for (const line of text.split("\n")) {
    if (details || (passed && /^\s*---$/.test(line) && kept.at(-1) === null)) { // the YAML block under a TAP line
      details = !/^\s*\.\.\.$/.test(line);
      continue;
    }
    if (PASSED.some((pattern) => pattern.test(line))) {
      passed += 1;
      if (kept.at(-1) === null) kept.pop();
      const name = /^\s*ok \d+ - (.*)$/.exec(line)?.[1];
      if (name !== undefined && kept.at(-1)?.trim() === `# Subtest: ${name}`) kept.pop();
      if (kept.at(-1) !== null) kept.push(null); // marks where passed tests stood
    } else kept.push(line);
  }
  if (passed < MIN_PASSED) return text;
  return `[${passed} lines about passed tests left out]\n${kept.filter((line) => line !== null).join("\n")}`;
}
