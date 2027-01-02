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

# Per process, over all its threads; builds use several at once.
cpu=$((timeout_s * 4))
direct=${EVERDAWN_SANDBOX_DIRECT:-0}
fsize=67108864
[ "$direct" != 1 ] || fsize=2147483648
root=$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/everdawn-sandbox.XXXXXX")")
layers=$root.layers
mkdir "$layers"
cleanup() { rm -rf "$root" "$layers"; }
trap cleanup EXIT INT TERM

if [ "$network" = "allow" ]; then
  net_args=""
else
  net_args="--net"
fi

network=$network cpu=$cpu direct=$direct fsize=$fsize unshare --user --map-root-user --mount --pid --fork $net_args sh -eu -c '
  root=$1
  workspace=$2
  quota_mb=$3
  timeout_s=$4
  extension_dir=$5
  discard=$6
  layers=$7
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
  if [ "$direct" = 1 ]; then
    mount --bind "$workspace" "$root/workspace" # an installation: a folder of its own, often larger than the memory
  else
    mount -t tmpfs -o "size=$((used_kb + quota_mb * 1024))k,mode=755" tmpfs "$root/workspace"
    rsync -rlpt --exclude=/.git "$workspace/" "$root/workspace/"
  fi
  # Host-side git trusts .git/config (fsmonitor, hooks, filters), so commands may only read it.
  if [ -d "$workspace/.git" ] && [ "$direct" != 1 ]; then
    mkdir "$root/workspace/.git"
    mount --bind "$workspace/.git" "$root/workspace/.git"
    mount -o remount,bind,ro "$root/workspace/.git"
  fi
  # The packages the owner installed. What a command writes there lands in a layer in memory and is thrown away, so the
  # folder of the owner never changes. Where the system has no such layers, the packages can only be read.
  mount -t tmpfs -o "size=${quota_mb}m,mode=755" tmpfs "$layers"
  : > "$layers/keep"
  activated=""
  mkdir "$layers/none"
  number=0
  printf "%s\n" "${EVERDAWN_SANDBOX_LAYERS:-}" > "$layers/list"
  # Three lines each: where it appears, the folder, and a second folder whose files come first, or nothing.
  while IFS= read -r at && IFS= read -r from && IFS= read -r first; do
    target=$root$at
    case $at in
      # An agent can replace a parent folder with a link that leads out of the sandbox.
      /workspace/*) [ ! -e "$target" ] && [ ! -L "$target" ] && [ -d "$(dirname "$target")" ] && [ "$(realpath "$(dirname "$target")")" = "$(dirname "$target")" ] || continue ;;
      *) mkdir -p "$(dirname "$target")" ;;
    esac
    [ ! -L "$from" ] || continue
    [ -d "$from" ] || { from=$first; first=""; }
    [ -d "$from" ] || continue
    [ -d "$first" ] || first=$layers/none
    number=$((number + 1))
    mkdir -p "$target"
    mkdir "$layers/$number" "$layers/$number/up" "$layers/$number/work" "$layers/$number/low" "$layers/$number/first"
    mount --bind "$from" "$layers/$number/low"
    mount -o remount,bind,ro "$layers/$number/low"
    mount --bind "$first" "$layers/$number/first"
    mount -o remount,bind,ro "$layers/$number/first"
    if [ "${EVERDAWN_SANDBOX_NO_LAYERS:-0}" = 0 ] && mount -t overlay -o "lowerdir=$layers/$number/first:$layers/$number/low,upperdir=$layers/$number/up,workdir=$layers/$number/work" overlay "$target" 2>/dev/null; then
      # Python writes the folder of the project into its programs and into links to the project itself.
      if [ -f "$target/pyvenv.cfg" ]; then
        old=$(printf "%s" "$EVERDAWN_SANDBOX_SOURCE" | sed "s/[][\\.*^\$|]/\\\\&/g")
        grep -rlIF --include="*.pth" --include="__editable__*" -- "$EVERDAWN_SANDBOX_SOURCE" "$target"/lib/python*/site-packages 2>/dev/null > "$layers/paths" || true
        grep -lIF -- "$EVERDAWN_SANDBOX_SOURCE" "$target"/bin/* 2>/dev/null >> "$layers/paths" || true
        while IFS= read -r file; do sed -i "s|$old|/workspace|g" "$file"; done < "$layers/paths"
      fi
    else
      mount --bind "$from" "$target"
      mount -o remount,bind,ro "$target"
    fi
    # Like an activated environment. Only here, where it is surely not a folder that an agent made.
    [ "$(dirname "$at")" != /workspace ] || [ ! -f "$target/pyvenv.cfg" ] || activated=$at/bin:
    case $at in /workspace/*) printf "%s\n" "${at#/workspace}" | sed "s/[][\\*?]/\\\\&/g" >> "$layers/keep" ;; esac
  done < "$layers/list"
  # Where an installation of Go or Rust packages puts them: the folder, and its place.
  if [ -n "${EVERDAWN_SANDBOX_STORE:-}" ]; then
    printf "%s\n" "$EVERDAWN_SANDBOX_STORE" > "$layers/store"
    { IFS= read -r from; IFS= read -r at; } < "$layers/store"
    mkdir -p "$root$at"
    mount --bind "$from" "$root$at"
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
  mkdir "$root/dev/shm"
  mount -t tmpfs -o "size=${quota_mb}m,mode=1777" tmpfs "$root/dev/shm"
  ln -s /proc/self/fd "$root/dev/fd"
  # Programs the owner installed outside /usr, for example node with nvm. Read-only.
  printf "%s\n" "${EVERDAWN_SANDBOX_TOOLS:-}" > "$layers/tools"
  while IFS= read -r from && IFS= read -r at; do
    [ -d "$from" ] && [ ! -e "$root$at" ] || continue
    mkdir -p "$root$at"
    mount --bind "$from" "$root$at"
    mount -o remount,bind,ro "$root$at"
  done < "$layers/tools"
  # Without a network the sandbox still has a localhost of its own, which tests of servers need. Nothing else is there.
  if [ "$network" != allow ]; then
    ip link set lo up 2>/dev/null || perl -e "\$lo = pack(q(a16sx22), q(lo), 1); socket(S, 2, 2, 0) && ioctl(S, 0x8914, \$lo) or die qq(\$!)" || echo "sandbox: localhost could not be switched on, so tests of servers will fail; installing iproute2 helps" >&2
  fi
  set -f # the settings in EVERDAWN_SANDBOX_ENV are words, not file patterns
  path=$activated${EVERDAWN_SANDBOX_PATH:+$EVERDAWN_SANDBOX_PATH:}/usr/local/bin:/usr/bin:/bin
  [ ! -e /bin ] || ln -s usr/bin "$root/bin"
  [ ! -e /lib ] || ln -s usr/lib "$root/lib"
  [ ! -e /lib64 ] || ln -s usr/lib64 "$root/lib64"
  set +e
  # Not `date`: the wall clock can jump back, on WSL by a second a minute, and a timeout then looked like a kill.
  start=$(cut -d. -f1 /proc/uptime)
  HOME=/tmp PATH=/usr/local/bin:/usr/sbin:/usr/bin:/bin /usr/sbin/chroot "$root" /usr/bin/env -i \
    HOME=/tmp PATH="$path" LANG=C.UTF-8 ${EVERDAWN_SANDBOX_ENV:-} \
    /bin/sh -c '\''cd /workspace && exec /usr/bin/setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs /usr/bin/prlimit --cpu='\''"$cpu:$((cpu + 1))"'\'' --data=2147483648 --fsize='\''"$fsize"'\'' --nofile=4096 --nproc=256 /usr/bin/timeout -s KILL '\''"$timeout_s"'\'' "$@"'\'' sh "$@" 3>&-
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
  [ "$discard" = 1 ] || [ "$direct" = 1 ] || rsync -rlpt --delete --exclude=/.git --exclude-from="$layers/keep" "$root/workspace/" "$workspace/"
  exit "$code"
' sh "$root" "$workspace" "$quota_mb" "$timeout_s" "$extension_dir" "$discard" "$layers" "$@"
