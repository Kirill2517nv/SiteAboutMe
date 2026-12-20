const assert=require('node:assert/strict');
const sledRun=require('./sled.js');
function travel(levels,push=.5,steer=false,brace=false){
  const r=sledRun(levels,push);
  while(!r.done){
    assert.ok(r.seconds<40,'The sled must stop or finish');
    if(brace&&r.bumps.some(x=>x>r.x&&x-r.x<r.v*.35))r.brace();
    const next=r.powder.find(([x])=>x+4>r.x);
    if(steer&&next&&next[0]-r.x<10&&r.lane===next[1])r.turn(r.lane>=0?-1:1);
    r.step(1/120);
  }
  return r.x;
}
const stock=Array(8).fill(0),first=travel(stock);
assert.ok(first>50&&first<60);
assert.ok(travel(stock,1)>travel(stock,0));
assert.ok(travel(stock,.5,true)>first);
assert.ok(travel(stock,.5,false,true)>first);
for(const i of [0,1,2,3,4,5]){
  const levels=Array(8).fill(1);
  // Clear the 81 m bump so smaller friction changes affect the stopping point.
  levels[1]=2;
  const before=travel(levels);
  levels[i]++;
  assert.ok(travel(levels)>before);
}
assert.equal(travel(Array(8).fill(3)),320);
const garage=sledRun.garage({levels:[2,1,0,2],parts:3,best:144,wins:1});
assert.equal(garage.coins,15);
assert.deepEqual(garage.levels,[2,1,0,2,0,0,0,0]);
assert.equal(garage.wins,1);
assert.ok(!sledRun.buy(garage,0));
assert.ok(sledRun.buy(garage,2));
assert.ok(sledRun.buy(garage,2));
assert.equal(garage.coins,0);
garage.coins=100;
assert.ok(sledRun.buy(garage,2));
assert.ok(!sledRun.buy(garage,2));
assert.equal(garage.coins,82);
let collected=0;
for(let i=0;i<=3;i++){
 const levels=Array(8).fill(3);levels[6]=i;
 const r=sledRun(levels,.5);
 r.turn(-1); // Include coins two lanes away from the rider.
 while(!r.done)r.step(1/120);
 assert.ok(r.collected>collected);
 assert.equal(r.collected,r.coins.filter(o=>o.taken).length);
 collected=r.collected;
 if(i===3)assert.equal(r.collected,r.coins.length);
}
console.log('Sled: 320 m course, upgrades, coins, legacy garage and finish OK');
