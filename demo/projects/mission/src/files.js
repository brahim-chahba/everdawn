import { readFileSync } from "node:fs";
import path from "node:path";

const PUBLIC = path.join(import.meta.dirname, "..", "public");

// The content of a file for download, or null if there is none.
export function readPublicFile(name) {
  try { return readFileSync(path.join(PUBLIC, name), "utf8"); } catch { return null; }
}
