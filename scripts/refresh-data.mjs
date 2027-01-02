#!/usr/bin/env node
// scripts/refresh-data.mjs — dataset refresh runner (scheduled or manual).
//
// Runs every dataset generator — the existing ingestion scripts (senate roster,
// budget absorption, tender anomalies, CECM roster) and the new ones (public debt,
// audit opinions, pending bills) — and finishes with the fail-hard structural
// validation. Any failing step exits non-zero immediately: a broken dataset never
// produces a reviewable diff.
//
// Usage:
//   node scripts/refresh-data.mjs                  # all steps, validation last
//   node scripts/refresh-data.mjs debt audit       # only steps whose name matches
//   node scripts/refresh-data.mjs --skip senate    # everything except the named steps
//
// CI companion: .github/workflows/data-refresh.yml runs this on a schedule, gates
// on the core checks, and opens a pull request with the regenerated datasets.
// Nothing is ever auto-merged; the PR is for human review.

import { spawnSync } from "node:child_process";

const STEPS = [
  { name: "senate", cmd: "npm", args: ["run", "data:senate"] },
  { name: "absorption", cmd: "npm", args: ["run", "data:absorption"] },
  { name: "tender-anomalies", cmd: "npm", args: ["run", "data:tender-anomalies"] },
  { name: "cecm", cmd: "npm", args: ["run", "data:cecm"] },
  { name: "public-debt", cmd: "npm", args: ["run", "data:public-debt"] },
  { name: "debt-source-series", cmd: "npm", args: ["run", "data:debt-source-series"] },
  { name: "audit-opinions", cmd: "npm", args: ["run", "data:audit-opinions"] },
  { name: "audit-findings", cmd: "npm", args: ["run", "data:audit-findings"] },
  { name: "pending-bills", cmd: "npm", args: ["run", "data:pending-bills"] },
  { name: "verified-sources", cmd: "npm", args: ["run", "data:verified-sources"] },
  { name: "crosschecks", cmd: "npm", args: ["run", "data:crosschecks"] },
  { name: "gazette", cmd: "npm", args: ["run", "data:gazette"] },
];

const argv = process.argv.slice(2);
const skip = new Set();
const only = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--skip") {
    const value = argv[++i];
    if (!value) {
      console.error("refresh-data: --skip requires a comma-separated step name");
      process.exit(2);
    }
    for (const s of value.split(",")) skip.add(s.trim());
  } else {
    only.push(argv[i].toLowerCase());
  }
}

const selected = STEPS.filter((s) => {
  if (skip.has(s.name)) return false;
  if (only.length && !only.some((o) => s.name.includes(o))) return false;
  return true;
});
if (only.length && selected.length === 0) {
  console.error(`refresh-data: no steps match ${only.join(", ")}`);
  process.exit(2);
}

function run(name, cmd, args) {
  console.log(`\n=== refresh-data: ${name} ===`);
  const res = spawnSync(cmd, args, { stdio: "inherit" });
  if (res.error) {
    console.error(`refresh-data: failed to start '${name}': ${res.error.message}`);
    process.exit(1);
  }
  if (res.status !== 0) {
    console.error(`refresh-data: step '${name}' failed (exit ${res.status}) — aborting, no further steps run.`);
    process.exit(res.status ?? 1);
  }
}

for (const step of selected) run(step.name, step.cmd, step.args);
if (!skip.has("validate")) run("validate", "npm", ["run", "data:validate"]);

console.log(`\nrefresh-data: OK (${selected.length} generator step(s)${skip.has("validate") ? "" : " + validation"})`);
