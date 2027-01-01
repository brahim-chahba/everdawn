import { createHash } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { withLock } from "./lock.js";

// Appends of this process line up here, in call order; the file lock then only sees one of them at a time.
const queues = new Map();
function inTurn(file, action) {
  const turn = (queues.get(file) ?? Promise.resolve()).then(action);
  const settled = turn.catch(() => {}).then(() => { if (queues.get(file) === settled) queues.delete(file); });
  queues.set(file, settled);
  return turn;
}

// The clock can jump back, on WSL by a second a minute. Logs are compared by time, so their time never does.
let latest = 0;
const now = () => new Date(latest = Math.max(latest, Date.now())).toISOString();

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

function digest(event) {
  return createHash("sha256").update(JSON.stringify(stable(event))).digest("hex");
}

export class EventLog {
  // `agent` names the writer in every event, for runs with more than one.
  constructor(file, { agent } = {}) {
    this.file = path.resolve(file);
    this.agent = agent;
  }

  async read() {
    let text;
    // A line without its end is being written right now; if it stays that way, a crash cut it off.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        text = await readFile(this.file, "utf8");
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
      if (text === "" || text.endsWith("\n")) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    if (text !== "" && !text.endsWith("\n")) throw new Error("Event log integrity failure: the last entry is incomplete");
    const events = text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    let previous = "0".repeat(64);
    for (let index = 0; index < events.length; index += 1) {
      const { hash, ...unsigned } = events[index];
      if (unsigned.seq !== index + 1 || unsigned.prevHash !== previous || digest(unsigned) !== hash) {
        throw new Error(`Event log integrity failure at sequence ${index + 1}`);
      }
      previous = hash;
    }
    return events;
  }

  async append(type, data = {}) {
    return inTurn(this.file, async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      return withLock(`${this.file}.lock`, () => this.#write(type, data), { purpose: "The event log" });
    });
  }

  async #write(type, data) {
    const events = await this.read();
    const unsigned = {
      seq: events.length + 1,
      time: now(),
      type,
      ...(this.agent ? { agent: this.agent } : {}),
      data,
      prevHash: events.at(-1)?.hash ?? "0".repeat(64),
    };
    const event = { ...unsigned, hash: digest(unsigned) };
    const handle = await open(this.file, "a", 0o600);
    try {
      await handle.write(`${JSON.stringify(event)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return event;
  }
}
