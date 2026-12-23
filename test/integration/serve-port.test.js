const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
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

test('serve --port=0 reports the actual ephemeral port and serves the showroom', { timeout: 8000 }, async (t) => {
  const cli = path.resolve(__dirname, '../../bin/graticule');
  const child = spawn(process.execPath, [cli, 'serve', '--port=0']);
  t.after(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    return new Promise(resolve => {
      child.once('exit', resolve);
      child.kill();
    });
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const port = await new Promise((resolve, reject) => {
    let stdout = '';
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`Server exited ${code}: ${stderr}`)));
    child.stdout.setEncoding('utf8').on('data', chunk => {
      stdout += chunk;
      const match = stdout.match(/server running at http:\/\/localhost:(\d+)\//);
      if (match) resolve(Number(match[1]));
    });
  });
  assert.ok(port > 0 && port <= 65535, `Invalid reported port ${port}`);
  const response = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(3000) });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Graticule/);
  const url = `http://localhost:${port}/`;
  const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(3000) });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const rejected = await fetch(url, { method, signal: AbortSignal.timeout(3000) });
    assert.equal(rejected.status, 405, method);
    assert.equal(rejected.headers.get('allow'), 'GET, HEAD');
  }

});
