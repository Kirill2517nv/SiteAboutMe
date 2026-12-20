// The outer row of cells is the safe rail, excluded from the score.
function iceField(){
 const W=100,H=102,N=W*H,closed=new Uint8Array(N),line=new Uint8Array(N);
 const path=[];
 const index=(x,y)=>y*W+x;
 const rail=(x,y)=>x===0||y===0||x===W-1||y===H-1;
 let opened=0;
 function reveal(i){
   if(!closed[i]&&!rail(i%W,Math.floor(i/W))){closed[i]=1;opened++}
 }
 // A loop may enclose more than half the rink. Use its actual interior.
 function loop(start){
   const cuts=Array.from({length:H},()=>[]);
   for(let n=start;n<path.length;n++){
     const a=path[n],b=path[n+1]??path[start];
     if(a%W===b%W)cuts[Math.floor(Math.min(a,b)/W)].push(a%W);
   }
   cuts.forEach((row,y)=>{
     row.sort((a,b)=>a-b);
     for(let k=0;k<row.length;k+=2)
       for(let x=row[k];x<row[k+1];x++)reveal(index(x,y));
   });
 }
 // Only consider ice beside this cut, leaving unrelated islands untouched.
 function divide(){
   const seen=new Uint8Array(N),parts=[];
   for(const p of path)for(const start of [p-1,p+1,p-W,p+W]){
     if(seen[start]||closed[start]||line[start]||rail(start%W,Math.floor(start/W)))continue;
     const cells=[start];seen[start]=1;
     for(let n=0;n<cells.length;n++){
       const a=cells[n];
       for(const b of [a-1,a+1,a-W,a+W]){
         if(!seen[b]&&!closed[b]&&!line[b]&&!rail(b%W,Math.floor(b/W))){
           cells.push(b);seen[b]=1;
         }
       }
     }
     parts.push(cells);
   }
   parts.sort((a,b)=>b.length-a.length);
   for(const part of parts.slice(1))part.forEach(reveal);
 }
 function visit(x,y){
   const p=index(x,y);
   if(line[p]){
     if(path[path.length-2]===p){
       line[path.pop()]=0;return false;
     }
     const n=path.indexOf(p);
     loop(n);
     path.slice(n).forEach(reveal);
     // Retire the lead-in without revealing any cells outside the loop.
   }else if(rail(x,y)||closed[p]){
     if(!path.length)return false;
     if(path.length>1){divide();path.forEach(reveal)}
   }else{
     path.push(p);line[p]=1;return false;
   }
   line.fill(0);path.length=0;return true;
 }
 return {W,H,index,closed,line,path,visit,percent:()=>Math.floor(opened*100/((W-2)*(H-2)))};
}

function skaters(field,count,fury=false){
 const starts=[
   [25,27,8,6.4],[72,20,-6.7,8.1],[48,46,-8.5,-5.6],
   [15,70,6.1,-8.3],[85,75,-8.2,-6.5],
   [10,14,-7.2,7.6],[91,41,-9,5],[32,59,6.2,8.4],
   [66,63,7.9,-7.1],[49,80,-7.8,6.9]
 ];
 const all=starts.slice(0,count).map(([x,y,vx,vy])=>({x,y,vx,vy}));
 const touches=(x,y)=>all.some(r=>(x-r.x)**2+(y-r.y)**2<2.25);
 const onPhoto=(x,y)=>field.closed[field.index(Math.round(x),Math.round(y))];
 function capture(){
   for(let i=all.length-1;i>=0;i--){
     if(onPhoto(all[i].x,all[i].y))all.splice(i,1);
   }
 }
 let elapsed=0;
 const interval=15,duration=5;
 const enraged=()=>fury&&elapsed>=interval&&elapsed%interval<duration;
 const remaining=()=>Math.ceil((enraged()?duration:interval)-elapsed%interval);
 // Total bonus travel time. A frame crossing a boundary only gets the active fraction.
 function bonus(t){
   if(!fury||t<interval)return 0;
   return (Math.floor(t/interval)-1)*duration+Math.min(t%interval,duration);
 }
 function move(dt){
   const next=elapsed+dt;
   dt+=bonus(next)-bonus(elapsed);
   elapsed=next;
   for(const r of all){
     const x=r.x+r.vx*dt;
     if(x<1||x>field.W-2||onPhoto(x,r.y))r.vx*=-1;
     else r.x=x;
     const y=r.y+r.vy*dt;
     if(y<1||y>field.H-2||onPhoto(r.x,y))r.vy*=-1;
     else r.y=y;
   }
   return field.path.some(i=>touches(i%field.W,Math.floor(i/field.W)));
 }
 return {all,touches,move,capture,enraged,remaining};
}

