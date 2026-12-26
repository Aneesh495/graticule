const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const sass = require('sass');
const root = path.resolve(__dirname, '../..');

test('chart assertions count each executed loop iteration and master agrees', () => {
  const chart = sass.compile(path.join(root, 'test/unit/charts_test.scss')).css;
  // Five initial assertions, four per range across two ranges, four final assertions.
  assert.match(chart, /--total-asserts:\s*17;/);
  const master = sass.compile(path.join(root, 'test/test_runner.scss')).css;
  const counts = [...master.matchAll(/--total-asserts:\s*(\d+);/g)].map(m => Number(m[1]));
  assert.equal(counts.length, 8);
  const total = counts.reduce((a, b) => a + b, 0);
  assert.match(master, new RegExp('--total-verified-assertions:\\s*' + total + ';'));
  const output = execFileSync(process.execPath, ['test/run_all_tests.js'], { cwd: root, encoding: 'utf8' })
    .replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(output, new RegExp('Assertions:\\s+' + total + ' verified'));
});
