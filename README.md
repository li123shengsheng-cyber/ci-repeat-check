# ci-repeat-check

**The same CI failure keeps coming back — `ci-repeat-check` scans your GitHub Actions workflows for the 12 patterns that cause repeat and flaky failures, and gives you a 0–100 score with a plain-language verdict.**

**同一个 CI 失败反反复复回来——`ci-repeat-check` 扫描你的 GitHub Actions 工作流，查出导致复发与 flaky 失败的 12 种写法，给出 0–100 分和一句白话结论。**

Zero dependencies. Node ≥ 18. Nothing leaves your machine.

零依赖，Node ≥ 18，全程本地运行。

## Quick start / 快速上手

```bash
# from a clone / 克隆后直接跑
node bin/ci-repeat-check.js .github/workflows

# or point it at a repo root / 也可以指向仓库根目录
node bin/ci-repeat-check.js path/to/repo

# machine-readable / 机器可读输出
node bin/ci-repeat-check.js .github/workflows --json

# CI gate: exit 1 when the score is below the threshold (default 70) / CI 门禁：低于阈值（默认 70）退出码为 1
node bin/ci-repeat-check.js .github/workflows --min-score=80
```

## Example output / 输出示例

```
ci-repeat-check — /repo/.github/workflows
Workflow files scanned: 1
Score: 7/100 — CHRONIC
Findings: 12 (high 5, medium 4, low 3)

[CR-01][high] ci.yml:12 Action referenced by a mutable ref (@main / @master / @latest / no ref) … → pin-the-action
[CR-02][high] ci.yml:7 continue-on-error: true masks real failures … → remove-or-scope
…
```

Verdicts / 结论分档：`STABLE` (≥90) · `MOSTLY STABLE` (≥70) · `FLAKY RISK` (≥40) · `CHRONIC` (<40)

## The 12 rules / 12 条规则

| Rule | Severity | What it catches / 查什么 |
|---|---|---|
| CR-01 | high | Action pinned to a mutable ref (`@main`, `@master`, `@latest`, no ref) / Action 用可变引用 |
| CR-02 | high | `continue-on-error: true` masking real failures / 假绿掩盖真失败 |
| CR-03 | medium | Job without `timeout-minutes` / Job 没写超时 |
| CR-04 | high | `\|\| true` swallowing exit codes / `\|\| true` 吞退出码 |
| CR-05 | medium | Hard-coded `sleep` used as a wait / 写死 sleep 当等待 |
| CR-06 | medium | `actions/cache` key without `hashFiles()` / 缓存 key 没哈希锁文件 |
| CR-07 | medium | No top-level `permissions:` / 没有顶层权限收窄 |
| CR-08 | low | No `concurrency:` block / 没有并发去重 |
| CR-09 | high | Secret echoed in a run step / run 里 echo secret |
| CR-10 | low | Matrix without `fail-fast: false` / 矩阵没关 fail-fast |
| CR-11 | low | `upload-artifact` without `retention-days` / 产物没设保留期 |
| CR-12 | high | `curl \| bash` remote script execution / 远程脚本直接管道执行 |

Every finding comes with the file, line, evidence and a concrete fix action (`pin-the-action`, `wait-on-condition`, `hash-the-key`, …).

每条发现都带文件、行号、证据和一个明确的处理动作。

## Try the examples / 试跑示例

```bash
node bin/ci-repeat-check.js examples/healthy   # 100/100 — STABLE
node bin/ci-repeat-check.js examples/flaky     # 7/100 — CHRONIC, all 12 rules hit
```

## Tests / 测试

```bash
npm test   # 12 tests, all passing
```

## Why / 为什么做这个

Inspired by the "CI replay" idea seen in recent agent-skill work: recurring failures should be treated as a pattern problem, not bad luck. Most repeat CI failures are written into the workflow file itself — mutable action refs, masked exit codes, stale caches, sleep-based waits. This tool reads the file and points at the line.

灵感来自近期 agent skill 圈的「CI 复发失败」思路：反复出现的失败不是运气问题，是模式问题。多数复发失败就写在工作流文件里——可变引用、被吞的退出码、过期缓存、sleep 等待。这个工具把文件读一遍，指到具体那一行。

## License

MIT