if(typeof module!=='undefined')module.exports=Object.assign(iceField,{skaters});
else window.Ice=(()=>{
 const el=id=>document.getElementById(id),dialog=el('rink'),canvas=el('iceCanvas'),ctx=canvas.getContext('2d');
 const title=el('instructions'),buttons=el('iceButtons'),pad=el('icePad'),pause=el('icePause');
  const key='winter-rink-v1',photo=new Image();
  let photoName='';
 const sheet=document.createElement('canvas'),frost=sheet.getContext('2d');
 sheet.width=canvas.width;sheet.height=canvas.height;
 const scale=8,goal=75;
 const styles=['Золотой','Голубой','Малиновый','Зелёный','Лиловый','Рельсы','Кадры','Полосатый','Неон','Карамель','2007'];
 const inks=['#ffbd2f','#47eeff','#ff4972','#60ec8a','#c786ff','#f5e5c5','#ffe09a','#ffd768','#37ffbd','#ff9c77','#efffff'];
 let saved={best:0,won:false,style:0};
 try{saved=JSON.parse(roomStore.getItem(key))||saved}catch{}
 let field,player,rivals,scene,frame,last,unlocked,style,dir,drag,accum;
 const modes=[{name:'Обычный',count:5},{name:'Нечестный',count:10,fury:true}];
  let mode=saved.mode===1?1:0;
  saved.bests??=[0,0];
  saved.album=Array.isArray(saved.album)
    ? saved.album.filter(name=>NewYearMemes.files.includes(name)) : [];
 const dirs={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};
  const pos=(x,y)=>[x*scale+4,y*scale+4];
  const action=(name,text)=>'<button data-ice="'+name+'">'+text+'</button>';
  const noise=i=>Math.abs(Math.sin(i*463.2)*618.16)%1;
  const info='Замкни след или соедини два борта. Соперники внутри открытого участка выбывают. Если кто-то заденет след до замыкания, ты проиграешь.';
  function chooseMeme(){
    const name=NewYearMemes.pick(photoName);
    if(!name)return;
    photoName=name;photo.src=NewYearMemes.url(name);
  }
 function reset(){
   field=iceField();player={x:50,y:101};rivals=skaters(field,modes[mode].count,modes[mode].fury);
   accum=0;dir=null;drag=null;
 }
 function progress(){
   const n=scene==='won'||scene==='album'?100:field.percent();
   el('percent').textContent=n+'%';el('iceFill').style.width=n+'%';
 }
 function save(){
   try{roomStore.setItem(key,JSON.stringify(saved))}catch{}
 }
 function show(next){
   scene=next;dir=null;drag=null;
   pause.hidden=scene!=='play';pad.hidden=scene!=='play';
   buttons.innerHTML='';
   if(scene==='ready'){
     title.innerHTML='<div class="ice-modes">'+modes.map((m,i)=>
       '<button data-mode="'+i+'" aria-pressed="'+(mode===i)+'">'+m.name+'<br><span>'+m.count+' соперников</span></button>'
     ).join('')+'</div><p>Рекорд · '+saved.bests[mode]+'%</p><p><b>Ты в красном.</b> '+info+'</p>'+(modes[mode].fury?'<p><b>Ярость</b> · Каждые 15 секунд соперники на 5 секунд ускоряются вдвое.</p>':'')+'<p>Удерживай стрелку или веди пальцем. Отпусти, чтобы остановиться.</p>'+
       (unlocked?'<label>Цвет следа<select id="iceStyle">'+styles.slice(0,unlocked+1).map((s,i)=>'<option value="'+i+'" '+(style===i?'selected':'')+'>'+s+'</option>').join('')+'</select></label>':'');
      buttons.innerHTML=action('start','На лёд')+(saved.album.length?action('album','Альбом · '+saved.album.length):'');
   }else if(scene==='play'){
     title.innerHTML='<div id="iceStatus"></div><p><b>Ты в красном.</b> '+info+'</p>';
   }else if(scene==='paused'){
     title.innerHTML='<strong>Пауза</strong><p>Все фигуристы остановились.</p>';
     buttons.innerHTML=action('resume','Продолжить')+action('start','Заново');
   }else if(scene==='lost'){
     title.innerHTML='<strong>След пересечён!</strong><p>Рекорд — '+saved.bests[mode]+'%. Попробуй замкнуть петлю поменьше.</p>';
     buttons.innerHTML=action('start','Ещё раз')+action('ready','В меню');
    }else{
      const album=scene==='album';
      title.innerHTML='<strong>'+(album?'Альбом · '+saved.album.length+' из '+NewYearMemes.files.length:'Мем открыт!')+'</strong><p>'+
        (album?'Открытые картинки сохраняются в этом браузере.':'Картинка сохранена в альбоме катка. Открыто '+saved.album.length+' из '+NewYearMemes.files.length+'.')+'</p>'+
        '<div class="ice-album">'+saved.album.map(name=>'<img src="'+NewYearMemes.url(name)+'" alt="Открытый мем" loading="lazy">').join('')+'</div>';
      buttons.innerHTML=action('start','Сыграть ещё')+action('ready','В меню');
   }
   if(buttons.firstElementChild)buttons.firstElementChild.className='primary';
   progress();draw();
 }
  function finish(win){
    RoomStats.add({['iceEnds'+mode]:1,['iceWins'+mode]:Number(win)});
    saved.bests[mode]=Math.max(saved.bests[mode],win?100:field.percent());
    if(win){
      saved.won=true;
      if(photoName&&!saved.album.includes(photoName))saved.album.push(photoName);
    }
    save();show(win?'won':'lost');
  }
 function step(dt){
   if(rivals.move(dt))return finish(false);
   if(!dir)return;
   accum+=dt*23;
   if(accum<1)return;
   accum--;
   const [dx,dy]=dirs[dir],x=player.x+dx,y=player.y+dy;
   if(x<0||x>99||y<0||y>101)return;
   if(x>0&&x<99&&y>0&&y<101&&!field.closed[field.index(x,y)]&&rivals.touches(x,y))return finish(false);
   player={x,y};
   if(field.visit(x,y)){
     rivals.capture();
     if(field.percent()>=goal)return finish(true);
     dirty=true;progress();
   }
 }
 function poly(c,color,...pts){
   c.fillStyle=color;c.beginPath();for(const [x,y] of pts)c.lineTo(x,y);c.closePath();c.fill();
 }
 function iceTexture(){
   const c=frost,g=c.createLinearGradient(0,0,720,810);
   g.addColorStop(0,'#b4d4ec');g.addColorStop(.55,'#88b4d6');g.addColorStop(1,'#d7ebf4');
   c.fillStyle=g;c.fillRect(0,0,800,816);
   for(let i=1;i<110;i++){
     const x=noise(i)*900,y=noise(i+140)*900;
     poly(c,i%2?'#ffffff10':'#5181aa10',[x,y],[x-190,y+80],[x+50,y-90]);
   }
   c.lineWidth=5;
   for(const y of [150,408,666]){
     c.strokeStyle=y===408?'#a8374b52':'#33609955';
     c.beginPath();c.moveTo(0,y);c.lineTo(800,y);c.stroke();
   }
   for(const [x,y,r] of [[400,408,123],[155,157,69],[645,157,69],[155,659,69],[645,659,69]]){
     c.strokeStyle='#99465d60';c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.stroke();
     c.fillStyle='#90455977';c.fillRect(x-7,y-7,14,14);
     for(let i=0;i<6;i++){
       c.save();c.translate(x,y);c.rotate(i*Math.PI/3);
       c.strokeStyle='#ffffff60';c.lineWidth=4;
       c.beginPath();c.moveTo(0,0);c.lineTo(0,r*.7);c.moveTo(-r*.18,r*.33);c.lineTo(0,r*.5);c.lineTo(r*.18,r*.33);c.stroke();c.restore();
     }
   }
   c.lineWidth=1.6;
   for(let i=0;i<480;i++){
     c.strokeStyle=i%2?'#f8fdff4a':'#46649023';
     c.beginPath();c.arc(noise(i+85)*900,noise(i+590)*900,20+noise(i)*145,i,i+noise(i+27));c.stroke();
   }
   c.strokeStyle='#ecf9ff';c.lineWidth=12;c.strokeRect(0,0,800,816);
   c.strokeStyle='#3b658f';c.lineWidth=3;c.strokeRect(8,8,784,800);
 }
 function skater(who,red){
   const [x,y]=pos(who.x,who.y),c=ctx;
   c.save();c.translate(Math.max(22,Math.min(x,778)),Math.max(27,Math.min(y,791)));
   c.fillStyle='#22365960';c.beginPath();c.ellipse(3,15,23,9,0,0,7);c.fill();
   if(!red&&rivals.enraged()){
     poly(c,'#f65a12',[-21,10],[-27,-24],[-14,-16],[-7,-42],[3,-31],[15,-45],[16,-16],[28,-23],[20,10]);
     poly(c,'#ffde57',[-16,4],[-18,-17],[-9,-12],[4,-34],[13,-15],[19,-17],[14,6]);
   }
   const lean=red?dir==='left'?-1:dir==='right'?1:0:Math.sign(who.vx);
   const shade=red?'#8d1e29':'#182851',coat=red?'#ed3e26':'#2855ae';
   c.rotate(lean*.14);
   for(const side of [-1,1]){
     const kick=Math.sin((who.x+who.y)*.65)*side*4;
     c.save();c.scale(side,1);
     c.fillStyle='#15223c';c.fillRect(3,4,8,15+kick);
     c.fillStyle='#fffde9';c.fillRect(3,16+kick,15,4);
     poly(c,shade,[9,-10],[25,-1+kick],[21,6+kick],[8,1]);
     c.fillStyle='#ffcc59';c.fillRect(20,-2+kick,7,7);
     c.restore();
   }
   poly(c,coat,[-12,-11],[12,-11],[15,9],[-15,9]);
   poly(c,shade,[-12,-11],[-4,-1],[-5,9],[-15,9]);
   c.fillStyle='#ffdcac';c.fillRect(-10,-16,20,12);
   c.fillStyle='#17294c';c.fillRect(-6,-11,3,3);c.fillRect(3,-11,3,3);
   c.fillStyle=red?'#ffdd60':'#f6faff';c.fillRect(-13,-5,26,5);
   poly(c,coat,[-14,-15],[-10,-24],[0,-28],[10,-24],[14,-15]);
   c.fillRect(-4,-31,8,7);c.fillRect(-14,-17,28,4);
   c.restore();
 }
 let cleared=0;
  function drawPhoto(){
    const sw=photo.naturalWidth,sh=photo.naturalHeight;
    if(!sw||!sh)return;
    const ratio=canvas.width/canvas.height;
    let sx=0,sy=0,cw=sw,ch=sh;
    if(sw/sh>ratio){cw=sh*ratio;sx=(sw-cw)/2}else{ch=sw/ratio;sy=(sh-ch)/2}
    ctx.drawImage(photo,sx,sy,cw,ch,0,0,canvas.width,canvas.height);
  }
  function draw(){
   if(!field)return;
   if(scene==='play'){
     const hud=el('iceStatus'),n=rivals.all.length;
     const active=n>0&&rivals.enraged();
     const timer=n&&modes[mode].fury?' · '+(active?'Ярость ×2 · ':'До ярости ')+rivals.remaining()+' с':'';
     const status=n?'Соперники · '+n+timer:'Каток свободен!';
     if(hud.textContent!==status)hud.textContent=status;
     hud.classList.toggle('fury',active);
   }
    if(photo.naturalWidth)drawPhoto();
   if(scene==='won'||scene==='album')return;
   if(cleared!==field.percent()||dirty){
     field.closed.forEach((v,p)=>{if(v)frost.clearRect((p%100)*8,Math.floor(p/100)*8,8,8)});
     cleared=field.percent();dirty=false;
   }
   ctx.drawImage(sheet,0,0);
   if(field.path.length){
     ctx.beginPath();
     for(const p of field.path)ctx.lineTo(...pos(p%100,Math.floor(p/100)));
     ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle='#132443';ctx.lineWidth=12;ctx.stroke();
     ctx.strokeStyle=inks[style];ctx.lineWidth=7;ctx.stroke();
   }
   for(const r of rivals.all)skater(r,false);
   skater(player,true);
 }
 let dirty=false;
 function tick(now){
   if(scene!=='play'||!dialog.open)return;
   let dt=Math.min(.1,(now-last)/1000);last=now;
   while(dt>0&&scene==='play'){
     const stepTime=Math.min(1/90,dt);step(stepTime);dt-=stepTime;
   }
   draw();
   if(scene==='play')frame=requestAnimationFrame(tick);
 }
  function start(fresh){
    cancelAnimationFrame(frame);
    if(fresh){RoomStats.add({["iceStarts"+mode]:1});reset();iceTexture();chooseMeme()}
    show('play');last=performance.now();frame=requestAnimationFrame(tick);
  }
 function freeze(){if(scene==='play'&&dialog.open){cancelAnimationFrame(frame);show('paused')}}
  function open(score,album=false){
    unlocked=Math.floor((score+1)/10);style=Math.min(unlocked,saved.style||0);
    reset();iceTexture();chooseMeme();dialog.showModal();dialog.scrollTop=0;
    show(album&&saved.album.length?'album':'ready');
  }
 title.onclick=e=>{
   const choice=e.target.closest('[data-mode]');
   if(!choice)return;
   mode=+choice.dataset.mode;saved.mode=mode;save();
   reset();iceTexture();show('ready');
   title.querySelector('[aria-pressed=true]').focus({preventScroll:true});
 };
 title.onchange=e=>{style=+e.target.value;saved.style=style;save()};
 buttons.onclick=e=>{
   const a=e.target.dataset.ice;
   if(a==='start'||a==='resume')start(a==='start');
   if(a==='album')show('album');
   if(a==='ready'){reset();iceTexture();show('ready')}
 };
 el('iceExit').onclick=()=>dialog.close();
 dialog.onclose=()=>{cancelAnimationFrame(frame);dir=null;scene='off'};
 pause.onclick=freeze;
 window.addEventListener('blur',freeze);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)freeze()});
 const keys={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',KeyA:'left',KeyD:'right',KeyW:'up',KeyS:'down'};
 document.addEventListener('keydown',e=>{
   if(!dialog.open||e.target.tagName==='SELECT')return;
   if(e.code==='KeyP'&&!e.repeat){if(scene==='paused')start(false);else freeze()}
   if(scene==='play'&&keys[e.code]){e.preventDefault();if(!e.repeat)dir=keys[e.code]}
 });
 document.addEventListener('keyup',e=>{if(keys[e.code]===dir)dir=null});
 for(const target of [canvas,pad]){
   target.onpointerdown=e=>{
     if(scene!=='play')return;
     target.setPointerCapture(e.pointerId);
     drag=[e.clientX,e.clientY];
     dir=e.target.dataset.dir||null;
   };
   target.onpointermove=e=>{
     if(!drag||!target.hasPointerCapture(e.pointerId))return;
     if(target===pad){dir=document.elementFromPoint(e.clientX,e.clientY)?.dataset.dir||null;return}
     const dx=e.clientX-drag[0],dy=e.clientY-drag[1];
     if(Math.hypot(dx,dy)<10)return;
     dir=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';
     drag=[e.clientX,e.clientY];
   };
   target.onlostpointercapture=()=>{dir=null;drag=null};
 }
 photo.onload=()=>{if(dialog.open)draw()};
 return {open};
})();
