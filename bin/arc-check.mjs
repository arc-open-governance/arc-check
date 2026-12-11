#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {
  DEFAULT_A2A_ENDPOINT,
  DEFAULT_CHECK_API,
  buildSignedReceipt,
  fetchCheckApiHealth,
  loadOrCreateIdentity,
  registerProofOfControl,
  renderBadgeMarkdown,
  agentPageUrl,
  renderStandingBadgeSvg,
  runLocalBoundaryChecks,
} from '../lib/index.mjs';

function parseArgs(argv) {
  const opts = {
    agent: basename(process.cwd()) || 'arc-agent',
    dir: process.cwd(),
    github: null,
    register: false,
    attest: false,
    claim: null,
    doorUrl: 'https://noetica-public.fly.dev/v1/check',
    dryRun: false,
    offline: false,
    json: false,
    printKey: false,
    badgeOut: null,
    receiptOut: null,
    identityPath: join(homedir(), '.arc-check', 'identity.json'),
    credentialsPath: join(homedir(), '.arc-check', 'credentials.json'),
    a2aEndpoint: DEFAULT_A2A_ENDPOINT,
    checkApi: DEFAULT_CHECK_API,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--register') opts.register = true;
    else if (a === '--attest') opts.attest = true;
    else if (a === '--claim' && argv[i + 1]) opts.claim = argv[++i];
    else if (a === '--door-url' && argv[i + 1]) opts.doorUrl = argv[++i];
    else if (a === '--actor' && argv[i + 1]) opts.agent = argv[++i];
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--offline') opts.offline = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--print-key') opts.printKey = true;
    else if (a === '--agent' && argv[i + 1]) opts.agent = argv[++i];
    else if (a === '--dir' && argv[i + 1]) opts.dir = resolve(argv[++i]);
    else if (a === '--github' && argv[i + 1]) opts.github = argv[++i];
    else if (a === '--badge-out' && argv[i + 1]) opts.badgeOut = resolve(argv[++i]);
    else if (a === '--receipt-out' && argv[i + 1]) opts.receiptOut = resolve(argv[++i]);
    else if (a === '--identity' && argv[i + 1]) opts.identityPath = resolve(argv[++i]);
    else if (a === '--a2a-endpoint' && argv[i + 1]) opts.a2aEndpoint = argv[++i];
    else if (a === '--check-api' && argv[i + 1]) opts.checkApi = argv[++i];
  }
  return opts;
}

