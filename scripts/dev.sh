#!/usr/bin/env bash
# Local dev server for the OpenHands work host (work-1 -> port 12000).
#
# Starts Next in its own session so the whole process group can be stopped, and
# records the pid so a later shell (or a new sandbox session) can find it.
set -u

PORT="${PORT:-12000}"
LOG="${LOG:-/tmp/dev-${PORT}.log}"
PIDFILE="/tmp/next-dev-${PORT}.pid"
URL="http://127.0.0.1:${PORT}"

pid_alive() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

# No ss/lsof in this image: resolve the pid that owns the listening socket
# through /proc, then fall back to the command line. Next renames the listener
# to "next-server", so matching only "next dev" leaves orphans holding the port.
port_pids() {
  local hex inodes inode fd pid
  hex=$(printf '%04X' "$PORT")
  inodes=$(awk -v p=":${hex}" '$2 ~ p"$" && $4 == "0A" {print $10}' /proc/net/tcp /proc/net/tcp6 2>/dev/null | sort -u)
  [ -n "${inodes:-}" ] || return 0
  for inode in $inodes; do
    for fd in /proc/[0-9]*/fd/*; do
      [ "$(readlink "$fd" 2>/dev/null)" = "socket:[${inode}]" ] || continue
      pid=${fd#/proc/}
      echo "${pid%%/*}"
    done
  done | sort -u
}

server_pid() {
  local owner
  owner="$(port_pids | head -1)"
  [ -n "${owner:-}" ] || owner="$(pgrep -f "next dev .*-p ${PORT}( |$)" | head -1)"
  [ -n "${owner:-}" ] && echo "$owner"
}

http_ok() { curl -s -o /dev/null --max-time 2 "${URL}/login"; }

wait_ready() {
  for _ in $(seq 1 60); do
    if http_ok; then return 0; fi
    if ! pid_alive; then return 1; fi
    sleep 1
  done
  return 1
}

adopt() {
  pid_alive && return 0
  local found
  found="$(server_pid)"
  [ -n "${found:-}" ] || return 1
  echo "$found" > "$PIDFILE"
  echo "dev: adopted running server (pid ${found})"
}

stop_server() {
  local pid
  pid="$(cat "$PIDFILE" 2>/dev/null || true)"
  [ -n "${pid:-}" ] || pid="$(server_pid)"
  if [ -z "${pid:-}" ]; then
    rm -f "$PIDFILE"
    echo "dev: not running"
    return 0
  fi
  # Negative pid targets the process group created by setsid.
  kill -TERM "-${pid}" 2>/dev/null || pkill -TERM -P "$pid" 2>/dev/null || true
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 10); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  # The listener can outlive its "next dev" parent; kill whatever still owns the port.
  for _ in $(seq 1 5); do
    local owners
    owners="$(port_pids)"
    [ -n "${owners:-}" ] || break
    echo "$owners" | xargs -r kill -KILL 2>/dev/null || true
    sleep 1
  done
  kill -KILL "-${pid}" 2>/dev/null || true
  pkill -KILL -f "next dev .*-p ${PORT}( |$)" 2>/dev/null || true
  rm -f "$PIDFILE"
  echo "dev: stopped (pid ${pid})"
}

case "${1:-start}" in
  start)
    if adopt; then
      echo "dev: already running (pid $(cat "$PIDFILE")) -> ${URL}"
      exit 0
    fi
    cd "$(dirname "$0")/.." || exit 1
    setsid nohup npx next dev -H 0.0.0.0 -p "$PORT" > "$LOG" 2>&1 &
    echo $! > "$PIDFILE"
    if wait_ready; then
      echo "dev: ready -> ${URL}  (pid $(cat "$PIDFILE"), log ${LOG})"
    else
      echo "dev: failed to start, last lines of ${LOG}:"
      tail -20 "$LOG"
      exit 1
    fi
    ;;
  stop)
    stop_server
    ;;
  restart)
    stop_server
    sleep 2
    "$0" start
    ;;
  status)
    adopt >/dev/null
    owner="$(port_pids | head -1)"
    if [ -n "${owner:-}" ]; then
      echo "dev: running (pid ${owner}) -> ${URL}  log ${LOG}"
    elif pid_alive; then
      echo "dev: running (pid $(cat "$PIDFILE")) -> ${URL}  log ${LOG}"
    else
      echo "dev: not running"
    fi
    http_ok && echo "http: /login answers" || echo "http: /login does not answer"
    ;;
  *)
    echo "usage: $0 [start|stop|restart|status]"
    exit 2
    ;;
esac
