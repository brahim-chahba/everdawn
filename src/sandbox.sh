#!/bin/sh
set -eu

workspace=$1
network=$2
shift 2
[ "$#" -gt 0 ] || { echo "sandbox: command required" >&2; exit 64; }
command -v rsync >/dev/null || { echo "sandbox: rsync is required" >&2; exit 69; }
quota_mb=${EVERDAWN_SANDBOX_QUOTA_MB:-512}
case $quota_mb in ""|*[!0-9]*) echo "sandbox: EVERDAWN_SANDBOX_QUOTA_MB must be a whole number" >&2; exit 64;; esac
timeout_s=${EVERDAWN_SANDBOX_TIMEOUT_S:-60}
case $timeout_s in ""|*[!0-9]*|0) echo "sandbox: EVERDAWN_SANDBOX_TIMEOUT_S must be a positive whole number" >&2; exit 64;; esac
extension_dir=${EVERDAWN_SANDBOX_EXTENSION_DIR:-}
[ -z "$extension_dir" ] || [ -d "$extension_dir" ] || { echo "sandbox: EVERDAWN_SANDBOX_EXTENSION_DIR must be a directory" >&2; exit 64; }
discard=${EVERDAWN_SANDBOX_DISCARD:-0}
packages=${EVERDAWN_SANDBOX_PACKAGES:-}

root=$(mktemp -d "${TMPDIR:-/tmp}/everdawn-sandbox.XXXXXX")
cleanup() { rm -rf "$root"; }
trap cleanup EXIT INT TERM

if [ "$network" = "allow" ]; then
  net_args=""
else
  net_args="--net"
fi

unshare --user --map-root-user --mount --pid --fork $net_args sh -eu -c '
  root=$1
  workspace=$2
  quota_mb=$3
  timeout_s=$4
  extension_dir=$5
  discard=$6
  packages=$7
  shift 7
  # The stop reason goes to fd 3, which the command never receives, so it cannot be forged.
  report() { { echo "$1" >&3; } 2>/dev/null || true; }
  mount -t tmpfs -o mode=755 tmpfs "$root"
  mkdir -p "$root/usr/local" "$root/etc" "$root/workspace" "$root/tmp" "$root/proc" "$root/dev"
  mount --rbind /usr "$root/usr"
  mount -o remount,bind,ro "$root/usr"
  mount --rbind /usr/local "$root/usr/local"
  mount -o remount,bind,ro "$root/usr/local"
  mount --rbind /etc "$root/etc"
  mount -o remount,bind,ro "$root/etc"
  # Commands work on a RAM copy capped at current size + quota, so they cannot fill the host disk.
  used_kb=$(du -sk --exclude=.git "$workspace" | cut -f1)
  mount -t tmpfs -o "size=$((used_kb + quota_mb * 1024))k,mode=755" tmpfs "$root/workspace"
  rsync -rlpt --exclude=/.git "$workspace/" "$root/workspace/"
  # Host-side git trusts .git/config (fsmonitor, hooks, filters), so commands may only read it.
  if [ -d "$workspace/.git" ]; then
    mkdir "$root/workspace/.git"
    mount --bind "$workspace/.git" "$root/workspace/.git"
    mount -o remount,bind,ro "$root/workspace/.git"
  fi
  # The packages the owner installed, read-only: git ignores them, so the copy has none and tests could not run.
  keep=""
  if [ -n "$packages" ] && [ -d "$packages" ] && [ ! -L "$packages" ] && [ ! -e "$workspace/node_modules" ]; then
    mkdir "$root/workspace/node_modules"
    mount --bind "$packages" "$root/workspace/node_modules"
    mount -o remount,bind,ro "$root/workspace/node_modules"
    keep="--exclude=/node_modules"
  fi
  # MCP servers: the verified extension files, read-only at /extension (never inside the workspace).
  if [ -n "$extension_dir" ]; then
    mkdir "$root/extension"
    mount --bind "$extension_dir" "$root/extension"
    mount -o remount,bind,ro "$root/extension"
  fi
  mount -t tmpfs -o mode=1777 tmpfs "$root/tmp"
  mount -t proc proc "$root/proc"
  for device in null zero random urandom; do
    : > "$root/dev/$device"
    mount --bind "/dev/$device" "$root/dev/$device"
  done
  [ ! -e /bin ] || ln -s usr/bin "$root/bin"
  [ ! -e /lib ] || ln -s usr/lib "$root/lib"
  [ ! -e /lib64 ] || ln -s usr/lib64 "$root/lib64"
  set +e
  # Not `date`: the wall clock can jump back, on WSL by a second a minute, and a timeout then looked like a kill.
  start=$(cut -d. -f1 /proc/uptime)
  HOME=/tmp PATH=/usr/local/bin:/usr/sbin:/usr/bin:/bin /usr/sbin/chroot "$root" /usr/bin/env -i \
    HOME=/tmp PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
    /bin/sh -c '\''cd /workspace && exec /usr/bin/setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs /usr/bin/prlimit --cpu=60:61 --as=2147483648 --fsize=67108864 --nofile=256 --nproc=256 /usr/bin/timeout -s KILL '\''"$timeout_s"'\'' "$@"'\'' sh "$@" 3>&-
  code=$?
  elapsed=$(( $(cut -d. -f1 /proc/uptime) - start ))
  set -e
  if [ "$(df -k --output=avail "$root/workspace" | tail -n 1)" -lt 1024 ]; then
    echo "sandbox: workspace quota exceeded (${quota_mb} MiB); changes discarded" >&2
    report quota
    exit 122
  fi
  # 137 (SIGKILL) is a timeout only if the wall-clock limit, measured out here, really elapsed.
  # CPU soft limit < hard limit, so the CPU ceiling arrives as SIGXCPU (152), not SIGKILL.
  if [ "$code" -eq 137 ] && [ "$elapsed" -ge "$timeout_s" ]; then
    report timeout
  else
    case $code in
      137) report killed ;;
      152) report cpu-limit ;;
      153) report file-size-limit ;;
      *) if [ "$code" -gt 128 ]; then report signal; else report exit; fi ;;
    esac
  fi
  # Hooks advise or block; they never change the workspace, so their writes are thrown away.
  [ "$discard" = 1 ] || rsync -rlpt --delete --exclude=/.git $keep "$root/workspace/" "$workspace/"
  exit "$code"
' sh "$root" "$workspace" "$quota_mb" "$timeout_s" "$extension_dir" "$discard" "$packages" "$@"
