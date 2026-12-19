function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a self-contained, crisp SVG ARC Standing Badge for README files and dashboards.
 */
export function renderStandingBadgeSvg({
  agentName = 'agent',
  standing = 'proof-verified',
  receiptSha256 = '',
  valuesCount = 350,
} = {}) {
  const shortHash = receiptSha256.replace(/^sha256:/, '').slice(0, 10) || 'local-check';
  const leftText = 'ΛRC EXAMINED';
  const statusMap = {
    'surface-verified': { label: `VERIFIED · ${shortHash}`, fill: '#15803d', dot: '#4ade80' },
    'proof-verified': { label: `KEY-SIGNED · ${shortHash}`, fill: '#166534', dot: '#4ade80' },
    'dry-run': { label: `DRY-RUN · ${shortHash}`, fill: '#92400e', dot: '#fbbf24' },
    'failed': { label: `HOLD · ${shortHash}`, fill: '#991b1b', dot: '#f87171' },
  };
  const meta = statusMap[standing] || statusMap['proof-verified'];
  const rightText = `${meta.label} · ${valuesCount}v`;

  const leftW = 108;
  const rightW = Math.max(176, rightText.length * 6.8 + 26);
  const totalW = Math.round(leftW + rightW);
  const title = `ARC Examined (${agentName}): ${rightText}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="24" role="img" aria-label="${escapeXml(title)}">`,
    `  <title>${escapeXml(title)}</title>`,
    `  <defs>`,
    `    <linearGradient id="arcGrad" x2="0" y2="100%">`,
    `      <stop offset="0" stop-color="#ffffff" stop-opacity="0.08"/>`,
    `      <stop offset="1" stop-color="#000000" stop-opacity="0.18"/>`,
    `    </linearGradient>`,
    `    <clipPath id="arcClip"><rect width="${totalW}" height="24" rx="4" fill="#fff"/></clipPath>`,
    `  </defs>`,
    `  <g clip-path="url(#arcClip)">`,
    `    <rect width="${leftW}" height="24" fill="#121417"/>`,
    `    <rect x="${leftW}" width="${rightW}" height="24" fill="${meta.fill}"/>`,
    `    <rect width="${totalW}" height="24" fill="url(#arcGrad)"/>`,
    `    <rect x="0.5" y="0.5" width="${totalW - 1}" height="23" rx="3.5" fill="none" stroke="#d4af37" stroke-opacity="0.35"/>`,
    `  </g>`,
    `  <circle cx="13" cy="12" r="3.2" fill="${meta.dot}"/>`,
    `  <g font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.5" font-weight="600" letter-spacing="0.4">`,
    `    <text x="22" y="15.5" fill="#f3d678">${escapeXml(leftText)}</text>`,
    `    <text x="${leftW + 10}" y="15.5" fill="#f8fafc">${escapeXml(rightText)}</text>`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}

export function renderBadgeMarkdown({
  badgePath = './arc-standing-badge.svg',
  agentName = 'agent',
  exchangeUrl = null,
} = {}) {
  // The badge links to the agent's own register page. The page says plainly when the name
  // is not in the register snapshot yet, so the link never overstates standing.
  exchangeUrl = exchangeUrl || agentPageUrl(agentName);
  return `[![ARC Examined — ${agentName}](${badgePath})](${exchangeUrl})`;
}

export function agentPageUrl(agentName = 'agent') {
  return `https://recursive-settlement.com/assets/agent?name=${encodeURIComponent(agentName)}`;
}
