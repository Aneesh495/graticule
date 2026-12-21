const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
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

test('a delayed earlier projection cannot replace the newly selected map', async () => {
  const { readFileSync } = require('node:fs');
  const vm = require('node:vm');
  const { setImmediate } = require('node:timers/promises');
  const nodes = new Map();
  function element(tagName) {
    return {
      tagName, dataset: {}, children: [], listeners: {}, innerHTML: '', textContent: '',
      classList: { add() {}, remove() {} },
      appendChild(node) { this.children.push(node); },
      addEventListener(name, handler) { this.listeners[name] = handler; },
      querySelector() { return null; },
      setAttribute(name, value) { if (name === 'aria-pressed') this.pressed = value; },
    };
  }
  for (const id of ['hero-canvas', 'active-proj-title', 'gallery-grid']) nodes.set(id, element());
  const gallery = nodes.get('gallery-grid');
  const canvas = nodes.get('hero-canvas');
  let start, finishFirst;
  const first = new Promise(resolve => { finishFirst = resolve; });
  const maps = [
    { id: 'first', name: 'First', family: 'Cylindrical', file: 'first.svg' },
    { id: 'last', name: 'Last', family: 'Conic', file: 'last.svg' },
  ];
  vm.runInNewContext(readFileSync(path.join(root, 'showroom/viewer.js'), 'utf8'), {
    document: {
      getElementById: id => nodes.get(id),
      createElement: element,
      querySelectorAll: () => gallery.children,
      addEventListener: (_name, handler) => { start = handler; },
    },
    fetch: async url => url.endsWith('index.json') ? { ok: true, json: async () => maps }
      : { ok: true, text: () => url === 'first.svg' ? first : Promise.resolve('<svg id="last"/>') },
  });
  start();
  await setImmediate();
  for (const card of gallery.children) {
    assert.equal(card.tagName, 'button', 'projection cards must be native keyboard controls');
    assert.equal(card.type, 'button');
  }
  assert.equal(gallery.children[0].pressed, 'true');
  assert.equal(gallery.children[1].pressed, 'false');
  gallery.children[1].listeners.click();
  assert.equal(gallery.children[0].pressed, 'false');
  assert.equal(gallery.children[1].pressed, 'true');
  await setImmediate();
  assert.equal(nodes.get('active-proj-title').textContent, 'Last');
  assert.equal(canvas.innerHTML, '<svg id="last"/>');

  finishFirst('<svg id="first"/>');
  await setImmediate();
  assert.equal(canvas.innerHTML, '<svg id="last"/>');
});

test('installed CLI runs all Sass suites with a hoisted dependency', t => {
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'graticule-consumer-'));
  t.after(() => fs.rmSync(consumer, { recursive: true, force: true }));
  const modules = path.join(consumer, 'node_modules');
  const installed = path.join(modules, 'graticule');
  fs.mkdirSync(installed, { recursive: true });
  for (const entry of ['bin', 'scss', 'test', 'package.json']) {
    fs.cpSync(path.join(root, entry), path.join(installed, entry), { recursive: true });
  }
  // Dependency layout after npm hoists Sass to the consuming application.
  fs.symlinkSync(path.dirname(require.resolve('sass')), path.join(modules, 'sass'), 'junction');
  assert.equal(fs.existsSync(path.join(installed, 'node_modules')), false);

  const run = spawnSync(process.execPath, [path.join(installed, 'bin', 'graticule'), 'test'], {
    cwd: consumer, encoding: 'utf8', timeout: 20000,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout.replace(/\x1b\[[0-9;]*m/g, ''), /[1-9]\d* passed, 0 failed/);
});

test('version and help use the installed package manifest', () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'graticule-version-'));
  try {
    const bin = path.join(stage, 'bin');
    fs.mkdirSync(bin);
    fs.copyFileSync(path.join(root, 'bin', 'graticule'), path.join(bin, 'graticule'));
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    manifest.version = '3.2.1-rc.4';
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest));
    const check = (flag) => {
      const result = spawnSync(process.execPath, [path.join(bin, 'graticule'), flag],
        { cwd: os.tmpdir(), encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    assert.equal(check('--version').trim(), 'Graticule v3.2.1-rc.4');
    assert.match(check('--help'), /Graticule CLI v3\.2\.1-rc\.4\b/);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
});

test('failed projection loads show an error instead of a success or response body', async () => {
  const vm = require('node:vm');
  const { setImmediate } = require('node:timers/promises');
  const makeNode = () => ({
    innerHTML: '', textContent: '', dataset: {}, children: [],
    classList: { add() {}, remove() {} },
    setAttribute() {},
    querySelector() { return null; },
    appendChild(node) { this.children.push(node); },
    addEventListener() {},
  });
  const canvas = makeNode();
  const gallery = makeNode();
  const log = makeNode();
  const nodes = new Map([['hero-canvas', canvas], ['gallery-grid', gallery], ['telemetry-log', log]]);
  let start;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'showroom/viewer.js'), 'utf8'), {
    document: {
      getElementById: key => nodes.get(key),
      createElement: makeNode,
      querySelectorAll: () => gallery.children,
      addEventListener: (_name, handler) => { start = handler; },
    },
    fetch: async url => url.endsWith('index.json')
      ? { ok: true, json: async () => [{ id: 'map', name: 'Map', file: 'map.svg' }] }
      : { ok: false, status: 404, text: async () => 'Resource not found' },
  });
  start();
  await setImmediate();
  assert.equal(canvas.textContent, 'Could not load Map.');
  assert.equal(canvas.innerHTML, '');
  assert.ok(log.children.some(entry => entry.innerHTML.includes('HTTP 404')));
  assert.ok(!log.children.some(entry => entry.innerHTML.includes('Active projection')));
});
