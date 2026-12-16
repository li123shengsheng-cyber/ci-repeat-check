'use strict';
const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'vendor']);

const RULES = {
  'CR-01': { severity: 'high',   action: 'pin-the-action', en: 'Action referenced by a mutable ref (@main / @master / @latest / no ref) — upstream can change or break it overnight', zh: 'Action 用了可变引用（@main / @master / @latest / 没写版本）——上游随时变，CI 会无缘无故复发失败' },
  'CR-02': { severity: 'high',   action: 'remove-or-scope', en: 'continue-on-error: true masks real failures — the run goes green while the step actually failed', zh: 'continue-on-error: true 会把真失败刷成绿灯——假绿是复发问题最常见的藏身处' },
  'CR-03': { severity: 'medium', action: 'add-timeout', en: 'Job has no timeout-minutes — a hung step can burn the full 6-hour default and block the queue', zh: 'Job 没写 timeout-minutes——一步卡死能烧满默认 6 小时并堵住队列' },
  'CR-04': { severity: 'high',   action: 'remove-mask', en: '"|| true" swallows the exit code — failures become invisible and keep coming back', zh: '"|| true" 吞掉退出码——失败变得不可见，只会反复回来' },
  'CR-05': { severity: 'medium', action: 'wait-on-condition', en: 'Hard-coded sleep used as a wait — the classic flaky-CI pattern; wait on a condition instead', zh: '用写死的 sleep 当等待——最经典的 flaky 来源；应改成等条件成立' },
  'CR-06': { severity: 'medium', action: 'hash-the-key', en: 'actions/cache used but the key never calls hashFiles() — stale caches survive lockfile changes and cause phantom failures', zh: '用了 actions/cache 但缓存 key 没调 hashFiles()——锁文件变了还在用旧缓存，制造幽灵失败' },
  'CR-07': { severity: 'medium', action: 'add-permissions', en: 'No top-level permissions: block — the token gets broad default permissions the workflow probably does not need', zh: '没有顶层 permissions:——令牌拿到过宽的默认权限，工作流多半用不上' },
  'CR-08': { severity: 'low',    action: 'add-concurrency', en: 'No concurrency: block — rapid pushes stack up duplicate runs that race each other and waste minutes', zh: '没有 concurrency:——连推几次会堆起互相抢资源的重复运行，白烧分钟' },
  'CR-09': { severity: 'high',   action: 'never-echo-secrets', en: 'A secret is echoed in a run step — it can land in logs (masked or not, this is a leak waiting to happen)', zh: 'run 步骤里 echo 了 secret——迟早进日志，等于在等泄漏' },
  'CR-10': { severity: 'low',    action: 'set-fail-fast-false', en: 'Matrix build without fail-fast: false — the first failing leg cancels the rest, hiding whether the failure is platform-specific', zh: '矩阵构建没写 fail-fast: false——第一条腿一挂其余全取消，看不出失败是不是某个平台独有' },
  'CR-11': { severity: 'low',    action: 'set-retention', en: 'upload-artifact without retention-days — artifacts pile up to the storage quota and uploads start failing', zh: 'upload-artifact 没写 retention-days——产物堆到配额满，上传就开始失败' },
  'CR-12': { severity: 'high',   action: 'download-verify-pin', en: 'Piping a remote script straight into a shell (curl | bash) — unpinned, unverified code runs with your CI token', zh: '把远程脚本直接管道进 shell（curl | bash）——没固定版本、没校验，拿着你的 CI 令牌跑' },
};
const DEDUCT = { high: 12, medium: 6, low: 3 };

function collectFiles(root) {
  const stat = fs.statSync(root);
  if (stat.isFile()) return [root];
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name)); }
      else if (e.isFile() && /\.ya?ml$/.test(e.name)) out.push(path.join(dir, e.name));
    }
  })(root);
  return out.sort();
}

