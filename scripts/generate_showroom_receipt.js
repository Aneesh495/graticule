#!/usr/bin/env node
// Deterministic build evidence, not runtime statistics or a signed attestation.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const sass=require('sass');
const root=path.resolve(__dirname,'..');
const source=path.join(root,'showroom/showroom.scss');
const cssFile=path.join(root,'showroom/styles.css');
const destination=path.join(root,'showroom/assets/compiler-receipt.json');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const prop=(rule,key)=>{
  const match=rule.match(new RegExp('--native-'+key+':\\s*([^;]+);'));
  assert(match,'missing native '+key);
  return match[1].trim();
};
const num=(rule,key)=>{
  const value=Number(prop(rule,key));
  assert(Number.isFinite(value),'invalid native '+key);
  return value;
};

function buildReceipt(){
  const master=sass.compile(path.join(root,'test/test_runner.scss'),{sourceMap:false}).css;
  const counts=[...master.matchAll(/--total-asserts:\s*(\d+);/g)].map(m=>Number(m[1]));
  const total=counts.reduce((a,b)=>a+b,0);
  const declared=master.match(/--total-verified-assertions:\s*(\d+);/);
  const declaredSuites=master.match(/--suites-evaluated:\s*(\d+);/);
  assert(counts.length>0&&counts.every(v=>Number.isSafeInteger(v)&&v>0)&&declaredSuites&&
    Number(declaredSuites[1])===counts.length&&declared&&Number(declared[1])===total,
    'compiled master assertion count disagrees with individual suites');
  const expanded=sass.compile(source,{sourceMap:false}).css;
  const compiled=sass.compile(source,{style:'compressed',sourceMap:false}).css;
  const css=fs.readFileSync(cssFile);
  assert(css.toString('utf8').trimEnd()===compiled.trimEnd(),'showroom stylesheet differs from actual compiler output');
  const profiles=[];
  for(const [,id,rule] of expanded.matchAll(/^\.density-profile--([\w-]+)\s*\{([^}]+)\}/gm)){
    const samples=prop(rule,'samples').split(',').map(v=>Number(v.trim()));
    const bandwidth=num(rule,'bandwidth');
    const domain=[num(rule,'domain-min'),num(rule,'domain-max')];
    assert(samples.length===num(rule,'count')&&samples.every(Number.isFinite)&&bandwidth>0&&domain[0]<domain[1],
      'invalid native density profile '+id);
    profiles.push({id,samples,domain,bandwidth,densitySha256:sha(prop(rule,'path')),
      boxSha256:sha(prop(rule,'box')),medianSha256:sha(prop(rule,'median')),outlierSha256:sha(prop(rule,'outliers'))});
  }
  assert(profiles.length>0&&new Set(profiles.map(p=>p.id)).size===profiles.length,'no or duplicate native profiles');
  const candles=expanded.match(/^\.synthetic-candles\s*\{([^}]+)\}/m);
  assert(candles,'missing synthetic OHLC chart');
  const rule=candles[1],rows=JSON.parse(prop(rule,'rows')).split('|').map(row=>row.split(',').map(Number));
  const window=num(rule,'window'),domain=[num(rule,'domain-min'),num(rule,'domain-max')];
  assert(rows.length===num(rule,'count')&&rows.every(r=>r.length===4&&r.every(Number.isFinite))&&
    Number.isInteger(window)&&window>0&&window<=rows.length&&domain[0]<domain[1],'invalid native OHLC receipt');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  return {schema:'graticule-showroom-build-v1',version:pkg.version,
    compiler:{name:'Dart Sass',version:sass.info.split('\t')[1]},
    assertions:{suites:counts.length,count:total,scope:'Native Sass unit suites; master aggregate is not double-counted'},
    stylesheet:{path:'styles.css',bytes:css.length,sha256:sha(css)},
    profiles,ohlc:{rows,window,domain,paths:Object.fromEntries(['wick','up','down','doji','sma','band'].map(key=>[key,sha(prop(rule,key))]))}};
}

try{
  const text=JSON.stringify(buildReceipt(),null,2)+'\n';
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='--check'){
    assert(fs.readFileSync(destination,'utf8')===text,'showroom compiler receipt is stale');
    console.log('Native showroom compiler receipt verified.');
  }else if(args.length===0){
    fs.writeFileSync(destination,text);
    console.log('Native showroom compiler receipt generated.');
  }else throw new Error('Usage: node scripts/generate_showroom_receipt.js [--check]');
}catch(error){
  console.error('Showroom receipt: '+error.message);
  process.exitCode=1;
}
