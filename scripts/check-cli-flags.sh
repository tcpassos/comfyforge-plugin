#!/usr/bin/env bash
# Fails when the comfyforge CLI the skill pins (comfyforge@1) no longer has a flag the
# skill tells agents to use.
set -euo pipefail

CLI="npx --yes comfyforge@1"
status=0

check() {
  local cmd="$1"; shift
  local help
  help="$($CLI "$cmd" --help)"
  for flag in "$@"; do
    if ! grep -q -- "$flag" <<<"$help"; then
      echo "comfyforge@1 $cmd has no $flag" >&2
      status=1
    fi
  done
}

check init --no-interactive --from --model --output
check publish --json --allow-secrets --ttl-days
check fetch --out

echo "comfyforge $($CLI --version): flags checked"
exit "$status"
