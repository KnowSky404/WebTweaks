import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('requires scoped metadata and a version bump for distributed source changes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'userscript-contract-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (...args) => execFileSync('git', args, { cwd: root });
  const file = 'scripts/example-co-uk/tool.user.js';
  const url = 'https://raw.githubusercontent.com/KnowSky404/WebTweaks/main/' + file;
  const write = (source) => writeFileSync(join(root, file), source);
  const lint = () => spawnSync(process.execPath, [
    fileURLToPath(new URL('./check-userscripts.mjs', import.meta.url)), 'HEAD',
  ], { cwd: root, encoding: 'utf8' });
  const source = `// ==UserScript==
// @name Example
// @namespace fixture
// @version 1.2.3
// @description Fixture
// @match https://*.example.co.uk/*
// @noframes
// @grant none
// @downloadURL ${url}
// @updateURL ${url}
// ==/UserScript==
void \`hello
 world
// visible text
\`;
`;
  mkdirSync(join(root, 'scripts/example-co-uk'), { recursive: true });
  write(source);
  writeFileSync(join(root, 'README.md'), `[Install](${url})\n`);
  run('init', '-q');
  run('add', '--all');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost',
    '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Fixture');
  assert.equal(lint().status, 0);

  write(source.replace('*.example.co.uk', 'example.co.uk.other.test'));
  assert.match(lint().stderr, /@match must stay on the target site/);
  assert.match(lint().stderr, /raise @version/);

  write(source.replace('@grant none', '@grant GM_getValue'));
  assert.match(lint().stderr, /raise @version/);
  write(source.replace('@grant none', '@grant GM_getValue').replace('1.2.3', '1.2.4'));
  assert.equal(lint().status, 0);

  write(source.replace('@description Fixture', '@description Docs update'));
  assert.equal(lint().status, 0);

  for (const change of [
    source.replace(' world', '  world'),
    source.replace(' world', '\n world'),
    source.replace('// visible text', '// changed text'),
    source.replace('void ', '// Clarify intent.\nvoid '),
  ]) {
    write(change);
    assert.match(lint().stderr, /raise @version/);
    write(change.replace('1.2.3', '1.2.4'));
    assert.equal(lint().status, 0);
  }
});
