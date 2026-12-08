// Packs an ES module and everything it imports into one classic script, for hosts that cannot
// load modules (the macOS screen saver runs the sign's logic in JavaScriptCore).
//
//   node tools/bundle.mjs ENTRY.js OUT.js GlobalName
//   node tools/bundle.mjs ENTRY.js --list      prints the files that would go into the bundle
//
// The entry module's exports become properties of globalThis.GlobalName. Only the module
// syntax this project uses is understood: single-line `import { a, b as c } from './x.js';`
// and `export const|function|class`. Anything else stops the build rather than guessing.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const [entryArg, outArg, globalName] = process.argv.slice(2);
const listOnly = outArg === '--list';
if (!entryArg || !outArg || (!listOnly && !/^[A-Za-z_$][\w$]*$/.test(globalName ?? ''))) {
  console.error('usage: node tools/bundle.mjs ENTRY.js OUT.js GlobalName');
  process.exit(2);
}

const root = process.cwd();
const IMPORT = /^import \{([^}]+)\} from '(\.[^']+)';[ \t]*$/gm;
const EXPORT = /^export (?=(?:const|function|class) ([A-Za-z_$][\w$]*))/gm;
const modules = new Map(); // absolute path → { id, code, exports }
const order = [];

function load(path, chain = []) {
  if (modules.has(path)) return;
  if (chain.includes(path)) throw new Error(`circular import: ${[...chain, path].map((p) => relative(root, p)).join(' → ')}`);
  const source = readFileSync(path, 'utf8');
  const id = relative(root, path);
  const deps = [];
  let code = source.replace(IMPORT, (_, names, from) => {
    const dep = resolve(dirname(path), from);
    deps.push(dep);
    const bindings = names.split(',').map((n) => n.trim()).filter(Boolean).map((n) => n.replace(/\s+as\s+/, ': '));
    return `const { ${bindings.join(', ')} } = __modules[${JSON.stringify(relative(root, dep))}];`;
  });
  const exports = [];
  code = code.replace(EXPORT, (_, name) => {
    exports.push(name);
    return '';
  });
  const leftover = code.match(/^\s*(import\b|export\b).*$|\bimport\(/m);
  if (leftover) throw new Error(`${id}: unsupported module syntax: ${leftover[0].trim()}`);
  for (const dep of deps) load(dep, [...chain, path]);
  modules.set(path, { id, code, exports });
  order.push(path);
}

const entry = resolve(entryArg);
load(entry);
if (listOnly) {
  console.log(order.map((path) => relative(root, path)).join('\n'));
  process.exit(0);
}

const parts = ["(function () {\n'use strict';\nconst __modules = Object.create(null);\n"];
for (const path of order) {
  const { id, code, exports } = modules.get(path);
  parts.push(`// ---- ${id}\n__modules[${JSON.stringify(id)}] = (function () {\n${code.trimEnd()}\nreturn { ${exports.join(', ')} };\n})();\n`);
}
parts.push(`globalThis.${globalName} = __modules[${JSON.stringify(modules.get(entry).id)}];\n})();\n`);
writeFileSync(outArg, parts.join('\n'));
console.log(`${relative(root, resolve(outArg))}: ${order.length} modules, ${Math.round(parts.join('\n').length / 1024)} KB`);
