import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

function files(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => !['node_modules','data','.git'].includes(entry.name))
    .flatMap(entry => entry.isDirectory() ? files(join(dir,entry.name)) : [join(dir,entry.name)]);
}
let count=0;
for (const file of files('.')) {
  if (!/\.(m?js|cjs)$/.test(file)) continue;
  const proc = spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  if (proc.status !== 0) { console.error(proc.stderr || proc.error); process.exit(1); }
  count++;
}
const html=readFileSync('public/index.html','utf8');
for (const m of html.matchAll(/\b(?:href|src)=["']\/(theme\.js|app\.js|styles\.css)["']/g)) readFileSync('public/'+m[1]);
console.log('Syntax checked '+count+' JavaScript files; referenced local app assets exist.');