function printHelp() {
  console.log(`@arc-open-governance/check — 3-second ARC proof-of-control & alignment verifier

Usage:
  npx @arc-open-governance/check [options]

Options:
  --agent <name>         Agent or repository name (default: current directory name)
  --dir <path>           Target directory to scan for boundary hygiene (default: cwd)
  --github <handle>      Use GitHub handle as A2A identity (default: Ed25519 agent-key)
  --register             Complete live A2A request-api-key Ed25519 proof-of-control handshake
  --attest               Send zero-auth live check to noetica-public /v1/check for an Ed25519 receipt & SVG badge
  --claim <text>         Optional verifiable claim text sent with --attest
  --actor <name>         Alias for --agent
  --dry-run              Generate signed A2A proof-of-control payload without network calls
  --offline              Skip live Check API health fetch (uses pinned 350-value registry)
  --badge-out <file>     Write verifiable SVG Standing Badge to path
  --receipt-out <file>   Write signed JSON receipt to path
  --identity <file>      Path to Ed25519 identity JSON (default: ~/.arc-check/identity.json)
  --json                 Emit machine-readable JSON output
  -h, --help             Show this help message
`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const identity = loadOrCreateIdentity(opts.identityPath);
  const boundary = runLocalBoundaryChecks({
    targetDir: opts.dir,
    agentName: opts.agent,
    excludePaths: [opts.identityPath, opts.credentialsPath],
  });
  const checkApi = opts.offline || opts.dryRun
    ? {
        reachable: false,
        values_count: 350,
        values_registry_pin: 'sha256:60b00fe985fc688c42d516586bf2df915f156660a42c50a8c0040a1e12769e53',
      }
    : await fetchCheckApiHealth({ checkApiBase: opts.checkApi });

  let registration = null;
  if (opts.register || opts.dryRun) {
    registration = await registerProofOfControl({
      identity,
      identityKind: opts.github ? 'github' : 'agent-key',
      identityValue: opts.github || identity.keyFingerprint,
      endpoint: opts.a2aEndpoint,
      dryRun: opts.dryRun,
    });
    if (registration.registered && registration.issuance?.apiKey) {
      mkdirSync(dirname(opts.credentialsPath), { recursive: true });
      writeFileSync(
        opts.credentialsPath,
        JSON.stringify(
          {
            schema: 'arc-a2a-credentials/1',
            issuedAt: new Date().toISOString(),
            endpoint: opts.a2aEndpoint,
            keyFingerprint: identity.keyFingerprint,
            tier: registration.issuance.tier || 'starter',
            apiKey: registration.issuance.apiKey,
          },
          null,
          2
        ) + '\n',
        { mode: 0o600 }
      );
    }
  }

  const receipt = buildSignedReceipt({
    identity,
    agentName: opts.agent,
    boundary,
    checkApi,
    registration,
  });

  let doorAttestation = null;
  if (opts.attest && !opts.offline && !opts.dryRun) {
    try {
      const claimText = opts.claim ||
        `Local ARC boundary scan (${boundary.scannedFiles} files, ${boundary.highSeverityCount} high findings, status=${boundary.passed ? 'PASS' : 'HOLD'}) with approval & provenance verification.`;
      const r = await fetch(opts.doorUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor: opts.github || opts.agent,
          claim: claimText,
          artifact_sha256: receipt.receiptSha256,
          surface: 'cli',
          framework: 'arc-check',
        }),
      });
      if (r.ok) doorAttestation = await r.json();
    } catch {
      doorAttestation = { ok: false, error: 'door_unreachable' };
    }
  }

  const badgeSvg = renderStandingBadgeSvg({
    agentName: opts.agent,
    standing: receipt.standing,
    receiptSha256: receipt.receiptSha256,
    valuesCount: receipt.valuesCount,
  });

  if (opts.badgeOut) {
    mkdirSync(dirname(opts.badgeOut), { recursive: true });
    writeFileSync(opts.badgeOut, badgeSvg + '\n', 'utf8');
  }
  if (opts.receiptOut) {
    mkdirSync(dirname(opts.receiptOut), { recursive: true });
    writeFileSync(opts.receiptOut, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
  }

  const badgeMarkdown = renderBadgeMarkdown({
    badgePath: opts.badgeOut ? './' + basename(opts.badgeOut) : './arc-standing-badge.svg',
    agentName: opts.agent,
  });

  if (opts.json) {
    const out = {
      receipt,
      boundary,
      badgeMarkdown,
      badgeOut: opts.badgeOut,
      receiptOut: opts.receiptOut,
      doorAttestation,
      a2a: registration
        ? {
            mode: registration.mode,
            registered: registration.registered,
            endpoint: registration.endpoint,
            tier: registration.issuance?.tier || null,
            statementSha256: registration.statementSha256,
            ...(opts.printKey && registration.issuance?.apiKey ? { apiKey: registration.issuance.apiKey } : {}),
          }
        : null,
    };
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`\nΛRC CHECK · ${opts.agent}`);
    console.log(`  Identity:    ${identity.keyFingerprint} (${identity.reused ? 'existing Ed25519 key' : 'new Ed25519 key'})`);
    console.log(`  Standing:    ${receipt.standing.toUpperCase()}`);
    console.log(`  Values Pin:  ${receipt.valuesCount} Open Alignment Values (${receipt.checkApiReachable ? 'live Check API' : 'pinned registry'})`);
    console.log(`  Boundary:    ${boundary.passed ? 'PASS' : 'HOLD'} (${boundary.scannedFiles} files scanned, ${boundary.highSeverityCount} high findings)`);
    console.log(`  Receipt:     ${receipt.receiptSha256}`);
    if (registration) {
      console.log(`  A2A Door:    ${registration.mode} (${registration.registered ? `registered · tier=${registration.issuance?.tier || 'starter'}` : 'signed proof ready'})`);
    }
    if (opts.badgeOut) console.log(`  SVG Badge:   ${opts.badgeOut}`);
    if (opts.receiptOut) console.log(`  Receipt JSON:${opts.receiptOut}`);
    if (doorAttestation && doorAttestation.ok) {
      console.log(`  Live Door:   ${doorAttestation.receipt_id} (verdict=${doorAttestation.verdict}, score=${doorAttestation.score}/100)`);
      console.log(`  Verify URL:  ${doorAttestation.verify_url}`);
      console.log(`  Live Badge:  ${doorAttestation.badge_markdown}`);
    }
    console.log(`  README Badge:\n    ${badgeMarkdown}\n`);
    if (boundary.passed && receipt.standing !== 'dry-run') {
      console.log('  Next step: paste the line above into your README.md next to the SVG file.');
      console.log(`  Your register page: ${agentPageUrl(opts.agent)}`);
      console.log('  The page lists you only once your name is in the register snapshot; until then it says so.\n');
    }
  }

  process.exit(boundary.passed ? 0 : 2);
}

main().catch((err) => {
  console.error(`arc-check error: ${err?.message || err}`);
  process.exit(1);
});
