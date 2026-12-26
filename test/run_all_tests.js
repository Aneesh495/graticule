#!/usr/bin/env node

/**
 * Graticule Test Suite Runner
 * Executes all compile-time mathematical, projection, and cartographic tests
 * using Dart Sass, reporting microsecond precision timings and verification states.
 */

const path = require('path');
const sass = require('sass');
const ROOT_DIR = path.join(__dirname, '..');

const SUITES = [
  { name: 'Mathematical Kernel', file: 'test/unit/math_test.scss' },
  { name: 'Geodesy & Geometry', file: 'test/unit/geometry_test.scss' },
  { name: 'Cartographic Projections', file: 'test/unit/projections_test.scss' },
  { name: 'Perceptual Colorimetry', file: 'test/unit/color_test.scss' },
  { name: 'Continuous Scales', file: 'test/unit/scales_test.scss' },
  { name: 'Statistical Optimization', file: 'test/unit/statistics_test.scss' },
  { name: 'Symbology & Contours', file: 'test/unit/cartography_test.scss' },
  { name: 'Analytical Charts', file: 'test/unit/charts_test.scss' },
  { name: 'Master Aggregation Runner', file: 'test/test_runner.scss' },
];

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
};

function formatDuration(ms) {
  if (ms < 1000) return `${ms.toFixed(1)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function runSuite(suite) {
  const fullPath = path.join(ROOT_DIR, suite.file);
  const start = performance.now();
  try {
    const { css } = sass.compile(fullPath, { sourceMap: false });
    const elapsed = performance.now() - start;
    const counts = [...css.matchAll(/--total-asserts:\s*(\d+);/g)].map(match => Number(match[1]));
    const aggregate = suite.name === 'Master Aggregation Runner';
    if (counts.length !== (aggregate ? SUITES.length - 1 : 1) || counts.some(count => count <= 0)) {
      throw new Error('Missing or invalid compiled assertion count');
    }
    const asserts = counts.reduce((sum, count) => sum + count, 0);
    if (aggregate) {
      const summary = css.match(/--total-verified-assertions:\s*(\d+);/);
      if (!summary || Number(summary[1]) !== asserts) throw new Error('Master assertion count disagrees with suites');
    }
    return {
      name: suite.name,
      file: suite.file,
      asserts,
      elapsed,
      passed: true,
      outputSize: Buffer.byteLength(css),
    };
  } catch (err) {
    const elapsed = performance.now() - start;
    return {
      name: suite.name,
      file: suite.file,
      elapsed,
      passed: false,
      error: err.message,
    };
  }
}

function main() {
  console.log(`\n${ANSI.bold}${ANSI.cyan}=== Graticule Compile-Time Test Suite ===${ANSI.reset}\n`);

  let totalAsserts = 0;
  let totalTime = 0;
  let passedCount = 0;
  let failedCount = 0;

  for (const suite of SUITES) {
    process.stdout.write(`  Running ${suite.name.padEnd(28)} `);
    const result = runSuite(suite);
    totalTime += result.elapsed;

    if (result.passed) {
      passedCount++;
      if (suite.name !== 'Master Aggregation Runner') {
        totalAsserts += result.asserts;
      }
      console.log(
        `${ANSI.green}PASS${ANSI.reset} ` +
        `[${String(result.asserts).padStart(3)} asserts] ` +
        `(${formatDuration(result.elapsed)})`
      );
    } else {
      failedCount++;
      console.log(`${ANSI.red}FAIL${ANSI.reset} (${formatDuration(result.elapsed)})`);
      console.error(`\n${ANSI.red}${result.error}${ANSI.reset}\n`);
    }
  }

  console.log(`\n${ANSI.bold}--------------------------------------------------${ANSI.reset}`);
  console.log(
    `Suites:     ${passedCount === SUITES.length ? ANSI.green : ANSI.red}${passedCount} passed${ANSI.reset}, ` +
    `${failedCount} failed, ${SUITES.length} total`
  );
  console.log(`Assertions: ${ANSI.bold}${totalAsserts} verified${ANSI.reset}`);
  console.log(`Total Time: ${ANSI.bold}${formatDuration(totalTime)}${ANSI.reset}\n`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

main();
