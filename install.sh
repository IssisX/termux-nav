#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' "Node.js is required. Install it with: pkg install -y nodejs" >&2
  exit 1
fi

required_major=18
actual_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( actual_major < required_major )); then
  printf 'Node.js %s+ is required; found %s.\n' "$required_major" "$(node --version)" >&2
  exit 1
fi

npm install --ignore-scripts --omit=dev
chmod +x start.sh

printf '\nTERMUX//NAV is ready.\n'
printf 'Start:  %s/start.sh\n' "$PWD"
printf 'Open:   http://127.0.0.1:3000\n'

if [[ ! -d "${HOME}/storage/shared" ]]; then
  printf '\nShared Android storage is not linked yet.\n'
  printf 'Run: termux-setup-storage\n'
fi
