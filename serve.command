#!/bin/bash
# ---------------------------------------------------------------------------
# serve.command — one-click local server for the football-sim test pages.
#
# Double-click this file in Finder (macOS) to start a local web server and
# open the 1000-avatar test page in your browser. Press Ctrl+C in the
# Terminal window (or just close it) to stop the server.
#
# A server is needed because the test pages read football-sim.js via fetch(),
# which browsers block on file:// pages.
# ---------------------------------------------------------------------------
cd "$(dirname "$0")" || exit 1

# Pick the first free port from a short candidate list.
PORT=""
for P in 8000 8001 8080 8765 8123; do
  if ! lsof -i ":$P" >/dev/null 2>&1; then PORT="$P"; break; fi
done
[ -z "$PORT" ] && PORT=8000

URL="http://localhost:$PORT/tests/_avatar-test.html"
echo "=============================================================="
echo " football-sim test server"
echo " Folder : $(pwd)"
echo " URL    : $URL"
echo " Stop   : press Ctrl+C, or just close this window"
echo "=============================================================="

# Open the browser once the server has had a moment to start.
( sleep 1.4; open "$URL" ) &

# Start a static file server with whatever runtime is available.
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT"
elif command -v python >/dev/null 2>&1; then
  exec python -m SimpleHTTPServer "$PORT"
elif command -v php >/dev/null 2>&1; then
  exec php -S "localhost:$PORT"
elif command -v npx >/dev/null 2>&1; then
  exec npx --yes http-server -p "$PORT"
else
  echo
  echo "ERROR: no python3 / python / php / npx found to run a web server."
  echo "Install Python 3 from https://www.python.org/downloads/ and retry."
  echo "(Press Enter to close.)"
  read -r _
  exit 1
fi
