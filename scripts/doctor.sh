#!/bin/sh
# Checks that this machine can run Everdawn and its sandbox. Usage: everdawn doctor
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
failed=0
ok() { printf 'ok    %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; failed=1; }

major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -ge 22 ]; then ok "node $(node -v) (needs >= 22)"; else bad "node $(node -v 2>/dev/null || echo missing): needs >= 22"; fi

for tool in git rsync unshare setpriv prlimit timeout chroot mount du df; do
  if command -v "$tool" >/dev/null 2>&1; then ok "$tool"; else bad "$tool is missing (install: util-linux, coreutils, rsync, git)"; fi
done

if unshare --user --map-root-user true 2>/dev/null; then
  ok "unprivileged user namespaces"
  workspace=$(mktemp -d "${TMPDIR:-/tmp}/everdawn-doctor.XXXXXX")
  if sh "$root/src/sandbox.sh" "$workspace" deny sh -c 'echo ok > probe' >/dev/null 2>&1 3>/dev/null && [ -f "$workspace/probe" ]; then
    ok "sandbox runs a command and syncs its writes back"
  else
    bad "sandbox did not run (try: sh src/sandbox.sh \"$workspace\" deny true)"
  fi
  rm -rf "$workspace"
else
  bad "user namespaces blocked: in Docker add 'security_opt: [seccomp=unconfined]'; on Ubuntu 24.04+ run 'sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0'. Tests can still run with EVERDAWN_SKIP_SANDBOX=1 (sandbox tests skipped)."
fi

[ "$failed" -eq 0 ] && echo "Everdawn can run here, including the sandbox." || exit 1
