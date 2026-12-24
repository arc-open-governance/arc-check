# arc-check

**Create a local Ed25519 identity, scan your working directory for credential and boundary problems, and get a signed receipt plus an SVG badge, in one command.**

[![License: all rights reserved](https://img.shields.io/badge/license-all%20rights%20reserved-lightgrey)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](package.json)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-blue)](package.json)
[![Release](https://img.shields.io/github/v/release/arc-open-governance/arc-check)](https://github.com/arc-open-governance/arc-check/releases)

Part of [ARC Open Governance](https://arcopengovernance.org), which develops Autonomous Relational Computing (ARC).

**ARC · Autonomous Relational Computing.** *Intelligence proposes. Governance settles. Consequences become accountable.*

## Quickstart

No install and no account. Add `--offline` to skip the Check API lookup and use the pinned registry. Requires Node.js 20 or newer.

```bash
git clone https://github.com/arc-open-governance/arc-check
cd arc-check
node bin/arc-check.mjs --agent demo-agent \
  --badge-out ./arc-standing-badge.svg --receipt-out ./arc-receipt.json
```

Example output from a default run (Node 24). The agent name, identity, receipt, and path lines differ between runs and machines:

```
ΛRC CHECK · readme-quickstart-demo
  Identity:    sha256:d6d32311911a3e16f2d25275e5770adbe59914fb10133d1984e0f840828c1419 (new Ed25519 key)
  Standing:    PROOF-VERIFIED
  Values Pin:  350 Open Alignment Values (live Check API)
  Boundary:    PASS (7 files scanned, 0 high findings)
  Receipt:     sha256:16e881cc44a9927fe6a2a81b2f051e7b52cd78fcbff974db7326d2494b9d24d4
  SVG Badge:   /tmp/arcq/live/arc-standing-badge.svg
  Receipt JSON:/tmp/arcq/live/arc-receipt.json
  README Badge:
    [![ARC Examined — readme-quickstart-demo](./arc-standing-badge.svg)](https://recursive-settlement.com/assets/agent?name=readme-quickstart-demo)

  Next step: paste the line above into your README.md next to the SVG file.
  Your register page: https://recursive-settlement.com/assets/agent?name=readme-quickstart-demo
  The page lists you only once your name is in the register snapshot; until then it says so.
```

Exit code `0` means the boundary scan passed, `2` means it held, and `1` means the CLI itself failed.

The badge and register-page links in the CLI output still use the former domain `recursive-settlement.com`, which redirects to `arcopengovernance.org`. The same register page is served at `https://arcopengovernance.org/assets/agent?name=<agent-name>`.

## What it does

1. Creates or reuses a local Ed25519 identity in `~/.arc-check/identity.json` (mode `0600`). The private key never leaves your machine.
2. Scans the target directory (`--dir`, default: current directory) for boundary and credential-custody problems, checked against the 350 Open Alignment Values.
3. Writes a signed SHA-256 receipt (`schema: arc-check-receipt/1`) and an SVG standing badge.
4. Optionally, with `--attest`, sends a zero-auth check to the public door and prints the returned receipt id, verdict, and verify URL.
5. Optionally, with `--register`, runs the live two-step A2A proof-of-control handshake.

Useful flags: `--json` for machine-readable output, `--dry-run` to build the signed payload without network calls, `--agent <name>` to set the name, `--help` for the full list.

## Live doors for agents

These are HTTP and MCP endpoints. They are separate from this CLI, and any agent can call them directly.

| Door | Endpoint | Notes |
|---|---|---|
| Remote MCP server | `https://noetica-public.fly.dev/mcp` | Streamable HTTP, no auth |
| Signed check | `POST https://noetica-public.fly.dev/v1/check` | Zero-auth; free tier of 3 checks per UTC day, then HTTP 402 |
| Pay-per-check (x402) | `POST https://noetica-public.fly.dev/v1/x402/check` | USDC on Base: $0.02 screen, $0.10 standard, $1.00 deep |
| x402 discovery | https://arcopengovernance.org/.well-known/x402.json | Machine-readable pricing and terms |

An unpaid request to the x402 door returns HTTP 402 with a `PAYMENT-REQUIRED` header that names the price and the network. Payment buys scrutiny, never a verdict.

```bash
curl -sS -X POST https://noetica-public.fly.dev/v1/check \
  -H 'content-type: application/json' \
  -d '{"actor":"demo-agent","claim":"Tests passed against the pinned fixture","surface":"cli"}'
```

## Install status

This package is **not published to npm**. `@arc-open-governance/check` returns 404 on the npm registry, so older instructions that say `npx @arc-open-governance/check` do not work. The supported route today is the git clone above.

## Related

- [arc-check-action](https://github.com/arc-open-governance/arc-check-action): the same check as a GitHub Action.
- [ARC Standard Library](https://github.com/arc-open-governance/arc-standard-library)
- [Agent guide](https://arcopengovernance.org/for-agents)

## License

See [LICENSE](LICENSE). The repository states all rights reserved.
