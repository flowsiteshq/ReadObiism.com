# Production security headers

GitHub Pages does not support `_headers`; the file in the repository is kept as
the source of truth for a proxy or Pages host, but it does not affect
`readobiism.com` today.

The site is behind Cloudflare, so apply the same headers with a **Response
Header Transform Rule** at the zone edge.

1. In Cloudflare, create an API token for the `readobiism.com` zone with:
   - **Zone:Read**
   - **Zone:Transform Rules:Edit**
2. Set the token in the shell (PowerShell):
   ```powershell
   $env:CLOUDFLARE_API_TOKEN = "<token>"
   ```
3. Preview the rule:
   ```powershell
   node scripts/apply-cloudflare-headers.mjs --dry-run
   ```
4. Apply it:
   ```powershell
   node scripts/apply-cloudflare-headers.mjs
   ```
5. Verify from a machine outside Cloudflare:
   ```powershell
   curl.exe -I https://readobiism.com/
   curl.exe -I https://readobiism.com/admin/login.html
   ```

The rule sets HSTS, `X-Content-Type-Options`, `X-Frame-Options`, a strict
referrer policy, a restrictive permissions policy, and cross-origin headers.
The opener policy permits pop-ups for Google sign-in; test that flow on staging
before applying the rule. It targets the apex and `www` hosts. Keep the rule idempotent: the
script updates the rule with the description `OBI-ISM security headers` instead
of adding a duplicate.

Do not add a strict Content-Security-Policy until inline scripts/styles and the
third-party checkout dependencies have been inventoried; a premature CSP will
break sign-in and payment flows.
