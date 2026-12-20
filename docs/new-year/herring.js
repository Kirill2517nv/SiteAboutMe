const Herring=(()=>{
 const labels=['Свёкла с яйцом','Морковь','Картофель','Селёдка','Пустая тарелка'];
 const stock=timedDish('winter-herring-v1',12,()=>({layer:0,until:0}),
   d=>Number.isInteger(d.layer)&&d.layer>=0&&d.layer<=4&&(d.layer===4)===!!d.until,render);
 function plate({layer}=stock.read()){
   return `<span aria-hidden="true" class="food-art herring" data-layer="${layer}" style="--col:${(layer-1)*100/3}%"></span>`;
 }
 function render(d,ready){
   document.querySelectorAll('.herring:not(.lifted)').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)b.querySelector('.herring').classList.add('restocked');
     if(!b.hasAttribute('data-bite'))return;
     b.title='Селёдка под шубой · '+labels[d.layer];
     b.setAttribute('aria-label',b.title);
   });
 }
 async function visit(button,reduced,notify){
   catBusy=true;
   try{
     // Only the animation still shows the fish. The outcome is already saved.
     button.querySelector('.herring').outerHTML=plate({layer:3});
     await raid(button,1,reduced,'herring',()=>render(stock.read()));
     notify('Ты съел шубу. Кот съел селёдку. Все довольны?');
   }finally{
     catBusy=false;
     stock.refresh();
   }
 }
 function take(button,notify){
   stock.refresh();
   const d=stock.read();
   if(d.layer===4){
     if(student)notify('Новая селёдка под шубой через '+stock.remaining(d)+'.');
     return false;
   }
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   const top=button.querySelector('.herring').cloneNode(false);
   const cat=d.layer===2&&Math.random()<catChance;
   d.layer=cat?4:d.layer+1;
   if(d.layer===4){
     d.until=stock.deadline();
     // Keep the plate empty until the cat is off the table in the preview.
     if(cat&&!student)d.until=Date.now()+(reduced?550:1620);
   }
   RoomStats.add(cat ? {herring:1,catVisits:1,catHerring:1} : {herring:1});
   stock.save(d);
   if(!reduced){
     top.classList.add('lifted');
     button.append(top);
     const base=getComputedStyle(top).translate;
     top.animate([{translate:base},{translate:'0 -15%',scale:'.94',offset:.5},{translate:'0 -42%',scale:'.65',opacity:0}],390).onfinish=()=>top.remove();
   }
   if(cat)visit(button,reduced,notify);
   else if(d.layer===3)notify('Закрой шубу, мне дует!');
   else if(d.layer===4)notify('Даже кот не успел.');
   return d.layer>=3;
 }
 return {plate,take,refresh:stock.refresh};
})();
