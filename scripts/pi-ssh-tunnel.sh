#!/usr/bin/env bash
set -euo pipefail

# Temporary development SSH local port-forward for the Raspberry Pi Smart Home hub.
# Credentials are NEVER stored in this script; SSH key authentication or an
# interactive SSH prompt is used by the local OpenSSH client.

PI_HOST="${PI_HOST:-192.168.0.103}"
PI_USER="${PI_USER:-admin}"
PI_SSH_PORT="${PI_SSH_PORT:-22}"
LOCAL_BIND="${LOCAL_BIND:-0.0.0.0}"
LOCAL_PORT="${LOCAL_PORT:-8080}"
REMOTE_HOST="${REMOTE_HOST:-127.0.0.1}"
REMOTE_PORT="${REMOTE_PORT:-8080}"

echo "Opening read-only SSH tunnel to ${PI_USER}@${PI_HOST}:${PI_SSH_PORT}"
echo "Forwarding ${LOCAL_BIND}:${LOCAL_PORT} -> ${REMOTE_HOST}:${REMOTE_PORT}"
echo "  - Android Emulator endpoint: http://10.0.2.2:${LOCAL_PORT}"
echo "  - Localhost / Web endpoint : http://localhost:${LOCAL_PORT}"
echo "  - Physical Expo Go device  : set Tunnel Host in Settings to this machine's LAN IP"
echo "Press Ctrl+C to close the tunnel."

exec ssh \
  -N \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=15 \
  -o ServerAliveCountMax=3 \
  -L "${LOCAL_BIND}:${LOCAL_PORT}:${REMOTE_HOST}:${REMOTE_PORT}" \
  -p "${PI_SSH_PORT}" \
  "${PI_USER}@${PI_HOST}"
