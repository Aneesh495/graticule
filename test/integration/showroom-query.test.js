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

test('showroom violin geometry is generated by Sass and matches independent Gaussian samples', () => {
  const sass = require('sass');
  const html = fs.readFileSync(path.join(root, 'showroom/index.html'), 'utf8');
  const source = path.join(root, 'showroom/showroom.scss');
  const css = sass.compile(source, { sourceMap: false }).css;
  const profiles = [
    ['clustered', [40,44,45,45,46,49,50,51,54,56,58,60]],
    ['two-peaks', [18,19,20,20,21,22,75,78,80,80,81,84]],
    ['skewed', [15,15,16,18,20,22,25,31,40,53,65,78]],
    ['outlier', [20,20,20,20,20,20,20,20,20,20,20,55]],
  ];
  const paths = [];
  function quantile(data, p) {
    const index = (data.length - 1) * p;
    return data[Math.floor(index)] + (index % 1) *
      (data[Math.ceil(index)] - data[Math.floor(index)]);
  }
  for (const [name, data] of profiles) {
    assert.ok(html.includes(`id="density-${name}"`), 'native radio is present');
    assert.ok(html.includes(`data-samples="${data.join(', ')}"`), 'displayed sample identity');
    const rule = css.match(new RegExp('^\\.density-profile--' + name + '\\s*\\{([^}]+)\\}', 'm'));
    assert.ok(rule, 'compiled native profile ' + name);
    const coords = rule[1].match(/--native-path:\s*([^;]+);/)[1].trim();
    assert.ok(coords.endsWith('Z'), 'closed native contour');
    assert.match(rule[1], /--native-count:\s*12;/);
    const actual = [...coords.matchAll(/[ML]\s+([-\d.]+)\s+([-\d.]+)/g)]
      .map(m => [Number(m[1]), Number(m[2])]);
    assert.equal(actual.length, 64);
    const mean = data.reduce((sum, v) => sum + v, 0) / data.length;
    const sd = Math.sqrt(data.reduce((sum, v) => sum + (v-mean)**2, 0)/(data.length-1));
    const adj = (quantile(data,.75)-quantile(data,.25))/1.34;
    const bandwidth = 0.9 * (adj > 0 ? Math.min(sd,adj) : (sd || 1)) * data.length**(-.2);
    const compiledBandwidth = Number(rule[1].match(/--native-bandwidth:\s*([^;]+);/)[1]);
    assert.ok(Math.abs(compiledBandwidth-bandwidth) < 1e-5);
    const start = data[0]-3*bandwidth, end = data.at(-1)+3*bandwidth;
    const density = Array.from({length:32}, (_, i) => {
      const x = start + (end-start)*i/31;
      const value = data.reduce((sum, v) => sum + Math.exp(-.5*((x-v)/bandwidth)**2), 0) /
        (data.length*bandwidth*Math.sqrt(2*Math.PI));
      return [x, value];
    });
    const peak = Math.max(...density.map(row => row[1]));
    for (let i=0;i<32;i++) {
      const [x,y] = density[i];
      const expectedY = 130 - 120*(x + 60)/220;
      const half = 65*y/peak;
      assert.ok(Math.abs(actual[i][0]-(160+half)) < .02, name + ' right coordinate');
      assert.ok(Math.abs(actual[63-i][0]-(160-half)) < .02, name + ' left coordinate');
      assert.ok(Math.abs(actual[i][1]-expectedY) < .02, name + ' common scale');
      assert.ok(Math.abs(actual[i][1]-actual[63-i][1]) < .0002);
      assert.ok(actual[i][1] >= 10 && actual[i][1] <= 130);
    }
    paths.push(coords);
  }
  assert.equal(new Set(paths).size, 4, 'four distinct computed curves');
  assert.doesNotMatch(html, /159 (?:Verified|compile-time assertions)/);
  const built = fs.readFileSync(path.join(root, 'showroom/styles.css'), 'utf8');
  assert.equal(built.trimEnd(), sass.compile(source, { style: 'compressed', sourceMap: false }).css.trimEnd(),
    'checked-in showroom stylesheet must match native compiler output');
});

