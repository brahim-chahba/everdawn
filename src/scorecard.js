// Turns scored evaluation attempts into one answer per stage of the agent's work, so a change can be
// judged where it acts: the answer itself, finishing, self-correction, verification, or cost.
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? null : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const round = (value) => Math.round(value * 1000) / 1000;

// 95% Wilson interval: honest about how little a few attempts prove.
export function interval(passed, total) {
  if (total === 0) return null;
  const z = 1.96;
  const rate = passed / total;
  const middle = rate + (z * z) / (2 * total);
  const spread = z * Math.sqrt((rate * (1 - rate)) / total + (z * z) / (4 * total * total));
  const scale = 1 + (z * z) / total;
  return [round(Math.max(0, (middle - spread) / scale)), round(Math.min(1, (middle + spread) / scale))];
}

export function scorecard(results) {
  const solved = results.filter((item) => item.success).length;
  const reviews = results.flatMap((item) => item.reviews ?? []);
  const reviewed = (verdict, correct) => reviews.filter((item) => item.verdict === verdict && item.correct === correct).length;
  const stumbled = results.filter((item) => item.toolErrors + (item.badCalls ?? 0) > 0);
  const tokens = results.reduce((sum, item) => sum + item.tokens, 0);
  return {
    answers: { solved, scored: results.length, rate: results.length ? round(solved / results.length) : null, interval95: interval(solved, results.length) },
    completion: {
      finished: results.filter((item) => item.claimed).length,
      falseSuccess: results.filter((item) => item.claimed && !item.success).length,
      solvedButUnfinished: results.filter((item) => !item.claimed && item.success).length,
    },
    selfCorrection: { attemptsWithErrors: stumbled.length, solvedAnyway: stumbled.filter((item) => item.success).length },
    // Every verdict is checked against the hidden acceptance script for the exact change it judged.
    verification: {
      approvedCorrect: reviewed("accept", true), missedDefects: reviewed("accept", false),
      caughtDefects: reviewed("reject", false), falseAlarms: reviewed("reject", true),
      solvedAfterRepair: results.filter((item) => item.rejections > 0 && item.success).length,
    },
    performance: {
      tokens, tokensPerSolved: solved ? Math.round(tokens / solved) : null,
      medianSteps: median(results.map((item) => item.steps)), medianSeconds: median(results.map((item) => item.seconds)),
    },
  };
}

// Two-sided Fisher exact test on solved/unsolved.
export function fisher(passedA, totalA, passedB, totalB) {
  const factorial = [0];
  for (let n = 1; n <= totalA + totalB; n += 1) factorial[n] = factorial[n - 1] + Math.log(n);
  const choose = (n, k) => factorial[n] - factorial[k] - factorial[n - k];
  const passed = passedA + passedB;
  const chance = (x) => Math.exp(choose(totalA, x) + choose(totalB, passed - x) - choose(totalA + totalB, passed));
  const observed = chance(passedA);
  let sum = 0;
  for (let x = Math.max(0, passed - totalB); x <= Math.min(totalA, passed); x += 1) if (chance(x) <= observed * (1 + 1e-9)) sum += chance(x);
  return Math.min(1, sum);
}

export function compareReports(a, b) {
  const attempts = (report) => report.results.map((item) => `${item.id}#${item.round}`).sort().join();
  const warnings = [];
  if (attempts(a) !== attempts(b)) warnings.push("the reports do not cover the same attempts");
  if (!a.code || a.code !== b.code) warnings.push("the reports come from different versions of the code or tasks");
  const [cardA, cardB] = [scorecard(a.results), scorecard(b.results)];
  const label = (report, card) => ({ provider: report.provider, mode: report.mode, ...(report.verifyProvider ? { verifyProvider: report.verifyProvider } : {}), ...card });
  const tasks = [...new Set([...a.results, ...b.results].map((item) => item.id))];
  const solved = (report, id) => { const items = report.results.filter((item) => item.id === id); return `${items.filter((item) => item.success).length}/${items.length}`; };
  const p = a.results.length && b.results.length ? fisher(cardA.answers.solved, cardA.answers.scored, cardB.answers.solved, cardB.answers.scored) : null;
  return {
    kind: "comparison", a: label(a, cardA), b: label(b, cardB),
    difference: p === null ? null : round(cardB.answers.rate - cardA.answers.rate),
    pValue: p === null ? null : round(p),
    verdict: p === null ? "no data" : p >= 0.05 ? "no reliable difference" : cardB.answers.rate > cardA.answers.rate ? "b solves more" : "a solves more",
    tasks: Object.fromEntries(tasks.map((id) => [id, { a: solved(a, id), b: solved(b, id) }])),
    ...(warnings.length ? { warnings } : {}),
  };
}
