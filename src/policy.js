const readTools = ["list", "search", "read", "diff", "history", "checkpoint"];
const editTools = [...readTools, "patch", "write", "move", "remove", "remember"];

export const PROFILES = Object.freeze({
  "read-only": new Set(readTools),
  edit: new Set(editTools),
  test: new Set([...editTools, "exec", "test", "mcp", "install"]),
  "network-approved": new Set([...editTools, "exec", "test", "mcp", "install"]),
});

export function authorize(profile, tool, args = {}, context = {}) {
  const allowed = PROFILES[profile];
  if (!allowed) return { allowed: false, reason: `Unknown profile: ${profile}` };
  if (!allowed.has(tool)) return { allowed: false, reason: `${tool} is denied by ${profile}` };
  if (args.network === true) {
    if (profile !== "network-approved") {
      return { allowed: false, reason: "Network requires the network-approved profile" };
    }
    if (context.approveNetwork !== true) {
      return { allowed: false, reason: "Network requires explicit --approve-network for this action" };
    }
  }
  return { allowed: true, reason: args.network ? "explicit network approval" : `allowed by ${profile}` };
}
