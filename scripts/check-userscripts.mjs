import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const files = (output) => output.split('\0').filter(Boolean);
const errors = [];
const check = (condition, file, message) => {
  if (!condition) errors.push(`${file}: ${message}`);
};
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const behaviorFields = ['match', 'include', 'exclude', 'exclude-match', 'grant', 'connect', 'run-at', 'require', 'noframes', 'sandbox', 'inject-into'];
const canonical = 'https://raw.githubusercontent.com/KnowSky404/WebTweaks/main/';

function metadata(source) {
  const block = source.match(/^\/\/ ==UserScript==\r?\n([\s\S]*?)^\/\/ ==\/UserScript==\r?$/m);
  if (!block || block.index !== 0) return;
  const values = new Map();
  for (const [, key, value] of block[1].matchAll(/^\/\/ @(\S+)[ \t]+([^\r\n]+)$/gm)) {
    if (!values.has(key)) values.set(key, []);
    values.get(key).push(value.trim());
  }
  const behavior = behaviorFields.map((field) => [field, values.get(field) ?? []]);
  if (/^\/\/ @noframes[ \t]*$/m.test(block[1])) {
    behavior.push(['noframes', true]);
  }
  return {
    values,
    behavior: JSON.stringify(behavior),
    source: source.slice(block[0].length).split(/\r?\n/)
      .map((line) => line.trim()).filter((line) => line && !line.startsWith('//')).join('\n'),
  };
}

function newerVersion(current, previous) {
  const next = current.split('.').map(BigInt);
  const old = previous.split('.').map(BigInt);
  const index = next.findIndex((part, i) => part !== old[i]);
  return index !== -1 && next[index] > old[index];
}

const args = process.argv.slice(2);
if (args.length > 1) throw new Error('Usage: node scripts/check-userscripts.mjs [BASE]');
const base = args[0] && git('rev-parse', '--verify', '--end-of-options', `${args[0]}^{commit}`).trim();
const paths = files(git('ls-files', '-z', '--', '*.user.js'));
const basePaths = new Set(base ? files(git('ls-tree', '-r', '--name-only', '-z', base)) : []);
const index = readFileSync('README.md', 'utf8');

for (const file of paths) {
  const raw = readFileSync(file, 'utf8');
  const script = metadata(raw);
  const site = file.split('/')[1];
  check(/^scripts\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\.user\.js$/.test(file),
    file, 'use scripts/<site>/<name>.user.js with kebab-case names');
  check(script, file, 'metadata block must start at the first byte');
  if (!script) continue;
  try {
    new Script(raw, { filename: file });
  } catch (error) {
    check(false, file, error.message);
  }
  const get = (field) => script.values.get(field) ?? [];
  for (const field of ['name', 'namespace', 'version', 'description', 'updateURL', 'downloadURL']) {
    check(get(field).length === 1, file, `declare exactly one @${field}`);
  }
  const [version] = get('version');
  check(versionPattern.test(version), file, 'version must be MAJOR.MINOR.PATCH');
  for (const field of ['updateURL', 'downloadURL']) {
    check(get(field)[0] === canonical + file, file, `@${field} must identify this file`);
  }
  check(index.includes(canonical + file), file, 'missing installation link in README.md');
  const matches = [...get('match'), ...get('include')];
  const belongsToSite = (host) => {
    const labels = host.replace(/^\*\./, '').split('.');
    return labels.some((_, offset) => labels.slice(offset).join('-') === site);
  };
  check(matches.length > 0, file, 'declare a page match');
  for (const match of matches) {
    const host = match.match(/^https?:\/\/(\*|(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*)\//i)?.[1];
    check(host && (site === 'cross-site' || belongsToSite(host.toLowerCase())),
      file, `@match must stay on the target site: ${match}`);
  }
  const grants = get('grant');
  check(grants.length > 0 && new Set(grants).size === grants.length &&
    (!grants.includes('none') || grants.length === 1), file, 'use distinct grants or @grant none');
  check(!get('connect').includes('*'), file, 'use specific @connect hosts');
  if (basePaths.has(file)) {
    const previous = metadata(git('show', `${base}:${file}`));
    const oldVersion = previous?.values.get('version')?.[0];
    if (previous && (previous.source !== script.source || previous.behavior !== script.behavior) &&
        versionPattern.test(oldVersion) && versionPattern.test(version)) {
      check(newerVersion(version, oldVersion), file, `raise @version above ${oldVersion} when changing script code`);
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
