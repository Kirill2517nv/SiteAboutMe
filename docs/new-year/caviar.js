const Caviar=(()=>{
 const stock=timedDish('winter-caviar-v1',36,()=>({left:4,until:0}),
   d=>Number.isInteger(d.left)&&d.left>=0&&d.left<=4&&(d.left===0)===!!d.until,render);
 function tin({left}=stock.read()){
   return `<span class="food-art caviar" aria-hidden="true" data-left="${left}">
     ${left===4?'':'<span class="tin-base"></span><span class="roe"></span>'}
   </span>`;
 }
 function render(d,ready){
   document.querySelectorAll('.caviar').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=tin(d);
     if(ready)b.querySelector('.caviar').classList.add('restocked');
     if(!b.hasAttribute('data-bite'))return;
     b.title=d.left?'Красная икра · '+d.left+' из 4':'Осталась одна икринка';
     b.setAttribute('aria-label',b.title);
   });
 }
 function take(button,show){
   const d=stock.read();
   if(!d.left){
     if(student)show('Эта икринка на утро! Новая банка через '+stock.remaining(d)+'.');
     return false;
   }
   d.left--;
   RoomStats.add({caviar:1});
   if(!d.left)d.until=stock.deadline();
   stock.save(d);
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     button.querySelector('.roe-spoon')?.remove();
     button.insertAdjacentHTML('beforeend','<span aria-hidden="true" class="roe-spoon"></span>');
     const spoon=button.lastElementChild;
     spoon.onanimationend=()=>spoon.remove();
   }
   if(!d.left)setTimeout(()=>show('— Ты же обещал оставить икру на утро!\n— Оставил. Вон она, у бортика.'),reduced?0:680);
   return true;
 }
 return {tin,take,refresh:stock.refresh};
})();
