const sledLength=320;
const sledCosts=[5,10,18];
const sledGear=[
  ['Полозья','Снижают трение на всей трассе'],
  ['Крепления','Смягчают удары на кочках'],
  ['Горка','Ещё 5 м разгона под уклон'],
  ['Выкат','Более гладкий лёд после 68 м'],
  ['Толчок','Прибавляет 1,5 м/с на старте'],
  ['Нос санок','Легче проезжать через сугробы'],
  ['Магнит','Собирает монеты на соседних полосах'],
  ['Баланс','Быстрее смена полосы и восстановление']
];
function sledGarage(old={}){
  return {coins:old.coins??(old.parts||0)*sledCosts[0],best:old.best||0,wins:old.wins||0,
    tries:old.tries||0,levels:sledGear.map((_,i)=>old.levels?.[i]||0),paint:old.paint||0};
}
function sledBuy(data,i){
  const cost=sledCosts[data.levels[i]];
  if(!cost||cost>data.coins)return false;
  data.coins-=cost;data.levels[i]++;return true;
}
// The slope and its integral drive the sled and the snow surface.
function sledRun(levels,push){
  const [runners,seat,ramp,finish,kick=0,bow=0,magnet=0,balance=0]=levels;
  const length=sledLength,base=32+ramp*5;
  const hills=[[0,base,.37],[92,115,.17],[181,202,.15],[254,272,.12]];
  const slope=x=>hills.reduce((sum,[from,to,k])=>sum+(x>=from?k*Math.max(0,Math.min(1,(to-x)/9)):0),0);
  const height=x=>hills.reduce((sum,[from,to,k])=>{
    const d=Math.max(0,to-Math.max(x,from));
    return sum+k*(d>=9?d-4.5:d*d/18);
  },0);
  const powder=[[19,0],[37,-1],[55,1],[69,0],[91,1],[105,0],[121,-1],[136,0],[155,-1],[176,1],[192,0],[212,-1],[227,1],[248,0],[264,-1],[282,1],[298,0],[313,-1]];
  const bumps=[29,47,62,81,99,116,132,150,167,187,206,223,240,259,275,294,309];
  const coins=[];
  for(let i=0;i<23;i++){
    const lane=[0,-1,0,1,-1,0,1,-1,1,0][i%10];
    for(const dx of [0,2.4,4.8]){
      const x=i*14+5+dx;
      const blocked=powder.some(([m,l])=>l===lane&&x>=m-1&&x<m+5);
      coins.push({x,boost:magnet===2&&coins.length%2===0,lane:blocked?(lane===0?1:0):lane,taken:false});
    }
  }
  const run={x:0,v:2+4*push+1.5*kick,lane:0,y:0,seconds:0,duck:0,recover:0,shake:0,
    coins,collected:0,radius:[.45,1.01,1.5,2.01][magnet],done:false,bumps,powder,length,height,slope,levels,hint:'',until:0};
  function feedback(text){run.hint=text;run.until=run.seconds+1}
  run.turn=d=>{run.lane=Math.max(-1,Math.min(1,run.lane+d))};
  run.brace=()=>{
    if(run.recover>0)return;
    run.duck=.61+seat*.08;run.recover=1.19-.1*balance;
  };
  run.step=dt=>{
    if(run.done)return;
    const r=run;
    r.seconds+=dt;
    for(const k of ['duck','recover','shake'])r[k]=Math.max(0,r[k]-dt);
    r.y+=Math.sign(r.lane-r.y)*Math.min(dt*(4+balance),Math.abs(r.lane-r.y));
    const snow=powder.some(([x,l])=>r.x>=x&&r.x<x+4&&Math.abs(r.y-l)<.58);
    const resistance=1.46-.215*runners-(r.x>=68?.155*finish:0)+(snow?1.85*(1-.28*bow):0);
    const old=r.x;
    const a=9.81*slope(old)-resistance;
    const v=Math.max(0,r.v+dt*a);
    r.x=Math.min(length,r.x+(r.v+v)*dt/2);
    r.v=v;
    for(const coin of coins){
      if(!coin.taken&&old<coin.x&&r.x>=coin.x&&Math.abs(r.y-coin.lane)<=(coin.boost?2:r.radius)){
        coin.taken=true;r.collected++;r.spark=r.seconds+.27;
      }
    }
    if(snow)feedback('Рыхлый снег');
    const bump=bumps.find(x=>old<x&&r.x>=x);
    if(bump!==undefined){
      const loss=(r.duck?1.8:10)*(1-.28*seat);
      r.v=Math.sqrt(Math.max(0,v*v-2*loss));
      if(!r.v)r.x=bump;
      if(!r.duck)r.shake=.34;
      feedback(r.duck?'Мягко!':'Кочка!');
    }
    r.done=r.x>=length||r.v<=0;
  };
  return run;
}
if(typeof module!=='undefined')module.exports=Object.assign(sledRun,{garage:sledGarage,buy:sledBuy});
else window.Sled=(()=>{
 const $=id=>document.getElementById(id),dlg=$('slide'),menu=$('garage'),push=$('pushOff');
 const canvas=dlg.querySelector('canvas'),c=canvas.getContext('2d');
 const paints=['Вишня','Первый снег','Двор','Дача','Космос','Экспресс','Видеопрокат','Сборная школы','Компьютерный клуб','Застолье','2007'];
 const colors=['#c53425','#64c6ea','#f79532','#4bb366','#8f68d9','#263f86','#db507a','#de2c3b','#05aabf','#a84b2d','#f3b333'];
 const key='winter-sled-v2';
 let data=sledGarage();
 try{data=sledGarage(JSON.parse(roomStore.getItem(key)||roomStore.getItem('winter-sled-v1')||'{}'))}catch{}
 const save=()=>{try{roomStore.setItem(key,JSON.stringify(data))}catch{}};
 let run,mode,previous,frame,last,clock,available,paint,result,W,H,scale;
 function screen(next){
   mode=next;
   const live=mode==='ride'||mode==='push';
   $('sledSpeed').hidden=mode!=='ride';
   menu.hidden=live;push.hidden=mode!=='push';
   $('sledKeys').hidden=mode!=='ride';
   $('pauseSled').hidden=!live;
   $('sledRoute').hidden=!live;
   $('sledMessage').hidden=mode!=='ride';
   $('sledStats').hidden=!live;
 }
 const btn=(id,text)=>'<button data-sled="'+id+'">'+text+'</button>';
 function garage(){
   screen('garage');
   run=sledRun(data.levels,0);
   const max=data.levels.every(n=>n===sledCosts.length);
   const magnetTips=['Собирает монеты на соседних полосах','Дотянется до каждой второй на дальней полосе','Соберёт монеты со всех полос','Собирает монеты со всех полос'];
   menu.innerHTML=`<small>САНКИ　/　ДВОР № 7　/　${sledLength} М</small>
    <h2>Ещё чуть-чуть</h2>
    ${result?'<div class="receipt">'+result+'</div>':'<p>Доедь до подъезда. Стрелками ↑ ↓ объезжай сугробы. Перед полосатой кочкой нажми пробел, чтобы пригнуться.</p>'}
    <div class="ledger"><b>Рекорд · ${data.best} м</b><b>Монеты · ${data.coins}</b></div>
    <div class="parts">${sledGear.map(([name,tip],i)=>{
      const n=data.levels[i],cost=sledCosts[n];
      return `<button data-buy="${i}" ${!cost||data.coins<cost?'disabled':''}><b>${name} · ${n}/3</b><em>${cost?'● '+cost:'Готово'}</em><span>${i===6?magnetTips[n]:tip}</span></button>`;
    }).join('')}</div>
    <p>${max?'Все улучшения установлены.':'Собирай монеты на трассе. Они попадут в кошелёк после остановки.'}</p>
    ${available?'<label>Цвет санок <select id="sledPaint">'+paints.slice(0,available+1).map((n,i)=>'<option value="'+i+'" '+(paint===i?'selected':'')+'>'+n+'</option>').join('')+'</select></label>':''}
    <button class="amber" data-sled="launch">${data.tries?'Ещё спуск':'На горку'}</button>`;
 }
 function end(){
   const metres=Math.floor(run.x),won=metres===run.length;
   const record=metres>data.best;
   data.tries++;
   data.best=Math.max(metres,data.best);
   data.coins+=run.collected;
   const receipt=(record?'Новый рекорд! ':'')+'Монеты за спуск · +'+run.collected;
   if(won)data.wins++;
   save();
   const title=won?('Дома за '+run.seconds.toFixed(1)+' с!'):
     metres+' м · осталось '+(run.length-metres)+' м';
   result='<b>'+title+'</b><br>'+receipt;
   screen('result');
   menu.innerHTML='<small>СПУСК № '+data.tries+'</small><h2>'+title+'</h2><p>'+receipt+'</p><button class="amber" data-sled="garage">В гараж · ● '+data.coins+'</button>'+btn('launch','Ещё спуск');
   menu.scrollTop=0;
 }
 function freeze(){
   if(!dlg.open||!['ride','push'].includes(mode))return;
   previous=mode;screen('pause');
   menu.innerHTML='<small>ПАУЗА</small><h2>Передышка</h2><p>Если вернуться в гараж сейчас, монеты этого спуска не сохранятся.</p><button class="amber" data-sled="resume">Продолжить</button>'+btn('garage','В гараж');
 }
 const power=()=>.5-.49*Math.cos(clock*3.9);
 function launch(){
   clock=0;screen('push');run=sledRun(data.levels,0);last=performance.now();
 }
 function press(){
   if(mode==='push'){
     const quality=1-2*Math.abs(power()-.5);
     run=sledRun(data.levels,quality);
     run.hint=quality>=.8?'Отличный толчок!':'Вперёд!';run.until=1.1;
     screen('ride');last=performance.now();
   }else if(mode==='ride')run.brace();
 }
 const noise=i=>Math.abs(Math.sin(i*453.44)*1234.56)%1;
 function rect(color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h)}
 function poly(color,...ps){
   c.fillStyle=color;c.beginPath();
   for(const [x,y] of ps)c.lineTo(x,y);
   c.closePath();c.fill();
 }
 function line(color,width,...ps){
   c.strokeStyle=color;c.lineWidth=width;c.beginPath();
   for(const [x,y] of ps)c.lineTo(x,y);
   c.stroke();
 }
 function text(str,x,y,size,col='#fff1cc'){
   c.fillStyle=col;c.font='900 '+size+'px system-ui';c.textAlign='center';c.fillText(str,x,y);
 }
 function resize(){
   W=dlg.clientWidth;H=dlg.clientHeight;
   const d=Math.min(1,1050/W,720/H);
   canvas.width=Math.round(W*d);canvas.height=Math.round(H*d);
   c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
   scale=Math.min(H/18,W/23);
 }
 function sky(){
   const g=c.createLinearGradient(0,0,0,H*.65);
   g.addColorStop(0,'#101944');g.addColorStop(.53,'#3b5297');g.addColorStop(1,'#ffa589');
   rect(g,0,0,W,H);
   for(let i=1;i<84;i++)rect('#fff2da',W*noise(i),H*.36*noise(i+10),1.8,1.8);
   const mx=W*.79,my=H*.206,r=Math.min(W,H)*.049;
   c.fillStyle='#ffebaf';c.beginPath();c.arc(mx,my,r,0,2*Math.PI);c.fill();
   for(let layer=0;layer<2;layer++){
     const u=Math.min(H*.23,W*.31),offset=run.x*scale*(layer?.16:.06);
     for(let i=Math.floor(offset/u)-1;i<(offset+W)/u+1;i++){
       const x=i*u-offset,y=H*(.24+layer*.13+noise(i+20*layer)*.12);
       rect(layer?'#233869':'#505e91',x,y,u,H);
       rect('#111e4166',x+.83*u,y,.17*u,H);
       rect('#c2dcff',x,y,u,3);rect('#111c3f',x+u*.55,y-8,u*.18,8);
       line('#17254b',2,[x+u*.3,y],[x+u*.3,y-21]);
       line('#17254b',2,[x+u*.23,y-17],[x+u*.37,y-17]);
       for(let j=0;j<7;j++)for(let k=0;k<6;k++){
         const lit=noise(i*53+k+j*6+layer);
         rect(lit>.72?'#ffd080':lit>.6?'#ff9751':'#172852',x+u*(.052+k*.13),y+u*(.07+j*.12),u*.07,u*.075);
       }
     }
   }
   rect('#6985ba',0,H*.59,W,H);
 }
 function pine(x,y,s){
   rect('#342a39',x-.07*s,y-.39*s,.14*s,s*.39);
   for(let i=0;i<3;i++){
     const a=(.39-.075*i)*s,b=y-s*(.12+i*.245),t=b-s*.56;
     poly('#153052',[x-a,b],[x,t],[x+a,b],[x,b+s*.065]);
     poly('#809eca',[x-a*.89,b-s*.09],[x,t],[x+a*.85,b-s*.095],[x,b-s*.05]);
     poly('#e4efff',[x,t],[x+a*.85,b-s*.095],[x+a*.36,b-s*.18],[x,b-s*.05]);
   }
 }
  const scenery=[
   [9,'sign','ПРЕВЕД!'],[24,'fight'],[41,'snowman'],[55,'bench'],[68,'sign','АФФТАР, ЖЖОШЬ!'],
   [82,'press'],[96,'tree'],[110,'bus'],[126,'club'],[143,'fight'],[158,'phone'],
   [174,'sign','АЦЦКИЙ РАЗГОН'],[188,'snowman'],[201,'tree'],[215,'frost'],
   [232,'discs'],[247,'fight'],[260,'sign','ЙА КРЕВЕДКО!'],[274,'tree'],
   [289,'frost'],[304,'sign','ВЕРНИТЕ МОЙ 2007'],[sledLength,'finish']
 ];
 function disc(x,y,r,fill){
   c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
 }
 function person(x,size,dir,coat,role,phase=0){
   c.save();c.translate(x,0);c.scale(size*dir,size);
   const festive=role!=='kid',girl=role==='girl',wave=Math.sin(run.seconds*4+phase);
   const trim=festive?'#fff9e1':'#ffd648';
   for(const d of [-1,1]){
     line('#17294b',.24,[0,-1],[.24*d,-.12],[.24*d+.19,-.12]);
     if(girl)line('#f2b044',.14,[d*.31,-2.2],[d*.42,-1.48]);
   }
   poly(coat,[-.36,-1.85],[.36,-1.85],[.55,festive?-.28:-.75],[-.55,festive?-.28:-.75]);
   rect(trim,-.54,festive?-.39:-.85,1.08,.14);
   rect(trim,-.05,-1.72,.1,festive?1.36:.86);
   line(coat,.29,[-.28,-1.63],[-.62,-1.13]);
   const hand=[.8,-1.72-wave*.46];
   line(coat,.27,[.32,-1.64],[.56,-1.48],hand);
   disc(...hand,.17,trim);
   disc(0,-2.08,.4,'#ffcea0');
   rect('#1c2b45',.12,-2.15,.075,.09);
   if(role==='frost'){
     poly('#fffbf1',[-.45,-2.2],[0,-1.92],[.35,-1.95],[.18,-1.51],[-.19,-1.24],[-.41,-1.7]);
     line('#e4bb68',.092,[-.66,-.04],[-.66,-2.9]);
     text('✶',-.66,-2.65,.78,'#ffdf7a');
     poly('#9d1e2e',[-.32,-1.2],[-1.12,-1.06],[-1.24,-.14],[-.54,-.04]);
   }
   poly(coat,[-.45,-2.23],[-.32,-2.57],[0,girl?-3:-2.73],[.36,-2.57],[.46,-2.23]);
   rect(trim,-.46,-2.34,.94,.15);
   disc(0,girl?-2.76:-2.71,.12,trim);
   if(!festive)disc(hand[0],hand[1]-.18,.13,'#fff');
   c.restore();
 }
 function poster(str,w=7){
   for(const x of [-w*.36,w*.36])rect('#432923',x,-2.5,.17,2.5);
   rect('#743523',-w/2,-3.6,w,1.92);
   rect('#ffdf90',-w/2+.12,-3.46,w-.24,1.62);
   rect('#f6fbff',-w/2-.08,-3.75,w+.16,.3);
   text(str,0,-2.43,Math.min(.8,1.37*w/str.length),'#731c1c');
 }
 function yard(kind,caption,n){
   if(kind==='sign')poster(caption,Math.max(5,caption.length*.51));
   if(kind==='fight'){
     const ground=x=>(run.height(n)-run.height(n+x))*.62;
     for(const [x,size,dir,coat,phase] of [[-3.2,.75,1,'#cf452e',0],[3.3,.8,-1,'#218c94',2],[2,.68,-1,'#854cbb',4]]){
       c.save();c.translate(0,ground(x));person(x,size,dir,coat,'kid',phase);c.restore();
     }
     for(let j=0;j<2;j++){
       const t=(run.seconds*.88+j*.43)%1,x=(j?-1:1)*(t*5-2.5);
       disc(x,ground(x)-1.48-7*t*(1-t),.14,'#f9ffff');
     }
   }
   if(kind==='snowman'){
     for(const [y,r] of [[-.67,.74],[-1.57,.56],[-2.32,.45]]){
       disc(0,y,r,'#aec5dc');disc(.08,y-.06,r*.89,'#fffbe7');
     }
     for(const y of [-.63,-1.13,-1.57])disc(.08,y,.08,'#253654');
     line('#4b2818',.08,[-1.17,-2.03],[-.43,-1.45]);line('#4b2818',.08,[.42,-1.47],[1,-2.17]);
     rect('#cc3c23',-.53,-1.98,1.06,.19);rect('#cc3c23',-.44,-1.91,.19,.66);
     poly('#37507d',[-.49,-2.64],[-.33,-3.16],[.32,-3.16],[.48,-2.64]);
     disc(.09,-2.44,.062,'#172235');poly('#ff7417',[.14,-2.33],[.79,-2.28],[.16,-2.18]);
   }
   if(kind==='tree'){
     pine(0,0,4.7);
     for(let i=0;i<3;i++){
       const a=.63+i*.4,y=-4.06+i*1.09;
       line('#2c3d41',.055,[-a,y],[0,y+.34],[a,y]);
       for(let j=-3;j<=3;j++){
         const x=a*j/3,b=y+.34*(1-Math.abs(j/3)),color=['#ff382a','#ffeb51','#5bfb99','#63ceff'][(j+3+i)%4];
         disc(x,b,.18,color+'55');disc(x,b,.088,color);
       }
     }
     text('★',0,-4.9,1.06,'#ffce2b');
     for(const x of [-1,.28]){rect('#c32c3a',x,-.61,.81,.6);rect('#ffc443',x+.29,-.61,.14,.6)}
   }
   if(kind==='frost'){
     person(-1,1.37,1,'#d1262c','frost');person(1.12,1.12,-1,'#4799ea','girl',2);
   }
   if(kind==='club'||kind==='discs'){
     rect('#212038',-3.55,-4.2,7.1,4.2);
     rect('#713779',-3.4,-4.05,6.8,1.15);
     text(kind==='club'?'КОМПЬЮТЕРНЫЙ КЛУБ':'DVD  •  MP3',0,-3.3,kind==='club'?.52:.8);
     for(let i=-1;i<=1;i++){
       if(kind==='club'){
         rect('#c5bab4',2*i-.84,-2.58,1.68,1.37);rect('#143950',2*i-.71,-2.46,1.42,1.01);
         text(i?'LAN':'5×5',2*i,-1.8,.42,'#49fc91');
         rect('#b2b6c6',2*i-.48,-1.2,.96,.18);
       }else{
         disc(i*2,-1.92,.79,['#b7e3ff','#ffc1be','#afbaff'][i+1]);disc(i*2,-1.92,.18,'#14183b');
       }
     }
     text(kind==='club'?'НОЧНОЙ ТАРИФ':'100 ИГР НА ДИСКЕ',0,-.3,.5,'#ffdb65');
   }
   if(kind==='phone'){
     poster('СКИНЬ ПО ИК',7);
     rect('#101831',-1,-1.91,2,1.91);
     rect('#90b16e',-.8,-1.7,1.6,.88);
     text(':) ',0,-1.06,.6,'#212e24');
     for(let k=0;k<9;k++)rect('#9fadba',-.75+(k%3)*.53,-.69+.19*Math.floor(k/3),.42,.13);
   }
 }
 function coin(token,x,y){
   const gap=token.x-run.x;
   if(run.levels[6]&&gap>0&&gap<3&&Math.abs(run.y-token.lane)<=(token.boost?2:run.radius)){
     y+=(run.y-token.lane)*H*.084*(1-gap/3);
   }
   const width=.66+.34*Math.abs(Math.cos(run.seconds*4+token.x));
   c.save();c.translate(x,y);c.scale(width,1);
   const size=Math.max(8,Math.min(19,scale*.45));
   disc(0,0,size+1.5,'#8e4610');disc(0,-1,size,'#ffcf29');disc(0,-1,size*.74,'#ed8d17');
   disc(0,0,size*.64,'#ffbb16');
   text('1',0,size*.35,size*1.17,'#fff6a1');
   c.restore();
 }
 function landmark(kind,x,y,caption,n){
   c.save();c.translate(x,y);c.scale(scale,scale);
   if(kind==='bench'){
     for(const x of [-1.6,1.4])rect('#28263a',x,-.82,.22,.82);
     rect('#8e4226',-2,-.99,4,.38);rect('#ffcc83',-2,-1.7,4,.54);rect('#fff',-2,-1.8,4,.14);
   }else if(kind==='press'){
     rect('#98342e',-2.7,-3.6,5.4,3.6);rect('#ffc979',-2.3,-2.6,4.6,1.76);
     for(let i=0;i<4;i++){
       const px=i*1.1-2.15;
       rect('#f7e8ba',px,-2.42,1,1.46);
       rect(['#ac2424','#17477e','#214839','#ad461e'][i],px,-2.42,1,.42);
       text(['СПОРТ','ИГРЫ','МИР','ТВ'][i],px+.5,-2.12,.24);
       rect('#7c88a1',px+.07,-1.93,.48,.46);
       for(let j=0;j<8;j++)rect('#695340',px+(j<4?.59:.07),-1.92+j*.114,j<4?.32:.84,.04);
     }
     rect('#201e37',-2.8,-3.9,5.6,1.25);text('ПРЕССА',0,-3,.74);
     rect('#f1f8ff',-3,-4,6,.25);
   }else if(kind==='bus'){
     rect('#294469',-3,-3.7,6,3.7);rect('#698eb9',-2.7,-3.3,5.4,2.4);rect('#d6efff',-3.3,-3.9,6.6,.28);
     rect('#1246a3',-2.6,-4.8,5.2,1);text('ДВОР № 7',0,-4.07,.62);
   }else if(kind==='finish'){
     rect('#475c89',-2.8,-11,11,11);
     for(let j=0;j<3;j++)for(let k=0;k<4;k++)rect((k+j)%2?'#ffcb6a':'#223158',-2+k*2.7,-10.4+2.2*j,1.5,1.6);
     rect('#25243a',-1.4,-3.35,2.8,3.35);rect('#d88c45',-.95,-2.7,1.9,2.7);
     rect('#fff29b',-.65,-2.45,1.25,1.3);rect('#f6f7ff',-2,-3.55,4,.33);
     rect('#b0382e',-2,-4.65,4,1.1);text('ФИНИШ',0,-3.85,.76);
   }else yard(kind,caption,n);
   c.restore();
 }
 function rider(x,y){
   const r=run,d=r.duck>0,hurt=r.shake>0;
   c.save();c.translate(x,y);
   c.rotate(Math.atan(r.slope(r.x)*.62)+(hurt?-.16*Math.sin(r.shake*20):0));
   const s=Math.min(W*.007,H*.0085);c.scale(s,s);
   poly('#11265455',[-15,0],[12,0],[18,2],[-10,3]);
   for(const a of [-1,1]){
     line('#1f3453',1.3,[-13,-1+a],[9,-1+a],[13,-4+a],[11,-6+a]);
     line(r.levels[0]?'#f7c158':'#d8edff',.56,[-13,-1.5+a],[9,-1.5+a],[13,-4.5+a]);
   }
   for(const i of [-9,6])line('#223352',1.5,[i,-6],[i+3,-1]);
   rect('#7e391a',-12,-7,21,2.4);rect('#ffd276',-12,-7,21,.7);
   rect(colors[paint],-13,-14,2,9);rect(colors[paint],-12,-6,21,1.5);
   line('#19263c',3.4,[-5,-8],[4,-11],[9,-7],[13,-7]);
   c.translate(-5,-9);
   c.rotate(d?.91:.23);
   const coat='#bd2f25';
   poly(coat,[-4,2],[-5,-6],[-1,-10],[4,-8],[5,2]);
   poly('#20243d66',[-4,2],[-5,-6],[-1,-10],[0,2]);
   rect('#f8b773',-2,-15,6.6,6);rect('#191a2c',3,-13,1,1);
   poly('#d53325',[-4,-13],[-3,-17],[0,-20],[4,-18],[5,-13]);
   rect('#ffdd88',-4,-15,9,1.7);rect('#ffe9be',-2,-21,3,3);
   const tail=Math.sin(r.x*1.7)*1.8;
   line('#ffcb3a',2.1,[4,-9],[-4,-9],[-10,-11+tail],[-15,-9-tail]);
   line(coat,3,[-2,-6],[2,-3],[7,-4]);rect('#1a2741',6,-5,3,3);
   c.restore();
   if(mode==='ride')for(let i=0;i<8;i++){
     const f=(r.seconds*2+noise(i))%1;
     rect('#f6fbffcc',x-s*(12+f*15),y-s*(1+Math.sin(f*3)*noise(i+14)*4),s*.6,s*.6);
   }
 }
 function draw(){
   const r=run,view=mode==='garage'||mode==='result'||mode==='pause';
   const anchor=W*(view?(W>800?.65:.5):.23);
   const X=m=>anchor+(m-r.x)*scale;
   const Y=(m,l=0)=>H*(view?.74:.57)-scale*.62*(r.height(m)-r.height(r.x))+l*H*.084;
   sky();
   const left=Math.floor(r.x-anchor/scale)-2,right=left+Math.ceil(W/scale)+6;
   for(let i=left;i<right;i++){
     const base=Y(i,-1.6);
     rect('#7595c8',X(i),base,scale+1,H-base);
     if(i%4===0&&scenery.every(([m])=>Math.abs(m-i)>4)){
       if(i%12===0){
         const x=X(i),y=base-5*scale;
         line('#172a49',scale*.12,[x,base],[x,y]);
         const glow=c.createRadialGradient(x,y,0,x,y,scale*1.9);
         glow.addColorStop(0,'#fff19bd5');glow.addColorStop(1,'#ffb53800');
         rect(glow,x-2*scale,y-2*scale,4*scale,4*scale);
         rect('#17243b',x-.34*scale,y-.42*scale,.68*scale,.84*scale);
         rect('#ffe695',x-.26*scale,y-.34*scale,.52*scale,.68*scale);
       }else pine(X(i),base,scale*(2.1+noise(i)*2.1));
     }
   }
   for(const [n,kind,caption] of scenery){
     if(n>left-9&&n<right+6)landmark(kind,X(n),Y(n,-1.53),caption,n);
   }
   function band(m,n,l,u,col){
     poly(col,[X(m),Y(m,l)],[X(n)+1,Y(n,l)],[X(n)+1,Y(n,u)],[X(m),Y(m,u)]);
   }
   for(let m=left;m<right;m++){
     const ice=m>=68&&r.levels[3];
     band(m,m+1,-1.51,1.55,ice?['','#a3daf2','#88cde7','#71bddf'][ice]:noise(m)>.4?'#ccdef8':'#c8dcf6');
     for(const l of [-1.5,-.5,.5,1.5])band(m,m+1,l,l+.04,Math.abs(l)>1?'#fff':'#779bc9');
     for(const l of [-1,0,1])for(const offset of [-.13,.13])band(m,m+1,l+offset,l+offset+.022,ice?'#f0fcff':'#b1c7e5');
     band(m,m+1,1.55,1.75,'#98b0da');
     band(m,m+1,1.75,12,'#c0d8ef');
     if(m%5===0)band(m,m+.06,-1.45,1.5,'#fff6');
   }
   for(const [m,l] of r.powder){
     if(m+4<left||m>right)continue;
     for(let i=0;i<4;i++){
       const a=m+i*.88,b=l+.04+.09*Math.cos(i*4);
       const point=(x,y)=>[X(a+x),Y(a+x,b+y)];
       poly('#8caad3',point(0,.19),point(.15,-.1),point(.45,-.32),point(.92,-.33),point(1.32,-.09),point(1.38,.19),point(.81,.35),point(.26,.31));
       poly('#f5fbff',point(0,.19),point(.15,-.1),point(.45,-.32),point(.92,-.33),point(1.32,-.09),point(.94,-.12),point(.54,.11));
     }
     text('×',X(m+2),Y(m+2,l+.13),Math.max(17,scale*.74),'#b13424');
   }
   for(const m of r.bumps){
     if(m<left||m>right)continue;
     band(m-.42,m+.45,-1.48,1.49,'#52668b');
     band(m-.4,m,-1.48,1.48,'#ed8c38');
     for(let j=-1.42;j<1.48;j+=.43)band(m-.38,m+.23,j,j+.16,'#ffe6a0');
   }
   for(const m of new Set([data.best,r.length])){
     if(!m)continue;
     const x=X(m),y=Y(m,-1.48);
     if(m===r.length){band(m,m+.28,-1.49,1.5,'#bd3537');continue}
     line('#233e68',3,[x,y],[x,y-60]);
     rect('#c5352e',x-40,y-63,80,24);text(m+' м',x,y-46,14);
   }
   for(const token of r.coins){
     if(!token.taken&&token.x>left&&token.x<right)coin(token,X(token.x),Y(token.x,token.lane)-6);
   }
   rider(X(r.x),Y(r.x,r.y));
   if(r.spark>r.seconds)text('+1',X(r.x)+18,Y(r.x,r.y)-H*.19,22,'#ffe16e');
   $('sledStats').textContent=Math.floor(r.x)+' / '+r.length+' м · ● '+r.collected;
   $('sledSpeed').textContent=Math.round(r.v*3.6)+' км/ч';
   $('sledRoute').firstElementChild.style.width=r.x/r.length*100+'%';
   $('sledRoute').lastElementChild.style.left=data.best/r.length*100+'%';
   push.querySelector('i').style.left=power()*100+'%';
   const bump=r.bumps.find(m=>m>=r.x);
   const snow=r.powder.find(([m,l])=>m>r.x&&Math.abs(r.y-l)<.58);
   const warning=bump-r.x<r.v*.47&&!r.duck?'Пригнись!':snow&&snow[0]-r.x<r.v*.9?'Смени полосу':'';
   $('sledMessage').textContent=warning||(r.seconds<r.until?r.hint:'');
   $('duck').disabled=r.recover>0;
   $('duck').textContent=r.duck?'Пригнулся!':r.recover?'Подожди…':'Пригнуться';
 }
 function tick(now){
   if(!dlg.open)return;
   let dt=Math.max(0,Math.min(.12,(now-last)/1000));last=now;
   if(mode==='push')clock+=dt;
   if(mode==='ride'){
     while(dt>0&&!run.done){const step=Math.min(dt,1/120);run.step(step);dt-=step}
     if(run.done)end();
   }
   draw();
   if(mode==='push'||mode==='ride')frame=requestAnimationFrame(tick);
 }
 function repaint(){cancelAnimationFrame(frame);frame=requestAnimationFrame(tick)}
 function open(score){
   available=Math.floor((score+4)/10);paint=Math.min(available,data.paint);
   result='';dlg.showModal();resize();garage();repaint();
 }
 function resume(){screen(previous);last=performance.now();repaint()}
 menu.onclick=e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.buy!==undefined){
     const i=+b.dataset.buy;
     if(!sledBuy(data,i))return;
     save();result=sledGear[i][0]+' · уровень '+data.levels[i];garage();
   }else{
     const a=b.dataset.sled;
     if(a==='garage')garage();
     if(a==='launch')launch();
     if(a==='resume')resume();
   }
   repaint();
 };
 menu.onchange=e=>{data.paint=paint=+e.target.value;save();repaint()};
 $('homeSled').onclick=()=>dlg.close();
 $('pauseSled').onclick=freeze;
 dlg.onclose=()=>cancelAnimationFrame(frame);
 push.querySelector('button').onclick=press;
 $('sledKeys').onclick=e=>{
   if(mode!=='ride')return;
   if(e.target.dataset.lane)run.turn(+e.target.dataset.lane);
   if(e.target.id==='duck')press();
 };
 document.addEventListener('keydown',e=>{
   if(!dlg.open||e.target.tagName==='SELECT')return;
   if(e.code==='KeyP'&&!e.repeat){if(mode==='pause')resume();else freeze()}
   if(!['ride','push'].includes(mode)||!['ArrowUp','ArrowDown','KeyW','KeyS','Space'].includes(e.code))return;
   e.preventDefault();if(e.repeat)return;
   if(e.code==='Space')press();
   else if(mode==='ride')run.turn(['ArrowUp','KeyW'].includes(e.code)?-1:1);
 });
 window.addEventListener('blur',freeze);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)freeze()});
 window.addEventListener('resize',()=>{if(dlg.open){resize();repaint()}});
 return {open};
})();
