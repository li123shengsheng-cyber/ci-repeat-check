#!/usr/bin/env node
'use strict';
const { scan, formatReport } = require('../src/index');

const args = process.argv.slice(2);
const json = args.includes('--json');
const minArg = args.find(a => a.startsWith('--min-score='));
const minScore = minArg ? Number(minArg.split('=')[1]) : 70;
const target = args.find(a => !a.startsWith('--')) || '.';
try {
  const r = scan(target);
  if (json) console.log(JSON.stringify(r, null, 2));
  else console.log(formatReport(r));
  process.exit(r.score >= minScore ? 0 : 1);
} catch (e) {
  console.error('ci-repeat-check: ' + e.message);
  process.exit(2);
}
