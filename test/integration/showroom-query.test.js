const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '../..');

test('showroom and stylesheet URLs allow normal query strings', { timeout: 12000 }, async () => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));

  const child = spawn(process.execPath, ['bin/graticule', 'serve', '--port=' + port], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = once(child, 'exit');
  try {
    const started = new Promise((resolve, reject) => {
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes('Showroom server running')) resolve();
      });
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Showroom exited early: ' + code)));
    });
    await Promise.race([started, delay(4000, undefined, { ref: false }).then(() => {
      throw new Error('Showroom did not start');
    })]);
    const origin = 'http://127.0.0.1:' + port;
    for (const [plainPath, queryPath, expectedType] of [
      ['/', '/?view=mercator', 'text/html'],
      ['/styles.css', '/styles.css?v=1', 'text/css'],
    ]) {
      const plain = await fetch(origin + plainPath);
      const query = await fetch(origin + queryPath);
      assert.equal(plain.status, 200, plainPath);
      assert.equal(query.status, 200, queryPath);
      assert.equal(plain.headers.get('content-type'), expectedType);
      assert.equal(query.headers.get('content-type'), expectedType);
      assert.deepEqual(await query.text(), await plain.text());
    }
    assert.equal((await fetch(origin + '/missing.css?v=1')).status, 404);
  } finally {
    child.kill();
    await exit;
  }
});
