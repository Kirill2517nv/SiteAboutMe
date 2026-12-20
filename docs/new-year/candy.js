const Candy=(()=>{
 const key='winter-candy-v1',period=12*60*60*1000;
 const $=id=>document.getElementById(id);
 const dialog=$('sweet'),stage=dialog.querySelector('.sweet-stage');
 const fresh=()=>({remaining:4,refill:0,eaten:0,fake:0});
 const preview=fresh();
 let batch=preview,timer,revealTimer,busy=false;
 function sync(){
   if(!student){batch=preview;return}
   if(batch===preview)batch=fresh();
   try{
     const data=JSON.parse(roomStore.getItem(key));
     if(data&&['remaining','refill','eaten','fake'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0)&&data.remaining<=4)batch=data;
   }catch{}
   if(batch.refill&&Date.now()>=batch.refill){
     batch.remaining=4;batch.refill=0;save();
   }
 }
 function save(){try{roomStore.setItem(key,JSON.stringify(batch))}catch{}}
 const foil=n=>`<span class="bonbon wrap${n}"><i></i><b></b><i></i></span>`;
 function contents(){
   return `<svg class="crystal" viewBox="0 0 160 150" aria-hidden="true">
     <path fill="#877357" d="M32 130L49 115H111L128 130L107 146H53Z"/>
     <path fill="#fff2c4" d="M32 130L65 117 80 120 54 140ZM84 131L111 115 128 130 98 141Z"/>
     <path fill="#80a5b4" d="M66 90H94L90 122 106 130 81 139 56 131 70 122Z"/>
     <path fill="#fff9d9" d="M76 108H82V134L73 129Z"/>
     <path fill="#583828" stroke="#f2d396" stroke-width="4" d="M5 57L21 33 52 20H111L140 34 155 57 132 89H33Z"/>
     <path fill="#b19675" d="M11 57L25 38 46 70 52 24 72 66 96 23 111 70 134 35 148 58 105 90 32 80Z"/>
   </svg>`+Array.from({length:batch.remaining},(_,n)=>foil(n)).join('')+`
   <svg class="crystal front" viewBox="0 0 160 150" aria-hidden="true">
    <path fill="#b9d9ed" fill-opacity=".38" stroke="#e9cfa3" stroke-width="2" d="M5 55L35 72 80 80 125 72 155 55 132 98 102 115H58L28 98Z"/>
    <path fill="#362d35" opacity=".7" d="M6 56L44 97 35 73 65 110 80 81 92 108 124 73 115 101 154 56 116 108 80 117 45 107Z"/>
    <path fill="#fff5cf" d="M9 59L33 74 43 99ZM42 76L68 81 58 100ZM70 81L80 84 78 107ZM93 82L111 78 96 103ZM128 74L149 62 120 94Z"/>
    <path fill="#b9b8a4" d="M39 101L56 99 61 111ZM97 113L114 94 125 101Z"/>
   </svg>`;
 }
 function bowl(){
   sync();schedule();
   return '<span class="candy-bowl" aria-hidden="true">'+contents()+'</span>';
 }
 function schedule(){
   clearTimeout(timer);
   if(batch.refill)timer=setTimeout(refresh,Math.max(1,batch.refill-Date.now()));
 }
 function refresh(){
   sync();schedule();
   document.querySelectorAll('.candy-bowl').forEach(b=>b.innerHTML=contents());
   if(dialog.open)clock();
 }
 function clock(){
   const seconds=Math.max(0,Math.ceil((batch.refill-Date.now())/1000));
   const time=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
   $('sweetTime').textContent=!student?'Отладка · без ожидания':batch.refill?'Полная ваза через '+time:'Ваза снова полная!';
   $('sweetLeft').textContent='В ВАЗЕ　'+batch.remaining+' ИЗ 4';
 }
 let ticker;
 function crumpledWrapper(n){
   // A second wrapper with its own colour, folded corners and silver lining.
   return `<svg class="crumpled wrap${(n+1)%4}" viewBox="0 0 160 118">
     <path fill="var(--deep)" d="M5 28L21 32 29 23 37 36 56 18 72 20 91 8 104 25 126 22 121 42 138 55 130 75 156 90 138 93 135 105 112 92 100 105 82 101 65 111 44 94 28 89 33 65 15 61 22 51Z"/>
     <path fill="#ddd7cb" d="M5 28L21 32 29 23 42 48 32 65 15 61 22 51ZM91 8L104 25 126 22 112 42 89 38Z"/>
     <path fill="#817978" d="M5 28L34 49 22 51ZM15 61L34 49 32 65ZM91 8L98 31 126 22 104 25Z"/>
     <path fill="var(--foil)" d="M26 31L40 39 56 18 75 31 91 8 88 36 126 22 117 45 138 55 120 74 156 90 131 87 135 105 111 88 97 98 85 92 65 111 51 85 28 89 44 62Z"/>
     <path fill="var(--shine)" d="M56 18L75 31 66 49 40 39ZM88 36L126 22 104 49 111 62ZM44 62L66 49 56 74 28 89ZM80 79L111 62 97 98ZM120 74L156 90 136 87Z"/>
     <path fill="#fff4b6" d="M42 39L56 18 48 37 66 49ZM75 31L91 8 81 32 88 36ZM88 36L126 22 107 35ZM28 89L56 74 53 81ZM111 62L138 55 118 67ZM120 74L135 105 122 91Z"/>
     <path fill="var(--deep)" d="M26 31L66 49 44 62ZM56 74L66 49 80 79 65 111ZM88 36L111 62 101 65ZM111 62L120 74 97 98ZM53 81L44 94 28 89Z"/>
     <path fill="#ffdd76" d="M66 49L88 36 85 54 102 61 82 66 80 79 74 64 56 74 69 57Z"/>
     <path fill="#fffbed" d="M66 49L88 36 74 55ZM32 65L22 51 28 60ZM80 79L82 66 102 61Z"/>
     <path fill="#fff3ba" d="M107 32l3 6 7 1-6 4-1 7-4-6-7-1 6-4zM44 64l2 4 6 1-5 3-1 5-3-5-5-1 5-2z"/>
   </svg>`;
 }
 function result(chocolate){
   dialog.classList.add('revealed');
   $('sweetTitle').textContent=chocolate?'Шоколадная!':'Ещё один фантик!';
   $('sweetLine').textContent=chocolate?'Ну всё, это точно последняя.':'Кто завернул фантик в фантик?';
   $('sweetEaten').textContent=batch.eaten;
   $('sweetFake').textContent=batch.fake;
   $('sweetClose').disabled=false;
   $('sweetClose').focus({preventScroll:true});
 }
 function consume(button,found){
   if(!button.isConnected)return;
   sync();
   const n=batch.remaining-1;
   const origin=button.querySelector('.wrap'+n)?.getBoundingClientRect()||button.getBoundingClientRect();
   const chocolate=n>=0&&Math.random()<.5;
   if(n>=0){
     if(student&&!batch.refill)batch.refill=Date.now()+period;
     batch.remaining=!student&&n===0?4:n;
     batch[chocolate?'eaten':'fake']++;
     if(student)save();
     found();
   }
   refresh();
   dialog.className=n<0?'empty revealed':'unwrapping';
   $('sweetClose').disabled=n>=0;
   $('sweetClose').textContent=$('supper').open?'К столу':'В комнату';
   $('sweetTitle').textContent=n<0?'Ваза пуста':'Разворачиваем…';
   $('sweetLine').textContent=n<0?'Даже фантиков не осталось.':'Что там внутри?';
   $('sweetEaten').textContent=batch.eaten-Number(chocolate);
   $('sweetFake').textContent=batch.fake-Number(n>=0&&!chocolate);
   stage.innerHTML=n<0?bowl():`<div class="package wrap${n}">
     <div class="paper-inside"></div>
     ${chocolate?'<div class="praline"><i></i></div>':crumpledWrapper(n)}
     <div class="fold left"></div><div class="fold right"></div>
     ${foil(n)}
   </div>`;
   clock();if(student)ticker=setInterval(clock,1000);
   dialog.showModal();
   if(n<0)return;
   if(matchMedia('(prefers-reduced-motion: reduce)').matches){result(chocolate);return}
   const pack=stage.firstElementChild;
   const end=pack.getBoundingClientRect();
   const dx=origin.left+origin.width/2-end.left-end.width/2;
   const dy=origin.top+origin.height/2-end.top-end.height/2;
   pack.animate([
     {transform:`translate(${dx}px,${dy}px) scale(${origin.width/end.width}) rotate(-18deg)`},
     {transform:'translate(0,0) scale(1.05) rotate(5deg)',offset:.78},
     {transform:'none'}
   ],{duration:650,easing:'ease-out'});
   revealTimer=setTimeout(()=>result(chocolate),chocolate?1560:1980);
 }
 async function take(button,found){
   if(busy||dialog.open)return;
   busy=true;
   try{
     if(navigator.locks)await navigator.locks.request(key,()=>consume(button,found));
     else consume(button,found);
   }finally{busy=false}
 }
 $('sweetClose').onclick=()=>dialog.close();
 dialog.onclose=()=>{clearTimeout(revealTimer);clearInterval(ticker);stage.replaceChildren()};
 window.addEventListener('storage',e=>{if(e.key===key)refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 return {bowl,take,refresh};
})();
