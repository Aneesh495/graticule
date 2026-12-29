const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright-core');

test('keyboard users can reach and select projections in the showroom', { timeout: 25_000 }, async (t) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));

  const child = spawn(process.execPath, ['bin/graticule', 'serve', String(port)], {
    cwd: path.resolve(__dirname, '../..'),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const childExit = once(child, 'exit');
  t.after(async () => { child.kill(); await childExit; });
  const started = new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('Showroom server running')) resolve();
    });
    child.once('error', reject);
    child.once('exit', code => reject(new Error('Showroom exited early: ' + code)));
  });
  await started;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || 'google-chrome',
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + port);
  const receipt = require('../../showroom/assets/compiler-receipt.json');
  await page.locator('#build-receipt-status').filter({hasText:'Generated at build'}).waitFor();
  assert.equal(await page.locator('#build-assertions').textContent(), receipt.assertions.count+' Sass assertions');
  assert.equal(await page.locator('#build-version').textContent(), 'v'+receipt.version);
  assert.ok((await page.locator('#build-receipt-status').textContent()).includes(receipt.stylesheet.sha256.slice(0,12)));
  assert.equal(await page.locator('#build-compiler').textContent(),'Sass '+receipt.compiler.version);
  const cards = page.locator('.proj-card');
  await cards.first().waitFor();
  assert.ok(await cards.count() > 1);
  for (let attempt = 0; attempt < 45; attempt++) {
    await page.keyboard.press('Tab');
    if (await cards.first().evaluate(el => document.activeElement === el)) break;
  }
  const first = cards.nth(0);
  const second = cards.nth(1);
  assert.equal(await first.evaluate(el => document.activeElement === el), true, 'first projection reachable with Tab');
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Tab');
  assert.equal(await second.evaluate(el => document.activeElement === el), true, 'second projection reachable with Tab');
  assert.equal(await second.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
  await page.keyboard.press('Enter');
  assert.equal(await second.getAttribute('aria-pressed'), 'true');
  assert.equal(await first.getAttribute('aria-pressed'), 'false');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  assert.equal(await second.getAttribute('aria-pressed'), 'false');
  await page.locator('#hero-canvas svg').waitFor();

  const clustered = page.locator('.density-profile--clustered');
  const twoPeaks = page.locator('.density-profile--two-peaks');
  const skewed = page.locator('.density-profile--skewed');
  const outlier = page.locator('.density-profile--outlier');
  const firstGeometry = await clustered.locator('[data-native-density]').getAttribute('d');
  assert.ok(firstGeometry?.startsWith('M '), 'native path installed from CSS');
  assert.ok(await clustered.isVisible());
  assert.match(await clustered.locator('[data-native-summary]').textContent(), /Q1 45; median 49.5; Q3 54.5/);
  assert.ok(await clustered.locator('[data-native-geometry="box"]').evaluate(el=>el.getTotalLength())>0);
  assert.equal(await twoPeaks.isVisible(), false);
  const densityRadio = page.locator('#density-clustered');
  await densityRadio.focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await twoPeaks.isVisible());
  assert.equal(await clustered.isVisible(), false);
  const secondGeometry = await twoPeaks.locator('[data-native-density]').getAttribute('d');
  assert.notEqual(secondGeometry, firstGeometry);
  assert.ok(await twoPeaks.locator('[data-native-density]').evaluate(el => el.getTotalLength()) > 0);
  await page.keyboard.press('ArrowRight');
  assert.ok(await skewed.isVisible());
  assert.notEqual(await skewed.locator('[data-native-density]').getAttribute('d'), secondGeometry);
  assert.notEqual(await skewed.locator('[data-native-geometry="median"]').getAttribute('d'),
    await clustered.locator('[data-native-geometry="median"]').getAttribute('d'));
  await page.keyboard.press('ArrowRight');
  assert.ok(await outlier.isVisible());
  assert.equal(await skewed.isVisible(), false);
  assert.equal(await outlier.locator('[data-native-summary]').textContent(), 'Q1 20; median 20; Q3 20; whiskers 20 to 20; min 20; max 55; outliers 1');
  assert.ok(await outlier.locator('[data-native-geometry="outliers"]').evaluate(el=>el.getTotalLength())>0);
  assert.equal(await clustered.locator('[data-native-geometry="outliers"]').getAttribute('d'), null);
  await page.keyboard.press('ArrowLeft');
  assert.ok(await skewed.isVisible());

  const candles = page.locator('.synthetic-candles');
  for (const type of ['wick','up','down','doji','sma','band']) {
    const path = candles.locator('[data-native-geometry="'+type+'"]');
    assert.ok((await path.getAttribute('d')).startsWith('M '), type + ' native path installed');
    assert.ok(await path.evaluate(el=>el.getTotalLength())>0, type + ' visibly nonempty');
  }
  const detail = candles.locator('details');
  assert.equal(await detail.getAttribute('open'), null);
  await detail.locator('summary').focus();
  await page.keyboard.press('Enter');
  assert.ok(await detail.evaluate(el=>el.open));
  assert.equal(await detail.locator('tbody tr').count(), 7);
  await page.keyboard.press('Enter');
  assert.equal(await detail.getAttribute('open'), null);

  const secondImage = await second.locator('img').getAttribute('src');
  await page.route(url => url.pathname.endsWith(secondImage.replace(/^\.\//, '')), route =>
    route.fulfill({ status: 404, body: 'Resource not found' }));
  await second.click();
  await page.getByText(/^Could not load .+\.$/).waitFor();
  assert.equal(await page.locator('#hero-canvas svg').count(), 0);
  await first.click();
  await page.locator('#hero-canvas svg').waitFor();

  // Missing build evidence must never leave a stale green assertion count.
  await page.route('**/assets/compiler-receipt.json', route=>route.fulfill({status:404,body:'Missing'}));
  await page.reload();
  await page.locator('#build-receipt-status').filter({hasText:'No assertion count is claimed'}).waitFor();
  assert.equal(await page.locator('#build-assertions').textContent(),'Not loaded');
});
