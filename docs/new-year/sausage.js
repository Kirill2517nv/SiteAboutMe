let catBusy=false;
const catChance=.30;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function raid(button,left,reduced,kind,onBite){
   const sprats=kind==='sprats';
   const surface=button.closest('.spread,#room');
   const cat=document.createElement('div');
   cat.className='table-cat';
   cat.innerHTML='<img alt="" src="table-cat.webp">';
   const b=button.getBoundingClientRect(),s=surface.getBoundingClientRect();
   const width=Math.min(s.width*.28,b.width*1.04);
   const x=b.left-s.left+b.width/2,y=b.top-s.top+b.height*.57;
   const fromLeft=x<s.width/2;
   cat.style.width=width+'px';
   cat.style.left=(x-width*(fromLeft?.74:.26))+'px';
   cat.style.top=(y-width*.6)+'px';
   if(!fromLeft)cat.firstChild.style.scale='-1 1';
   surface.append(cat);
   const outside=`translateX(${fromLeft?-x-width:s.width-x+width}px)`;
   const step=b.width*.105;
   const target=n=>{
     if(kind==='herring')return surface.id==='room'?'translateY(21%)':'translateY(6%)';
     if(!sprats)return `translate(${(2-n)*step}px,${(n-2)*step*(surface.id==='room'?.18:.5)}px)`;
     const [dx,dy]=surface.id==='room'?[[.22,.3],[-.04,.3]][n]:[[.05,-.14],[.18,.06]][n];
     return `translate(${dx*b.width}px,${dy*b.height}px)`;
   };
   try{
     if(!reduced)await cat.animate([{transform:outside},{transform:target(left-1)}],{duration:510,easing:'ease-out'}).finished;
     for(let i=0;i<left;i++){
       const n=left-i-1;
       if(!reduced)cat.animate([{transform:target(n)},{transform:target(n)+' translateY(9%) rotate(-5deg)'},{transform:target(Math.max(0,n-1))}],{duration:240,fill:'forwards'});
       await wait(reduced?90:120);
       if(onBite)onBite();
       else if(sprats){
         const fish=button.querySelectorAll('.fish')[n];
         if(fish)fish.className='toast';
       }else button.querySelector('.salami i:last-child')?.remove();
       if(!reduced)await wait(120);
     }
     await wait(380);
     if(!reduced)await cat.animate([{transform:target(0)},{transform:outside}],{duration:420,easing:'ease-in',fill:'forwards'}).finished;
   }finally{cat.remove()}
 }

function catPlate(kind,capacity,key){
 const sprats=kind==='sprats',period=12*60*60*1000;
 const fresh=()=>({left:capacity,refill:0,bread:false});
 const preview=fresh();
 let fallback=fresh();
 let timer;
 function stock(){
   if(!student)return preview;
   try{
     const data=JSON.parse(roomStore.getItem(key));
     if(Number.isInteger(data?.left)&&data.left>=0&&data.left<capacity&&Number.isSafeInteger(data.refill)&&data.refill>Date.now())return data;
   }catch{if(fallback.refill>Date.now())return fallback}
   return fresh();
 }
 function schedule(data){
   clearTimeout(timer);
   if(data.refill)timer=setTimeout(refresh,Math.max(1,data.refill-Date.now()));
 }
 function slices({left,bread}){
   return '<span class="porcelain"></span>'+Array.from({length:left},(_,n)=>
     `<i style="--n:${n}">${sprats?(bread?'<b class="toast"></b>':'<b class="fish"></b>'):''}</i>`).join('');
 }
 function plate(){
   const data=stock();
   schedule(data);
   return `<span class="food-art ${kind}" aria-hidden="true">${slices(data)}</span>`;
 }
 function refresh(){
   const data=stock();
   schedule(data);
   document.querySelectorAll('.'+kind).forEach(el=>{
     el.innerHTML=slices(data);
   });
 }
 async function take(button,notify){
   if(catBusy)return;
   catBusy=true;
   const mode=student;
   function consume(){
     if(mode!==student)return;
     if(!button.isConnected)return;
     const data=stock();
     if(!data.left){
       const minutes=Math.ceil((data.refill-Date.now())/60000);
       notify((sprats?'Новые бутерброды через ':'Колбаса закончилась. Новая нарезка через ')+Math.floor(minutes/60)+' ч '+minutes%60+' мин.');
       return;
     }
     const food=sprats ? (data.bread?'bread':'sprats') : 'sausage';
     const left=data.left-1,cat=left>0&&!data.bread&&Math.random()<catChance;
     data.left=cat&&!sprats?0:left;
     if(cat&&sprats)data.bread=true;
     if(student){
       if(!data.refill)data.refill=Date.now()+period;
       RoomStats.add({[food]:1,
         ...(cat ? {catVisits:1, [sprats?'catSprats':'catSausage']:left} : {})});
       fallback=data;
       try{roomStore.setItem(key,JSON.stringify(data))}catch{}
     }
     return {left,cat,bread:data.bread};
   }
   try{
     const result=student&&navigator.locks?await navigator.locks.request(key,consume):consume();
     if(!result)return;
     const {left,cat,bread}=result;
     const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
     const piece=button.querySelector('.'+kind+' i:last-child');
     if(piece&&!reduced)await piece.animate([
       {transform:'none'},{transform:'translate(5%,-15%) scale(1.25)',offset:.55},
       {transform:'translate(7%,-32%) scale(.65)',opacity:0}
     ],{duration:360,fill:'forwards'}).finished;
     piece?.remove();
     if(cat&&button.isConnected&&button.offsetWidth&&student===mode)await raid(button,left,reduced,kind);
     if(cat)notify(sprats?'Кот поделил по-честному. Ему шпроты, тебе хлеб.':'Кот спал на кухне. Как он уже здесь?');
     else if(!left&&!bread)notify('Успел раньше кота!');
   }finally{
     if(!preview.left)Object.assign(preview,fresh());
     catBusy=false;
     refresh();
   }
 }
 window.addEventListener('storage',e=>{if(e.key===key)refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!catBusy)refresh()});
 return {plate,take,refresh};
}
const Sausage=catPlate('salami',5,'winter-sausage-v1');
const Sprats=catPlate('sprats',3,'winter-sprats-v1');
