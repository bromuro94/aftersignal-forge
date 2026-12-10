// Offline manifest sanity check (no Atlassian account needed).
// Real validation is `forge lint` after `forge register`; this catches
// structural mistakes early: required modules, handler files, scopes.
import { readFileSync, existsSync } from 'node:fs';

const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
const checks = [
  ['jira:issuePanel module', /jira:issuePanel:/],
  ['confluence module', /confluence:globalPage:/],
  ['macro module', /\n {2}macro:/],
  ['scheduledTrigger hourly', /scheduledTrigger:[\s\S]*interval: hour/],
  ['trigger events', /avi:jira:updated:issue/],
  ['resolver function', /key: resolver\s*\n\s*handler: index\.handler/],
  ['sweep handler', /handler: index\.sweep/],
  ['events handler', /handler: index\.onProductEvent/],
  ['storage scope', /storage:app/],
  ['jira write scope', /write:jira-work/],
  ['confluence write scope', /write:page:confluence/],
  ['nodejs24 runtime', /nodejs24\.x/],
  ['render native (UI Kit)', /render: native/],
];
let failed = 0;
for (const [name, re] of checks) {
  const ok = re.test(manifest);
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
}
for (const f of ['src/index.js', 'src/frontend/index.jsx', 'src/resolvers/index.js']) {
  const ok = existsSync(new URL(`../${f}`, import.meta.url));
  console.log(`${ok ? '✓' : '✗'} file ${f}`);
  if (!ok) failed++;
}
if (manifest.includes('REPLACE_WITH_FORGE_REGISTER_ID')) {
  console.log('! app.id placeholder — run `forge register` with Ivan\'s Atlassian account before deploy');
}
process.exit(failed ? 1 : 0);
