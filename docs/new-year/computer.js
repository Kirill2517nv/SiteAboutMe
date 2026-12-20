const Family=(()=>{
  const dialog=document.getElementById('family'),debug=document.getElementById('pcParts') || document.createElement('div');
  const key='family-pc-v1';
  let state={installed:[],parts:{},records:{},found:[],winter:false,unpacked:false,memes:[],memeWall:''};
  try{Object.assign(state,JSON.parse(roomStore.getItem(key)))}catch{}
  function save(){
    try{roomStore.setItem(key,JSON.stringify(state))}
    catch{dialog.querySelector('.clock').textContent='Нет сохранения'}
  }
  const parts={ram:'Память',cpu:'Процессор',gpu:'Видеокарта',audio:'Звуковая карта',wide:'Монитор'};
  const hw=state.parts;
  const names={stats:'Статистика',prizes:'Карта призов',quests:'Карта задач',system:'Мой компьютер',disc:'100 игр',lights:'Гирлянда',friends:'Друзья',games:'Игры',photos:'Фотки',music:'Музыка',study:'Учёба',misc:'Разобрать',snake:'Змейка за мандаринами',tiles:'Зимние пятнашки',atlas:'Зимняя карта',setup:'Мастер установки',error:'Ошибка запуска',archive:'Архиватор',photo:'Зимний двор',wall:'Зимние обои',test:'Примерка деталей'};
  state.memes=Array.isArray(state.memes)
    ? state.memes.filter(name=>NewYearMemes.files.includes(name)) : [];
  if(!NewYearMemes.files.includes(state.memeWall))state.memeWall='';
  for(const name of state.memes)names['meme:'+name]=name;
  function collectMeme(name){
    if(!NewYearMemes.files.includes(name))return;
    if(!state.memes.includes(name)){state.memes.push(name);save();}
    names['meme:'+name]=name;
  }
  const folders=['photos','music','games','study','misc'],packages=['snake','tiles'],sizes=[64,128];
  const catalog=[names.snake,names.tiles];
  for(const title of ['Кот на крыше','Каникулы у деда','Побег из столовой','Гонки на табуретках','Соседи сверху','Тайна подвала','Битва за пульт','Симулятор дежурного','Грибник','Ночной троллейбус','Последний пельмень','Космический завхоз','Карате на кухне','Танки из тетради']){
    for(const edition of ['2007','II','3D','Deluxe','Online','Turbo','Возвращение'])catalog.push(title+' · '+edition);
  }
  const jokes=['Вставьте диск 2 из 1.','Найден только ярлык. Зато какой красивый!','Положите трубку. Модем ждёт.','Файл game.exe ушёл на каникулы.','Для запуска требуется ещё один компьютер.','Просьба перевернуть компакт-диск надписью вверх.','Игра распакуется через 98 лет. Осталось 99.'];
  const q=s=>dialog.querySelector(s);
  const btn=(id,label,cls='')=>`<button data-pc="${id}" class="${cls}">${label}</button>`;
  const icon=k=>`<img alt="" src="${PCArt.icon(k)}">`;
  const link=k=>btn(k,icon(k)+names[k],'file');
  function options(){
    return Object.entries(parts).map(([k,v])=>`<label><input type="checkbox" data-part="${k}" ${hw[k]?'checked':''}> ${v}</label>`).join('')+btn('reset','Базовая сборка');
  }
  function refreshDebug(){
    debug.innerHTML='<b>Компьютер</b>'+options()+btn('preview','Открыть на шаге 67');
  }
  function changePart(e){
    if(!e.target.dataset.part)return;
    hw[e.target.dataset.part]=e.target.checked;
    if(!hw.wide)state.classic=false;
    save();refreshDebug();
    if(dialog.open)housing();
  }
  function reset(){
    for(const k in hw)delete hw[k];
    state.classic=false;save();refreshDebug();
    if(dialog.open){housing();render()}
  }
  debug.onchange=dialog.onchange=changePart;
  debug.onclick=e=>{
    if(e.target.dataset.pc==='reset')reset();
    if(e.target.dataset.pc==='preview'){setScore(67);panel('computer')}
  };
  refreshDebug();
  let book,splash,score,student,stack,page,chosen,full,clock,active,installing,remaining,started;
  const current=()=>stack.at(-1);
  const wide=()=>!book&&hw.wide&&!state.classic;
  function wallpaper(){
    return state.memeWall?NewYearMemes.url(state.memeWall):state.winter||book?PCArt.forest:PCArt.hill;
  }
  function housing(){
    dialog.classList.toggle('wide',!!wide());
    dialog.classList.toggle('full',full);
    q('.badge').textContent=!book&&hw.cpu?'DUO • 2.4 GHz':'';
    q('.model').textContent=wide()?'ВЕКТОР  19 W':'ВЕКТОР  15 CRT';
    q('[data-pc=expand]').textContent=full?'В рамке':'Во весь экран';
    const screen=q('.screen');
    screen.style.backgroundImage='url('+wallpaper()+')';
    screen.style.backgroundSize=state.memeWall?'cover':'';
    screen.style.backgroundPosition=state.memeWall?'center':'';
    q('.player').hidden=!!book||!hw.audio;
    if(!book&&hw.audio)syncMusic();
  }
  function open(n,asStudent,place,taskBook=null){
    book=taskBook;
    dialog.classList.toggle('questPC',!!book);
    score=n;student=asStudent;full=false;stack=[];page=0;
    dialog.innerHTML=`<div class="pc-case"><div class="screen">
      <div class="desk"></div><div class="player"></div>
      <div class="window" hidden></div><div class="launch" hidden></div>
      <div class="taskbar">${btn('start','<i></i>Пуск')}<span class="caption"></span>${btn('expand','Во весь экран')}<time class="clock"></time></div>
      </div><div class="chin"><span class="badge"></span><b class="model"></b>${btn('off','В комнату')}</div></div>`;
    const tick=()=>q('.clock').textContent=new Date().toTimeString().slice(0,5);
    tick();clock=setInterval(tick,10000);
    housing();dialog.showModal();render();
    if(!book&&hw.gpu&&place==null){
      const intro=document.createElement('div');
      intro.className='forest-intro';
      intro.style.backgroundImage='url('+PCArt.forest+')';
      intro.textContent='СЕВЕР 3D';
      q('.screen').append(intro);
      splash=setTimeout(()=>intro.remove(),1200);
    }
    if(book && place)go(place);
    else if(place!=null)go('atlas',place);
  }
  function stop(){
    clearTimeout(installing);installing=null;remaining=0;
    active?.destroy?.();active=null;
  }
  function off(){
    stop();clearTimeout(splash);clearInterval(clock);silence();dialog.close();
  }
  function go(id,place){
    if(book && ['snake','tiles','lights'].includes(id)){
      if(!Intro.hasDisc(id))return;
      if(!Intro.installed(id)){chosen=id;id='setup'}
    }else if(['snake','tiles'].includes(id)&&!state.installed.includes(id)){
      chosen=packages.indexOf(id);id='setup';
    }
    stack.push(id);render(place);
  }
  function back(){
    if(!q('.launch').hidden)return toggleMenu();
    if(!stack.length)return off();
    if(active?.back?.())return;
    stack.pop();render();
  }
  function toggleMenu(){
    const menu=q('.launch');menu.hidden=!menu.hidden;
    q('.window').inert=!menu.hidden;
    if(!menu.hidden){pause();menu.querySelector('button').focus()}
    else{resume();q('[data-pc=start]').focus()}
  }
  function render(place){
    stop();
    const id=current(),win=q('.window');
    q('.launch').hidden=true;
    if(book){
      q('.desk').innerHTML=btn('quests','<span class="taskIcon">'+icon('study')+'</span>'+names.quests,'file')+
        btn('prizes','<span class="giftIcon" aria-hidden="true"></span>'+names.prizes,'file')+
        btn('stats',RoomStats.icon+names.stats,'file');
      for(const id of ['snake','tiles','lights']){
        if(Intro.hasDisc(id))q('.desk').innerHTML+=Intro.installed(id)?link(id):
          btn(id,icon('disc')+names[id],'file');
      }
      q('.desk').innerHTML+=link('photos');
      q('.launch').innerHTML=btn('prizes',names.prizes,'file')+btn('stats',names.stats,'file')+link('photos')+btn('off','В комнату');
      q('.caption').textContent=names[id]||'';
    }else{
      q('.desk').innerHTML=['system','disc','lights','friends',...folders,...state.installed].map(link).join('');
      q('.launch').innerHTML='<strong>Семейный компьютер</strong>'+['system','disc','lights',...state.installed,'friends','atlas','music','misc','photos',...(student?[]:['test'])].map(link).join('')+btn('off','В комнату');
      q('.caption').textContent=names[id]||'';
    }
    q('.desk').inert=q('.player').inert=!!id;
    win.inert=false;
    win.hidden=!id;
    if(!id){win.replaceChildren();q('.desk button').focus({preventScroll:true});return}
    win.className='window '+(id.startsWith('meme:')?'meme':id);
    win.innerHTML=`<div class="titlebar">${stack.length>1?btn('back','← Назад'):''}<strong>${names[id]}</strong><button data-pc="close" aria-label="На рабочий стол">×</button></div><div class="pane" tabindex="-1"></div>`;
    const pane=q('.pane');
    pane.focus({preventScroll:true});
    if(book && id==='setup'){
      pane.innerHTML='<div class="wizard">'+icon('disc')+'<h3>'+names[chosen]+'</h3>После установки на рабочем столе появится ярлык игры.</div><div class="install">'+btn('install','Установить','primary')+'</div>';
      return;
    }
    if(book && ['snake','tiles','lights'].includes(id)){
      active=PCGames.start(id,{pane,btn,state,hw:{},save,onTileSolved:collectMeme,track:RoomStats.add});
      return;
    }
    if(book && id==='stats')return RoomStats.open(pane,state,book);
    if(book&&(id==='quests'||id==='prizes')){active=book.start(pane,id);return}
    const context={pane,btn,state,hw,save,score,wide,onTileSolved:collectMeme};
    if(['lights','snake','tiles'].includes(id))active=PCGames.start(id,context);
    else if(id==='atlas')active=PCMap.start(context,place);
    else pane.innerHTML=content(id);
    syncMusic();
  }
  const free=()=>256-state.installed.reduce((a,k)=>a+sizes[packages.indexOf(k)],0);
  function drives(){
    return [['C',0,512],['D',free(),256]].map(([letter,left,total])=>
      `<div class="drive"><b>Диск ${letter}</b><span>${left?'Свободно '+left+' из '+total+' МБ':'Нет места · 0 байт'}</span><meter min="0" max="${total}" value="${total-left}"></meter></div>`).join('');
  }
  function content(id){
    if(id.startsWith('meme:')){
      const name=id.slice(5),active=state.memeWall===name;
      return btn('setmeme:'+name,active?'Убрать с рабочего стола':'Сделать фоном рабочего стола','primary')+
        '<img class="picture" alt="Мем из пятнашек" src="'+NewYearMemes.url(name)+'">';
    }
    switch(id){
      case 'test':return '<div class="parts">'+options()+'</div>';
      case 'system':return `<div class="spec">${icon('system')}<div><b>Домашний ПК</b><p>${hw.cpu?'Два ядра · 2,4 ГГц':'Одно ядро · 1,6 ГГц'} · ${hw.ram?'2 ГБ':'512 МБ'} ОЗУ</p>
        Видео · ${hw.gpu?'Север 3D':'Встроенное'}<br>Звук · ${hw.audio?'Волна 5.1':'Стерео'}<br>Монитор · ${wide()?'19″ широкий':'15″ ЭЛТ'}
        ${hw.wide?btn('model',wide()?'Вернуть ЭЛТ':'Подключить широкий'):''}</div></div>`+drives()+link('disc')+folders.map(link).join('');
      case 'disc':return `<div class="disc-head">${icon('disc')}<b>100 ИГР</b> на одном диске</div><div class="entries">`+
        catalog.slice(page*10,page*10+10).map((v,i)=>{
          const j=page*10+i;
          return btn('pick'+j,`<span>${j+1}</span>${v}`+(j<2?'<b>Проверено</b>':''));
        }).join('')+'</div><div class="pages">'+Array.from({length:10},(_,i)=>btn('page'+i,i+1,page===i?'on':'')).join('')+'</div>';
      case 'setup':return `<div class="wizard"><div>${icon(packages[chosen])}<h3>${catalog[chosen]}</h3>Для установки нужно ${sizes[chosen]} МБ</div>${drives()}<div class="install">${btn('install','Установить на D','primary')}</div></div>`;
      case 'error':return '<h3>'+catalog[chosen]+'</h3><p>'+jokes[chosen%jokes.length]+'</p>'+btn('back','Закрыть');
      case 'games':return ['lights',...state.installed,'disc'].map(link).join('');
      case 'study':return btn('atlas','Зимняя карта · '+score+' из 100','primary');
      case 'photos':return btn('photo','Зимний двор.png')+(state.unpacked?btn('wall','Зимний лес.png'):'')+
        (state.memes.length?'<h3>Из «Зимних пятнашек»</h3>'+state.memes.map(name=>
          btn('meme:'+name,'<img alt="" src="'+NewYearMemes.url(name)+'">'+name,'file')).join('')
          :'<p>Собери «Зимние пятнашки» — мемы появятся здесь.</p>');
      case 'photo':return '<img class="picture" alt="Зимний двор" src="'+PCArt.yard+'">';
      case 'misc':return btn('archive','Каникулы.rar');
      case 'archive':return '<h3>Каникулы.rar</h3><p>Зимний лес.png</p>'+(state.unpacked?btn('wall','Открыть в «Фотках»'):btn('unpack','Распаковать в «Фотки»','primary'));
      case 'wall':return btn('apply',state.winter?'Вернуть зелёный холм':'Сделать фоном рабочего стола','primary')+'<img class="picture" alt="Зимний лес" src="'+PCArt.forest+'">';
      case 'music':return '<h3>Моя музыка</h3><div class="track"></div>';
      case 'friends':return '<div class="social"><strong>во дворе　 /　 Мои друзья</strong><div class="track"></div><b>Стена · 3 записи</b>'+
        [['Лёша','snake','Я весь диск пролистал. Работают только первые две игры, змейка и пятнашки.'],['Оля','tiles','У меня тоже на C ноль байт. Ставь на D, туда обе влезут.'],['Миша','lights','Помнишь, ты просил обои с ёлками? Я их в архив упаковал. Поищи в «Разобрать».']].map(([name,k,t])=>`<div>${icon(k)}<b>${name}</b><p>${t}</p></div>`).join('')+'</div>';
    }
  }
  // A looping eight-bar waltz. No external audio files or requests.
  let audio,source,analyser,frame;
  function play(){
    if(source)return silence();
    audio??=new AudioContext();audio.resume();
    const beat=.36,rate=audio.sampleRate,buffer=audio.createBuffer(1,Math.ceil(24*beat*rate),rate),samples=buffer.getChannelData(0);
    function note(at,n,gain){
      const hz=440*2**((n-69)/12);
      for(let i=0;i<rate*1.5;i++){
        const t=i/rate,a=t*hz*2*Math.PI;
        samples[(Math.floor(at*beat*rate)+i)%samples.length]+=gain*Math.min(1,t*120)*Math.exp(-4*t)*(Math.sin(a)+.32*Math.sin(2*a)+.13*Math.sin(4.01*a));
      }
    }
    [50,47,43,45,50,43,45,50].forEach((n,i)=>{
      note(i*3,n,.17);
      for(const j of [1,2]){note(i*3+j,n+12,.07);note(i*3+j,n+19,.05)}
    });
    [74,78,81,83,81,78,79,83,86,85,81,76,78,81,86,88,86,83,81,79,76,74,0,69].forEach((n,i)=>{if(n)note(i,n,.15)});
    source=audio.createBufferSource();source.buffer=buffer;source.loop=true;
    analyser=audio.createAnalyser();analyser.fftSize=1024;
    source.connect(analyser).connect(audio.destination);source.start();syncMusic();
  }
  function silence(){
    source?.stop();source?.disconnect();analyser?.disconnect();source=null;syncMusic();
  }
  function syncMusic(){
    cancelAnimationFrame(frame);
    for(const el of dialog.querySelectorAll('.player,.track'))el.innerHTML=btn('play',source?'Стоп':'Играть')+' Снег за окном'+(el.className==='player'?'<canvas width="156" height="30"></canvas>':'');
    if(!source||!hw.audio)return;
    const ctx=q('.player canvas').getContext('2d'),bins=new Uint8Array(analyser.frequencyBinCount);
    function bars(){
      analyser.getByteFrequencyData(bins);ctx.clearRect(0,0,156,30);
      for(let i=0;i<26;i++)for(let j=0;j<bins[i+2]/26;j++){
        ctx.fillStyle=j>7?'#ffb448':'#83ff79';ctx.fillRect(i*6,28-j*3,4,2);
      }
      frame=requestAnimationFrame(bars);
    }
    bars();
  }
  function install(){
    started=performance.now();
    installing=setTimeout(()=>{
      if(book){Intro.install(chosen);stack=[];go(chosen);return}
      const k=packages[chosen];
      if(!state.installed.includes(k))state.installed.push(k);
      save();stack.pop();go(k);
    },remaining);
  }
  function pause(){
    if(installing){
      clearTimeout(installing);installing=null;
      remaining=Math.max(1,remaining-performance.now()+started);
    }
    active?.pause?.();
  }
  function resume(){
    if(!dialog.open||document.hidden||!q('.launch').hidden)return;
    if(remaining&&!installing)install();
    active?.resume?.();
  }
  window.addEventListener('blur',pause);window.addEventListener('focus',resume);
  document.addEventListener('visibilitychange',()=>document.hidden?pause():resume());
  dialog.onclick=e=>{
    const id=e.target.closest('[data-pc]')?.dataset.pc;
    if(id==='start')return toggleMenu();
    if(!q('.launch').hidden){
      const inside=e.target.closest('.launch');
      toggleMenu();if(!inside)return;
      stack=[];
    }
    if(!id)return;
    if(id==='off')return off();
    if(id==='expand'){full=!full;return housing()}
    if(id==='back')return back();
    if(id==='close'){stack=[];return render()}
    if(book&&['stats','quests','prizes'].includes(id)){stack=[];return go(id)}
    if(id==='play')return play();
    if(id==='reset')return reset();
    if(id==='model'){state.classic=!state.classic;save();housing();return render()}
    if(id.startsWith('setmeme:')){
      const name=id.slice(8);
      state.memeWall=state.memeWall===name?'':name;
      if(state.memeWall)state.winter=false;
      save();housing();render();return;
    }
    if(id==='apply'){state.winter=!state.winter;if(state.winter)state.memeWall='';save();housing();stack=[];return render()}
    if(id==='unpack'){state.unpacked=true;save();return go('wall')}
    if(id.startsWith('page')){page=+id.slice(4);return render()}
    if(id.startsWith('pick')){chosen=+id.slice(4);return go(packages[chosen]||'error')}
    if(id==='install'){
      q('.install').innerHTML='Копируем файлы на D… <progress></progress>';remaining=850;return install();
    }
    if(id in names)return go(id);
  };
  dialog.addEventListener('pointerdown',()=>q('.forest-intro')?.remove(),true);
  dialog.addEventListener('cancel',e=>{e.preventDefault();back()});
  window.addEventListener('keydown',e=>{
    if(!dialog.open)return;
    if(document.getElementById('post')?.open)return;
    if(book && current()!=='snake' && e.key!=='Escape')return;
    e.stopPropagation();
    q('.forest-intro')?.remove();
    if(e.key==='Escape'){e.preventDefault();if(!e.repeat)back()}
    else if(q('.launch').hidden)active?.key?.(e);
  },true);
  return {open,off,names};
})();
