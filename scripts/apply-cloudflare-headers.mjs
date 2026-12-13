// Apply the response headers in _headers at the Cloudflare zone edge.
// GitHub Pages ignores _headers, so production needs an equivalent
// Response Header Transform Rule. Requires a scoped API token with
// Zone:Read and Zone:Transform Rules:Edit for readobiism.com.
//
// Usage:
//   $env:CLOUDFLARE_API_TOKEN = "<token>"
//   node scripts/apply-cloudflare-headers.mjs
//
// Use --dry-run to print the rule without calling Cloudflare.

const token = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
const zoneName = String(process.env.CLOUDFLARE_ZONE_NAME || 'readobiism.com').trim();
const zoneIdFromEnv = String(process.env.CLOUDFLARE_ZONE_ID || '').trim();
const ruleName = String(process.env.CLOUDFLARE_HEADERS_RULE_NAME || 'OBI-ISM security headers').trim();
const dryRun = process.argv.includes('--dry-run');

const rule = {
  action: 'rewrite',
  action_parameters: {
    headers: {
      'Strict-Transport-Security': { operation: 'set', value: 'max-age=31536000; includeSubDomains; preload' },
      'X-Content-Type-Options': { operation: 'set', value: 'nosniff' },
      'X-Frame-Options': { operation: 'set', value: 'DENY' },
      // This CSP only restricts framing; it does not restrict scripts/styles,
      // so it is safe to add before a full CSP audit.
      'Content-Security-Policy': { operation: 'set', value: "frame-ancestors 'none'" },
      'Referrer-Policy': { operation: 'set', value: 'strict-origin-when-cross-origin' },
      'Permissions-Policy': { operation: 'set', value: 'camera=(), microphone=(), geolocation=(), payment=(self), usb=()' },
      // Google sign-in needs popup communication in browsers without FedCM.
      'Cross-Origin-Opener-Policy': { operation: 'set', value: 'same-origin-allow-popups' },
      'Cross-Origin-Resource-Policy': { operation: 'set', value: 'same-origin' },
    },
  },
  expression: `(http.host eq "${zoneName}" or http.host eq "www.${zoneName}")`,
  description: ruleName,
  enabled: true,
};

if (dryRun) {
  console.log(JSON.stringify(rule, null, 2));
  process.exit(0);
}
if (!token) {
  console.error('Set CLOUDFLARE_API_TOKEN to a token with Zone:Read and Zone:Transform Rules:Edit.');
  process.exit(1);
}

const api = 'https://api.cloudflare.com/client/v4';
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

async function apiRequest(path, options = {}) {
  const response = await fetch(api + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    const message = payload.errors?.map(error => error.message).filter(Boolean).join('; ') || `Cloudflare returned ${response.status}.`;
    throw new Error(message);
  }
  return payload.result;
}

async function main() {
  let zoneId = zoneIdFromEnv;
  if (!zoneId) {
    const zones = await apiRequest(`/zones?name=${encodeURIComponent(zoneName)}`);
    zoneId = zones?.[0]?.id || '';
  }
  if (!zoneId) throw new Error(`No Cloudflare zone found for ${zoneName}.`);

  const endpoint = `/zones/${zoneId}/rulesets/phases/http_response_headers_transform/entrypoint`;
  let rules = [];
  try {
    const entrypoint = await apiRequest(endpoint);
    rules = Array.isArray(entrypoint?.rules) ? entrypoint.rules : [];
  } catch (error) {
    // A missing entrypoint means this zone has no response-header rules yet.
    if (!/not found|does not exist|404/i.test(String(error.message))) throw error;
  }

  const nextRules = rules.filter(item => item.description !== ruleName);
  nextRules.push(rule);
  await apiRequest(endpoint, { method: 'PUT', body: JSON.stringify({ rules: nextRules }) });
  console.log(`Applied ${ruleName} to ${zoneName} (${nextRules.length} response header rule(s)).`);
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
