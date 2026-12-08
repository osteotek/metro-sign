#!/usr/bin/env node
// Works out the next release from the repository's own history: the version number and the
// list of changes since the previous release. Used by .github/workflows/release.yml.
//
// A release is only due when something that goes into the screen savers has changed: their
// own sources, the shared modules they bundle, or the scripts that build them. Changes to the
// page alone, the documentation or the tests do not make new savers.
//
//   node tools/next-release.mjs [--changes FILE]
//
// Versions are vMAJOR.MINOR tags. Each release is the highest existing one with MINOR + 1; to
// start a new major version, push a vN.0 tag by hand and numbering continues from there.
// Prints `release=`, `version=`, `tag=` and `previous=` lines (the format of $GITHUB_OUTPUT), and
// writes the changes as Markdown to FILE. `release=false` means the savers have not changed
// since the previous release.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The highest vMAJOR.MINOR among the tag names, as { major, minor, tag }, or null. */
export function latestVersion(tags) {
  return (
    tags
      .map((tag) => /^v(\d+)\.(\d+)$/.exec(tag.trim()))
      .filter(Boolean)
      .map(([tag, major, minor]) => ({ tag, major: Number(major), minor: Number(minor) }))
      .sort((a, b) => b.major - a.major || b.minor - a.minor)[0] ?? null
  );
}

/** The version after `latest` (from latestVersion); 1.0 when there is none yet. */
export function nextVersion(latest) {
  return latest ? `${latest.major}.${latest.minor + 1}` : '1.0';
}

/**
 * The changes as Markdown. commits: [{ sha, subject }] newest first; repo: "owner/name" for
 * links, or '' to leave them out.
 */
export function formatChanges(commits, previousTag, tag, repo) {
  const link = (sha) => (repo ? `[\`${sha.slice(0, 7)}\`](https://github.com/${repo}/commit/${sha})` : `\`${sha.slice(0, 7)}\``);
  const lines = [previousTag ? `## Changes since ${previousTag}` : '## Changes', ''];
  for (const { sha, subject } of commits) lines.push(`- ${subject} (${link(sha)})`);
  if (previousTag && repo) lines.push('', `Full comparison: https://github.com/${repo}/compare/${previousTag}...${tag}`);
  return `${lines.join('\n')}\n`;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

/** Everything a saver is built from: paths, relative to the repository root. */
export function saverInputs(root) {
  const bundled = execFileSync(process.execPath, ['tools/bundle.mjs', 'saver/entry.js', '--list'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  // The test that drives the Windows saver lives beside it but is not part of it.
  return [...bundled, 'saver', 'windows', ':(exclude)windows/MetroSign.ShellTest', 'tools/bundle.mjs', 'tools/package.sh'];
}

function main() {
  const out = process.argv.indexOf('--changes');
  const changesFile = out >= 0 ? process.argv[out + 1] : null;
  const latest = latestVersion(git('tag', '--list', 'v*').split('\n'));
  const version = nextVersion(latest);
  const range = latest ? [`${latest.tag}..HEAD`] : ['--max-count=50', 'HEAD'];
  const root = git('rev-parse', '--show-toplevel');
  const log = git('log', '--no-merges', '--pretty=format:%H%x09%s', ...range, '--', ...saverInputs(root));
  const commits = log ? log.split('\n').map((line) => ({ sha: line.slice(0, 40), subject: line.slice(41) })) : [];
  if (changesFile) writeFileSync(changesFile, formatChanges(commits, latest?.tag ?? null, `v${version}`, process.env.GITHUB_REPOSITORY ?? ''));
  console.log(`release=${commits.length > 0}`);
  console.log(`version=${version}`);
  console.log(`tag=v${version}`);
  console.log(`previous=${latest?.tag ?? ''}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
