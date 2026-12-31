#!/usr/bin/env bash
# HTTPS certificate of the Tailscale network for the panel: without it the browser does not open the microphone. Renews only near the end.
set -euo pipefail
dir="$HOME/.config/pi-avatar/tls"; mkdir -p "$dir"
name="$(tailscale status --self --peers=false --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["CertDomains"][0])')"
sudo -n tailscale cert --cert-file "$dir/rika.crt" --key-file "$dir/rika.key" "$name"
sudo -n chown "$(id -un)" "$dir/rika.crt" "$dir/rika.key"
echo "$name" > "$dir/nome"
