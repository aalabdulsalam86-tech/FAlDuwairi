#!/usr/bin/env bash
# Lighthouse (mobile) on the public pages, three runs each, with simulated and DevTools throttling.
# Prints the median performance score, LCP, TBT and CLS, plus accessibility, best practices and SEO.
#
#   scripts/lighthouse.sh https://daftar.example          # production domain (the numbers that count)
#   scripts/lighthouse.sh http://localhost:3000           # local `npm run build && npm start`
#
# Needs Chrome or Chromium (set CHROME_PATH if it is not found) and network access to npm for `npx lighthouse`.
# Reports are kept in ./lighthouse-reports/ (git-ignored) for a closer look.
set -euo pipefail

BASE="${1:?usage: scripts/lighthouse.sh <base-url>}"
BASE="${BASE%/}"
PAGES=("/" "/pricing" "/features" "/login")
OUT="lighthouse-reports/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"

for method in simulate devtools; do
  for page in "${PAGES[@]}"; do
    name=$(echo "${page}" | tr '/' '_'); name=${name:-_}
    for i in 1 2 3; do
      npx -y lighthouse@12 "${BASE}${page}" --quiet --form-factor=mobile --throttling-method="$method" \
        --chrome-flags="--headless=new --no-sandbox" \
        --only-categories=performance,accessibility,best-practices,seo \
        --output=json --output-path="$OUT/${method}${name}-${i}.json" >/dev/null 2>&1 || true
    done
    node -e '
      const [dir, method, name, page] = process.argv.slice(1);
      const fs = require("fs");
      const runs = [1, 2, 3].map((i) => `${dir}/${method}${name}-${i}.json`).filter((f) => fs.existsSync(f))
        .map((f) => JSON.parse(fs.readFileSync(f, "utf8"))).filter((r) => !r.runtimeError);
      if (!runs.length) { console.log(`${method.padEnd(8)} ${page.padEnd(10)} no successful run`); process.exit(0); }
      const med = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
      const audit = (id) => med(runs.map((r) => r.audits[id].numericValue));
      const cat = (id) => Math.round(med(runs.map((r) => r.categories[id].score * 100)));
      console.log(`${method.padEnd(8)} ${page.padEnd(10)} perf ${cat("performance")}  LCP ${(audit("largest-contentful-paint") / 1000).toFixed(1)} s` +
        `  TBT ${Math.round(audit("total-blocking-time"))} ms  CLS ${audit("cumulative-layout-shift").toFixed(3)}` +
        `  a11y ${cat("accessibility")}  bp ${cat("best-practices")}  seo ${cat("seo")}  (${runs.length} runs)`);
    ' "$OUT" "$method" "$name" "$page"
  done
done
echo "Reports: $OUT"
