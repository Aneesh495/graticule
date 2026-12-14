const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { test } = require('node:test');

test('serve reports an occupied port without a Node stack trace', async (t) => {
  const reserved = net.createServer();
  await new Promise((resolve, reject) => {
    reserved.once('error', reject);
    reserved.listen(0, '::', resolve);
  });
  t.after(() => new Promise(resolve => reserved.close(resolve)));
  const port = reserved.address().port;
  const cli = path.resolve(__dirname, '../../bin/graticule');
  const result = await new Promise(resolve => {
    execFile(process.execPath, [cli, 'serve', String(port)], { timeout: 5000 },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  });
  assert.equal(result.error?.code, 1);
  assert.match(result.stderr, new RegExp('port ' + port + ' is already in use', 'i'));
  assert.doesNotMatch(result.stderr, /node:events|\n\s+at /);
  assert.doesNotMatch(result.stdout, /server running/);
});
