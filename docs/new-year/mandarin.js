const Mandarin=(()=>{
 const key='winter-mandarin-v1',day=24*60*60*1000;
 // 9 is a whole fruit, 8..1 are edible segments, 0 leaves the peels on the table.
 const fresh=()=>({left:9,whole:3,peels:0,until:0});
 let preview=fresh(),fallback=fresh(),timer;
 function read(){
   if(!student)return preview;
   let d=fallback;
   try{d=JSON.parse(roomStore.getItem(key))}catch{}
   if(!Number.isInteger(d?.left)||d.left<0||d.left>9||
      !Number.isInteger(d.peels)||d.peels<0||d.peels>3||
      !Number.isSafeInteger(d.until)||d.until<0)return fresh();
   if(d.until&&d.until<=Date.now())return fresh();
   // Older saves recorded only peels and the opened fruit.
   d.whole ??= 3-d.peels;
   if(!Number.isInteger(d.whole)||d.whole<0||d.whole>3||(!d.whole&&d.left===9))return fresh();
   return d;
 }
 function save(d){
   if(student){
     fallback=d;
     try{roomStore.setItem(key,JSON.stringify(d))}catch{}
   }else preview=d;
   refresh();
 }
 // Positions and angles of the wedges on the table, back to front.
 const fan=[[31,53,-32],[49,48,5],[67,53,40],[23,65,-10],
            [43,63,18],[64,66,45],[38,75,18],[55,76,38]];
 function contents(d){
   let html='<i class="saucer"></i>';
   for(let n=0;n<d.whole;n++)html+='<i class="whole fruit'+n+'"></i>';
   for(let n=0;n<d.peels;n++)html+='<i class="rind rind'+n+'"></i>';
   if(d.left===9||!d.left)return html;
   const parts=fan.slice(0,d.left).map(([x,y,angle])=>
     `<span class="segment" style="left:${x}%;top:${y}%;rotate:${angle}deg"></span>`);
   return html+`<span class="segments">${parts.join('')}</span>`;
 }
 function schedule(d){
   clearTimeout(timer);
   if(student&&d.until)timer=setTimeout(refresh,Math.max(1,d.until-Date.now()));
 }
 function fruit(){
   const d=read();
   schedule(d);
   return `<span class="food-art citrus" aria-hidden="true">${contents(d)}</span>`;
 }
 function refresh(){
   const d=read();
   schedule(d);
   document.querySelectorAll('.citrus').forEach(el=>el.innerHTML=contents(d));
 }
 function decide(d,discard){
   const now=read();
   if(now.left||now.peels!==d.peels||now.whole!==d.whole||now.until!==d.until)return;
   save({...now,left:9,whole:now.whole||3,peels:discard?0:now.peels,until:0});
 }
 function take(button,show){
   const d=read(),motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
   const finished=d.left===1;
   if(d.left===9){
     d.left=8;d.whole--;d.peels++;
     save(d);
     if(motion){
       button.querySelector('.rind'+(d.peels-1)).animate([{translate:'0 -40%',scale:'.3',opacity:0},{translate:'0 0',scale:'1',opacity:1}],350);
       button.querySelector('.segments').animate([{transform:'scale(.6) rotate(-16deg)'},{transform:'none'}],320);
     }
     return false;
   }
   if(d.left){
     const pieces=button.querySelector('.segments');
     if(motion&&pieces){
       const piece=pieces.lastElementChild;
       pieces.replaceChildren(piece);
       button.append(pieces);
       pieces.classList.add('flying');
       const flight=pieces.animate([{transform:'none'},{transform:'translateY(-22%) scale(1.35)',offset:.5},{transform:'translateY(-75%) scale(.75)',opacity:0}],380);
       flight.onfinish=()=>pieces.remove();
     }
     d.left--;
     RoomStats.add({segments:1,mandarins:Number(!d.left)});
     if(!d.left&&d.peels===3)d.until=Date.now()+day;
     save(d);
   }
   if(d.left)return false;
   if(d.until){
     const minutes=Math.ceil((d.until-Date.now())/60000);
     const time=Math.floor(minutes/60)+' ч '+minutes%60+' мин';
     const text='Три мандарина съел, а кожуру кто убирать будет? '+(finished?'Сутки без мандаринов!':'До следующего мандарина ещё '+time+'.');
     show(text,student?null:[['Повторить в отладке',()=>decide(d,true)]]);
   }else{
     show(d.peels===1?'Куда денем кожуру?':'Убери кожуру сейчас, иначе после третьего мандарина придётся ждать сутки.',[
       ['Выбросить кожуру',()=>decide(d,true)],
       ['Копить дальше',()=>decide(d,false)]
     ]);
   }
   return finished;
 }
 window.addEventListener('storage',e=>{if(e.key===key)refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 return {fruit,take,refresh};
})();
