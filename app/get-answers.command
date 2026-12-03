#!/bin/bash
# Double-click to download all survey answers as a spreadsheet.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
node --input-type=module - <<'JS'
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const out = execFileSync('npx', ['--yes', 'wrangler@latest', 'd1', 'execute', 'major-survey', '--remote', '--json', '--command', 'SELECT * FROM answers ORDER BY id'], { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'] });
const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results;
if (!rows.length) {
  console.log('No answers yet.');
  process.exit();
}
// The leading ' stops Excel from running an answer such as "=1+1" as a formula.
const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
const csv = [Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(cell).join(',')).join('\r\n');
const file = `../survey-answers-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.csv`;
writeFileSync(file, '﻿' + csv); // Excel needs the BOM to show Arabic
console.log(`Saved ${rows.length} answers.`);
execFileSync('open', ['-R', file]);
JS
