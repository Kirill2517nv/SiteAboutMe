const assert=require('node:assert/strict');
const iceField=require('./ice.js');
const board=iceField();
for(let y=100;y>=60;y--)board.visit(50,y);
for(let x=51;x<=70;x++)board.visit(x,60);
for(let y=61;y<=80;y++)board.visit(70,y);
for(let x=69;x>=50;x--)board.visit(x,80);
assert.equal(board.path.length,0);
assert.equal(board.closed.reduce((a,b)=>a+b),21*21);
assert.equal(board.closed[board.index(50,90)],0);
assert.equal(board.percent(),4);
for(let y=60;y<=80;y++)board.visit(70,y);
assert.equal(board.percent(),4);
const cut=iceField();
for(let y=0;y<=101;y++)cut.visit(78,y);
assert.equal(cut.closed[cut.index(79,42)],1);
assert.equal(cut.closed[cut.index(77,42)],0);
assert.equal(cut.percent(),21);
for(let x=77;x>=55;x--)cut.visit(x,60);
for(let x=56;x<=78;x++)cut.visit(x,60);
assert.equal(cut.percent(),21);
assert.equal(cut.line.some(Boolean),false);
console.log('Loop, cut, backtracking and repeat visits OK');
for(const count of [5,10]){
 const field=iceField(), rivals=iceField.skaters(field,count);
 assert.equal(rivals.all.length,count);
 for(const r of rivals.all){
   field.path.push(field.index(r.x,r.y));
   assert.equal(rivals.move(0),true);
   field.path.pop();
 }
 // A cut at x=35 removes only those in the smaller region.
 const survivors=rivals.all.filter(r=>r.x>35);
 for(let y=0;y<=101;y++)field.visit(35,y);
 rivals.capture();
 assert.deepEqual(rivals.all,survivors);
 assert.equal(rivals.all.length,count===5?3:6);
 assert.equal(rivals.touches(25,27),false);
 field.closed.fill(1);
 rivals.capture();
 assert.equal(rivals.all.length,0);
 assert.equal(rivals.move(.01),false);
}
for(const fury of [false,true]){
 const group=iceField.skaters(iceField(),10,fury);
 function advance(seconds){
   for(let i=0;i<seconds*64;i++){
     const r=group.all[0];
     r.x=50;r.y=50;
     const speed=group.enraged()?2:1;
     group.move(1/64);
     assert.equal(r.x-50,8*speed/64);
   }
 }
 advance(15);
 assert.equal(group.enraged(),fury);
 assert.equal(group.remaining(),fury?5:15);
 advance(5);
 assert.equal(group.enraged(),false);
 advance(10);
 assert.equal(group.enraged(),fury);
 advance(5);
 assert.equal(group.enraged(),false);
}
console.log('Capture, empty rink and two fury cycles OK');