function parseJobs(lines) {
  // Minimal indentation-based job splitter for the `jobs:` mapping.
  const jobs = [];
  let inJobs = false, current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (inJobs && /^\S/.test(line)) break; // left the jobs mapping
    if (!inJobs) continue;
    const m = line.match(/^  ([A-Za-z0-9_.-]+):\s*(#.*)?$/);
    if (m) { current = { name: m[1], line: i + 1, lines: [] }; jobs.push(current); continue; }
    if (current) current.lines.push(line);
  }
  return jobs;
}

function scanFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  const findings = [];
  const add = (rule, line, evidence) => findings.push({ rule, severity: RULES[rule].severity, action: RULES[rule].action, message: RULES[rule].en, messageZh: RULES[rule].zh, file, line, evidence: String(evidence || '').trim().slice(0, 120) });

  lines.forEach((line, i) => {
    const ln = i + 1;
    const uses = line.match(/\buses:\s*([^\s#]+)/);
    if (uses) {
      const ref = uses[1];
      const at = ref.lastIndexOf('@');
      if (at === -1 || /@(main|master|latest|HEAD)$/.test(ref)) add('CR-01', ln, ref);
    }
    if (/continue-on-error:\s*true\b/.test(line)) add('CR-02', ln, line);
    if (/\|\|\s*true\b/.test(line)) add('CR-04', ln, line);
    if (/\b(?:run:|&&|;|\|)\s*[^\n]*\bsleep\s+\d/.test(line) || /^\s*-?\s*sleep\s+\d/.test(line)) add('CR-05', ln, line);
    if (/echo\b[^\n]*\$\{\{\s*secrets\./.test(line)) add('CR-09', ln, line);
    if (/\b(curl|wget)\b[^\n]*\|\s*(sudo\s+)?(ba)?sh\b/.test(line)) add('CR-12', ln, line);
  });

  for (const job of parseJobs(lines)) {
    if (!job.lines.some(l => /^\s+timeout-minutes:/.test(l))) add('CR-03', job.line, 'job: ' + job.name);
  }
  if (/uses:\s*actions\/cache@/.test(text) && !/hashFiles\(/.test(text)) add('CR-06', lines.findIndex(l => /actions\/cache@/.test(l)) + 1, 'actions/cache without hashFiles()');
  if (!/^permissions:/m.test(text)) add('CR-07', 1, 'no top-level permissions:');
  if (!/^concurrency:/m.test(text) && !/^\s+concurrency:/m.test(text)) add('CR-08', 1, 'no concurrency:');
  if (/^\s+matrix:/m.test(text) && !/fail-fast:\s*false/.test(text)) add('CR-10', lines.findIndex(l => /^\s+matrix:/.test(l)) + 1, 'matrix without fail-fast: false');
  if (/uses:\s*actions\/upload-artifact@/.test(text) && !/retention-days:/.test(text)) add('CR-11', lines.findIndex(l => /upload-artifact@/.test(l)) + 1, 'upload-artifact without retention-days');
  return findings;
}

function verdictFor(score) {
  if (score >= 90) return 'STABLE';
  if (score >= 70) return 'MOSTLY STABLE';
  if (score >= 40) return 'FLAKY RISK';
  return 'CHRONIC';
}

function scan(target) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) throw new Error('path not found: ' + target);
  const files = collectFiles(root);
  if (!files.length) throw new Error('no .yml/.yaml workflow files found under: ' + target);
  const findings = [];
  for (const f of files) findings.push(...scanFile(f));
  let score = 100;
  for (const f of findings) score -= DEDUCT[f.severity];
  score = Math.max(0, score);
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  return { target: root, files: files.length, findings, counts, score, verdict: verdictFor(score) };
}

function formatReport(r) {
  const out = [];
  out.push(`ci-repeat-check — ${r.target}`);
  out.push(`Workflow files scanned: ${r.files}`);
  out.push(`Score: ${r.score}/100 — ${r.verdict}`);
  out.push(`Findings: ${r.findings.length} (high ${r.counts.high}, medium ${r.counts.medium}, low ${r.counts.low})`);
  if (!r.findings.length) { out.push('No repeat-failure patterns found. Your CI is boring — in the good way.'); return out.join('\n'); }
  out.push('');
  for (const f of r.findings) out.push(`[${f.rule}][${f.severity}] ${path.basename(f.file)}:${f.line} ${f.message}  → ${f.action}`);
  return out.join('\n');
}

module.exports = { scan, scanFile, formatReport, verdictFor, RULES };
