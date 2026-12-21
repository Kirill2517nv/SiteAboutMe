const $ = id => document.getElementById(id);
const chapters = [
  ['Телевизор','На тумбе появится телевизор. Каждый день на НГ ТВ новый фильм. Выиграй три разных квиза, чтобы открыть телепрограмму.','▣'],
  ['Компьютер','На столе появится компьютер с картой решений.','▤'],
  ['Антенна','Со следующего дня в эфире будут и остальные фильмы.','Ψ'],
  ['Мышь','На компьютере можно будет проверить, кто клюёт в проруби.','◉'],
  ['Электричка','Под ёлкой появится игрушечный поезд.','▰'],
  ['Пульт','Можно будет остановить грузовики за окном и снова пустить их в путь.','Ⅱ'],
  ['Мишура','Ёлку можно будет украсить мишурой.','≈'],
  ['Дискета','На компьютере откроется маршрут лыжника.','▦'],
  ['Звезда','На верхушке ёлки зажжётся звезда.','★'],
  ['Финал','В комнате можно будет встретить Новый год и открыть праздничную открытку.','✷']
];
const sets = ['Лёд','Клюква','Янтарь','Хвоя','Сирень','Иней','Рябина','Мята','Золото','Полночь'];
const colors = ['#358ab7','#ba3241','#bf690f','#228369','#9460ab','#4a95a2','#e7502a','#329876','#ac8215','#324688'];
const gifts=['','Стол','Лыжник','','Кинооткрытка','Санки','Зимняя карта','','След на льду'];
function reward(n){
  const k=Math.floor((n-1)/10), j=(n-1)%10;
  if(j===9)return chapters[k];
  if(j===1)return Supper.reward(k);
  if(!gifts[j])return Fir.reward(k,j);
  const notes={
    2:'Новая форма для биатлона. Выбери её перед стартом, нажав на лыжи.',
    4:'Открытка с загадкой про кино. Для неё запланирован отдельный канал на телевизоре.',
    5:'Цвет санок можно поменять в гараже. Нажми на санки у батареи.',
    6:'На зимней карте появится место «'+PCMap.names[k]+'». Карта доступна на компьютере с 20-го шага.',
    8:'Цвет следа можно выбрать перед выходом на лёд. Нажми на коньки.'
  };
  return [gifts[j]+' «'+sets[k]+'»',notes[j]];
}
let trafficTimer;
let score=0, selected=1, traffic=false;
const popup=$('popup');
const button=(go,label,cls='')=>'<button class="'+cls+'" data-go="'+go+'">'+label+'</button>';
function show(title,html,sub='ЗИМНИЕ КАНИКУЛЫ'){
  popup.classList.remove('journal');
  $('title').textContent=title;
  $('sub').textContent=sub;
  $('content').innerHTML=html;
  if(!popup.open){popup.showModal();popup.scrollTop=0}
}
function draw(){
  Fir.draw(Intro.hasComputer() ? Intro.toyLevel() : score);
  Supper.draw(score);
  $('tv').hidden=Intro.hasComputer() || score<10;
  $('pc').hidden=!Intro.hasComputer() && score<20;
  $('street').hidden=!traffic||score<10;
  if(playerId)return;
  $('count').textContent=score+' из 100 задач';
  const goal=score===0?1:Math.min(100,10*(1+Math.floor(score/10)));
  $('next').textContent=score===100?'Встречаем Новый год ↗':reward(goal)[0]+' · ещё '+(goal-score)+' →';
  $('last').textContent=score?'Получено · '+reward(score)[0]:'Открой тетрадь на столе и выбери награду';
  $('plus').disabled=score===100;
  $('slider').value=score;
  $('value').textContent=score;
  $('meter').innerHTML=chapters.map((c,i)=>'<i style="background:linear-gradient(90deg,#ffc660 '+Math.max(0,Math.min(100,(score-i*10)*10))+'%,#455673 0)"></i>').join('');

}
function setScore(n){
  score=Math.min(100,Math.max(0,n));
  if(score<10)traffic=false;
  draw();
}
function taskWord(n){
  if(n%100>=11&&n%100<=14)return 'задач';
  return n%10===1?'задача':[2,3,4].includes(n%10)?'задачи':'задач';
}
function map(n){
  selected=Math.max(1,Math.min(100,n));
  const page=Math.floor((selected-1)/10);
  const tabs=chapters.map((_,i)=>button('pick'+(10*i+1),(10*i+1)+'–'+(10*i+10),i===page?'active':'')).join('');
  let rows='';
  for(let x=page*10+1;x<=page*10+10;x++){
    const [label]=reward(x);
    const status=x<=score?'Получено':x===score+1?'Следующая':'Ещё не получено';
    rows+='<tr class="'+(x===selected?'marked':'')+'"><td>'+x+'</td><td>'+
      button('pick'+x,label,x===selected?'selected':'')+'</td><td aria-label="'+status+'">'+
      (x<=score?'<i>✓</i>':x===score+1?'←':'')+'</td></tr>';
  }
  const [name,desc,art]=reward(selected);
  const action=selected>score?(student?'':button('try'+selected,'Примерить шаг '+selected,'dark')):
    selected%10===7&&score>=20?button('place'+Math.floor(selected/10),'На карту','dark'):
    selected%10===2?button('dish'+Math.floor(selected/10),'К столу','dark'):
    [1,4,8].includes(selected%10)?button('wear'+selected,'К ёлке','dark'):selected%10?'':button(({10:'film',20:'computer',30:'film',40:'computer',50:'fir',60:'film',70:'fir',80:'computer',90:'fir',100:'end'})[selected],'Посмотреть','dark');
  const details=selected%10===2?art:'';
  const next=score===100?'Все награды получены':('Дальше — '+reward(score+1)[0]);
  show('Зимние каникулы',`
    <div class="spread-pages">
      <section class="page-left">
        <h3>Мои награды</h3>
        <table aria-label="Награды за решения"><thead><tr><th>№</th><th>Награда</th><th>Есть</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="turns">${page?button('pick'+(page*10),'← Назад'): '<span></span>'}
        <span>${page+1} / 10</span>${page<9?button('pick'+(page*10+11),'Дальше →'):'<span></span>'}</div>
      </section>
      <section class="page-right">
        <div class="log-count">Решено <strong>${score} из 100</strong></div>
        <div class="entry" aria-live="polite">
          <small>${selected<=score?'Получено':'До награды — '+(selected-score)+' '+taskWord(selected-score)}</small>
          <h3>${selected}. ${name}</h3>
          ${details}<p>${desc}</p>
          <div class="actions">${action}${button('pick'+Math.min(score+1,100),'К моему шагу')}</div>
        </div>
        <div class="next-note">${next}</div>
        <div class="bookmarks" aria-label="Номера задач">${tabs}</div>
      </section>
    </div>`,'ЕЖЕДНЕВНИК　/　2007');
  popup.classList.add('journal');
  popup.scrollTop=0;
}
const wallCalendar=document.querySelector('.calendar');
const yearButtons=$('yearBook').querySelectorAll('[data-year]');
function displayYear(year){
  const old=year==='2007';
  wallCalendar.classList.toggle('corrected',old);
  wallCalendar.setAttribute('aria-label','Открыть календарь, '+year+' год');
  $('yearQuestion').hidden=old;
  $('yearCard').hidden=!old;
  for(const button of yearButtons)button.setAttribute('aria-pressed',button.dataset.year===year);
  if(old && $('yearBook').open && !$('yearCard').hasAttribute('src'))$('yearCard').src='calendar-2007.webp';
}
function showMemory(ending,source){
  const note=$('memoryNote');
  $('memoryStart').hidden=ending;
  $('memoryEnd').hidden=!ending;
  $('squareFriends').hidden=!ending;
  note.classList.toggle('finalCard',ending);
  note.setAttribute('aria-labelledby',ending?'endingTitle':'memoryTitle');
  note.showModal();
  note.scrollTop=0;
  if(ending)Square.open(source);
}
$('squareReplay').onclick=()=>{
  $('yearBook').close();
  showMemory(true);
};
$('memoryNote').onclose=()=>{
  if(!$('memoryEnd').hidden){
    Square.close();
    roomStore.setItem('square-seen','1');
    return;
  }
  roomStore.setItem('memory-read','1');
  roomStore.setItem('calendar-year','2007');
  displayYear('2007');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;

  // Zoom the actual wall, keeping the edges of the illustration outside the viewport.
  const room=$('room');
  const bounds=room.getBoundingClientRect();
  const calendar=wallCalendar.getBoundingClientRect();
  const x=calendar.left+calendar.width/2-bounds.left;
  const y=calendar.top-bounds.top;
  const scale=Math.min(3.6,innerWidth*.54/calendar.width);
  const dx=Math.max(innerWidth-bounds.left-x-(bounds.width-x)*scale,innerWidth/2-bounds.left-x);
  const dy=Math.min(innerHeight/2-bounds.top-y,(y+bounds.width*.0648)*scale-bounds.top-y);
  const closeUp=`translate(${dx}px,${dy}px) scale(${scale})`;
  room.style.transformOrigin=`${x}px ${y}px`;
  const camera=room.animate([
    {transform:'none',easing:'ease-in-out'}, {transform:closeUp,offset:.19},
    {transform:closeUp,offset:.8,easing:'ease-in-out'}, {transform:'none'}
  ],{duration:3200,easing:'linear'});
  const strokes=[...wallCalendar.querySelectorAll('.ink')].map((path,i)=>
    path.animate([{strokeDashoffset:1,opacity:0},{strokeDashoffset:1,opacity:1,offset:.01},{strokeDashoffset:0,opacity:1}],
      {delay:[780,1100,1520,1520][i],duration:i<2?250:680,fill:'backwards'}));
  const finish=()=>{
    camera.cancel();
    strokes.forEach(a=>a.cancel());
    room.style.transformOrigin='';
    document.removeEventListener('pointerdown',finish,true);
    document.removeEventListener('keydown',finish,true);
    window.removeEventListener('resize',finish);
  };
  camera.onfinish=finish;
  document.addEventListener('pointerdown',finish,true);
  document.addEventListener('keydown',finish,true);
  window.addEventListener('resize',finish);
};
for(const button of yearButtons)button.onclick=()=>{
  displayYear(button.dataset.year);
  roomStore.setItem('calendar-year',button.dataset.year);
};
$('yearClose').onclick=()=>$('yearBook').close();
displayYear(roomStore.getItem('calendar-year') || '2027');
function panel(go){
  if(go==='year'){
    $('squareReplay').hidden=!Intro.hasComputer() || !Intro.openedName(100);
    $('yearBook').showModal();
    displayYear(wallCalendar.classList.contains('corrected')?'2007':'2027');
    return;
  }
  if(go==='table'||go.startsWith('dish')){
    popup.close();
    return Supper.open(score,go);
  }
  if(go==='sled'){popup.close();return Sled.open(score)}
  if(go==='ice'){popup.close();return Ice.open(score)}
  if(go==='ski'){popup.close();return Ski.open(score)}
  if(go==='map')return map(score+1);
  if(go==='next')return score===100?panel('end'):map(score===0?1:10*(1+Math.floor(score/10)));
  if(go.startsWith('pick')){
    map(+go.slice(4));
    popup.querySelector('.selected').focus({preventScroll:true});
    return;
  }
  if(go.startsWith('try')){setScore(+go.slice(3));return popup.close()}
  if(go==='fir'||go.startsWith('wear')){
    popup.close();
    return Fir.open(Intro.hasComputer() ? Intro.toyLevel() : score, go==='fir'?0:+go.slice(4));
  }
  if(go==='film'){
    if(Intro.openedName(10))return Cinema.open(30);
    if(score<10)return map(10);
    popup.close();return Cinema.open(score);
  }
  if(go==='computer'||go.startsWith('place')){
    if(!Intro.hasComputer() && score<20)return map(20);
    popup.close();
    if(Intro.hasComputer())return Family.open(0,true,null,QuestBook);
    return Family.open(score,student,go==='computer'?null:+go.slice(5));
  }
  const closeAction=fn=>{fn();draw();popup.close()};
  if(go==='truck'){
    closeAction(()=>traffic=score>=60?!traffic:true);
    clearTimeout(trafficTimer);
    if(score<60)trafficTimer=setTimeout(()=>{traffic=false;draw()},4000);
    return;
  }
  const zoom=(x,y,size)=>'<div class="zoom" style="background-size:'+size+'px auto;background-position:'+x+'% '+y+'%"></div>';
  const scenes={
    yard:['Во дворе',zoom(53,0,1240)+'<p>От катка за дом тянутся две узкие полосы.</p>'+button('ice','На каток')+button('ski','По лыжне')+button('sled','На горку')],
    windowView:['Знакомое окно',zoom(55,0,920)+'<p>За стеклом сидишь ты и смотришь в это же окно.</p>'+button('glass','Заглянуть поближе')],
    glass:['Хватит. Стекло запотеет.','<p>Кто-то изнутри нарисовал пальцем на стекле твои инициалы.</p>'],
    end:['С Новым годом!',zoom(50,100,800)+'<p>Все сто задач решены. Теперь можно и на каток.</p>'+button('yard','Во двор')]
  };
  show(...scenes[go]);
}
if(!playerId)$('jumps').innerHTML=[0,1,2,10,20,30,40,50,60,70,80,90,100].map(n=>button('try'+n,n)).join('');
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-go]')||e.target.closest('.journal tbody tr')?.querySelector('button');
  if(target) panel(target.dataset.go);
});
$('close').onclick=()=>popup.close();
if(!playerId)$('slider').oninput=e=>setScore(+e.target.value);
if(!playerId)$('plus').onclick=()=>setScore(score+1);
let student=false;
const panorama=$('panorama');
const leftButton=$('roomLeft'), rightButton=$('roomRight');
function updateEdges(){
  const end=panorama.scrollWidth-panorama.clientWidth;
  leftButton.disabled=panorama.scrollLeft<=1;
  rightButton.disabled=panorama.scrollLeft>=end-1;
}
function centerRoom(){
  if(!student)return;
  panorama.scrollLeft=(panorama.scrollWidth-panorama.clientWidth)/2;
  Intro.frame(panorama);
  panorama.scrollTop=(panorama.scrollHeight-panorama.clientHeight)/2;
  updateEdges();
}
function panRoom(direction){
  panorama.scrollBy({
    left:direction*panorama.clientWidth*.77,
    behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
  });
}
leftButton.onclick=()=>panRoom(-1);
rightButton.onclick=()=>panRoom(1);
$('roomExit').onclick=()=>changeMode(false);
$('roomExit').disabled=false;
panorama.addEventListener('scroll',updateEdges);
window.addEventListener('resize',centerRoom);
panorama.addEventListener('wheel',e=>{
  if(!student||e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)
      ||panorama.scrollWidth<=panorama.clientWidth)return;
  e.preventDefault();
  const unit=e.deltaMode===1?24:e.deltaMode===2?panorama.clientWidth:1;
  panorama.scrollLeft+=e.deltaY*unit;
},{passive:false});
function changeMode(on){
  if(!on)Intro.exit();
  if(playerId && !on){
    location.replace('/#my-room');
    return;
  }
  student=on;
  document.body.classList.toggle('student',on);
  Intro.enter(on);
  if(on)centerRoom();
  Candy.refresh();
  Sausage.refresh();
  Sprats.refresh();
  Mandarin.refresh();
  Pineapple.refresh();
  Cake.refresh();
  Herring.refresh();
  Aspic.refresh();
  Caviar.refresh();
  if(!on)$('preview').focus();
}
if(!playerId)$('preview').onclick=()=>changeMode(true);
$('back').onclick=()=>changeMode(false);
document.addEventListener('keydown',e=>{
  if(!student||e.defaultPrevented||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape')changeMode(false);
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();
    panRoom(e.key==='ArrowLeft'?-1:1);
  }
});
if(playerId){
  window.mountPrizePreview?.();
  changeMode(true);
  setScore(Number(document.documentElement.dataset.score));
} else {
draw();
if(location.hash==='#student')changeMode(true);
if(location.hash==='#journal')map(1);
function demoTree(){setScore(100);Fir.open(score)}
$('demoTree').onclick=demoTree;
if(location.hash==='#tree')demoTree();
if(location.hash==='#ski')panel('ski');
if(location.hash==='#ice')panel('ice');
if(location.hash==='#sled')panel('sled');
function demoTable(){setScore(100);panel('table')}
$('demoTable').onclick=demoTable;
if(location.hash==='#table')demoTable();
if(location.hash==='#feast'){setScore(100);changeMode(true)}

function demoTV(){setScore(100);panel('film')}
$('demoTV').onclick=demoTV;
if(location.hash==='#tv')demoTV();
if(location.hash==='#pc')Family.open(0,true,null,QuestBook);
if(location.hash==='#pc-demo'){setScore(67);panel('computer')}
}
