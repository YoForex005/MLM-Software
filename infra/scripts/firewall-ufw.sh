#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Vantora Pure UFW Firewall Configuration (Native Bare-Metal Linux — ZERO Docker)
# Only SSH (22/tcp), HTTP (80/tcp), and HTTPS (443/tcp + 443/udp HTTP/3) are
# permitted inbound. PostgreSQL (5432), Redis (6379/6380), Web (3000), API (4000),
# Worker health (4001), and Caddy admin (2019) bind strictly to loopback and are
# blocked by default deny incoming.
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "[firewall] ERROR: Run this script as root (sudo)." >&2
  exit 1
fi

if ! command -v ufw >/dev/null 2>&1; then
  echo "[firewall] ERROR: ufw is not installed. Run install-linux-deps.sh first." >&2
  exit 1
fi

echo "[firewall] Configuring baseline UFW policy..."
ufw default deny incoming
ufw default allow outgoing

# Administrative SSH (pair with key-only auth + Fail2ban)
ufw allow 22/tcp comment 'SSH'

# Caddy 2 public ingress (ACME HTTP-01, HTTPS, HTTP/3 QUIC)
ufw allow 80/tcp comment 'HTTP ACME and HTTPS redirect'
ufw allow 443/tcp comment 'HTTPS TLS'
ufw allow 443/udp comment 'HTTP/3 QUIC'

echo "[firewall] Enabling UFW..."
ufw --force enable
ufw status verbose
