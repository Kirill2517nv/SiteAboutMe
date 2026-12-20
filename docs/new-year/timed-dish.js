// Student portions survive a reload. The debug table has a separate, in-memory serving.
function timedDish(key,hours,fresh,valid,render){
 let preview=fresh(),fallback=fresh(),timer;
 function read(){
   if(!student)return preview;
   try{
     const saved=JSON.parse(roomStore.getItem(key));
     if(saved&&Number.isSafeInteger(saved.until)&&saved.until>=0&&valid(saved))return saved;
   }catch{return fallback}
   return fresh();
 }
 function write(d){
   if(!student){preview=d;return}
   fallback=d;
   try{roomStore.setItem(key,JSON.stringify(d))}catch{}
 }
 function refresh(){
   clearTimeout(timer);
   let d=read();
   const ready=d.until>0&&d.until<=Date.now()&&!d.crumbs;
   if(ready){d=fresh();write(d)}
   if(d.until>Date.now())timer=setTimeout(refresh,Math.max(1,d.until-Date.now()));
   render(d,ready);
 }
 function save(d){write(d);refresh()}
 function deadline(){
   return Date.now()+(student?hours*3600000:matchMedia('(prefers-reduced-motion: reduce)').matches?300:1150);
 }
 function remaining(d){
   const min=Math.max(0,Math.ceil((d.until-Date.now())/60000));
   return Math.floor(min/60)+' ч '+min%60+' мин';
 }
 window.addEventListener('storage',e=>{if(e.key===key)refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 return {read,save,refresh,deadline,remaining};
}
