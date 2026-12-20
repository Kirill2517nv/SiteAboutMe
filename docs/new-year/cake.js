const Cake=(()=>{
 const spots=[[46,37],[24,57],[73,65],[54,14],[10,36],[55,55],[88,79],[36,86]];
 const deskSpots=[[81,88],[91,99],[76,96],[84,98],[70,87],[96,100],[87,103],[97,76]];
 const stock=timedDish('winter-napoleon-v1',12,()=>({bites:0,crumbs:0,until:0}),
   d=>Number.isInteger(d.bites)&&d.bites>=0&&d.bites<=4&&Number.isInteger(d.crumbs)&&
     d.crumbs>=0&&d.crumbs<256&&(d.bites===4)===!!d.until,render);
 const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
 function plate({bites}=stock.read()){
   return `<span class="food-art napoleon" aria-hidden="true" style="--piece:${[1,.82,.64,.44,0][bites]}"><span class="porcelain"></span><span class="pastry"></span></span>`;
 }
 function crumbs(d,room=false){
   const piles=(room?deskSpots:spots).map(([x,y],i)=>{
     if(!(d.crumbs&(1<<i)))return '';
     const bits=Array.from({length:13},(_,n)=>{
       const angle=n*2.4+i,r=5+n*2.9;
       return `<i style="left:${50+r*Math.cos(angle)}%;top:${50+r*Math.sin(angle)*.8}%;rotate:${n*67+i*21}deg;width:${7+(n*7+i)%10}%"></i>`;
     }).join('');
     return `<button type="button" class="crumbs" data-pile="${i}" style="left:${x}%;top:${y}%" aria-label="Смахнуть крошки">${bits}</button>`;
   });
   return piles.join('');
 }
 function render(d,ready){
   const desk=document.getElementById('deskCrumbs');
   desk.querySelectorAll('.crumbs,.cleanup').forEach(el=>el.remove());
   desk.insertAdjacentHTML('beforeend',crumbs(d,true));
   document.querySelectorAll('.napoleon').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)b.querySelector('.napoleon').classList.add('restocked');
   });
   const spread=document.querySelector('#supper:not(.editing) .spread');
   if(!spread)return;
   spread.querySelectorAll('.crumbs,.cleanup').forEach(el=>el.remove());
   spread.insertAdjacentHTML('beforeend',crumbs(d));
   if(d.crumbs){
     const count=spread.querySelectorAll('.crumbs').length;
     spread.insertAdjacentHTML('beforeend',`<span class="cleanup" role="status">Смахни крошки · осталось ${count} из ${d.bites*2}</span>`);
   }
 }
 function take(button,show){
   stock.refresh();
   const d=stock.read();
   if(d.bites===4){
     if(d.crumbs)show('Сначала смахни все крошки со стола.');
     else if(student)show('Новый торт через '+stock.remaining(d)+'.');
     return false;
   }
   const start=button.getBoundingClientRect();
   const first=d.bites*2;
   d.crumbs|=3<<first;
   d.bites++;
   RoomStats.add({cake:1});
   if(d.bites===4)d.until=stock.deadline();
   stock.save(d);
   const spread=button.closest('.spread');
   if(motion()){
     const surface=spread||document.getElementById('deskCrumbs');
     for(const pile of surface.querySelectorAll('.crumbs')){
         if(+pile.dataset.pile<first)continue;
         const end=pile.getBoundingClientRect();
         const x=start.x+start.width/2-end.x-end.width/2,y=start.y+start.height/2-end.y-end.height/2;
         pile.animate([{translate:x+'px '+y+'px',scale:'.2'},{translate:x*.48+'px '+(y*.48-42)+'px',scale:'.8'},{translate:'0 0',scale:'1'}],{duration:520,easing:'ease-out'});
     }
     button.querySelector('.pastry').animate([{rotate:'-7deg'},{rotate:'4deg'},{rotate:'0deg'}],250);
   }
   if(d.bites===4)show('Нажми на крошки, чтобы смахнуть их со стола.');
   else if(!spread&&d.bites===1)show('Крошки можно смахнуть щелчком.');
   return d.bites===4;
 }
 function wipe(button){
   const d=stock.read(),bit=1<<Number(button.dataset.pile);
   if(!(d.crumbs&bit))return;
   const surface=button.parentElement;
   if(motion()){
     const cloth=document.createElement('span');
     cloth.className='napkin';
     cloth.style.left=button.style.left;
     cloth.style.top=button.style.top;
     button.parentElement.append(cloth);
     cloth.animate([{translate:'-90% -35%',rotate:'-18deg'},{translate:'-30% -60%',opacity:1},{translate:'0 -70%',opacity:0}],360).onfinish=()=>cloth.remove();
   }
   d.crumbs&=~bit;
   RoomStats.add({crumbs:1});
   stock.save(d);
   if(!d.crumbs){
     const msg=document.createElement('span');
     msg.className='cleanup';msg.role='status';
     msg.textContent=d.bites<4?'Чисто!':student&&d.until>Date.now()?'Чисто! Новый торт через '+stock.remaining(d)+'.':'Чисто! Можно подавать торт.';
     surface.append(msg);
     setTimeout(()=>msg.remove(),3500);
   }
 }
 return {plate,take,wipe,refresh:stock.refresh};
})();
