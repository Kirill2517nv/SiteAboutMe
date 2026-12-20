const Pineapple=(()=>{
 const capacity=5;
 // null is sealed, zero leaves the syrup, -1 is empty.
 const stock=timedDish('winter-pineapple-v1',18,()=>({left:null,until:0}),
   d=>d.left===null||Number.isInteger(d.left)&&d.left>=-1&&d.left<=capacity&&(d.left===-1)===!!d.until,update);
 function can({left}=stock.read()){
   const inside=left===null?'':`<span class="tin-mouth ${left<0?'dry':''}">
     ${left>0?`<span class="pine-ring" style="top:${(capacity-left)*6}%;filter:brightness(${.7+.06*left})"></span>`:''}
   </span>`;
   return `<span aria-hidden="true" class="food-art pineapple">${inside}</span>`;
 }
 function update(data,ready){
   const {left}=data;
   const label=left===null?'Открыть банку ананасов':left<0?'Пустая банка':left===0?'Выпить сироп':'Ананасы. Осталось колец: '+left;
   document.querySelectorAll('.pineapple:not(.tin-lid)').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=can(data);
     if(ready)b.querySelector('.pineapple').classList.add('restocked');
     if(!b.hasAttribute('data-bite'))return;
     b.setAttribute('aria-label',label);
     b.title=label;
   });
 }
 function take(button,show){
   const motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
   stock.refresh();
   let {left,until}=stock.read();
   if(left<0){
     if(student)show('Новая банка через '+stock.remaining({until})+'.');
     return false;
   }
   if(left===null){
     button.querySelector('.tumbler')?.remove();
     left=capacity;
     stock.save({left,until:0});
     if(motion){
       const lid=button.querySelector('.pineapple').cloneNode(false);
       lid.classList.add('tin-lid');
       button.append(lid);
       lid.animate([{translate:'0 0',rotate:'0deg'},{translate:'-12% -18%',rotate:'-24deg'},{translate:'-51% -22%',rotate:'-65deg',opacity:0}],560).onfinish=()=>lid.remove();
     }
     return false;
   }
   if(!left){
     RoomStats.add({syrup:1});
     stock.save({left:-1,until:stock.deadline()});
     if(motion){
       drinkGlass(button);
       button.querySelector('.pineapple').animate([{rotate:'0deg'},{rotate:'-43deg',offset:.25},{rotate:'-43deg',offset:.5},{rotate:'0deg'}],690);
     }
     show('В рецепте сказано «слить сироп». Ну я и слил. В себя.'+(student?'\nНовая банка через 18 часов.':''));
     return true;
   }
   left--;
   RoomStats.add({rings:1});
   stock.save({left,until:0});
   if(motion){
     const ring=document.createElement('span');
     ring.className='pine-ring lifted';
     button.append(ring);
     ring.animate([
       {transform:'scaleY(.55)'},
       {transform:'translateY(-36%) rotate(12deg) scale(1.19)',offset:.43},
       {transform:'translateY(-45%) rotate(-8deg) scale(1.24)',offset:.7,opacity:1},
       {transform:'translateY(-85%) scale(.64)',opacity:0}
     ],{duration:700,easing:'ease-out'}).onfinish=()=>ring.remove();
   }
   if(left===0)setTimeout(()=>{
     if(stock.read().left===0)show('Кольца закончились. Остался сироп.',[['Выпить сироп',()=>button.click()]]);
   },motion?690:0);
   return false;
 }
 return {can,take,refresh:stock.refresh};
})();
