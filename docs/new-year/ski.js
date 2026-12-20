const Ski=(()=>{
 const el=id=>document.getElementById(id);
 const race=el('race'),canvas=race.querySelector('canvas'),ctx=canvas.getContext('2d');
 const menu=el('skiMenu'),stats=el('skiStats'),notice=el('skiNotice'),route=el('route'),rhythm=el('rhythm');
 const distance=600, lanes=1.85, key='winter-ski-v1';
 const outfits=['Красный свитер','Первый снег','Двор','Дача','Космос','Экспресс','Видеопрокат','Сборная школы','Компьютерный клуб','Застолье','2007'];
 const colors=['#da2c35','#44a6da','#ed7e22','#38a374','#713cdf','#194790','#ee4197','#d72a3b','#17879c','#a34519','#d6a516'];
 let records={};
 try{records=JSON.parse(roomStore.getItem(key))||{}}catch{}
 let kit=0,unlocked=0,state='menu',before,frame,last,game,swipe;
 const time=s=>{
   const t=Math.round(s*100);
   return Math.floor(t/6000)+':'+(t%6000/100).toFixed(2).padStart(5,'0');
 };
 // Keep the original course IDs so browser records follow the course, not its label.
 const levels=[
   {id:2,name:'Обычная',rows:17,width:.16,tempo:3.65,doubles:2},
   {id:3,name:'Нечестная',rows:26,width:.105,tempo:4.25,doubles:16,moving:true}
 ];
 let difficulty=levels[0].id;
 const level=()=>levels.find(l=>l.id===difficulty);
 const recordKey=()=> 'biathlon-'+difficulty;
 let obstacles=[];
 function buildCourse(){
   const {rows,doubles}=level(),result=[];
   for(let lap=0;lap<3;lap++){
     let snow=0;
     for(let i=0;i<rows;i++){
       const at=lap*200+16+i*174/(rows-1);
       const gate=[0,1,2,3].some(k=>Math.floor(k*rows/4)===i);
       const lane=[-1,1,0,1,-1,0,1,0,-1,0,1,-1][(i+lap*5)%12];
       result.push({at,lane,gate});
       if(gate)continue;
       snow++;
       if(Math.floor(snow*doubles/(rows-4))>Math.floor((snow-1)*doubles/(rows-4))){
         const other=lane===0?(i%2?1:-1):(snow+lap)%3===0?-lane:0;
         result.push({at,lane:other,gate:false});
       }
     }
   }
   return result;
 }
 function reset(){
   game={metres:0,world:0,seconds:0,x:0,lane:0,phase:0,speed:7,gate:0,bumps:0,
     stop:0,extra:0,shots:[],hits:0,beat:0,wait:0,until:0,flash:0};
   notice.textContent='';
 }
 function screen(next){
   state=next;
   menu.hidden=!['menu','paused','done'].includes(state);
   rhythm.hidden=state!=='beat';
   el('steer').hidden=state!=='run';
   el('pauseRace').hidden=!['run','beat'].includes(state);
   stats.hidden=route.hidden=state==='menu';
   notice.hidden=state!=='run';
   swipe=null;
 }
 const action=(id,text,css='')=>'<button class="'+css+'" data-action="'+id+'">'+text+'</button>';
 function lobby(){
   obstacles=buildCourse();
   const record=records[recordKey()],cfg=level(),drifts=obstacles.filter(o=>!o.gate).length;
   reset();screen('menu');
   menu.innerHTML=`<small>БИАТЛОН　/　600 М　/　2007</small><h2>Последний<br>круг</h2>
    <div class="options">${levels.map(l=>'<button data-level="'+l.id+'" aria-pressed="'+(difficulty===l.id)+'">'+l.name+'</button>').join('')}</div>
    <p class="spec">Сугробы · ${drifts} · зона ${(cfg.width*100).toLocaleString('ru-RU')}%${cfg.moving?' · движется':''}</p>
    <p>Стрелки или свайп меняют дорожку. Ворота ускоряют, сугробы тормозят.</p>
    <p>200 м · Лёжа — ровный ритм.<br>400 м · Стоя — темп меняется после каждой попытки.</p>
    ${unlocked?'<label>Форма<select id="suit">'+outfits.slice(0,unlocked+1).map((s,i)=>'<option value="'+i+'" '+(kit===i?'selected':'')+'>'+s+'</option>').join('')+'</select></label>':''}
    <p>${record?'Рекорд · '+time(record.time)+'　Попадания · '+record.hits+'/10':'На этой сложности пока нет рекорда'}</p>
    ${action('start','На старт','start')}`;
   menu.scrollTop=0;
 }
 function start(){RoomStats.add({['races'+difficulty]:1});reset();screen('run');last=performance.now()}
 function pause(){
   if(!['run','beat'].includes(state))return;
   before=state;screen('paused');
   menu.innerHTML='<small>ГОНКА ПРИОСТАНОВЛЕНА</small><h2>Передышка</h2>'+action('continue','Продолжить','start')+'<p></p>'+action('again','Начать заново')+' '+action('menu','Сложность');
 }
 function resume(){screen(before);last=performance.now()}
 function finish(){
   const g=game,previous=records[recordKey()];
   const best=!previous||g.seconds<previous.time;
   records[recordKey()]={time:best?g.seconds:previous.time,hits:Math.max(previous?.hits||0,g.hits)};
   RoomStats.add({['finishes'+difficulty]:1,['hits'+difficulty]:g.hits,
     ['perfect'+difficulty]:Number(g.hits===10),['bumps'+difficulty]:g.bumps});
   records.finished=true;
   try{roomStore.setItem(key,JSON.stringify(records))}catch{}
   screen('done');
   menu.innerHTML=`<small>${best?'НОВЫЙ РЕКОРД':'ФИНИШ'}　/　${level().name.toUpperCase()}</small>
    <h2>${time(g.seconds)}</h2><p>Ворота · ${g.gate} из ${obstacles.filter(o=>o.gate).length}<br>Сугробы · ${g.bumps}
    <br>Мишени · ${g.hits} из 10<br>Дополнительный путь · ${(10-g.hits)*20} м</p>
    ${action('again','Ещё один круг','start')}<p></p>${action('menu','Сложность')} ${action('window','Моё окно')}`;
 }
 function say(text){notice.textContent=text;game.until=game.seconds+1.2}
 function turn(dir){if(state==='run')game.lane=Math.max(-1,Math.min(1,game.lane+dir))}
 function station(){
   game.stop++;game.shots=[];game.beat=0;game.wait=0;game.extra=0;
   screen('beat');
   game.angle=0;
   el('stage').innerHTML=game.stop===1?'<small>РУБЕЖ 1 / 200 М</small><h2>Лёжа</h2>Темп постоянный':'<small>РУБЕЖ 2 / 400 М</small><h2>Стоя</h2>Новый темп после каждой попытки';
   el('tap').textContent='Поймать метку';
   drawMeter();
   el('dots').innerHTML='<i></i>'.repeat(5);
   el('tap').disabled=false;
 }
 // Integrate the marker phase so a tempo change never teleports it.
 const standing=[1.22,1.7,1.08,1.87,1.36];
 const mark=()=>.5-.48*Math.cos(game.angle);
 const zone=()=>level().moving ? .5+.32*Math.sin(game.beat*2.85)+.09*Math.sin(game.beat*5.3):.5;
 function drawMeter(){
   const bar=el('beat');
   bar.firstElementChild.style.left=100*mark()+'%';
   bar.style.setProperty('--offset',100*(zone()-level().width/2)+'%');
   bar.style.setProperty('--width',100*level().width+'%');
 }
 function tap(){
   if(state!=='beat'||game.wait>0)return;
   const ok=Math.abs(mark()-zone())<=level().width/2;
   const dot=el('dots').children[game.shots.length];
   dot.className=ok?'hit':'miss';dot.textContent=ok?'✓':'×';
   if(ok)game.hits++;else game.extra+=20;
   game.shots.push(ok);
   game.wait=game.shots.length===5 ? .75 : .22;
   el('tap').disabled=true;
 }
 function update(dt){
   const g=game;
   if(state==='beat'){
     g.seconds+=dt;
     g.beat+=dt;
     g.angle+=dt*level().tempo*(g.stop===1?1:standing[Math.min(g.shots.length,4)]);
     drawMeter();
     if(g.wait>0&&(g.wait-=dt)<=0){
       if(g.shots.length===5){
         screen('run');say(g.extra?'Дополнительно '+g.extra+' м':'Все пять!');g.speed=7;
       }else el('tap').disabled=false;
     }
     return;
   }
   if(state!=='run')return;
   g.seconds+=dt;
   if(g.seconds>g.until)notice.textContent='';
   g.flash=Math.max(0,g.flash-dt);
   g.x+=Math.sign(g.lane-g.x)*Math.min(dt*3.5,Math.abs(g.lane-g.x));
   const cruise=10+g.metres/180;
   g.speed+=Math.max(-.6*dt,Math.min(2.2*dt,cruise-g.speed));
   const old=g.metres,ds=g.speed*dt;
   g.world+=ds;g.phase+=ds*.72;
   if(g.extra>0){g.extra=Math.max(0,g.extra-ds);return}
   g.metres=Math.min(distance,old+ds);
   let bumped=false;
   for(const o of obstacles){
     if(old>=o.at||g.metres<o.at)continue;
     const gap=Math.abs(g.x-o.lane);
     if(o.gate){
       if(gap<.48){g.gate++;g.speed=Math.min(16,g.speed+2.5);say('Ворота! Ускорение')}
       else say('Мимо ворот');
     }else if(gap<.63&&!bumped){bumped=true;g.bumps++;g.flash=.32;g.speed=3.5;say('Сугроб!')}
   }
   if(g.stop<2&&g.metres>=(g.stop+1)*200){
     g.metres=(g.stop+1)*200;station();
   }
   if(g.metres>=distance)finish();
 }
 let w,h,f,horizon,cam,z0,center;
 function resize(){
   lastScene=null;w=race.clientWidth;h=race.clientHeight;
   const d=Math.min(1,900/w,600/h);
   canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
   horizon=h*.32;f=Math.min(h*1.06,w*.78);
   z0=f/Math.min(w*.135,h*.165);cam=.45*h*z0/f;
 }
 function poly(c,...points){
   ctx.fillStyle=c;ctx.beginPath();
   for(const [x,y] of points)ctx.lineTo(x,y);
   ctx.closePath();ctx.fill();
 }
 function line(c,width,...points){
   ctx.beginPath();for(const [x,y] of points)ctx.lineTo(x,y);
   ctx.strokeStyle=c;ctx.lineWidth=width;ctx.stroke();
 }
 function ellipse(c,x,y,a,b){
   ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(x,y,a,b,0,0,Math.PI*2);ctx.fill();
 }
 function label(txt,x,y,size,color){
   ctx.fillStyle=color;ctx.font='900 '+size+'px system-ui';ctx.textAlign='center';ctx.fillText(txt,x,y);
 }
 const rnd=i=>Math.abs(Math.sin(i*79.324)*9123.413)%1;
 const curve=z=>Math.sin(z*.036)*4+Math.sin(z*.084)*1.1;
 function project(x,y,z){
   const s=f/(z+z0);
   return [center+s*(x+curve(game.world+z)-curve(game.world)-game.x*(w<h?.85:1.24)),horizon+(cam-y)*s];
 }
 function sky(){
   const grad=ctx.createLinearGradient(0,0,0,horizon);
   grad.addColorStop(0,'#080e32');grad.addColorStop(.58,'#254689');grad.addColorStop(1,'#df92a2');
   ctx.fillStyle=grad;ctx.fillRect(0,0,w,horizon+2);
   for(let i=1;i<68;i++)ellipse('#fffbdbbc',w*rnd(i),horizon*rnd(i+90),i%3*.43+.45,1);
   const mx=w*.78,my=h*.167,r=Math.min(h,w)*.037;
   ellipse('#ffdfab28',mx,my,r*1.5,r*1.5);ellipse('#fff1c9',mx,my,r,r);
   for(let l=0;l<2;l++)for(let i=0;i<19;i++){
     const step=w/16,x=step*(i-1),y=horizon-h*(.025+rnd(i+40*l)*.086)*(1-l*.44);
     poly(l?'#555e91':'#7776a1',[x-step,horizon],[x,y],[x+step*1.5,horizon]);
     poly(l?'#7177ab':'#b1a2c4',[x-step*.44,y+(horizon-y)*.44],[x,y],[x+step*.66,y+(horizon-y)*.44],[x+step*.1,y+(horizon-y)*.26]);
   }
   // Apartment blocks at the edge of the courtyard.
   const unit=Math.max(80,h*.16);
   for(let i=-1;i<w/unit+1;i++){
     const x=i*unit-curve(game.world)*3,y=horizon-unit*(.34+rnd(i+50)*.52);
     ctx.fillStyle='#192950';ctx.fillRect(x,y,unit,horizon-y);
     ctx.fillStyle='#33477a';ctx.fillRect(x,y,unit*.82,horizon-y);
     ctx.fillStyle='#122148';ctx.fillRect(x-1,y,unit+2,3);
     ctx.fillRect(x+unit*.57,y-6,unit*.19,6);
     line('#1e2845',1,[x+13,y],[x+13,y-15]);
     line('#1e2845',1,[x+8,y-13],[x+18,y-13]);
     for(let j=0;j<6;j++)for(let k=0;k<7;k++){
       const top=y+unit*(.055+.117*j);
       if(top+unit*.07>horizon)continue;
       const lit=rnd(i*59+8*j+k);
       ctx.fillStyle=lit>.82?'#ffcf65':lit>.73?'#ff9747':'#122752';
       ctx.fillRect(x+unit*(.04+k*.112),top,unit*.068,unit*.068);
     }
   }
 }
 function pine(x,y,s){
   if(x+s*.45<0||x-s*.45>w)return;
   ctx.fillStyle='#2d2945';ctx.fillRect(x-s*.04,y-s*.23,s*.08,s*.23);
   for(let i=0;i<4;i++){
     const a=s*(.31-i*.055),b=y-s*(.12+i*.19),t=b-s*(.53-i*.054);
     const peak=[x,t],low=[x,b+s*.052];
     for(const dir of [-1,1]){
       const p=(dx,dy)=>[x+dir*dx*a,b+s*dy];
       poly(dir===1?'#122e4c':'#0c1e37',peak,p(1,0),p(.52,-.014),p(.33,.04),low);
       poly(dir===1?'#a4c6ed':'#688cbe',peak,p(.93,-.058),p(.70,-.07),p(.56,-.024),p(.3,-.055),p(0,-.02));
       poly(dir===1?'#d3e6ff':'#86abdb',peak,p(.30,-.055),p(.03,-.13));
       poly('#254067',p(.45,-.05),p(.78,-.022),low);
     }
   }
 }
 function arch(z,title){
   const [a,y]=project(-3,0,z),[b,t]=project(3,3.7,z),s=f/(z+z0);
   line('#253a66',s*.09,[a,y],[a,t],[b,t],[b,y]);
   ctx.fillStyle='#c63738';ctx.fillRect(a,t,b-a,s*.82);
   label(title,(a+b)/2,t+s*.61,s*.54,'#fff6da');
 }
 function marker(o,z){
   const [x,y]=project(o.lane*lanes,0,z),s=f/(z+z0);
   ellipse('#637fbe77',x,y,s*.99,s*.16);
   if(o.gate){
     for(const side of [-1,1]){
       const a=x+side*s*.88;
       line('#25335a',s*.05,[a,y],[a,y-s*1.74]);
       poly('#ff592a',[a,y-s*1.74],[a+side*s*.52,y-s*1.53],[a,y-s*1.27]);
     }
     poly('#159d91',[x,y-s*.38],[x+s*.54,y-s*.15],[x+s*.54,y],[x,y-s*.2],[x-s*.54,y],[x-s*.54,y-s*.15]);
   }else{
     poly('#83a5cf',[x-s*.87,y],[x-s*.51,y-s*.65],[x+s*.24,y-s*.87],[x+s*.85,y-s*.28],[x+s*.93,y],[x,y+s*.1]);
     poly('#f4f8ff',[x-s*.87,y],[x-s*.51,y-s*.65],[x+s*.24,y-s*.87],[x+s*.85,y-s*.28],[x+s*.22,y-s*.4]);
     line('#e45833',s*.1,[x-s*.15,y-s*.85],[x+s*.16,y-s*1.2]);
     line('#e45833',s*.1,[x+s*.15,y-s*.85],[x-s*.16,y-s*1.2]);
   }
 }
 function course(){
   ctx.fillStyle='#6888c0';ctx.fillRect(0,horizon,w,h-horizon);
   const strip=(c,x1,x2,z,end)=>poly(c,project(x1,0,z),project(x1,0,end),project(x2,0,end),project(x2,0,z));
   const far=108, shift=game.world%2;
   for(let z=far-shift;z>-z0*.58;z-=2){
     const a=Math.max(z-2,-z0*.57);
     const tile=Math.round((game.world+z)/2);
     const tint=rnd(tile)>.53?'#b5ccec':'#b8cff0';
     strip(tint,-3.1,3.1,a,z);
     if(z<50){
       const edge=tile%2===0?-3.1:3.1;
       poly('#829ecd55',project(edge,0,z),project(edge*.34,0,z-.55),project(edge,0,z-1.1));
       for(let j=1;j<7;j++){
         const x=rnd(tile*10+j)*6-3;
         strip(j%2?'#e0efff':'#93b3db',x,x+.042,z-.16*j,z-.16*j+.12);
       }
     }
     for(const side of [-1,1]){
       const x=side*lanes/2;
       strip('#668ecb',x-.025,x+.025,a,z);
       strip('#f3f7ff',3.12*side,3.62*side,a,z);
       for(const k of [-1,0,1])strip('#90acd8',k*lanes+side*.16,k*lanes+side*.2,a,z);
     }
   }
   const objects=[];
   for(let i=Math.floor(game.world/4);i<game.world/4+25;i++){
     const z=i*4-game.world;
     if(z< -2)continue;
     for(const side of [-1,1]){
       const [x,y]=project(side*(4.6+rnd(i+side*41)*3),0,z),s=f/(z+z0);
       objects.push([z,()=>{
         if(i%5===0){
           const glow=ctx.createRadialGradient(x,y-s*4,0,x,y-s*4,s*.94);
           glow.addColorStop(0,'#ffd474ee');glow.addColorStop(.35,'#ffac4055');glow.addColorStop(1,'#ffa13c00');
           ellipse('#ffd68742',x,y,2.6*s,s*.41);
           line('#283758',s*.09,[x,y],[x,y-s*4]);
           ellipse(glow,x,y-s*4,s*.94,s*.94);
           ctx.fillStyle='#171b39';ctx.fillRect(x-s*.21,y-s*4.25,s*.42,s*.51);
           poly('#263456',[x-s*.3,y-s*4.24],[x,y-s*4.47],[x+s*.3,y-s*4.24]);
           ctx.fillStyle='#fff2af';ctx.fillRect(x-s*.16,y-s*4.2,s*.32,s*.4);
         }else pine(x,y,s*(3.4+3*rnd(i+side)));
         const [a,b]=project(side*3.35,0,z);
         line(i%2?'#e4543c':'#214782',s*.07,[a,b],[a,b-s*.55]);
       }]);
     }
   }
   const g=game,limit=g.stop<2?(g.stop+1)*200:distance;
   for(const o of obstacles){
     const z=o.at-g.metres+g.extra;
     if(z>0&&z<90&&o.at<limit)objects.push([z,()=>marker(o,z)]);
   }
   const end=limit-g.metres+g.extra;
   if(end<95)objects.push([end,()=>arch(end,limit===distance?'ФИНИШ':'РУБЕЖ')]);
   if(g.extra>0&&g.extra<90)objects.push([g.extra,()=>arch(g.extra,'НА ТРАССУ')]);
   objects.sort((a,b)=>b[0]-a[0]).forEach(([,draw])=>draw());
 }
 function skier(){
   const g=game,a=g.phase,b=Math.sin(a),push=Math.cos(2*a),s=f/z0;
   const hip=b*.14,H=.88+.045*push,lean=.18*b;
   const pos=(x,y,z=0)=>project(g.x*lanes+x,y,z);
   const coat=colors[kit];
   function limb(A,B,r,t,c,shade){
     const dx=B[0]-A[0],dy=B[1]-A[1],length=Math.hypot(dx,dy)||1;
     const side=(p,k)=>[p[0]+dy*s*k/length,p[1]-dx*s*k/length];
     poly(c,side(A,r),side(B,t),side(B,-t),side(A,-r));
     poly(shade,side(A,r),side(B,t),side(B,t*.36),side(A,r*.3));
   }
   const [x,y]=pos(0,0);
   ellipse('#50689d66',x,y,s*.62,s*.135);
   for(const dir of [-1,1]){
     const out=.5-dir*b*.5,foot=dir*(.13+.42*out),z=-out*.42;
     const lift=Math.max(0,dir*Math.cos(a))*.17;
     const skiPt=(l,edge)=>pos(foot+dir*l*(.18+.11*out)+edge,lift+.025+Math.max(0,l-.8)*.44,z+l);
     poly('#142946',skiPt(-.91,-.046),skiPt(1.02,-.041),skiPt(1.02,.041),skiPt(-.91,.046));
     line('#e95833',s*.025,skiPt(-.88,0),skiPt(.98,0));
     const knee=pos((hip+foot)*.53,.49+lift*.4,z+.22),ankle=pos(foot,.1+lift,z);
     limb(ankle,knee,.063,.094,'#294674','#142645');
     limb(knee,pos(hip+dir*.098,H),.1,.124,'#23416d','#13294b');
     limb(pos(foot,.09+lift,z-.08),pos(foot,.09+lift,z+.18),.087,.07,'#172035','#070f29');
     line('#ffcc62',s*.035,ankle,pos(foot,.17+lift,z));
   }
   const neck=pos(lean,H+.54,.28);
   for(const dir of [-1,1]){
     const swing=Math.cos(a)*dir;
     const hand=pos(lean+dir*.39,H+.21+.2*swing,.22+.47*swing);
     const end=pos(lean+dir*.71,Math.max(0,swing)*.28,-.94+.5*swing);
     line('#324062',s*.024,hand,end);ellipse('#24273a',...end,s*.045,s*.016);
     const elbow=pos(lean+dir*.33,H+.31,.14+swing*.34);
     limb(pos(lean+dir*.18,H+.49,.26),elbow,.099,.079,coat,'#170c3344');
     limb(elbow,hand,.077,.06,'#fff2cf','#bdc8db');
     ellipse('#162449',...hand,s*.075,s*.076);
   }
   limb(pos(hip,H-.04),neck,.205,.254,coat,'#250c314d');
   const [bx,by]=pos(lean,H+.27,.085);
   line('#142547',s*.065,[bx-s*.15,by+s*.18],[bx+s*.15,by+s*.18]);
   line('#ffcd54',s*.034,[bx-s*.17,by+s*.14],[bx+s*.17,by+s*.14]);
   ctx.fillStyle='#fff2ce';ctx.fillRect(bx-s*.169,by-s*.158,s*.338,s*.285);
   label('07',bx,by+s*.057,s*.195,'#162d50');
   const [hx,hy]=pos(lean,H+.69,.31);
   ellipse('#1a203e',hx,hy+s*.026,s*.15,s*.156);
   ellipse(coat,hx,hy-s*.035,s*.155,s*.138);
   line('#ffd655',s*.035,[hx-s*.13,hy-s*.09],[hx+s*.13,hy-s*.09]);
   line('#fff6dd',s*.065,[hx-s*.15,hy],[hx+s*.15,hy]);
   ellipse('#ffca59',hx,hy-s*.187,s*.058,s*.058);
 }
 function paint(){
   center=state==='menu'||state==='paused'||state==='done'?w*(w>800?.67:.5):w*.5;
   sky();course();
   if(state!=='beat')skier();
   if(state==='run'&&!game.extra){
     const next=obstacles.find(o=>o.at>game.metres);
     const remaining=next?.at-game.metres;
     if(remaining<20&&(game.stop===2||next.at<=(game.stop+1)*200)){
       const y=h*.27;
       for(let i=-1;i<=1;i++){
         const x=w/2+i*40;
         const blocked=obstacles.some(o=>o.at===next.at&&o.lane===i);
         ctx.fillStyle=blocked?(next.gate?'#087963':'#bc341c'):'#152444bb';
         ctx.fillRect(x-17,y-15,34,30);
         if(blocked)label(next.gate?'✓':'×',x,y+7,21,'white');
         if(Math.round(game.x)===i)line('#ffcd57',4,[x-15,y+18],[x+15,y+18]);
       }
     }
   }
   for(let i=1;i<77;i++)ellipse('#ffffffa6',rnd(i+1)*w,(rnd(i+46)*h+game.world*(.5+rnd(i)))%h,1.3,1.3);
   if(game.flash>0){ctx.fillStyle='rgba(255,255,255,'+game.flash*.76+')';ctx.fillRect(0,0,w,h)}
   stats.textContent=(game.extra>0?'+'+Math.ceil(game.extra):Math.floor(game.metres))+' м　'+time(game.seconds);
   route.firstElementChild.style.width=game.metres/distance*100+'%';
 }
 let lastScene,lastSize;
 function tick(now){
   if(!race.open)return;
   const dt=Math.max(0,Math.min(.1,(now-last)/1000));last=now;
   const stationary=state==='beat'&&lastScene==='beat'&&lastSize===w+':'+h;
   update(dt);
   if(!stationary||state!=='beat')paint();
   else stats.textContent=game.metres+' м　'+time(game.seconds);
   lastScene=state;lastSize=w+':'+h;
   if(state==='run'||state==='beat')frame=requestAnimationFrame(tick);
 }
 function repaint(){cancelAnimationFrame(frame);frame=requestAnimationFrame(tick)}
 function open(score){
   unlocked=Math.floor((score+7)/10);
   kit=Math.min(unlocked,kit);
   race.showModal();resize();lobby();last=performance.now();frame=requestAnimationFrame(tick);
 }
 race.addEventListener('close',()=>cancelAnimationFrame(frame));
 el('leaveRace').onclick=()=>race.close();
 el('pauseRace').onclick=pause;
 el('tap').onclick=tap;
 menu.onchange=e=>{kit=+e.target.value;repaint()};
 menu.onclick=e=>{
   const id=e.target.dataset.action;
   if(e.target.hasAttribute('data-level')){
     difficulty=+e.target.dataset.level;
     lobby();
     menu.querySelector('[aria-pressed=true]').focus({preventScroll:true});
   }
   if(id==='menu')lobby();
   if(id==='continue')resume();
   if(id==='start'||id==='again')start();
   if(id==='window'){race.close();panel('windowView')}
   if(race.open)repaint();
 };
 el('steer').onclick=e=>{if(e.target.dataset.turn)turn(+e.target.dataset.turn)};
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);swipe=e.clientX};
 canvas.onpointermove=e=>{
   if(swipe!==null&&Math.abs(e.clientX-swipe)>28){turn(Math.sign(e.clientX-swipe));swipe=null}
 };
 canvas.onpointerup=canvas.onpointercancel=()=>swipe=null;
 document.addEventListener('keydown',e=>{
   if(!race.open||e.target.tagName==='SELECT')return;
   if(!['ArrowLeft','ArrowRight','Space','KeyP'].includes(e.code))return;
   if(e.code==='Space'&&!['run','beat'].includes(state))return;
   e.preventDefault();if(e.repeat)return;
   if(e.code==='KeyP'){state==='paused'?resume():pause();repaint()}
   if(e.code==='ArrowLeft')turn(-1);
   if(e.code==='ArrowRight')turn(1);
   if(e.code==='Space')tap();
 });
 window.addEventListener('blur',()=>{if(race.open)pause()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&race.open)pause()});
 window.addEventListener('resize',()=>{if(race.open){resize();repaint()}});
 return {open};
})();
