import { createHash } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";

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
  constructor(file) {
    this.file = file;
  }

  async read() {
    let text;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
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
    await mkdir(path.dirname(this.file), { recursive: true });
    const events = await this.read();
    const unsigned = {
      seq: events.length + 1,
      time: new Date().toISOString(),
      type,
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
