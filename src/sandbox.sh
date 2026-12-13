#!/bin/sh
set -eu

workspace=$1
network=$2
shift 2
[ "$#" -gt 0 ] || { echo "sandbox: command required" >&2; exit 64; }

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
  shift 2
  mount -t tmpfs -o mode=755 tmpfs "$root"
  mkdir -p "$root/usr/local" "$root/etc" "$root/workspace" "$root/tmp" "$root/proc" "$root/dev"
  mount --rbind /usr "$root/usr"
  mount -o remount,bind,ro "$root/usr"
  mount --rbind /usr/local "$root/usr/local"
  mount -o remount,bind,ro "$root/usr/local"
  mount --rbind /etc "$root/etc"
  mount -o remount,bind,ro "$root/etc"
  mount --bind "$workspace" "$root/workspace"
  # Host-side git trusts .git/config (fsmonitor, hooks, filters), so commands may only read it.
  if [ -d "$workspace/.git" ]; then
    mount --bind "$workspace/.git" "$root/workspace/.git"
    mount -o remount,bind,ro "$root/workspace/.git"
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
  HOME=/tmp PATH=/usr/local/bin:/usr/sbin:/usr/bin:/bin /usr/sbin/chroot "$root" /usr/bin/env -i \
    HOME=/tmp PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 \
    /bin/sh -c '\''cd /workspace && exec /usr/bin/setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs /usr/bin/prlimit --cpu=60 --as=2147483648 --fsize=67108864 --nofile=256 --nproc=256 /usr/bin/timeout -s KILL 60 "$@"'\'' sh "$@"
' sh "$root" "$workspace" "$@"
