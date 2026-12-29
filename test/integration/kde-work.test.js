const {test}=require("node:test");
const assert=require("node:assert/strict");
const sass=require("sass");
const path=require("node:path");
const {performance}=require("node:perf_hooks");
const root=path.resolve(__dirname,"../..");
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const reference=`
@use "sass:math";
@use "sass:map";
@use "sass:list";
@use "statistics/kde" as kde;
@use "statistics/jenks" as j;
@use "math" as m;
@function literal($data,$points,$h) {
  $sorted:j.sort-scalars($data);
  $n:list.length($sorted);
  $start:list.nth($sorted,1) - 3*$h;
  $end:list.nth($sorted,$n) + 3*$h;
  $step:math.div($end - $start,$points - 1);
  $curve:();
  @for $i from 0 through ($points - 1) {
    $x: $start + $i * $step;
    $curve:list.append($curve,m.vec2($x,kde.kde-eval($sorted,$x,$h,"gaussian")));
  }
  @return $curve;
}
`;
function compile(values,grouped){
  const call=grouped?"kde.kde-curve":"literal";
  const input=reference+`
$curve:${call}((${values.join(",")}),12,0.75);
.trace {
 @for $i from 1 through list.length($curve) {
  $point:list.nth($curve,$i);
  --p-#{$i}: #{map.get($point,"x")} #{map.get($point,"y")};
 }
}
`;
  const start=performance.now();
  const css=sass.compileString(input,{loadPaths:[path.join(root,"scss")],sourceMap:false}).css;
  const elapsed=performance.now()-start;
  const points=[...css.matchAll(/--p-\d+:\s*([^\s;]+)\s+([^;]+);/g)].map(m=>[Number(m[1]),Number(m[2])]);
  assert.equal(points.length,12);
  return {points,elapsed};
}
test("Complete native KDE curves: literal and weighted compile-time controls",()=>{
 const fixtures=[
  ["8 repeats of 6 values",Array.from({length:48},(_,i)=>(i%6)-2)],
  ["48 distinct values",Array.from({length:48},(_,i)=>i/4-6)]
 ];
 for(const [name,values] of fixtures){
  compile(values,false);compile(values,true);
  const literal=[],weighted=[];
  for(let i=0;i<3;i++){
   const [a,b]=i%2?[compile(values,true),compile(values,false)]:[compile(values,false),compile(values,true)];
   const old=i%2?b:a,newer=i%2?a:b;
   for(let j=0;j<old.points.length;j++){
    assert.ok(Math.abs(old.points[j][0]-newer.points[j][0])<1e-9);
    assert.ok(Math.abs(old.points[j][1]-newer.points[j][1])<1e-9);
   }
   literal.push(old.elapsed);weighted.push(newer.elapsed);
  }
  // Report timing, never gate correctness on wall-clock variability.
  console.log(`KDE benchmark ${name}: median whole curve literal ${median(literal).toFixed(2)} ms; grouped ${median(weighted).toFixed(2)} ms; term counts ${12*values.length} vs ${12*new Set(values).size}.`);
 }
});
