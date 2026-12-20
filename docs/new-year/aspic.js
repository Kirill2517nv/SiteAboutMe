const Aspic=(()=>{
 const stock=timedDish('winter-aspic-v1',12,()=>({bites:0,until:0}),
   d=>Number.isInteger(d.bites)&&d.bites>=0&&d.bites<=4&&(d.bites===4)===!!d.until,update);
 const mustard='<span class="mustard"></span>';
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 function plate({bites}=stock.read()){
   return `<span class="food-art aspic" data-eaten="${bites}" aria-hidden="true">
     <span class="aspic-plate"></span>
     ${bites<4?'<span class="jelly"><span></span></span>':''}
     ${bites?mustard:''}
   </span>`;
 }
 function update(d,ready){
   document.querySelectorAll('.aspic').forEach(el=>{
     const parent=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)parent.querySelector('.aspic').classList.add('restocked');
   });
 }
 function touch(button,done){
   if(reduced()){done();return}
   const jelly=button.querySelector('.jelly');
   jelly.getAnimations().forEach(a=>a.cancel());
   const frames=Array.from({length:81},(_,n)=>{
     const t=n/80,decay=Math.exp(-4.2*t);
     const sway=Math.sin(t*10*Math.PI)*decay;
     const squash=Math.sin(t*16*Math.PI)*decay;
     return {transform:`skewX(${sway*18}deg) scale(${1+squash*.16},${1-squash*.23})`};
   });
   jelly.animate(frames,1350).onfinish=done;
 }
 function eat(button,show){
   const d=stock.read();
   if(d.until){
     if(student)show('Новая порция холодца через '+stock.remaining(d)+'.');
     return;
   }
   const piece=button.querySelector('.jelly');
   const bites=++d.bites;
   RoomStats.add({aspic:1});
   if(bites===4)d.until=stock.deadline();
   stock.save(d);
   if(!reduced()){
     const dish=button.querySelector('.aspic');
     piece.classList.add('morsel');
     piece.dataset.cut=bites;
     dish.append(piece);
     piece.animate([{translate:'0 0'},{translate:'-4% -14%',rotate:'-6deg',offset:.55},{translate:'0 -42%',rotate:'10deg',opacity:0}],490).onfinish=()=>piece.remove();
     if(bites===1) dish.querySelector('.mustard').animate([{translate:'55% -35%',rotate:'15deg',opacity:0},{translate:'0 0',rotate:'0deg',opacity:1}],390);
   }
   if(bites===1)show('Теперь понятно, почему холодец дрожал. Он видел, сколько я положил горчицы.');
 }
 return {plate,touch,eat,started:()=>stock.read().bites>0,refresh:stock.refresh};
})();
