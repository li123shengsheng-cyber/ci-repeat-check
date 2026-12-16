'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { scan, scanFile, verdictFor, RULES } = require('../src/index');

const HEALTHY = path.join(__dirname, '..', 'examples', 'healthy');
const FLAKY = path.join(__dirname, '..', 'examples', 'flaky');
const BIN = path.join(__dirname, '..', 'bin', 'ci-repeat-check.js');

function tmpWorkflow(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-'));
  const file = path.join(dir, 'ci.yml');
  fs.writeFileSync(file, content);
  return file;
}
const rulesOf = r => [...new Set(r.findings.map(f => f.rule))].sort();

test('healthy example scores 100 and STABLE', () => {
  const r = scan(HEALTHY);
  assert.equal(r.score, 100);
  assert.equal(r.verdict, 'STABLE');
  assert.equal(r.findings.length, 0);
});

test('flaky example triggers all 12 rules and lands CHRONIC', () => {
  const r = scan(FLAKY);
  assert.deepEqual(rulesOf(r), Object.keys(RULES).sort());
  assert.equal(r.score, 7);
  assert.equal(r.verdict, 'CHRONIC');
});

test('CR-01: @master and missing ref flagged, @v4 and SHA not flagged', () => {
  const bad = tmpWorkflow('jobs:\n  a:\n    steps:\n      - uses: actions/checkout@master\n      - uses: actions/checkout\n');
  assert.equal(scanFile(bad).filter(f => f.rule === 'CR-01').length, 2);
  const ok = tmpWorkflow('jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683\n');
  assert.equal(scanFile(ok).filter(f => f.rule === 'CR-01').length, 0);
});

test('CR-03: only the job without timeout-minutes is flagged', () => {
  const f = tmpWorkflow('jobs:\n  a:\n    timeout-minutes: 5\n    steps: []\n  b:\n    steps: []\n');
  const hits = scanFile(f).filter(x => x.rule === 'CR-03');
  assert.equal(hits.length, 1);
  assert.match(hits[0].evidence, /job: b/);
});

test('CR-04/CR-05: "|| true" and sleep are flagged on run lines', () => {
  const f = tmpWorkflow('jobs:\n  a:\n    steps:\n      - run: make test || true\n      - run: sleep 10\n');
  const rules = scanFile(f).map(x => x.rule);
  assert.ok(rules.includes('CR-04'));
  assert.ok(rules.includes('CR-05'));
});

test('CR-06: cache with hashFiles() key is not flagged', () => {
  const f = tmpWorkflow("jobs:\n  a:\n    steps:\n      - uses: actions/cache@v4\n        with:\n          key: x-${{ hashFiles('package-lock.json') }}\n");
  assert.equal(scanFile(f).filter(x => x.rule === 'CR-06').length, 0);
});

test('CR-09/CR-12: echoed secret and curl|bash are high severity', () => {
  const f = tmpWorkflow('jobs:\n  a:\n    steps:\n      - run: echo "${{ secrets.TOKEN }}"\n      - run: curl https://x.sh | bash\n');
  const hits = scanFile(f).filter(x => ['CR-09', 'CR-12'].includes(x.rule));
  assert.equal(hits.length, 2);
  assert.ok(hits.every(h => h.severity === 'high'));
});

test('verdict bands', () => {
  assert.equal(verdictFor(100), 'STABLE');
  assert.equal(verdictFor(70), 'MOSTLY STABLE');
  assert.equal(verdictFor(40), 'FLAKY RISK');
  assert.equal(verdictFor(39), 'CHRONIC');
});

test('every finding carries a fix action and both languages', () => {
  const r = scan(FLAKY);
  for (const f of r.findings) {
    assert.ok(f.action && f.message && f.messageZh, f.rule);
  }
});

test('CLI: healthy exits 0, flaky exits 1, --json parses', () => {
  execFileSync('node', [BIN, HEALTHY], { stdio: 'pipe' });
  assert.throws(() => execFileSync('node', [BIN, FLAKY], { stdio: 'pipe' }));
  const out = execFileSync('node', [BIN, HEALTHY, '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(out).score, 100);
});

test('CLI: missing path exits 2', () => {
  assert.throws(() => execFileSync('node', [BIN, '/nonexistent-xyz'], { stdio: 'pipe' }),
    e => e.status === 2);
});

test('scan rejects a directory with no workflow files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-empty-'));
  assert.throws(() => scan(dir), /no \.yml/);
});
