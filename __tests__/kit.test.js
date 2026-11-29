const { spawnSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

/**
 * The common kit (`.claude/hooks/`, `.claude/agents/`, `scripts/kit/`), copied
 * byte for byte from the backend's engineering standard, section 0. Its own
 * suite, `scripts/kit/kit.test.mjs`, runs under node:test, not jest (jest's
 * `testPathIgnorePatterns` leaves `/scripts/kit/` alone), so it is spawned here
 * and `npm test` — `verify` and CI — runs it. Beside it: `docs/MAP.md` is
 * current, the docs map is sound, and `.claude/settings.json` wires the three
 * hooks, section (h).
 */

const root = resolve(__dirname, '..');
const node = (...args) =>
  spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 180_000 });
const passes = (run) => {
  if (run.status !== 0) console.log(`${run.stdout}\n${run.stderr}`);
  expect(run.status).toBe(0);
};

describe('the common kit', () => {
  it('passes its own node:test suite', () => passes(node('--test', 'scripts/kit/kit.test.mjs')), 200_000);

  it('finds docs/MAP.md current', () => passes(node('scripts/kit/map.mjs', '--check')), 60_000);

  it('finds the docs map sound', () => passes(node('scripts/kit/check-docs.mjs', '--map-only')), 60_000);

  it('wires the three hooks in .claude/settings.json', () => {
    const { hooks } = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8'));
    const command = (file) => `node "$CLAUDE_PROJECT_DIR/.claude/hooks/${file}"`;
    const entries = (event) => (hooks?.[event] ?? []).flatMap((entry) => entry.hooks.map((hook) => ({ ...hook, matcher: entry.matcher })));
    expect(entries('PreToolUse')).toContainEqual({ type: 'command', command: command('guard.mjs'), timeout: 5, matcher: 'Bash|Write|Edit|NotebookEdit|Artifact' });
    expect(entries('SessionStart')).toContainEqual(expect.objectContaining({ type: 'command', command: command('session-start.mjs'), timeout: 10 }));
    for (const event of ['Stop', 'SubagentStop']) {
      expect(entries(event)).toContainEqual(expect.objectContaining({ type: 'command', command: command('stop-check.mjs'), timeout: 10 }));
    }
  });
});

/**
 * This repository's role agent (snoopy-backend ENGINEERING-STANDARD (g), ADR-0055): its own file,
 * never kit, following the template all four follow — read-only tools, both jobs, the reviewer's
 * checks, and every home it names a path in this repository that exists (the backend's
 * `snoopy-backend/test/claude-install.test.ts` holds its own the same way).
 */
describe("the mobile front end's role agent", () => {
  it('follows the template: read-only tools, both jobs, the reviewer\'s checks, and every home it names exists', () => {
    const text = readFileSync(join(root, '.claude/agents/mobile-frontend.md'), 'utf8');
    const [, fm, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/u.exec(text) ?? [];
    const field = (key) => new RegExp(`^${key}: (.*)$`, 'mu').exec(fm ?? '')?.[1];
    expect(field('name')).toBe('mobile-frontend');
    expect(field('tools')).toBe('Read, Grep, Glob, Bash');
    expect(field('model')).toBe('inherit');
    expect(field('description')).toMatch(/Job \(a\).*job \(b\)/su);
    expect(body).toMatch(
      /<!-- autom8x role agent v1 — snoopy-mobile\/\.claude\/agents\/mobile-frontend\.md; this repository's own, not kit; template: docs\/platform\/ENGINEERING-STANDARD\.md \(g\) -->/u,
    );
    expect(body.trim().split('\n').length).toBeLessThanOrEqual(40);
    for (const part of [
      "**The mobile front end's standards: each rule's one home.**",
      '**Job (a): the design check.**',
      '**Job (b): the one review of a pull request in this repository.**',
      '`.claude/agents/reviewer.md`',
    ]) {
      expect([part, body.includes(part)]).toEqual([part, true]);
    }
    const homes = [...body.matchAll(/`((?:[\w.-]+\/)*[\w.-]+\.(?:md|mjs|ts|tsx|json)|(?:[\w.-]+\/)+)`/gu)].map(([, path]) => path);
    expect(homes.length).toBeGreaterThanOrEqual(15);
    for (const path of homes) expect([path, existsSync(join(root, path))]).toEqual([path, true]);
  });
});
