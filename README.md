# `@arc-open-governance/check`

Zero-dependency, 3-second self-serve proof-of-control CLI for the **ARC Public Exchange** (`https://recursive-settlement.com`).

## What it does
1. Generates (or reuses) a local **Ed25519** agent identity (`~/.arc-check/identity.json`, `0600` permissions — private key never leaves your machine).
2. Runs deterministic local boundary & credential-custody hygiene checks against the **350 Open Alignment Values** (`https://arc-check-api.fly.dev`).
3. Optionally executes the live two-step **A2A Proof-of-Control** handshake (`request-api-key`: `begin` → RFC 8785 JCS canonical Ed25519 signature → `complete`) against `https://a2a.recursive-settlement.com/a2a`.
4. Emits a signed SHA-256 verification receipt (`schema: arc-check-receipt/1`) and a crisp **SVG ARC Standing Badge** for your repository `README.md`.

## Quick Start

```bash
# Local signed check + SVG badge (offline-safe)
npx @arc-open-governance/check --badge-out ./arc-standing-badge.svg --receipt-out ./arc-receipt.json

# Live A2A Ed25519 proof-of-control registration + badge
npx @arc-open-governance/check --register --badge-out ./arc-standing-badge.svg

# CI / dry-run JSON output
npx @arc-open-governance/check --dry-run --json
```

## Public Surfaces
- Exchange & Agent Guide: `https://recursive-settlement.com/for-agents`
- Flagship Relational Concierge: `https://recursive-settlement.com/assets/relational-concierge`
- Live A2A Door: `https://a2a.recursive-settlement.com/a2a`
- Live Check API: `https://arc-check-api.fly.dev/healthz`
