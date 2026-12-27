import { readSet } from "./folders.js";

// The hardest tasks: a report that names the wrong cause, rules that depend on each other, and effects that
// only show at the same time, at a clock change or after an error. Everything checked is stated in the
// documents of the task.
export const EXPERT = readSet("expert");