test('showroom box geometry and Tukey summary are generated by the same native samples', () => {
  const sass = require('sass');
  const html = fs.readFileSync(path.join(root, 'showroom/index.html'), 'utf8');
  const css = sass.compile(path.join(root,'showroom/showroom.scss'), {sourceMap:false}).css;
  const fixtures = [
    ['clustered', [40,44,45,45,46,49,50,51,54,56,58,60]],
    ['two-peaks', [18,19,20,20,21,22,75,78,80,80,81,84]],
    ['skewed', [15,15,16,18,20,22,25,31,40,53,65,78]],
    ['outlier', [20,20,20,20,20,20,20,20,20,20,20,55]]
  ];
  const quantile = (a,p) => {
    const i=(a.length-1)*p, lo=Math.floor(i);
    return a[lo]+(i-lo)*(a[Math.ceil(i)]-a[lo]);
  };
  const y = v => 130 - 120*(v+60)/220;
  const coordinates = text => [...text.matchAll(/[ML]\s+([-\d.]+)\s+([-\d.]+)/g)]
    .map(m=>[Number(m[1]),Number(m[2])]);
  const near = (actual, expected) => {
    assert.equal(actual.length, expected.length);
    for(let i=0;i<expected.length;i++)for(let j=0;j<2;j++)
      assert.ok(Math.abs(actual[i][j]-expected[i][j])<.00011, `coordinate ${i}/${j}: ${actual[i][j]} != ${expected[i][j]}`);
  };
  for(const [name,data] of fixtures) {
    assert.ok(html.includes(`id="density-${name}"`));
    const rule = css.match(new RegExp('^\\.density-profile--'+name+'\\s*\\{([^}]+)\\}', 'm'));
    assert.ok(rule && rule[1].includes('--native-box:'), 'native box profile '+name);
    const prop = key => rule[1].match(new RegExp('--native-'+key+':\\s*([^;]+);'))[1].trim();
    const q1=quantile(data,.25),median=quantile(data,.5),q3=quantile(data,.75);
    const iqr=q3-q1, inside=data.filter(v=>v>=q1-1.5*iqr&&v<=q3+1.5*iqr);
    const low=inside[0],high=inside.at(-1),outs=data.filter(v=>v<low||v>high);
    const qTop=y(q3),qBottom=y(q1),mid=y(median);
    near(coordinates(prop('box')),[[150,qTop],[170,qTop],[170,qBottom],[150,qBottom],
      [160,qTop],[160,y(high)],[160,qBottom],[160,y(low)],
      [154,y(high)],[166,y(high)],[154,y(low)],[166,y(low)]]);
    near(coordinates(prop('median')),[[150,mid],[170,mid]]);
    if(outs.length) near(coordinates(prop('outliers')),outs.flatMap(v=>[[160,y(v)-2],[162,y(v)],[160,y(v)+2],[158,y(v)]]));
    else assert.equal(prop('outliers'),'none');
    const expected=`Q1 ${q1}; median ${median}; Q3 ${q3}; whiskers ${low} to ${high}; min ${data[0]}; max ${data.at(-1)}; outliers ${outs.length}`;
    assert.equal(JSON.parse(rule[1].match(/--native-summary:\s*("[^"]*")/)[1]),expected);
    const profile = html.match(new RegExp('class="density-profile density-profile--'+name+'"[\\s\\S]*?</figure>'))?.[0];
    assert.ok(profile?.includes('data-native-geometry="box"') && profile.includes('data-native-summary'));
    assert.ok(profile.includes(`data-samples="${data.join(', ')}"`));
  }
});

test('showroom synthetic OHLC bodies, wicks and completed rolling bands are native geometry', () => {
  const sass = require('sass');
  const html=fs.readFileSync(path.join(root,'showroom/index.html'),'utf8');
  const css=sass.compile(path.join(root,'showroom/showroom.scss'),{sourceMap:false}).css;
  const values=[[32,48,25,42],[43,52,30,38],[39,61,35,55],[55,62,48,55],
    [58,66,39,44],[45,75,40,68],[70,77,56,60]];
  const rule=css.match(/^\.synthetic-candles\s*\{([^}]+)\}/m);
  assert.ok(rule,'native OHLC profile');
  const prop=key=>rule[1].match(new RegExp('--native-'+key+':\\s*([^;]+);'))[1].trim();
  const coordinates=text=>[...text.matchAll(/[ML]\s+([-\d.]+)\s+([-\d.]+)/g)]
    .map(m=>[Number(m[1]),Number(m[2])]);
  const near=(actual,expected)=>{
    assert.equal(actual.length,expected.length);
    actual.forEach((p,i)=>p.forEach((x,j)=>assert.ok(Math.abs(x-expected[i][j])<.00011,
      `coordinate ${i}/${j}: ${x} != ${expected[i][j]}`)));
  };
  const y=v=>86-74*v/100;
  const x=i=>30+40*i;
  const wick=[],up=[],down=[],doji=[],middle=[],upper=[],lower=[];
  values.forEach(([o,h,l,c],i)=>{
    wick.push([x(i),y(h)],[x(i),y(l)]);
    const top=y(Math.max(o,c)),bottom=top+Math.max(1,Math.abs(y(o)-y(c)));
    const body=[[x(i)-5,top],[x(i)+5,top],[x(i)+5,bottom],[x(i)-5,bottom]];
    (c===o?doji:c>o?up:down).push(...body);
    assert.ok(html.includes(`data-ohlc="${[o,h,l,c].join(',')}"`));
    if(i>=2){
      const window=values.slice(i-2,i+1).map(v=>v[3]);
      const mean=window.reduce((a,b)=>a+b,0)/3;
      const sd=Math.sqrt(window.reduce((a,b)=>a+(b-mean)**2,0)/3);
      middle.push([x(i),y(mean)]);upper.push([x(i),y(mean+2*sd)]);lower.push([x(i),y(mean-2*sd)]);
    }
  });
  near(coordinates(prop('wick')),wick);
  near(coordinates(prop('up')),up);
  near(coordinates(prop('down')),down);
  near(coordinates(prop('doji')),doji);
  near(coordinates(prop('sma')),middle);
  near(coordinates(prop('band')),[...upper,...lower.reverse()]);
  assert.equal(Number(prop('window')),3);
  assert.doesNotMatch(html,/Financial Telemetry|OHLC \+ 20 SMA/);
  assert.match(html,/synthetic dimensionless/i);
});

test('showroom build receipt is derived from actual compiled assertions and native chart bytes',()=>{
  const crypto=require('node:crypto'), sass=require('sass');
  const receiptPath=path.join(root,'showroom/assets/compiler-receipt.json');
  assert.ok(fs.existsSync(receiptPath),'native compiler receipt present');
  const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
  const css=fs.readFileSync(path.join(root,'showroom/styles.css'));
  const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  const master=sass.compile(path.join(root,'test/test_runner.scss'),{sourceMap:false}).css;
  const counts=[...master.matchAll(/--total-asserts:\s*(\d+);/g)].map(m=>Number(m[1]));
  assert.equal(receipt.schema,'graticule-showroom-build-v1');
  assert.equal(receipt.stylesheet.sha256,sha(css));
  assert.equal(receipt.compiler.version,sass.info.split('\t')[1]);
  assert.equal(receipt.assertions.suites,counts.length);
  assert.equal(receipt.assertions.count,counts.reduce((a,b)=>a+b,0));
  assert.equal(receipt.profiles.length,4);
  const html=fs.readFileSync(path.join(root,'showroom/index.html'),'utf8');
  const expanded=sass.compile(path.join(root,'showroom/showroom.scss'),{sourceMap:false}).css;
  for(const profile of receipt.profiles){
    assert.equal(profile.samples.length,12);
    assert.ok(html.includes(`data-samples="${profile.samples.join(', ')}"`));
    assert.deepEqual(profile.domain,[-60,160]);
    const rule=expanded.match(new RegExp('^\\.density-profile--'+profile.id+'\\s*\\{([^}]+)\\}','m'))[1];
    const nativePath=rule.match(/--native-path:\s*([^;]+);/)[1].trim();
    assert.equal(profile.densitySha256,sha(nativePath));
  }
  assert.equal(receipt.ohlc.rows.length,7);
  assert.equal(receipt.ohlc.window,3);
  assert.deepEqual(receipt.ohlc.domain,[0,100]);
  assert.ok(receipt.ohlc.rows.every(row=>html.includes(`data-ohlc="${row.join(',')}"`)));
  const checked=spawnSync(process.execPath,['scripts/generate_showroom_receipt.js','--check'],{cwd:root,encoding:'utf8'});
  assert.equal(checked.status,0,checked.stderr);
  assert.doesNotMatch(html,/\[00:00:00\.012\]|20 projection models mounted/);
});
