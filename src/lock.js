import { randomBytes } from "node:crypto";
import { link, readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A process id can be reused, so the start time is part of the identity (Linux only; elsewhere the id alone).
async function startTime(pid) {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  } catch {
    return null;
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

async function owner(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`Unreadable lock ${file}: ${error.message}`);
  }
}

// Only a process of this machine (or container) can be judged dead: another host has its own process ids.
async function dead(holder) {
  if (holder.host !== os.hostname()) return false;
  return !alive(holder.pid) || await startTime(holder.pid) !== holder.start;
}

// Is somebody still working under this lock? A lock left behind by a killed process does not count.
export async function held(file) {
  const holder = await owner(file);
  return Boolean(holder) && !await dead(holder);
}

// The lock appears with its content in one step, so nobody ever sees a lock without an owner.
async function create(file, content) {
  const draft = `${file}.${randomBytes(6).toString("hex")}`;
  await writeFile(draft, content, { flag: "wx", mode: 0o600 });
  try {
    await link(draft, file);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  } finally {
    await unlink(draft);
  }
}

// Removing a dead owner's lock is itself locked; otherwise a second remover could delete the next owner's.
async function removeStale(file, content) {
  const guard = `${file}.stale`;
  if (!await create(guard, content)) return;
  try {
    const holder = await owner(file);
    if (holder && await dead(holder)) await unlink(file);
  } finally {
    await unlink(guard);
  }
}

// Runs `action` while holding `file` as a lock between processes. Waits up to `wait` ms for it.
export async function withLock(file, action, { wait = 30_000, purpose = "lock" } = {}) {
  const content = JSON.stringify({ pid: process.pid, start: await startTime(process.pid), host: os.hostname(), purpose });
  const deadline = Date.now() + wait;
  while (!await create(file, content)) {
    const holder = await owner(file);
    if (holder && await dead(holder)) {
      await removeStale(file, content);
      if (Date.now() < deadline) await pause(1);
      if (await create(file, content)) break;
    }
    if (Date.now() >= deadline) {
      throw new Error(`${purpose} is held by process ${holder?.pid ?? "?"} on ${holder?.host ?? "?"}. If that process is gone, delete ${file}`);
    }
    await pause(2 + Math.random() * 10);
  }
  try {
    return await action();
  } finally {
    await unlink(file);
  }
}
