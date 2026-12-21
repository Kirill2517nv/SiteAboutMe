// Собрано scripts/build_room_bundles.py из 37 файлов, не правьте вручную. sha256:f679e78562137889efd27f438635c1a8a50cc5ffdac27aa1be519787affaece0
// room-stats.js
// Only totals and records. roomStore separates pupils and keeps prize previews in memory.
const RoomStats = (() => {
  const key = 'room-stats-v1';
  let memory, temporary = false;
  function read(name) {
    try { return JSON.parse(roomStore.getItem(name)); } catch { return null; }
  }
  function totals() {
    return (!temporary && read(key)) || memory || {since:Date.now()};
  }
  function store(data) {
    memory = data;
    try { roomStore.setItem(key,JSON.stringify(data)); }
    catch { temporary = true; }
  }
  function begin() {
    if (!read(key)) store(totals());
    schedule(key);
  }
  function add(counts, times = {}) {
    if (!document.querySelector('#room.intro')) return;
    const data = totals();
    for (const [name, amount] of Object.entries(counts)) data[name] = (data[name] || 0) + amount;
    for (const [name, seconds] of Object.entries(times)) data[name] = Math.min(data[name] ?? Infinity,seconds);
    store(data);
  }

  const icon = '<svg class="statsIcon" viewBox="0 0 48 48" aria-hidden="true">'+
    '<path fill="#174881" d="M3 5H46V44H3z"/><path fill="#f7fbff" d="M5 7H44V42H5z"/>'+
    '<path fill="#4b95ec" d="M5 7H44V13H5z"/><path fill="#fefefe" d="M37 8H42V12H37z"/>'+
    '<path fill="#3073d5" d="M10 28H17V38H10z"/><path fill="#ee9223" d="M21 22H28V38H21z"/>'+
    '<path fill="#439c31" d="M32 16H39V38H32z"/><path stroke="#193656" d="M8 38H41"/></svg>';

  const time = seconds => {
    if (!seconds) return '—';
    const t = Math.round(seconds*100);
    return Math.floor(t/6000)+':'+(t%6000/100).toFixed(2).padStart(5,'0').replace('.',',');
  };
  const csrf = document.documentElement.dataset.statsCsrf;
  const endpoint = document.documentElement.dataset.playersUrl || 'players/';
  const canSync = () => !!csrf && !preview && document.querySelector('#room.intro');
  const watched = new Set([key,'pc-answers-v1','intro-2007-v1','family-pc-v1','winter-ski-v1',
    'winter-rink-v1','winter-candy-v1','winter-tv-v1-student']);
  let timer, sent, sending, failed = false;
  function schedule(name) {
    if (!watched.has(name) || !csrf || timer) return;
    timer = setTimeout(flush, 1200);
  }
  function snapshot() {
    const d = Object.fromEntries(Object.entries(totals()).filter(([k]) => k !== 'since' && !k.startsWith('sled')));
    const gifts = Rewards.all.filter(g => Intro.openedName(g.step));
    d.gifts = gifts.length + Number(Intro.hasComputer());
    d.toys = Intro.toyLevel();
    d.dishes = gifts.filter(g => g.type==='food').length;
    for (const gift of gifts) {
      if (gift.type==='food') d['food'+gift.index] = 1;
      if (['ski','film','ice'].includes(gift.type)) d[gift.type] = 1;
      if (gift.game) d['disc'+gift.game[0].toUpperCase()+gift.game.slice(1)] = 1;
    }
    const candy = read('winter-candy-v1'), pc = read('family-pc-v1');
    d.eaten = candy?.eaten || 0;
    d.fake = candy?.fake || 0;
    d.memes = pc?.memes?.length || 0;
    for (const id of ['tiles','lights','snake']) {
      if (pc?.records?.[id] != null) d[id] = pc.records[id];
    }
    const ski = read('winter-ski-v1');
    for (const id of [2,3]) {
      const rec = ski?.['biathlon-'+id];
      if (rec?.time) {
        d['time'+id] = rec.time;
        d['hitRecord'+id] = rec.hits || 0;
      }
    }
    const ice = read('winter-rink-v1');
    d.album = ice?.album?.length || 0;
    for (const i of [0,1]) d['iceBest'+i] = ice?.bests?.[i] || 0;
    const tv = read('winter-tv-v1-student')?.stats;
    for (const {id} of tvFilms) {
      if (!tv?.[id]?.tries) continue;
      for (const field of ['Tries','Wins','Best','Last']) d[id+field] = tv[id][field.toLowerCase()] || 0;
    }
    return d;
  }
  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (!canSync()) return;
    try {
      let device = roomStore.getItem('stats-device');
      if (!device) {
        device = crypto.randomUUID();
        roomStore.setItem('stats-device',device);
      }
      const body = JSON.stringify({player:playerId,device,counters:snapshot(),
        answers:{...Intro.paperAnswers(),...QuestBook.answers()}});
      if (body===sent) return;
      if (sending?.body===body) return sending.request;
      const request = fetch(endpoint,{method:'POST',keepalive:true,headers:{
        'Content-Type':'application/json','X-CSRFToken':csrf},body}).then(response=>{
        if (!response.ok || response.redirected) throw Error();
        sent=body;
        failed=false;
      }).catch(()=>{failed=true;});
      sending = {body,request};
      await request;
      if (sending?.body===body) sending=null;
    } catch { failed=true; }
  }
  if (csrf) {
    window.scheduleRoomStats=schedule;
    window.addEventListener('pagehide',flush);
    window.addEventListener('online',flush);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
  }

  function element(tag,text,cls) {
    const el=document.createElement(tag);
    if (text!=null) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function action(text,click) {
    const button=element('button',text);
    button.type='button';
    button.onclick=click;
    return button;
  }
  function toolbar(pane, label, button) {
    const bar=element('div',null,'statBar');
    bar.append(button,element('strong',label));
    pane.prepend(bar);
  }
  function open(pane,pc,book) {
    details(pane,pc,book);
    if (playerId) toolbar(pane,'Мои результаты',action('Все участники',()=>board(pane,()=>open(pane,pc,book))));
  }
  async function board(pane,back) {
    const loading=element('p','Загружаем результаты…');
    pane.replaceChildren(loading);
    if (back) toolbar(pane,'Все участники',action('← Моя статистика',back));
    try {
      await flush();
      const response=await fetch(endpoint,{cache:'no-store'});
      if (!response.ok || response.redirected) throw Error();
      const {players,films}=await response.json();
      if (!loading.isConnected) return;
      const tools=element('div',null,'statSearch');
      const search=element('input');
      search.type='search';
      search.placeholder='Имя или фамилия';
      search.setAttribute('aria-label',search.placeholder);
      const total=element('span');
      tools.append(search,total,action('Обновить',()=>board(pane,back)));
      const grid=element('div',null,'statGrid');
      const table=element('table');
      grid.append(table);
      const head=table.createTHead().insertRow(), body=table.createTBody();
      const columns=[
        ['Участник',p=>p.name],
        ['Задачи',p=>p.variants.reduce((a,b)=>a+b,0)],
        ['Подарки',p=>p.stats.gifts || 0],
        ['Биатлон · обычная',p=>p.stats.time2,time],
        ['Биатлон · нечестная',p=>p.stats.time3,time],
        ['НГ ТВ',p=>Object.keys(films).filter(id=>p.stats[id+'Wins']).length]
      ];
      let order=1, direction=-1;
      columns.forEach(([label,,format],i)=>{
        const th=element('th');
        th.scope='col';
        th.append(action(label,()=>{
          direction=i===order?-direction:(!i || format===time ? 1:-1);
          order=i;
          draw();
        }));
        head.append(th);
      });
      const note=element('p');
      const listing=element('div',null,'statListing');
      listing.append(tools,grid,note);
      if (failed) listing.prepend(element('p','Не удалось сохранить твои последние результаты. Нажми «Обновить», чтобы повторить.'));
      loading.replaceWith(listing);
      function show(p) {
        const scroll=pane.scrollTop;
        const saved=[...pane.childNodes];
        details(pane,null,null,p,films);
        toolbar(pane,p.name,action('← К таблице',()=>{
          pane.replaceChildren(...saved);
          pane.scrollTop=scroll;
        }));
      }
      function draw() {
        const query=search.value.trim().toLowerCase();
        const visible=players.filter(p=>p.name.toLowerCase().includes(query));
        const get=columns[order][1];
        visible.sort((a,b)=>{
          const x=get(a),y=get(b);
          if (x==null || y==null) return Number(x==null)-Number(y==null);
          return direction*(typeof x==='string'?x.localeCompare(y,'ru'):x-y);
        });
        [...head.cells].forEach((cell,i)=>{
          cell.setAttribute('aria-sort',i!==order?'none':direction>0?'ascending':'descending');
          cell.firstChild.textContent=columns[i][0]+(i===order?(direction>0?' ↑':' ↓'):'');
        });
        total.textContent=visible.length+' из '+players.length;
        body.replaceChildren();
        for (const p of visible) {
          const row=body.insertRow();
          row.classList.toggle('statMe',p.me);
          row.onclick=()=>show(p);
          const label=action(p.name+(p.me?' (ты)':''),null);
          row.insertCell().append(label);
          for (const [,value,format] of columns.slice(1)) {
            row.insertCell().textContent=format?format(value(p)):value(p);
          }
        }
        grid.hidden=!visible.length;
        note.hidden=false;
        note.textContent=!players.length?'В комнате пока нет участников.':!visible.length?'Никого не нашли. Попробуй другой запрос.':
          'Нажми на участника, чтобы открыть его статистику. В колонке «НГ ТВ» указано число пройденных фильмов.';
      }
      search.oninput=draw;
      draw();
      pane.scrollTop=0;
    } catch {
      loading.textContent='Не удалось загрузить таблицу. ';
      loading.append(action('Повторить',()=>board(pane,back)));
    }
  }

  function details(pane, pc, book, remote, films) {
    const data = remote?.stats || snapshot();
    const n = k => data[k] || 0;
    const groups = ['Квест','За столом','На улице','Игры','НГ ТВ'];
    const tabs = document.createElement('div');
    tabs.className = 'statTabs';
    const body = document.createElement('div');
    body.className = 'statBody';
    pane.replaceChildren(tabs, body);
    const progress = remote ? Promise.resolve(remote.variants) : book.variantProgress().catch(() => null);
    function section(title, rows) {
      const block = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = title;
      block.append(heading);
      const list = document.createElement('dl');
      for (const [label,value] of rows) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value == null ? '—' : value.toLocaleString('ru-RU');
        list.append(dt,dd);
      }
      block.append(list);
      body.append(block);
      return block;
    }
    function quest() {
      const tasks = section('Задачи', [['Решено',(remote ? remote.variants.reduce((a,b)=>a+b,0) : book.solutionCount())+' из 100']]);
      progress.then(values => {
        if (!values || !tasks.isConnected) return;
        const list = tasks.querySelector('dl');
        values.forEach((value,i) => {
          const dt = document.createElement('dt'), dd = document.createElement('dd');
          dt.textContent = 'Вариант '+(i+1);
          dd.textContent = value+' из 25';
          list.append(dt,dd);
        });
      });
      section('Комната',[
        ['Открыто подарков', remote ? n('gifts') : n('gifts')+' из '+(Rewards.all.length+1)],
        ['Игрушек получено',n('toys')],
        ['Блюд открыто',n('dishes')],
        ['Изменений на ёлке',n('treeChanges')],
        ['Перестановок на столе',n('tableChanges')]
      ]);
      section('За компьютером',[
        ['Проверок ответа',n('checks')],['Из них неверных',n('wrong')],
        ['Запусков Python',n('pythonRuns')],['Запусков C++',n('cppRuns')]
      ]);
    }
    function table() {
      const has = id=>data['food'+id];
      if (has(7)) section('Колбаса', [
        [remote && !remote.me ? 'Ломтиков съел участник' : 'Ломтиков съел ты',n('sausage')],['Ломтиков съел кот',n('catSausage')]
      ]);
      if (has(9)) section('Компот', [
        ['Выпито стаканов',n('glasses')],['Банок допито до дна',n('jars')],
        ['Банок, из которых съел вишни',n('cherries')]
      ]);
      if (has(2)) section('Бутерброды',[
        ['Съедено со шпротами',n('sprats')],['Рыбок съел кот',n('catSprats')],
        ['Съедено кусочков хлеба без рыбы',n('bread')]
      ]);
      const sweet = data;
      const rows = [
        [10,'Мандаринов съедено целиком',n('mandarins')],[10,'Долек съедено всего',n('segments')],
        [1,'Колец ананаса',n('rings')],[1,'Банок сиропа выпито',n('syrup')],
        [4,'Шоколадных конфет',sweet.eaten || 0],[4,'Пустых фантиков',sweet.fake || 0],
        [8,'Кусков «Наполеона»',n('cake')],[8,'Кучек крошек убрано',n('crumbs')]
      ];
      const food = [
        [0,'Ложек оливье',n('olivier')],[3,'Слоёв шубы съедено',n('herring')],
        [3,'Порций селёдки досталось коту',n('catHerring')],
        [5,'Кусочков холодца',n('aspic')],[6,'Ложек икры',n('caviar')]
      ];
      for (const [title,items] of [['Сладкое и фрукты',rows],['Закуски',food]]) {
        const visible = items.filter(([id])=>has(id)).map(([,label,value])=>[label,value]);
        if (visible.length) section(title,visible);
      }
      if (n('catVisits')) section('Кот',[['Набегов на стол',n('catVisits')]]);
    }
    function outside() {
      if (data.ski) {
        const summary = section('Биатлон · обе трассы', [
          ['Всего стартов',n('races2')+n('races3')],
          ['Всего финишей',n('finishes2')+n('finishes3')],
          ['Попаданий в завершённых гонках',n('hits2')+n('hits3')]
        ]);
        summary.className = 'statSummary';
        for (const [id,course] of [[2,'обычная'],[3,'нечестная']]) {
          const rec = data['time'+id];
          const finishes=n('finishes'+id), hits=n('hits'+id);
          section('Биатлон · '+course+' трасса', [
            ['Стартов',n('races'+id)],['Финишей',finishes],['Лучшее время',time(rec)],
            ['Рекорд попаданий',rec ? n('hitRecord'+id)+' из 10':'—'],
            ['Точность в завершённых гонках',finishes ? Math.round(hits*10/finishes)+' %':'—'],
            ['Гонок без промахов',n('perfect'+id)],['Штрафной путь',(10*finishes-hits)*20+' м'],
            ['Попаданий в сугробы',n('bumps'+id)]
          ]);
        }
      }
      if (data.ice) {
        ['обычный','нечестный'].forEach((mode,i) => section('Каток · '+mode+' режим',[
          ['Начато игр',n('iceStarts'+i)],['Побед',n('iceWins'+i)],
          ['Поражений',n('iceEnds'+i)-n('iceWins'+i)],['Рекорд',(data['iceBest'+i] || 0)+' %']
        ]));
        section('Альбом катка',[['Открыто картинок',data.album || 0]]);
      }
    }
    function games() {
      for (const [id,name,record] of [['snake','Змейка','Больше всего мандаринов'],
        ['tiles','Пятнашки','Меньше всего ходов'],['lights','Гирлянда','Больше всего открытых ламп']]) {
        if (!data['disc'+id[0].toUpperCase()+id.slice(1)]) continue;
        const rows = [['Начато партий',n(id+'Starts')],[record,data[id]]];
        if (id==='snake') rows.push(['Всего мандаринов собрано',n('snakeFruit')]);
        else rows.push(['Побед',n(id+'Wins')]);
        if (id==='tiles') rows.push(['Картинок в «Фотках»',n('memes')]);
        section(name,rows);
      }
    }
    function tv() {
      if (!data.film) return;
      const titles = films || Object.fromEntries(tvFilms.map(f=>[f.id,f.title]));
      const played = Object.keys(titles).filter(id=>n(id+'Tries'));
      const sum = key => played.reduce((a,id)=>a+n(id+key),0);
      section('Викторины', [
        ['Завершено попыток',sum('Tries')],['Попыток с 9 или 10 баллами',sum('Wins')],
        ['Пройдено разных фильмов',played.filter(id=>n(id+'Wins')).length+' из '+Object.keys(titles).length]
      ]);
      for (const id of played) {
        section(titles[id],[['Попыток',n(id+'Tries')],['Лучший результат',n(id+'Best')+' из 10'],['Последний результат',n(id+'Last')+' из 10']]);
      }
    }
    function select(i) {
      for (const b of tabs.children) b.setAttribute('aria-pressed',String(b===tabs.children[i]));
      body.replaceChildren();
      [quest,table,outside,games,tv][i]();
      if (!body.children.length) {
        const empty = document.createElement('p');
        empty.className = 'statSummary';
        empty.textContent = ['','Пока на столе нет блюд.','Здесь появятся результаты игр во дворе.',
          'Здесь появятся результаты игр с дисков.','Здесь появятся результаты викторин НГ ТВ.'][i];
        body.append(empty);
      }
      pane.scrollTop=0;
    }
    groups.forEach((label,i)=>{
      const button=document.createElement('button');
      button.textContent=label;
      button.onclick=()=>select(i);
      tabs.append(button);
    });
    const note=document.createElement('p');
    note.textContent=remote ? 'Результаты со всех устройств участника.' : preview ? 'Примерка. Эти результаты не сохранятся.' : temporary ?
      'Не удалось сохранить статистику в браузере.' :
      'Новые счётчики ведутся с '+new Date(totals().since).toLocaleDateString('ru-RU')+
      '. Здесь показаны результаты этого браузера.' +
      (playerId ? ' Все зарегистрированные пользователи видят твоё имя, фамилию и игровые результаты в общей таблице.' : '');
    pane.append(note);
    select(0);
  }
  return {icon,begin,add,open,board};
})();
;
// memes.js
// Выбор Кирилла из трёх поисковых подборок: media/new-year-memes-selected.
// Список лежит рядом с макетом, чтобы игра работала и без сервера.
const NewYearMemes=(()=>{
  const files=[
    'r1-001.jpg','r1-003.jpg','r1-008.jpg','r1-009.jpg','r1-012.jpg','r1-093.jpg',
    'r1-276.jpg','r1-300.jpg','r1-301.jpg','r1-304.jpg','r1-424.jpg',
    'r2-057.jpg','r2-114.jpg','r2-234.jpg','r2-240.jpg','r2-450.jpg','r2-458.jpg',
    'r2-487.jpg',
    'r3-022.jpg','r3-041.jpg','r3-092.jpg','r3-103.jpg','r3-105.jpg','r3-136.jpg',
    'r3-249.jpg','r3-261.jpg','r3-304.jpg','r3-308.jpg','r3-381.jpg','r3-392.jpg',
    'r3-452.jpg','r3-456.jpg','r3-457.jpg','r3-464.jpg'
  ];
  // В комнате Django путь задан в data-memes: media отдаёт отдельный маршрут.
  // В локальном макете набор лежит рядом с репозиторием в media/.
  const base=document.documentElement.dataset.memes||
    new URL('../../media/new-year-memes-selected/',document.currentScript.src).href;
  function pick(avoid){
    if(!files.length)return null;
    let i=Math.floor(Math.random()*files.length);
    if(files.length>1&&files[i]===avoid)i=(i+1)%files.length;
    return files[i];
  }
  return {files,url:file=>base+file,pick};
})();
;
// sled.js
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
;
// ice.js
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
;
// ski.js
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
;
// tree.js
const GARLAND_STEP = 11;
const Fir=(()=>{
  const box=document.getElementById('workshop');
  const palette=[['Рубин','#ee3433'],['Янтарь','#ffac20'],['Изумруд','#11b889'],['Кобальт','#337eff'],['Сирень','#bb69f2'],['Жемчуг','#e9eee7']];
  const shapes=[
    ['Шар','M29 16H51L66 27 72 47 66 65 51 78H29L14 65 8 47 14 27Z'],
    ['Сосулька','M34 15H46L55 32 49 56 40 84 31 56 25 32Z'],
    ['Колокольчик','M31 16H49L57 25 63 53 73 66V71H7V66L17 53 23 25Z','<path fill="#ffcd45" d="M33 71H47L44 79H36Z"/><path stroke="#ffda76" stroke-width="4" d="M9 65H71"/>'],
    ['Ракета','M40 12L55 33V51L66 65V78L49 70H31L14 78V65L25 51V33Z','<circle cx="40" cy="38" r="9" fill="#1e3458" stroke="#ffe9a0" stroke-width="4"/><path fill="#ffb432" d="M34 70H46L40 85Z"/>'],
    ['Домик','M40 14L74 43H65V75H15V43H6Z','<path fill="#fff3d6" d="M3 42L40 10 77 42H65L40 23 15 42Z"/><path fill="#ffcf52" stroke="#713d25" stroke-width="3" d="M29 47H51V67H29ZM40 47V67M29 57H51"/>'],
    ['Шишка','M32 15H48L60 25 64 46 54 68 40 81 26 68 16 46 20 25Z','<path fill="none" stroke="#fff3ad" opacity=".75" stroke-width="3" d="M21 29L40 42 59 29M18 44L40 57 62 44M25 62L40 72 55 62"/>'],
    ['Огурец','M38 16L49 15 59 24 61 46 50 67 30 80 19 75 17 64 31 50 35 37 30 24Z','<path fill="none" stroke="#ffffaf" stroke-width="4" stroke-dasharray="3 7" d="M47 24Q56 49 27 70"/>'],
    ['Фонарик','M22 18H58L68 33 58 68 40 80 22 68 12 33Z','<path fill="#ffd882" d="M25 34H55L49 58H31Z"/><path stroke="#75361d" stroke-width="4" d="M40 34V58"/>'],
    ['Сердце','M40 27L54 16 69 21 76 36 70 53 40 79 10 53 4 36 11 21 26 16Z'],
    ['Шар «2007»','M29 16H51L66 27 72 47 66 65 51 78H29L14 65 8 47 14 27Z','<text x="40" y="55" font-size="20" text-anchor="middle" fill="#fff4b2" stroke="#4b2617" stroke-width="3" paint-order="stroke" font-weight="bold">2007</text>']
  ];
  const finishes=['Стекло','Полосы','Искры'];
  // Centre of the ornament followed by the branch attachment point.
  const hooks=[[104,60,119,26],[175,89,178,50],[75,139,83,96],[149,162,149,119],[210,139,205,98],[107,216,112,182],[201,235,199,198],[68,283,84,239],[144,293,144,253],[225,310,218,268]];
  // The panorama and the workshop have different branches but share slot IDs.
  const roomHooks=[[123,61,124,47],[183,90,184,68],[104,143,103,121],[156,166,156,139],[211,142,210,115],
    [119,221,119,201],[220,224,221,198],[104,290,104,262],[159,299,159,274],[231,290,231,258]];
  const key='winter-tree-v1';
  const defaults=()=>({toys:shapes.map((_,i)=>({color:[0,5,1,3,0,1,2,4,0,3][i],pattern:0,slot:-1})),light:true,tinsel:false});
  let state=defaults();
  try{
    const saved=JSON.parse(roomStore.getItem(key));
    if(saved?.toys?.length===10)state={...defaults(),...saved};
  }catch{}
  if(typeof state.light!=='boolean')state.light=true;
  let level=0,slot=-1,serial=0,undo=null;
  const inQuest=()=>document.getElementById('room').classList.contains('intro');
  const unlocked=i=>inQuest()?Intro.hasToy(i):level>=i*10+1;
  const starAvailable=()=>inQuest()?!!Intro.openedName(100):level>=90;
  const foilAvailable=()=>inQuest()?!!Intro.openedName(50):level>=70;
  const garlandAvailable=()=>inQuest()?Intro.hasGarland():level>=GARLAND_STEP;
  const at=slot=>state.toys.findIndex((t,i)=>t.slot===slot&&unlocked(i));
  const allows=(i,p)=>inQuest()?p===0:level>=i*10+[1,4,8][p];
  const reward=(i,j)=>[shapes[i][0]+(j?' · '+finishes[j===3?1:2]:''),j?'Выбери новый узор для игрушки в коробке под ёлкой.':'Выбери цвет игрушки и повесь её на свободную ветку.','✦',palette[state.toys[i].color][1]];
  function icon(i){
    const [name,path,detail='']=shapes[i],toy=state.toys[i];
    const color=palette[toy.color][1],id='facet'+serial++;
    const pattern=allows(i,toy.pattern)?toy.pattern:0;
    return `<svg viewBox="0 0 80 88" aria-hidden="true">
      <defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs>
      <path stroke="#ffe591" stroke-width="2" fill="none" d="M36 14V6L40 2 44 6V14"/>
      <path fill="#f8b939" d="M30 19V11H50V19Z"/><path fill="#fff7d0" d="M33 11H38V19H33Z"/>
      <path fill="${color}" d="${path}"/>
      <g clip-path="url(#${id})">
        <radialGradient id="${id}Glass" cx="65%" cy="24%" r="75%">
          <stop stop-color="#ffce72" stop-opacity=".48"/>
          <stop offset=".42" stop-color="#ff962d" stop-opacity=".04"/>
          <stop offset="1" stop-color="#210906" stop-opacity=".73"/>
        </radialGradient>
        <path fill="url(#${id}Glass)" d="${path}"/>
        <path fill="#230d27" opacity=".46" d="M3 12L31 16 21 42 34 69 63 64 76 37V90H0Z"/>
        <path fill="#160e34" opacity=".23" d="M21 42L49 51 68 40 57 74 32 72Z"/>
        <path fill="#fff7b5" opacity=".4" d="M15 24L42 10 63 24 51 34 35 29Z"/>
        <path fill="#fff" opacity=".78" d="M41 22L50 21 56 27 44 30Z"/>
        <path fill="#fff" opacity=".26" d="M56 33L69 26 65 52 58 56Z"/>
        ${pattern===1?'<path stroke="#ffe482" stroke-width="5" d="M0 62L80 21M0 74L80 33"/>':pattern===2?'<path fill="#fff7cb" d="M22 39L25 46 32 49 25 52 22 59 19 52 12 49 19 46ZM45 49L49 56 56 59 49 62 45 69 42 62 35 59 42 56ZM50 29L54 36 61 39 54 42 50 49 47 42 40 39 47 36Z"/>':''}
      </g>${detail}</svg>`;
  }
  const topper=`<g class="ruby">
    <path fill="#51170c" d="M147 3L154 17 171 19 170 22 159 32 162 46 160 48 147 41 133 48 131 46 134 31 122 21 123 19 140 17Z"/>
    <path fill="#703312" d="M142 31H152L154 49H140Z"/>
    <path fill="#ffc961" d="M144 32H150V47H144Z"/>
    <path fill="#8f1012" stroke="#b25a25" stroke-width=".8" d="M147 2L154 16 171 19 159 30 162 46 147 38 132 46 135 30 123 19 140 16Z"/>
    <path fill="#e53111" d="M147 2V26L140 16ZM123 19L147 26 135 30ZM147 26L159 30 162 46Z"/>
    <path fill="#fc6423" d="M123 19L140 16 147 26ZM147 26L154 16 171 19Z"/>
    <path fill="#b7140b" d="M147 26L171 19 159 30ZM147 26L147 38 132 46Z"/>
    <path fill="#6e1010" d="M147 26L147 38 162 46ZM147 26L132 46 135 30Z"/>
    <path fill="#ffcf76" d="M147 4L146 20 143 14ZM125 19L139 17 142 21ZM154 17L166 19 151 21Z"/>
    <path fill="#ff963b" d="M147 2L154 16 150 14ZM154 16L171 19 160 20ZM159 30L162 46 157 36Z"/>
    <path fill="#ffdf93" d="M149 10L152 15 150 14ZM156 18L163 19 157 20Z"/>
    <path fill="#4a0a08" opacity=".44" d="M123 19L135 30 132 46 139 32 147 26Z"/>
    <g transform="translate(147 26) scale(.82)" fill="#ec9130" opacity=".86" stroke="#70141a" stroke-width=".8" paint-order="stroke">
      <path fill="#871305" d="M-12 -3L-7 -10 2 -12 10 -7 12 2 7 10 -2 12 -10 7Z"/>
      <path fill="#c6250c" stroke="none" d="M-12 -3L-7 -10 2 -12 10 -7 4 0 -8 4Z"/>
      <path d="M-1 -10C12 -4 12 5 5 8C1 10 -4 8 -6 6L-9 10 -11 8 -7 4 -8 2 -6 1C-3 6 3 7 6 2C8 -2 4 -7 -1 -10Z"/>
      <path d="M-9 -3L-3 -9 -0.5 -7 -3 -4.5 7.8 6.3 5.8 8.5 -5 -2.4 -7 0Z"/>
    </g>
  </g>`;
  // Keep every strip in place when the player moves an ornament.
  function foil(){
    let seed=2007;
    const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    const shades=['#354153','#737783','#9baec1','#e1e5de','#fff8cf','#d3b994','#677791'];
    const strips=shades.map(()=>[]);
    for(const [x,y,end,dy,sag] of [[100,81,199,-16,13],[88,167,224,-10,19],[84,250,247,-6,21]]){
      for(let i=x;i<end;i+=.65){
        const t=(i-x)/(end-x),h=y+dy*t+4*sag*t*(1-t);
        const side=rand()<.5?-1:1;
        const dx=Math.round(13*rand()-6),len=Math.round((2+rand()*4)*side);
        const shade=Math.floor(rand()*shades.length);
        strips[shade].push('M'+Math.round(i)+' '+Math.round(h)+'l'+dx+' '+len+' 2 '+side+' '+(1-dx)+' '+(-len)+'Z');
      }
    }
    return '<g class="foil">'+strips.map((pieces,i)=>'<path fill="'+shades[i]+'" d="'+pieces.join('')+'"/>').join('')+'</g>';
  }
  const tinsel=foil();
  const modes=[
    ['steady','Ровный свет',0],
    ['breathe','Дыхание',4],
    ['chase','Бегущий огонёк',3],
    ['pairs','Через одну',1.8],
    ['wave','Волна снизу вверх',3.6],
    ['spark','Мерцание',2.7]
  ];
  function garland(bulbs){
    const [mode,,period]=modes.find(([id])=>id===state.mode)||modes[0];
    const now=performance.now()/1000;
    const colors=['#ff5634','#ffdb55','#7be1ff','#77eb63'];
    return bulbs.map(([x,y],i)=>{
      if(!state.light)return `<circle cx="${x}" cy="${y}" r="4" fill="#635943"/>`;
      const phase={chase:i/bulbs.length,pairs:(i%2)/2,wave:1-y/350,spark:(i*.618)%1}[mode]||0;
      const cycle=mode==='spark'?period+(i%5)*.37:period;
      // Keep the phase when rebuilding the tree after a change of ornament.
      const delay=cycle?(now%cycle)-phase*cycle+cycle:0;
      return `<g class="bulb ${mode}" style="animation-duration:${cycle}s;animation-delay:-${delay}s" fill="${colors[i%4]}">
        <circle cx="${x}" cy="${y}" r="10" opacity=".28" style="filter:blur(4px)"/>
        <circle cx="${x}" cy="${y}" r="4.4"/>
        <circle cx="${x-1}" cy="${y-1}" r="1.8" fill="#fffad5"/>
      </g>`;
    }).join('');
  }
  function scene(edit){
    const branches=edit?hooks:roomHooks;
    const hasGarland=garlandAvailable();
    const wire=edit?'M76 31Q150 99 196 42M52 109Q128 181 218 94M57 171Q123 253 238 179M32 235Q121 310 238 252M52 309Q123 345 235 318':
      'M93 36Q155 91 208 54M82 112Q151 171 230 115M84 185Q159 245 247 186M84 248Q153 307 255 254M99 326Q150 339 223 328';
    const bulbs=edit?[[99,46],[147,66],[184,51],[72,123],[119,139],[199,112],[81,192],[162,215],[219,190],[55,252],[135,278],[225,260],[88,322],[175,325]]:
      [[103,44],[152,66],[198,60],[92,120],[136,141],[203,131],[95,193],[171,215],[235,194],[98,259],[143,278],[235,263],[118,330],[189,332]];
    const star=starAvailable()?topper:'';
    return (star&&!edit?`<svg class="fir-top" viewBox="122 2 49 47" aria-hidden="true">${star}</svg>`:'')+
      `<svg class="wire" viewBox="0 0 300 414" aria-hidden="true">
      ${edit?star:''}
      ${hasGarland?`<path d="${wire}" stroke="#522b0f" stroke-width="1.6" fill="none"/>`:''}
      ${foilAvailable()&&state.tinsel?tinsel:''}
      ${branches.map(([x,y,bx,by],i)=>at(i)<0?'':`<path d="M${bx} ${by}L${x} ${y-(edit?21:16)}" stroke="#af793a" stroke-width="1.1"/>`).join('')}
      ${hasGarland?garland(bulbs):''}
    </svg>`+branches.map(([x,y],s)=>{
      const i=at(s),pos=`left:${x/3}%;top:${y/4.14}%`;
      const toy=i<0?'':icon(i);
      if(!edit)return toy?`<div class="hook" data-ornament="${i}" style="${pos}">${toy}</div>`:'';
      return `<button data-hook="${s}" aria-pressed="${s===slot}" aria-label="Ветка ${s+1}, ${i<0?'свободна':shapes[i][0]}" class="hook ${s===slot?'picked':''}" style="${pos}">${toy||'<span>+</span>'}</button>`;
    }).join('');
  }
  function draw(n){
    level=n;
    document.getElementById('tree').innerHTML=scene(false);
  }
  function commit(change){
    undo=JSON.stringify(state);
    change();
    if(undo!==JSON.stringify(state))RoomStats.add({treeChanges:1});
    save();
  }
  function save(){
    try{roomStore.setItem(key,JSON.stringify(state))}catch{}
    draw(level);
  }
  function render(){
    const chosen=slot<0?-1:at(slot);
    const t=state.toys[chosen];
    const count=hooks.filter((_,s)=>at(s)>=0).length;
    const tip=!level?'Реши первую задачу, чтобы открыть шар.':
      slot<0?'Выбери место на ёлке':!t?'Выбери игрушку из ящика':'Ветка '+(slot+1)+' · '+shapes[chosen][0];
    const help=slot<0?'Нажми на «+» или на уже висящую игрушку.':
      !t?'Галочка означает, что игрушка уже висит. Если выбрать её, она переедет сюда.':
      'Можно изменить цвет и узор или выбрать замену в ящике. Две висящие игрушки поменяются местами.';
    box.innerHTML=`<div class="fir-view">${scene(true)}<span class="tree-count">${count} / 10</span></div>
      <section class="case"><div class="line"><small>ЁЛОЧНЫЕ ИГРУШКИ</small><button data-x aria-label="Закрыть">✕</button></div>
      <h2 role="status">${tip}</h2>
      <div class="cotton-note">Стеклянные игрушки заворачивали в вату, чтобы они не разбились до следующего Нового года.</div>
      <div class="box-grid">${shapes.map(([name],i)=>Intro.hasComputer()&&!unlocked(i)?'':`<button data-toy="${i}" ${slot<0||!unlocked(i)?'disabled':''} aria-label="${name}" title="${!unlocked(i)?'Нужно решить задач — '+(i*10+1):slot<0?'Сначала выбери ветку':name}" aria-pressed="${i===chosen}" class="${unlocked(i)?'':'locked'}">${icon(i)}${!unlocked(i)?'<b>'+ (i*10+1)+'</b>':state.toys[i].slot>=0?'<b>✓</b>':''}</button>`).join('')}</div>
      <p>${help}</p>
      ${t?`<h3>Цвет <span>· ${palette[t.color][0]}</span></h3>
      <div class="swatches">${palette.map(([name,c],i)=>`<button data-color="${i}" aria-label="${name}" title="${name}" aria-pressed="${i===t.color}" style="--paint:${c}"></button>`).join('')}</div>
      <div class="patterns">${finishes.map((p,i)=>Intro.hasComputer()&&!allows(chosen,i)?'':`<button data-pattern="${i}" aria-pressed="${i===(allows(chosen,t.pattern)?t.pattern:0)}" ${allows(chosen,i)?'':'disabled'}>${p}${allows(chosen,i)?'':' · '+(chosen*10+[1,4,8][i])}</button>`).join('')}</div>
      ` : ''}
      <div class="actions"><button data-fill class="dark" ${count>=shapes.filter((_,i)=>unlocked(i)).length?'disabled':''}>Развесить всё</button>
      <button data-remove ${t?'':'disabled'}>Снять</button><button data-undo ${undo?'':'disabled'}>Отменить</button></div>
      ${garlandAvailable()?`<div class="light-controls"><label for="lighting">Гирлянда</label>
      <select id="lighting">${modes.map(([id,label])=>`<option value="${id}" ${state.mode===id?'selected':''}>${label}</option>`).join('')}</select>
      <button data-lights>${state.light?'Погасить':'Зажечь'}</button></div>`:''}
      <div class="actions switches">${foilAvailable()?'<button data-tinsel>'+(state.tinsel?'Снять мишуру':'Добавить мишуру')+'</button>':''}
      <button data-x>В комнату →</button></div></section>`;
  }
  box.onchange=e=>{
    if(e.target.id!=='lighting')return;
    commit(()=>{state.mode=e.target.value;state.light=true});
    render();
    box.querySelector('#lighting').focus({preventScroll:true});
  };
  box.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const d=b.dataset;
    const t=slot<0?null:state.toys[at(slot)];
    if('x'in d)return box.close();
    if('hook'in d)slot=+d.hook;
    if('toy'in d&&slot>=0){
      const picked=state.toys[+d.toy];
      if(t!==picked)commit(()=>{
        // A hidden ornament from a higher preview level must not share this slot.
        const previous=state.toys.find(a=>a.slot===slot);
        if(previous)previous.slot=picked.slot;
        picked.slot=slot;
      });
    }
    if('color'in d)commit(()=>t.color=+d.color);
    if('pattern'in d)commit(()=>t.pattern=+d.pattern);
    if('remove'in d)commit(()=>t.slot=-1);
    if('lights'in d)commit(()=>state.light=!state.light);
    if('tinsel'in d)commit(()=>state.tinsel=!state.tinsel);
    if('fill'in d)commit(()=>state.toys.forEach((a,i)=>{
      if(unlocked(i)&&a.slot<0)a.slot=hooks.findIndex((_,s)=>state.toys.every(o=>o.slot!==s));
    }));
    if('undo'in d&&undo){state=JSON.parse(undo);undo=null;save()}
    const attr=b.getAttributeNames().find(a=>a.startsWith('data-'));
    render();
    box.querySelector('['+attr+'="'+b.getAttribute(attr)+'"]')?.focus({preventScroll:true});
  };
  function open(n,step=0){
    level=n;
    slot=step?state.toys[Math.floor((step-1)/10)].slot:-1;
    undo=null;
    render();
    box.showModal();
    box.scrollTop=0;
  }
  function hangToy(i){
    const order=[3,0,6,2,9,5,1,8,4,7];
    const slot=order.find(s=>!state.toys.some((t,j)=>j!==i && t.slot===s && unlocked(j)));
    const other=state.toys.find(t=>t.slot===slot);
    if(other)other.slot=-1;
    state.toys[i].slot=slot;
    save();
  }
  function addTinsel(){state.tinsel=true;save()}
  function addGarland(){state.light=true;save()}
  return {draw,open,reward,hangToy,addTinsel,addGarland,icon,topper,tinsel};
})();
;
// candy.js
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
;
// olivier.js
const Olivier=(()=>{
 // The two sprite sheets show the same dish from different angles.
 const glass=`<svg viewBox="0 0 362 362" preserveAspectRatio="none" class="glass">
   <path fill="#735542" d="M46 145L64 108 120 78 185 63 247 79 298 106 320 145 294 184 264 213 226 211 181 231 132 211 88 215 60 178Z"/>
   <path fill="#ac8c70" d="M46 145L106 150 64 108 144 133 120 78 181 123 185 63 220 130 247 79 258 145 298 106 320 145 254 161 294 184 222 181 264 213 186 190 181 231 145 186 88 215 110 169 60 178Z"/>
   <path fill="#d7c1a3" d="M64 108L106 150 88 108ZM120 78L150 118 145 89ZM185 63L200 94 180 120ZM247 79L250 119 221 131ZM298 106L276 151 257 146ZM294 184L253 162 236 177ZM226 211L209 185 190 192ZM132 211L156 185 112 175ZM60 178L107 152 89 175Z"/>
   <ellipse cx="182" cy="158" rx="79" ry="39" fill="#674533" stroke="#ebd3aa" stroke-width="4"/>
   <path fill="#97755b" d="M109 159L154 140 181 122 211 140 256 158 217 174 181 193 152 173Z"/>
   <path fill="#e7cca6" d="M125 157L165 151 181 125 189 151 238 158 191 163 181 187 171 163Z"/>
   <path fill="#7e9530" stroke="#545118" stroke-width="3" d="M211 169l7-4 6 4v7l-6 4-7-4Z"/>
 </svg>`;
 const spoon=`<svg viewBox="0 0 200 180" class="spoon" aria-hidden="true">
   <path fill="#87756c" stroke="#4a3428" stroke-width="2" d="M71 112L171 8Q197 1 191 24L85 125Q91 148 59 165Q14 185 10 151Q18 111 71 112Z"/>
   <path fill="#fdf4d7" d="M70 113L171 9Q187 5 190 14L80 119 69 155Q21 185 12 151L25 130Z"/>
   <path fill="#b1b4bb" d="M80 119L190 14 186 24 84 123 77 147 55 162 23 164Z"/>
   <path fill="#605566" d="M20 150L39 125 73 118 75 139 49 159 25 158Z"/>
   <g class="scoop" stroke="#986532" stroke-width="2">
    <path fill="#ffe4a8" d="M14 144L22 122 42 117 57 106 78 109 84 134 59 149 30 153Z"/>
    <path fill="#ec957a" d="M20 130L39 126 45 142 27 147Z"/>
    <path fill="#fa8729" d="M54 110L72 105 77 121 60 127Z"/>
    <path fill="#fff6ce" d="M38 115L54 110 60 128 42 132ZM61 134L77 125 82 137 66 145Z"/>
    <g fill="#829524" stroke="#596018"><circle cx="30" cy="117" r="9"/><circle cx="53" cy="140" r="9"/></g>
    <path fill="#fffba1" stroke="none" d="M24 115l4-5 5 4-6 2ZM47 138l5-5 4 4-6 3Z"/>
   </g>
 </svg>`;
 let bites=0;
 function bowl(){
   return `<span aria-hidden="true" class="food-art olivier" data-bites="${bites}">${glass}<span class="salad"></span></span>`;
 }
 function update(){
   document.querySelectorAll('.olivier').forEach(el=>{
     el.dataset.bites=bites;
     el.classList.toggle('refilled',bites===0);
   });
 }
 function eat(button,onRefill){
   if(bites===4)return false;
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     button.querySelector('.spoon')?.remove();
     button.insertAdjacentHTML('beforeend',spoon);
     const node=button.lastElementChild;
     node.onanimationend=e=>{if(e.target===node)node.remove()};
   }
   bites++;
   RoomStats.add({olivier:1});
   update();
   if(bites<4)return false;
   setTimeout(()=>{bites=0;update();onRefill()},reduced?500:880);
   return true;
 }
 return {bowl,eat,empty:()=>bites===4};
})();
;
// compote.js
function drinkGlass(button){
 const glass=`<svg class="tumbler" viewBox="0 0 100 125" aria-hidden="true">
   <path fill="#97caca" fill-opacity=".4" stroke="#fff4dc" stroke-width="3" d="M6 17H94L85 107Q50 129 15 107Z"/>
   <g class="juice"><path fill="#830522" d="M10 32H90L82 101Q50 119 18 101Z"/>
   <ellipse cx="50" cy="32" rx="40" ry="11" fill="#e62e46" stroke="#ff996e" stroke-width="2"/></g>
   <path fill="#fff5d9" opacity=".55" d="M10 24L22 29 27 104 18 100ZM31 32L35 35 37 106 34 103ZM73 30L87 25 79 100 71 104ZM20 106Q50 118 80 106L74 113 49 118 29 114Z"/>
   <ellipse cx="50" cy="17" rx="44" ry="13" fill="none" stroke="#ffefd3" stroke-width="3"/>
 </svg>`;
 button.insertAdjacentHTML('beforeend',glass);
 const cup=button.lastElementChild;
 cup.onanimationend=e=>{if(e.target===cup)cup.remove()};
}

const Compote=(()=>{
 // 0–3 glasses poured, 4 means even the cherries are gone.
 let count=0,opened=false;
 const cherry=`<path fill="#640619" d="M-16-4L-8-14 4-15 14-8 16 4 9 13-4 16-14 9Z"/>
   <path fill="#ab0d23" d="M-16-4L-8-14 4-15 14-8 9 6-5 11-14 5Z"/>
   <path fill="#d92e32" d="M-14-5L-7-13 5-13 12-7 2 0-8 1Z"/>
   <path fill="#ffb26a" d="M2-11L8-9 6-5 1-7Z"/>`;
 const fruit=[[67,143],[98,140],[132,142],[85,155],[115,158],[62,160],[139,157],[78,172],[108,174]]
   .map(([x,y],i)=>`<g class="cherry" style="--x:${x}px;--y:${y}px;--delay:${(8-i)*48}ms" transform="translate(${x} ${y}) rotate(${i*31%55-26})">${cherry}</g>`).join('');
 function jar(){
   if(!opened)return '<span class="food-art" style="background-position:33.33333% 100%" aria-hidden="true"></span>';
   const y=[76,103,137][count];
   return `<span class="food-art compote" aria-hidden="true"><svg viewBox="0 0 200 200">
     <path fill="#422e29" fill-opacity=".47" stroke="#eddeae" stroke-opacity=".62" stroke-width="2" d="M62 28H138V44L160 74V153L151 174 130 186 100 190 70 186 49 174 40 153V74L62 44Z"/>
     <path fill="#b5d5c7" opacity=".23" d="M63 40L82 46 70 81 69 181 49 169 43 150 42 76ZM122 44L138 39 159 75 158 152 147 174 131 181 132 85Z"/>
     <ellipse cx="100" cy="161" rx="55" ry="25" fill="#38211d" stroke="#d6b486" stroke-width="3"/>
     <ellipse cx="100" cy="163" rx="43" ry="17" fill="#986346" stroke="#866453" stroke-width="3"/>
     ${count<3?`<path fill="#64041e" d="M43 ${y}H157V154L147 173 122 184H78L53 173 43 154Z"/>
     <ellipse cx="100" cy="${y}" rx="57" ry="15" fill="#c41c36" stroke="#f76646" stroke-width="2"/>`:''}
     ${count<4?fruit:''}
     ${count<3?`<path fill="#600222" opacity=".56" d="M43 ${y}Q100 ${y+32} 157 ${y}V154L147 173 122 184H78L53 173 43 154Z"/>`:''}
     <path fill="#f8e7bd" opacity=".28" d="M42 75L53 78 54 166 43 151ZM128 84L151 78 149 168 130 180ZM63 44L76 50 60 78 45 74Z"/>
     <path fill="#fff9dc" opacity=".78" d="M119 50L133 46 151 70 141 76ZM145 82L151 79 149 136 145 121ZM47 81L51 84 49 119ZM68 181L87 185 112 186 93 188Z"/>
     <path fill="none" stroke="#ecd2a7" stroke-opacity=".55" stroke-width="3" d="M60 33Q100 54 140 33M59 39Q100 61 141 39M42 74Q100 99 158 74"/>
     <ellipse cx="100" cy="26" rx="41" ry="15" fill="#482a23" stroke="#dfc395" stroke-width="5"/>
     <ellipse cx="100" cy="25" rx="35" ry="10" fill="#251613" stroke="#986c4a" stroke-width="2"/>
     <path fill="#fffbd8" d="M62 25L68 19 82 15 70 22 68 28ZM113 38L132 31 137 32 129 37Z"/>
   </svg></span>`;
 }
 function update(){
   document.querySelectorAll('[data-bite="9"]').forEach(b=>{
     b.innerHTML=jar();
     b.setAttribute('aria-label',['Банка компота','Осталось два стакана компота','Остался стакан компота','Вишни на дне','Открыть новую банку'][count]);
   });
 }
 function drink(button,choose){
   opened=true;
   if(count===4){count=0;update();return false}
   if(count===3){choose();return true}
   count++;
   RoomStats.add({glasses:1,jars:Number(count===3)});
   update();
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     drinkGlass(button);
   }
   if(count===3)setTimeout(choose,reduced?0:1050);
   return count===3;
 }
 function finish(button,berries){
   const jar=button.querySelector('.compote');
   const animate=berries&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(berries && count===3)RoomStats.add({cherries:1});
   count=berries?4:0;
   update();
   if(animate){
     jar.classList.add('eating');
     button.replaceChildren(jar);
     jar.addEventListener('animationend',e=>e.target.remove());
   }
   return berries?'Вишни съел. Теперь бы вытащить руку из банки.':'— Бабуль, а сколько ещё банок?\n— За какой год?';
 }
 return {jar,drink,finish};
})();
;
// timed-dish.js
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
;
// pineapple.js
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
;
// cake.js
const Cake=(()=>{
 const spots=[[46,37],[24,57],[73,65],[54,14],[10,36],[55,55],[88,79],[36,86]];
 const deskSpots=[[81,88],[91,99],[76,96],[84,98],[70,87],[96,100],[87,103],[97,76]];
 const stock=timedDish('winter-napoleon-v1',12,()=>({bites:0,crumbs:0,until:0}),
   d=>Number.isInteger(d.bites)&&d.bites>=0&&d.bites<=4&&Number.isInteger(d.crumbs)&&
     d.crumbs>=0&&d.crumbs<256&&(d.bites===4)===!!d.until,render);
 const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
 function plate({bites}=stock.read()){
   return `<span class="food-art napoleon" aria-hidden="true" style="--piece:${[1,.82,.64,.44,0][bites]}"><span class="porcelain"></span><span class="pastry"></span></span>`;
 }
 function crumbs(d,room=false){
   const piles=(room?deskSpots:spots).map(([x,y],i)=>{
     if(!(d.crumbs&(1<<i)))return '';
     const bits=Array.from({length:13},(_,n)=>{
       const angle=n*2.4+i,r=5+n*2.9;
       return `<i style="left:${50+r*Math.cos(angle)}%;top:${50+r*Math.sin(angle)*.8}%;rotate:${n*67+i*21}deg;width:${7+(n*7+i)%10}%"></i>`;
     }).join('');
     return `<button type="button" class="crumbs" data-pile="${i}" style="left:${x}%;top:${y}%" aria-label="Смахнуть крошки">${bits}</button>`;
   });
   return piles.join('');
 }
 function render(d,ready){
   const desk=document.getElementById('deskCrumbs');
   desk.querySelectorAll('.crumbs,.cleanup').forEach(el=>el.remove());
   desk.insertAdjacentHTML('beforeend',crumbs(d,true));
   document.querySelectorAll('.napoleon').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)b.querySelector('.napoleon').classList.add('restocked');
   });
   const spread=document.querySelector('#supper:not(.editing) .spread');
   if(!spread)return;
   spread.querySelectorAll('.crumbs,.cleanup').forEach(el=>el.remove());
   spread.insertAdjacentHTML('beforeend',crumbs(d));
   if(d.crumbs){
     const count=spread.querySelectorAll('.crumbs').length;
     spread.insertAdjacentHTML('beforeend',`<span class="cleanup" role="status">Смахни крошки · осталось ${count} из ${d.bites*2}</span>`);
   }
 }
 function take(button,show){
   stock.refresh();
   const d=stock.read();
   if(d.bites===4){
     if(d.crumbs)show('Сначала смахни все крошки со стола.');
     else if(student)show('Новый торт через '+stock.remaining(d)+'.');
     return false;
   }
   const start=button.getBoundingClientRect();
   const first=d.bites*2;
   d.crumbs|=3<<first;
   d.bites++;
   RoomStats.add({cake:1});
   if(d.bites===4)d.until=stock.deadline();
   stock.save(d);
   const spread=button.closest('.spread');
   if(motion()){
     const surface=spread||document.getElementById('deskCrumbs');
     for(const pile of surface.querySelectorAll('.crumbs')){
         if(+pile.dataset.pile<first)continue;
         const end=pile.getBoundingClientRect();
         const x=start.x+start.width/2-end.x-end.width/2,y=start.y+start.height/2-end.y-end.height/2;
         pile.animate([{translate:x+'px '+y+'px',scale:'.2'},{translate:x*.48+'px '+(y*.48-42)+'px',scale:'.8'},{translate:'0 0',scale:'1'}],{duration:520,easing:'ease-out'});
     }
     button.querySelector('.pastry').animate([{rotate:'-7deg'},{rotate:'4deg'},{rotate:'0deg'}],250);
   }
   if(d.bites===4)show('Нажми на крошки, чтобы смахнуть их со стола.');
   else if(!spread&&d.bites===1)show('Крошки можно смахнуть щелчком.');
   return d.bites===4;
 }
 function wipe(button){
   const d=stock.read(),bit=1<<Number(button.dataset.pile);
   if(!(d.crumbs&bit))return;
   const surface=button.parentElement;
   if(motion()){
     const cloth=document.createElement('span');
     cloth.className='napkin';
     cloth.style.left=button.style.left;
     cloth.style.top=button.style.top;
     button.parentElement.append(cloth);
     cloth.animate([{translate:'-90% -35%',rotate:'-18deg'},{translate:'-30% -60%',opacity:1},{translate:'0 -70%',opacity:0}],360).onfinish=()=>cloth.remove();
   }
   d.crumbs&=~bit;
   RoomStats.add({crumbs:1});
   stock.save(d);
   if(!d.crumbs){
     const msg=document.createElement('span');
     msg.className='cleanup';msg.role='status';
     msg.textContent=d.bites<4?'Чисто!':student&&d.until>Date.now()?'Чисто! Новый торт через '+stock.remaining(d)+'.':'Чисто! Можно подавать торт.';
     surface.append(msg);
     setTimeout(()=>msg.remove(),3500);
   }
 }
 return {plate,take,wipe,refresh:stock.refresh};
})();
;
// sausage.js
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
;
// herring.js
const Herring=(()=>{
 const labels=['Свёкла с яйцом','Морковь','Картофель','Селёдка','Пустая тарелка'];
 const stock=timedDish('winter-herring-v1',12,()=>({layer:0,until:0}),
   d=>Number.isInteger(d.layer)&&d.layer>=0&&d.layer<=4&&(d.layer===4)===!!d.until,render);
 function plate({layer}=stock.read()){
   return `<span aria-hidden="true" class="food-art herring" data-layer="${layer}" style="--col:${(layer-1)*100/3}%"></span>`;
 }
 function render(d,ready){
   document.querySelectorAll('.herring:not(.lifted)').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)b.querySelector('.herring').classList.add('restocked');
     if(!b.hasAttribute('data-bite'))return;
     b.title='Селёдка под шубой · '+labels[d.layer];
     b.setAttribute('aria-label',b.title);
   });
 }
 async function visit(button,reduced,notify){
   catBusy=true;
   try{
     // Only the animation still shows the fish. The outcome is already saved.
     button.querySelector('.herring').outerHTML=plate({layer:3});
     await raid(button,1,reduced,'herring',()=>render(stock.read()));
     notify('Ты съел шубу. Кот съел селёдку. Все довольны?');
   }finally{
     catBusy=false;
     stock.refresh();
   }
 }
 function take(button,notify){
   stock.refresh();
   const d=stock.read();
   if(d.layer===4){
     if(student)notify('Новая селёдка под шубой через '+stock.remaining(d)+'.');
     return false;
   }
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   const top=button.querySelector('.herring').cloneNode(false);
   const cat=d.layer===2&&Math.random()<catChance;
   d.layer=cat?4:d.layer+1;
   if(d.layer===4){
     d.until=stock.deadline();
     // Keep the plate empty until the cat is off the table in the preview.
     if(cat&&!student)d.until=Date.now()+(reduced?550:1620);
   }
   RoomStats.add(cat ? {herring:1,catVisits:1,catHerring:1} : {herring:1});
   stock.save(d);
   if(!reduced){
     top.classList.add('lifted');
     button.append(top);
     const base=getComputedStyle(top).translate;
     top.animate([{translate:base},{translate:'0 -15%',scale:'.94',offset:.5},{translate:'0 -42%',scale:'.65',opacity:0}],390).onfinish=()=>top.remove();
   }
   if(cat)visit(button,reduced,notify);
   else if(d.layer===3)notify('Закрой шубу, мне дует!');
   else if(d.layer===4)notify('Даже кот не успел.');
   return d.layer>=3;
 }
 return {plate,take,refresh:stock.refresh};
})();
;
// aspic.js
const Aspic=(()=>{
 const stock=timedDish('winter-aspic-v1',12,()=>({bites:0,until:0}),
   d=>Number.isInteger(d.bites)&&d.bites>=0&&d.bites<=4&&(d.bites===4)===!!d.until,update);
 const mustard='<span class="mustard"></span>';
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 function plate({bites}=stock.read()){
   return `<span class="food-art aspic" data-eaten="${bites}" aria-hidden="true">
     <span class="aspic-plate"></span>
     ${bites<4?'<span class="jelly"><span></span></span>':''}
     ${bites?mustard:''}
   </span>`;
 }
 function update(d,ready){
   document.querySelectorAll('.aspic').forEach(el=>{
     const parent=el.parentElement;
     el.outerHTML=plate(d);
     if(ready)parent.querySelector('.aspic').classList.add('restocked');
   });
 }
 function touch(button,done){
   if(reduced()){done();return}
   const jelly=button.querySelector('.jelly');
   jelly.getAnimations().forEach(a=>a.cancel());
   const frames=Array.from({length:81},(_,n)=>{
     const t=n/80,decay=Math.exp(-4.2*t);
     const sway=Math.sin(t*10*Math.PI)*decay;
     const squash=Math.sin(t*16*Math.PI)*decay;
     return {transform:`skewX(${sway*18}deg) scale(${1+squash*.16},${1-squash*.23})`};
   });
   jelly.animate(frames,1350).onfinish=done;
 }
 function eat(button,show){
   const d=stock.read();
   if(d.until){
     if(student)show('Новая порция холодца через '+stock.remaining(d)+'.');
     return;
   }
   const piece=button.querySelector('.jelly');
   const bites=++d.bites;
   RoomStats.add({aspic:1});
   if(bites===4)d.until=stock.deadline();
   stock.save(d);
   if(!reduced()){
     const dish=button.querySelector('.aspic');
     piece.classList.add('morsel');
     piece.dataset.cut=bites;
     dish.append(piece);
     piece.animate([{translate:'0 0'},{translate:'-4% -14%',rotate:'-6deg',offset:.55},{translate:'0 -42%',rotate:'10deg',opacity:0}],490).onfinish=()=>piece.remove();
     if(bites===1) dish.querySelector('.mustard').animate([{translate:'55% -35%',rotate:'15deg',opacity:0},{translate:'0 0',rotate:'0deg',opacity:1}],390);
   }
   if(bites===1)show('Теперь понятно, почему холодец дрожал. Он видел, сколько я положил горчицы.');
 }
 return {plate,touch,eat,started:()=>stock.read().bites>0,refresh:stock.refresh};
})();
;
// caviar.js
const Caviar=(()=>{
 const stock=timedDish('winter-caviar-v1',36,()=>({left:4,until:0}),
   d=>Number.isInteger(d.left)&&d.left>=0&&d.left<=4&&(d.left===0)===!!d.until,render);
 function tin({left}=stock.read()){
   return `<span class="food-art caviar" aria-hidden="true" data-left="${left}">
     ${left===4?'':'<span class="tin-base"></span><span class="roe"></span>'}
   </span>`;
 }
 function render(d,ready){
   document.querySelectorAll('.caviar').forEach(el=>{
     const b=el.parentElement;
     el.outerHTML=tin(d);
     if(ready)b.querySelector('.caviar').classList.add('restocked');
     if(!b.hasAttribute('data-bite'))return;
     b.title=d.left?'Красная икра · '+d.left+' из 4':'Осталась одна икринка';
     b.setAttribute('aria-label',b.title);
   });
 }
 function take(button,show){
   const d=stock.read();
   if(!d.left){
     if(student)show('Эта икринка на утро! Новая банка через '+stock.remaining(d)+'.');
     return false;
   }
   d.left--;
   RoomStats.add({caviar:1});
   if(!d.left)d.until=stock.deadline();
   stock.save(d);
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     button.querySelector('.roe-spoon')?.remove();
     button.insertAdjacentHTML('beforeend','<span aria-hidden="true" class="roe-spoon"></span>');
     const spoon=button.lastElementChild;
     spoon.onanimationend=()=>spoon.remove();
   }
   if(!d.left)setTimeout(()=>show('— Ты же обещал оставить икру на утро!\n— Оставил. Вон она, у бортика.'),reduced?0:680);
   return true;
 }
 return {tin,take,refresh:stock.refresh};
})();
;
// mandarin.js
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
;
// supper.js
const Supper=(()=>{
 const box=document.getElementById('supper'),desk=document.getElementById('deskFood');
 const foods=[
   ['Оливье','Миска опять полная! Сколько же мы его нарезали?',1],
   ['Банка ананасов','',.76],
   ['Бутерброды со шпротами','',1.03],
   ['Селёдка под шубой','',1.04],
   ['Шоколадные конфеты','',.87],
   ['Холодец','',1.03],
   ['Красная икра','',.67],
   ['Нарезка колбасы','',1.01],
   ['Торт «Наполеон»','',.88],
   ['Банка компота','На дне остались вишни.',1.03],
   ['Мандарины','',.94]
 ];
 const storage='winter-supper-v1';
 let state={places:[3,4,5,6,7,8,9,0,10,1,2],away:[],found:[]};
 try{
   const s=JSON.parse(roomStore.getItem(storage));
   if(s?.places?.length===10&&!s.places.includes(10))s.places.push(10);
   if(s?.places?.length===foods.length&&foods.every((_,i)=>s.places.includes(i))&&Array.isArray(s.away)&&Array.isArray(s.found))state=s;
 }catch{}
 const save=()=>{try{roomStore.setItem(storage,JSON.stringify(state))}catch{}};
 let score=0,slot=-1,editing=false,undo=null,timer,remarkId=0;
 const threshold=i=>10*i+2;
 const inRoom=()=>document.getElementById('room').classList.contains('intro');
 const available=i=>inRoom() ? Intro.hasFood(i) : i===10||(i>=0&&i<10&&score>=threshold(i));
 function placeDish(i){
   const old=state.places.indexOf(i);
   const edge=i===10?8:[9,7,8][i%3];
   [state.places[old],state.places[edge]]=[state.places[edge],i];
   state.away=state.away.filter(a=>a!==i);
   save();
 }
 const placed=i=>available(i)&&!state.away.includes(i);
 const dishAt=s=>placed(state.places[s])?state.places[s]:-1;
 const name=i=>foods[i]?.[0]||'Свободное место';
 const art=i=>`<span class="food-art" style="background-position:${i%4*100/3}% ${Math.floor(i/4)*50}%" aria-hidden="true"></span>`;
 function serving(i){
   if(i===0)return Olivier.bowl();
   if(i===1)return Pineapple.can();
   if(i===2)return Sprats.plate();
   if(i===3)return Herring.plate();
   if(i===4)return Candy.bowl();
   if(i===5)return Aspic.plate();
   if(i===6)return Caviar.tin();
   if(i===7)return Sausage.plate();
   if(i===8)return Cake.plate();
   if(i===9)return Compote.jar();
   return i===10?Mandarin.fruit():art(i);
 }
 const size=i=>`--size:${foods[i]?.[2]||1};--flat:${[2,3,5,7].includes(i)?.79:.96}`;
 // Eight settings at the back and three along the front edge facing the room.
 const front=[7,8,9];
 // Relative width, base of the object in its sprite cell, and contact shadow width.
 const profiles=[[1,.94,.52],[.84,.94,.62],[1.1,.87,.83],[1.06,.91,.75],
   [.9,.86,.44],[1.04,.75,.82],[.65,.76,.73],[1.06,.75,.86],
   [.88,.77,.78],[1.02,.86,.54],[.98,.9,.78]];
 const places=[[21,26],[42,20],[62,22],[80,29],[13,53],[36,50],[68,49],[24,76],[49,75],[74,77],[88,57]];
 function reward(i){return [name(i),'Выбери место в переднем ряду, чтобы блюдо было видно из комнаты.',art(i)]}
 function draw(n){
   score=n;
   desk.innerHTML=front.map(s=>{
     const i=dishAt(s);
     if(i<0)return '';
     const [width,base,shadow]=profiles[i];
     return `<button data-bite="${i}" data-edge="${s}" style="--size:${width};--base:${(1-base)*100}%;--foot:${shadow*100}%" aria-label="${name(i)}">${serving(i)}</button>`;
   }).join('');
 }
 function place(s){
   const i=dishAt(s),[x,y]=places[s];
   if(!editing&&i<0)return '';
   const attrs=editing?`data-place="${s}" aria-pressed="${s===slot}"`:`data-bite="${i}"`;
   const label=editing?(front.includes(s)?'Передний ряд '+(s-6):'Стол '+(s+1))+', ':'';
   return `<button class="setting ${i<0?'vacant':''}" style="left:${x}%;top:${y}%;${size(i)};--shade:${.84+x*.0025}" ${attrs} title="${name(i)}" aria-label="${label+name(i)}">${i<0?'＋':serving(i)}</button>`;
 }
 let positionRemark=null;
 window.addEventListener('resize',()=>positionRemark?.());
 function dismiss(){
   positionRemark=null;
   remarkId++;
   clearTimeout(timer);
   document.querySelectorAll('.remark').forEach(b=>b.hidden=true);
 }
 function comment(button){
   const i=+button.dataset.bite;
   const closeUp=box.open;
   if((closeUp&&editing)||!placed(i))return;
   if(i===0&&Olivier.empty())return;
   const plate=i===7?Sausage:i===2?Sprats:null;
   if((plate||i===3)&&catBusy)return;
   dismiss();
   const current=remarkId;
   function found(){
     if(!state.found.includes(i)){state.found.push(i);save()}
   }
   if(i===5){
     const eat=()=>Aspic.eat(button,text=>remark(button,text));
     if(Aspic.started())return eat();
     remark(button,'Холодец',[
       ['Достать горчицу',()=>{found();eat()}],
       ['Дотронуться',()=>{
         found();
         const id=remarkId;
         Aspic.touch(button,()=>{
           if(id===remarkId&&button.isConnected&&box.open===closeUp)remark(button,'еще посидит');
         });
       }]
     ]);
     return;
   }
   if(i===6){
     if(Caviar.take(button,text=>{
       if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
     }))found();
     return;
   }
   if(i===3&&!Herring.take(button,text=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
   }))return;
   if(i===8&&!Cake.take(button,text=>remark(button,text)))return;
   if(i===1&&!Pineapple.take(button,(text,choices)=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text,choices);
   }))return;
   if(plate){
     plate.take(button,text=>{
       if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
     });
   }
   if(i===9&&!Compote.drink(button,()=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,foods[i][1],[
       ['Открыть новую банку',()=>remark(button,Compote.finish(button,false))],
       ['Съесть ягоды',()=>remark(button,Compote.finish(button,true))]
     ]);
   }))return;
   if(i===0&&!Olivier.eat(button,()=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,foods[i][1]);
   }))return;
   if(i===4){
     Candy.take(button,found);
     return;
   }
   if(i===10&&!Mandarin.take(button,(text,choices)=>remark(button,text,choices)))return;
   found();
   if(foods[i][1]&&i!==0&&i!==9)remark(button,foods[i][1]);
 }
 function remark(button,text,choice=false){
   const closeUp=box.open,i=+button.dataset.bite;
   const surface=closeUp?box.querySelector('.spread'):document.getElementById('room');
   const bubble=surface.querySelector('.remark');
   bubble.hidden=false;bubble.textContent=text;
   if(choice){
     const actions=document.createElement('div');
     actions.className='food-actions';
     for(const [label,choose] of choice){
       const action=document.createElement('button');
       action.textContent=label;
       action.onclick=e=>{
         e.stopPropagation();
         dismiss();
         button.focus({preventScroll:true});
         choose();
       };
       actions.append(action);
     }
     bubble.append(actions);
   }else if(!closeUp){
     const link=document.createElement('button');
     link.dataset.go='table';link.textContent='К столу →';
     bubble.append(link);
   }
   positionRemark=()=>{
     const bounds=surface.getBoundingClientRect(),b=button.getBoundingClientRect();
     bubble.style.left=Math.max(6,Math.min(bounds.width-bubble.offsetWidth-6,b.left-bounds.left+(b.width-bubble.offsetWidth)/2))+'px';
     const above=b.top-bounds.top-bubble.offsetHeight-6;
     bubble.style.top=(above>0?above:Math.min(bounds.height-bubble.offsetHeight-4,b.bottom-bounds.top+5))+'px';
   };
   positionRemark();
   if(choice){bubble.querySelector('button').focus({preventScroll:true});return}
   timer=setTimeout(dismiss,closeUp?4200:6500);
   if(![0,1,3,5,6].includes(i)&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
     const target=button.querySelector('.food-art');
     target?.animate([0,1,-1,.6,-.4,0].map(k=>({translate:k+'px '+(-Math.abs(k)*3)+'px',rotate:k*3+'deg'})),{duration:460});
   }
 }
 function render(){
   dismiss();
   const i=dishAt(slot),count=state.places.filter(available).length;
   const hint=!inRoom()&&count===1&&slot<0?'Мандарин уже доступен. Реши две задачи, чтобы открыть оливье.':slot<0?'Выбери место на столе, затем блюдо.':'Выбери блюдо внизу. Если оно уже стоит на столе, блюда поменяются местами.';
   box.classList.toggle('editing',editing);
   box.innerHTML=`<div class="spread">
     ${places.map((_,s)=>place(s)).join('')}
     ${editing?'<div class="edge-label">Эти три места видны из комнаты</div>':'<div class="remark" role="status" hidden></div>'}
    </div>
    ${editing?`<section class="pantry">
     <div class="line"><small>РАССТАНОВКА　/　${count} ИЗ 11</small><button class="dark" data-finish>Готово</button></div>
     <h2>${slot<0?'Новогодний стол':name(i)}</h2>
     <p role="status">${hint}</p>
     <div class="cupboard">${foods.map(([label],j)=>inRoom()&&!available(j)?'':`<button data-food="${j}" aria-pressed="${j===i}" title="${label}" aria-label="${label}${available(j)?'':', нужно решений '+threshold(j)}" class="${available(j)?'':'locked'}">${art(j)}<b>${available(j)?placed(j)?'✓':'':threshold(j)}</b></button>`).join('')}</div>
     <div class="actions">
       <button data-away ${i>=0?'':'disabled'}>Убрать</button>
       <button data-lay ${!state.away.some(available)?'disabled':''}>Поставить всё</button>
       <button data-undo ${undo?'':'disabled'}>Отменить</button>
     </div>
     <div class="line supper-links">${inRoom()?'':'<button data-book>К наградам</button>'}<button data-close>В комнату →</button></div>
    </section>`:`<div class="supper-bar"><button data-close>← Комната</button><button data-edit>Расставить блюда</button></div>`}
   `;
   draw(score);
   Pineapple.refresh();
   Cake.refresh();
   Herring.refresh();
   Aspic.refresh();
   Caviar.refresh();
 }
 function change(fn){
   undo={places:[...state.places],away:[...state.away]};fn();save();
   RoomStats.add({tableChanges:1});
 }
 document.getElementById('room').addEventListener('click',e=>{
   const pile=e.target.closest('[data-pile]');
   if(pile){dismiss();return Cake.wipe(pile)}
   const b=e.target.closest('[data-bite]');
   if(b)comment(b);else dismiss();
 });
 box.onclick=e=>{
   const b=e.target.closest('button');
   if(!b){dismiss();return}
   const d=b.dataset;
   if('pile'in d){dismiss();return Cake.wipe(b)}
   if('bite'in d)return comment(b);
   if('close'in d)return box.close();
   if('edit'in d||'finish'in d){
     editing='edit'in d;slot=-1;render();box.scrollTop=0;
     return;
   }
   if('book'in d){box.close();return map(slot>=0&&state.places[slot]!==10?threshold(state.places[slot]):Math.min(score+1,100))}
   if('place'in d)slot=+d.place;
   if('food'in d){
     const i=+d.food;
     if(!available(i)){box.close();return map(threshold(i))}
     if(slot<0){box.querySelector('[role=status]').textContent='Сначала выбери место на столе.';return}
     change(()=>{
       const other=state.places.indexOf(i);
       state.places[other]=state.places[slot];state.places[slot]=i;
       state.away=state.away.filter(a=>a!==i);
     });
   }
   if('away'in d)change(()=>state.away.push(state.places[slot]));
   if('lay'in d)change(()=>state.away=state.away.filter(i=>!available(i)));
   if('undo'in d&&undo){Object.assign(state,undo);undo=null;save()}
   const a=b.getAttributeNames().find(n=>n.startsWith('data-'));
   render();
   box.querySelector('['+a+'="'+b.getAttribute(a)+'"]')?.focus({preventScroll:true});
 };
 function open(n,from){
   score=n;undo=null;slot=-1;editing=from.startsWith('dish');
   if(editing)slot=state.places.indexOf(+from.slice(4));
   render();box.showModal();box.scrollTop=0;
 }
 box.onclose=dismiss;
 return {open,draw,reward,placeDish};
})();
;
// tv-films.js
// First option is the key. Both questions and options are shuffled per episode.
const tvFilms=[
 {id:'home',title:'Один дома',year:1990,questions:[
 ['В какой город Маккаллистеры летят на Рождество?','Париж','Лондон','Нью-Йорк'],
 ['Из-за какой еды Кевин ссорится с Баззом перед поездкой?','Пиццы с сыром','Мороженого','Макарон с сыром'],
 ['Куда мама отправляет Кевина спать после ссоры?','На чердак','В подвал','В комнату Базза'],
 ['Почему утром вся семья проспала?','Ночью отключалось электричество','Кевин переставил часы','Все перепутали часовые пояса'],
 ['Кого при подсчёте детей принимают за Кевина?','Соседского мальчика','Двоюродного брата','Мальчика из аэропорта'],
 ['Когда мама понимает, что забыла Кевина?','Во время полёта','У стойки регистрации','В парижском такси'],
 ['Что Кевин случайно уносит из магазина, испугавшись соседа?','Зубную щётку','Ёлочную игрушку','Зубную пасту'],
 ['Какой питомец живёт в комнате Базза?','Паук','Игуана','Хомяк'],
 ['Зачем сосед Марли приходит в церковь в канун Рождества?','Послушать, как поёт внучка','Встретить сына с поезда','Найти пропавшего Кевина'],
 ['С кем мама Кевина добирается из Скрэнтона до Чикаго?','С музыкантами, играющими польку','С хоккейной командой','С гастролирующим цирком']
 ]},
 {id:'diamond',title:'Бриллиантовая рука',year:1969,questions:[
 ['Кем работает Семён Семёнович Горбунков?','Экономистом','Геологом','Зубным врачом'],
 ['Как называется теплоход, на котором Горбунков едет за границу?','«Михаил Светлов»','«Александр Невский»','«Михаил Лермонтов»'],
 ['Кто делит с Горбунковым каюту?','Геша Козодоев','Лёлик','Михаил Иванович'],
 ['В каком городе Горбунков получает гипс?','В Стамбуле','В Афинах','В Неаполе'],
 ['На чём поскользнулся Горбунков?','На арбузной корке','На банановой кожуре','На куске мыла'],
 ['Вывеску какого заведения ищет Геша в Стамбуле?','Аптеки','Парикмахерской','Ювелирного магазина'],
 ['Кому Горбунков рассказывает о случившемся, вернувшись на теплоход?','Капитану','Судовому врачу','Радисту'],
 ['За кого выдаёт себя сотрудник милиции, встречающий Горбункова в порту?','За таксиста','За носильщика','За экскурсовода'],
 ['Куда Геша приглашает Горбункова, чтобы вдали от людей снять с него гипс?','На рыбалку','На охоту','На дачу'],
 ['О ком поёт Горбунков в ресторане?','О зайцах','О медведях','О моряках']
 ]},
 {id:'narnia',title:'Хроники Нарнии. Лев, колдунья и волшебный шкаф',year:2005,questions:[
 ['Из какого города детей эвакуируют в начале фильма?','Из Лондона','Из Оксфорда','Из Эдинбурга'],
 ['Во что играют дети, когда Люси впервые попадает в Нарнию?','В прятки','В крикет','В жмурки'],
 ['Что светится среди деревьев недалеко от входа в Нарнию?','Уличный фонарь','Окно домика','Маяк'],
 ['Кого Люси встречает у фонаря?','Фавна','Бобра','Гнома'],
 ['Кто из детей попадает в Нарнию вторым?','Эдмунд','Питер','Сьюзен'],
 ['Какую сладость Белая колдунья предлагает Эдмунду?','Рахат-лукумом','Мармеладом','Имбирным печеньем'],
 ['Почему все четверо прячутся в шкафу?','Они разбили окно','Их напугала гроза','Они потеряли ключ от комнаты'],
 ['Кто рассказывает детям об Аслане у себя дома за ужином?','Бобры','Лисы','Барсуки'],
 ['Что Белая колдунья делает с пленниками во дворе замка?','Превращает в камень','Заковывает в лёд','Превращает в деревья'],
 ['За каким животным повзрослевшие дети отправляются на охоту перед возвращением домой?','За белым оленем','За белым волком','За золотым львом']
 ]},
 {id:'irony',title:'Ирония судьбы, или С лёгким паром!',year:1975,questions:[
 ['С кем Женя собирался встретить Новый год до похода в баню?','С Галей','С Надей','С мамой и Павлом'],
 ['Кто из друзей должен был лететь к жене в Ленинград?','Павел','Миша','Саша'],
 ['Где друзья по традиции встречаются 31 декабря?','В бане','В ресторане','На катке'],
 ['Кем работает Женя Лукашин?','Хирургом','Терапевтом','Стоматологом'],
 ['Какую улицу Женя называет водителю такси?','3-ю улицу Строителей','2-ю Парковую улицу','1-ю улицу Строителей'],
 ['Какой номер у квартиры, куда попадает Женя?','12','25','32'],
 ['Как Женя открывает дверь чужой квартиры?','Своим ключом','Ключом из-под коврика','Ему открывает соседка'],
 ['Что Женя показывает Наде, чтобы доказать, где он живёт?','Паспорт','Авиабилет','Квитанцию за квартиру'],
 ['Кто приходит к Наде, пока она пытается разобраться, откуда взялся Женя?','Ипполит','Павел','Михаил'],
 ['В чём Ипполит встаёт под душ?','В пальто и шапке','В халате','В свитере и тапочках']
 ]},
 {id:'ivan',title:'Иван Васильевич меняет профессию',year:1973,questions:[
 ['Какая фамилия у изобретателя машины времени?','Тимофеев','Шпак','Якин'],
 ['Кем работает Бунша?','Управдомом','Директором магазина','Главным инженером'],
 ['Чем занимается сосед Шурика Шпак?','Лечит зубы','Снимает кино','Ремонтирует телевизоры'],
 ['Кто оказывается в квартире Шпака, когда исчезает стена?','Жорж Милославский','Режиссёр Якин','Ульяна Андреевна'],
 ['Какой царь попадает в московскую квартиру?','Иван Грозный','Пётр Первый','Борис Годунов'],
 ['Кого Милославский уговаривает выдать себя за царя?','Буншу','Шурика','Шпака'],
 ['Куда, по словам Зины, она уезжает с Якиным?','В Гагры','В Ялту','В Сочи'],
 ['Какую икру объявляют заморской на царском пиру?','Баклажанную','Кабачковую','Щучью'],
 ['Что просит подписать Шпак, приняв царя за управдома?','Список украденных вещей','Заявку на ремонт лифта','Жалобу на Шурика'],
 ['Кому милиционеры показывают обоих Иванов Васильевичей для опознания?','Ульяне Андреевне','Зине','Шпаку']
 ]},
 {id:'stone',title:'Гарри Поттер и философский камень',year:2001,questions:[
 ['Где спит Гарри в начале фильма?','В чулане под лестницей','На чердаке','В комнате Дадли'],
 ['С кем Гарри неожиданно заговаривает в зоопарке?','Со змеёй','С совой','С тигром'],
 ['Кто лично приносит Гарри письмо в дом на скале?','Хагрид','Макгонагалл','Дамблдор'],
 ['В каком банке хранится наследство Гарри?','«Гринготтс»','«Олливандер»','«Флориш и Блоттс»'],
 ['С какой платформы уходит поезд в Хогвартс?','9¾','9½','10¼'],
 ['Что Гарри ловит на первом уроке полётов?','Напоминалку Невилла','Золотой снитч','Письмо из дома'],
 ['Кого Гарри и Рон спасают от тролля?','Гермиону','Джинни','Лаванду'],
 ['Что Гарри получает на Рождество в анонимном свёртке?','Мантию-невидимку','Метлу','Волшебную палочку'],
 ['Кого Гарри видит рядом с собой, впервые заглянув в зеркало Еиналеж?','Родителей','Друзей','Дурслей'],
 ['Какая игра помогает Рону провести друзей к камню?','Шахматы','Квиддич','Карты']
 ]}
];
;
// tv-extra.js
for (const film of [
  {
    "id": "diamond",
    "title": "Бриллиантовая рука",
    "year": 1969,
    "questions": [
      [
        "Кем работает Семён Семёнович Горбунков?",
        "Экономистом",
        "Геологом",
        "Зубным врачом"
      ],
      [
        "Кто делит с Горбунковым каюту на теплоходе?",
        "Геша Козодоев",
        "Лёлик",
        "Михаил Иванович"
      ],
      [
        "Как называется теплоход, на котором Горбунков отправился в круиз?",
        "«Михаил Светлов»",
        "«Александр Невский»",
        "«Михаил Лермонтов»",
        {
          "type": "image",
          "src": "tv-packs/diamond/media/q03.jpg",
          "alt": "Белый борт теплохода, на котором крупными буквами написано название.",
          "fallback": "Без картинки: на белом борту теплохода крупно написано его название – имя и фамилия поэта-песенника.",
          "when": "answer"
        }
      ],
      [
        "Кому Горбунков рассказывает о случившемся, вернувшись на теплоход?",
        "Капитану",
        "Судовому врачу",
        "Радисту"
      ],
      [
        "О ком поёт Горбунков в ресторане?",
        "О зайцах",
        "О медведях",
        "О моряках",
        {
          "type": "audio",
          "src": "tv-packs/diamond/media/q05.mp3",
          "alt": "Отрывок песни в исполнении Горбункова со сцены ресторана под аккомпанемент оркестра.",
          "fallback": "Без звука: Горбунков поёт со сцены ресторана песню о зверях, которые в тёмно-синем лесу косят трын-траву.",
          "when": "answer"
        }
      ],
      [
        "На чём поскользнулся Горбунков?",
        "На арбузной корке",
        "На банановой кожуре",
        "На куске мыла",
        {
          "type": "image",
          "src": "tv-packs/diamond/media/q06.jpg",
          "alt": "На серой мостовой лежат два ломтя ягоды с красной мякотью и зелёной коркой.",
          "fallback": "Без картинки: на мостовой перед аптекой лежат остатки большой полосатой ягоды.",
          "when": "answer"
        }
      ],
      [
        "Куда Геннадий Петрович приглашает Горбункова?",
        "На рыбалку",
        "На охоту в лес",
        "На дачу за город",
        {
          "type": "video",
          "src": "tv-packs/diamond/media/q07.mp4",
          "alt": "За столиком у моря Козодоев оживлённо говорит с Горбунковым.",
          "fallback": "Без видео: Козодоев зовёт Горбункова на Чёрные камни, взять лодку и провести там вечер.",
          "when": "answer"
        }
      ],
      [
        "Куда, по словам соседки, наши люди не ездят на такси?",
        "В булочную",
        "На городской рынок",
        "В кино",
        {
          "type": "video",
          "src": "tv-packs/diamond/media/q08.mp4",
          "alt": "Соседка на скамейке у дома говорит, глядя вслед уходящему Горбункову.",
          "fallback": "Без видео: соседка на скамейке у подъезда говорит, что люди вроде них не ездят на такси за хлебом.",
          "when": "answer"
        }
      ],
      [
        "За кого выдаёт себя сотрудник милиции, встречающий Горбункова в порту?",
        "За таксиста",
        "За носильщика",
        "За экскурсовода"
      ],
      [
        "Вывеску какого заведения ищет Геша в заграничном городе?",
        "Аптеки",
        "Парикмахерской",
        "Ювелирного магазина"
      ]
    ]
  },
  {
    "id": "dzhentlmeny-udachi",
    "title": "Джентльмены удачи",
    "year": 1971,
    "questions": [
      [
        "Почему заведующего детским садом Евгения Трошкина отправляют в колонию?",
        "Он внешне похож на главаря по кличке Доцент",
        "Он участвовал в краже шлема",
        "Он отказался вернуть найденный клад"
      ],
      [
        "Какой предмет похитили из археологической экспедиции в начале фильма?",
        "Золотой шлем",
        "Золотая корона",
        "Золотая маска",
        {
          "type": "image",
          "src": "tv-packs/dzhentlmeny-udachi/media/q02.jpg",
          "alt": "Человек держит в руках чёрно-белую фотографию старинного металлического шлема с гребнем; на столе стоят телефон и пишущая машинка",
          "fallback": "Без картинки: в кабинете милиции показывают фотографию похищенной реликвии – старинного боевого головного убора из чистого золота.",
          "when": "answer"
        }
      ],
      [
        "Какой срок получил настоящий Доцент?",
        "8 лет",
        "4 года",
        "12 лет"
      ],
      [
        "Какой присказкой Доцент сопровождает совет ходить лошадью?",
        "Век воли не видать",
        "Век свободы не видать",
        "Век удачи не видать",
        {
          "type": "video",
          "src": "tv-packs/dzhentlmeny-udachi/media/q04.mp4",
          "alt": "Доцент, Федя и Хмырь за шахматной доской; Доцент подсказывает ход",
          "fallback": "Без видео: герои играют в шахматы. Доцент советует Феде ходить лошадью и добавляет присказку о том, что воли ему не видать.",
          "when": "answer"
        }
      ],
      [
        "Какую фразу произносит Василий Алибабаевич, приглашая всех к столу?",
        "Кушать подано! Садитесь жрать, пожалуйста",
        "Прошу к столу! Угощайтесь, пожалуйста",
        "Обед готов! Садитесь есть, пожалуйста",
        {
          "type": "audio",
          "src": "tv-packs/dzhentlmeny-udachi/media/q05.mp3",
          "alt": "Звук из комнаты: Василий Алибабаевич приглашает всех к столу, затем звучит одобрительный возглас",
          "fallback": "Без звука: увидев на столе обед, Василий Алибабаевич объявляет, что еда готова, и простовато приглашает всех садиться за стол.",
          "when": "answer"
        }
      ],
      [
        "Кого в фильме называют Косым?",
        "Федю Ермакова",
        "Гаврилу Петровича Шереметьева",
        "Василия Алибабаевича"
      ],
      [
        "Кем наряжается Трошкин, чтобы поздравить своих подопечных с Новым годом?",
        "Дедом Морозом",
        "Снегурочкой",
        "Петрушкой",
        {
          "type": "image",
          "src": "tv-packs/dzhentlmeny-udachi/media/q07.jpg",
          "alt": "Трошкин в маске Деда Мороза и с белой бородой входит в дверь; на голове у него синяя шапочка",
          "fallback": "Без картинки: в новогоднюю ночь Трошкин входит к своим подопечным с белой бородой, маской и красной шапкой, чтобы вручить подарки.",
          "when": "answer"
        }
      ],
      [
        "Какое из правил вводит Трошкин для своих подопечных?",
        "Не пользоваться жаргоном и кличками",
        "Носить милицейскую форму",
        "Не выходить из дома после восьми"
      ],
      [
        "Какое слово произносит Хмырь после слов «Украл, выпил – в тюрьму»?",
        "Романтика",
        "Свобода",
        "Сказка",
        {
          "type": "video",
          "src": "tv-packs/dzhentlmeny-udachi/media/q09.mp4",
          "alt": "Хмырь и Доцент сидят в комнате; Хмырь с усмешкой говорит о воровской жизни",
          "fallback": "Без видео: Хмырь с усмешкой перечисляет, что ждёт вора: «украл, выпил – в тюрьму», и горько называет такую жизнь одним словом.",
          "when": "answer"
        }
      ],
      [
        "Где в финале герои догадываются искать похищенный шлем?",
        "В проруби в Малаховке",
        "В стоге сена под Москвой",
        "В гардеробе концертного зала"
      ]
    ]
  },
  {
    "id": "grinch-2000",
    "title": "Гринч – похититель Рождества",
    "year": 2000,
    "questions": [
      [
        "Где живёт Гринч?",
        "В пещере на горе над Ктоградом",
        "В подвале городской ратуши",
        "В домике на окраине Ктограда"
      ],
      [
        "Почему Гринч ненавидит Рождество?",
        "В детстве над ним смеялись",
        "Ему запретили праздновать",
        "У него украли подарки"
      ],
      [
        "Кто приносит Гринчу приглашение на праздник?",
        "Синди Лу",
        "Марта Мэй",
        "Кларнелла",
        {
          "type": "image",
          "src": "tv-packs/grinch-2000/media/q03.jpg",
          "alt": "Девочка в красной шубе с белой опушкой улыбается и протягивает Гринчу зелёный конверт",
          "fallback": "Без картинки: в пещеру к Гринчу поднимается маленькая жительница Ктограда и приносит приглашение на городской праздник.",
          "when": "answer"
        }
      ],
      [
        "Что мэр дарит Гринчу на празднике?",
        "Электрическую бритву",
        "Коробку конфет",
        "Тёплый шарф"
      ],
      [
        "Кому мэр делает предложение прямо на празднике?",
        "Марте Мэй",
        "Синди Лу",
        "Кларнелле"
      ],
      [
        "Что Гринч делает с городской ёлкой на празднике?",
        "Поджигает её",
        "Уносит её с собой",
        "Наряжает её",
        {
          "type": "video",
          "src": "tv-packs/grinch-2000/media/q06.mp4",
          "alt": "Гринч с факелом у главной ёлки Ктограда, вокруг суетятся жители",
          "fallback": "Без видео: на городском празднике Гринч хватает факел и подходит к главной ёлке Ктограда.",
          "when": "answer"
        }
      ],
      [
        "Что Гринч решает сделать, вернувшись на гору после праздника?",
        "Отменить Рождество",
        "Помириться с мэром",
        "Уехать из Ктограда",
        {
          "type": "audio",
          "src": "tv-packs/grinch-2000/media/q07.mp3",
          "alt": "Голос Гринча на горе: он говорит о Рождестве",
          "fallback": "Без звука: вернувшись на гору после праздника, Гринч вслух размышляет, как поступить с Рождеством, и обращается к Максу.",
          "when": "answer"
        }
      ],
      [
        "Кто помогает Гринчу украсть Рождество?",
        "Пёс Макс",
        "Синди Лу",
        "Марта Мэй",
        {
          "type": "image",
          "src": "tv-packs/grinch-2000/media/q08.jpg",
          "alt": "Гринч в красном костюме Санта-Клауса идёт по пещере, рядом собака с привязанными оленьими рогами",
          "fallback": "Без картинки: в ночь кражи рядом с Гринчем его верный питомец, которого он нарядил оленем.",
          "when": "answer"
        }
      ],
      [
        "Что Гринч делает с санями, полными подарков, вместо того чтобы сбросить их в пропасть?",
        "Удерживает и поднимает их",
        "Сбрасывает мешок вниз",
        "Ломает сани на части",
        {
          "type": "video",
          "src": "tv-packs/grinch-2000/media/q09.mp4",
          "alt": "Гринч на краю утёса поднимает над головой сани с мешком подарков",
          "fallback": "Без видео: на краю пропасти Гринч уже готов столкнуть сани с поклажей вниз, но слышит пение жителей и меняет намерение.",
          "when": "answer"
        }
      ],
      [
        "Что, по словам рассказчика в финале, Гринч сделал с похищенными подарками?",
        "Вернул жителям",
        "Сжёг в пещере",
        "Утопил в реке"
      ]
    ]
  },
  {
    "id": "harry-azkaban",
    "title": "Гарри Поттер и узник Азкабана",
    "year": 2004,
    "questions": [
      [
        "Что Гарри сделал с тётей Мардж после её оскорблений в адрес его родителей?",
        "Надул её",
        "Превратил её в жабу",
        "Стёр ей память"
      ],
      [
        "Кем приходится Сириус Блэк Гарри Поттеру?",
        "Крёстным отцом",
        "Дядей",
        "Старшим братом"
      ],
      [
        "Какое существо ранило Драко Малфоя на первом уроке Хагрида?",
        "Гиппогриф",
        "Грифон",
        "Кентавр",
        {
          "type": "image",
          "src": "tv-packs/harry-azkaban/media/q03.jpg",
          "alt": "Гиппогриф с серым оперением и орлиным клювом протягивает голову к руке Гарри на опушке леса",
          "fallback": "Без картинки: у существа голова и передние лапы орла, а туловище и задние ноги лошади; Гарри заслужил его доверие поклоном.",
          "when": "answer"
        }
      ],
      [
        "Кто из героев оказался оборотнем?",
        "Римус Люпин",
        "Сириус Блэк",
        "Питер Петтигрю"
      ],
      [
        "Кем на самом деле оказалась крыса Рона по кличке Короста?",
        "Питером Петтигрю",
        "Сириусом Блэком",
        "Барти Краучем-младшим",
        {
          "type": "audio",
          "src": "tv-packs/harry-azkaban/media/q05.mp3",
          "alt": "Отрывок разговора в Визжащей хижине о настоящем имени крысы Рона",
          "fallback": "Без звука: в Визжащей хижине Люпин и Сириус объясняют, что крыса Рона – незарегистрированный анимаг, которого считали погибшим двенадцать лет назад.",
          "when": "answer"
        }
      ],
      [
        "На чём Гарри уезжает от дома Дурслей после ссоры с тётей Мардж?",
        "На автобусе «Рыцарь»",
        "На поезде «Хогвартс-экспресс»",
        "На летающем мотоцикле",
        {
          "type": "image",
          "src": "tv-packs/harry-azkaban/media/q06.jpg",
          "alt": "Трёхэтажный фиолетовый автобус с горящими окнами стоит на ночной улице, рядом с ним Гарри с чемоданом",
          "fallback": "Без картинки: Гарри голосует на пустой ночной улице, и перед ним останавливается трёхэтажный фиолетовый автобус; кондуктор называет его аварийным транспортом для волшебников.",
          "when": "answer"
        }
      ],
      [
        "Какой зверь появляется из палочки Гарри, когда он отгоняет дементоров у озера?",
        "Олень",
        "Волк",
        "Большой пёс",
        {
          "type": "video",
          "src": "tv-packs/harry-azkaban/media/q07.mp4",
          "alt": "Гарри на берегу озера поднимает палочку, и над водой вырастает сияющий серебристый зверь с ветвистыми рогами",
          "fallback": "Без видео: у озера Гарри вспоминает счастливый момент и вызывает Патронуса; серебристый зверь с ветвистыми рогами разгоняет дементоров.",
          "when": "answer"
        }
      ],
      [
        "Какой предмет помогает Гермионе и Гарри вернуться в прошлое?",
        "Маховик времени",
        "Оборотное зелье",
        "Мантия-невидимка",
        {
          "type": "video",
          "src": "tv-packs/harry-azkaban/media/q08.mp4",
          "alt": "Крупный план: Гермиона держит цепочку с круглым медальоном в форме песочных часов; вокруг неё всё приходит в движение",
          "fallback": "Без видео: Дамблдор говорит Гермионе, что трёх оборотов достаточно, и она достаёт с шеи цепочку с круглым медальоном.",
          "when": "answer"
        }
      ],
      [
        "В облике какого животного Сириус Блэк утаскивает Рона в Визжащую хижину?",
        "Чёрного пса",
        "Рыжей кошки",
        "Серого волка"
      ],
      [
        "Что Фред и Джордж Уизли дарят Гарри, чтобы он мог тайком ходить в Хогсмид?",
        "Карту Мародёров",
        "Мантию-невидимку",
        "Зеркало Еиналеж"
      ]
    ]
  },
  {
    "id": "harry-chamber",
    "title": "Гарри Поттер и Тайная комната",
    "year": 2002,
    "questions": [
      [
        "Кого находят окаменевшим рядом с надписью кровью на стене?",
        "Кошку Филча",
        "Гермиону Грейнджер",
        "Колина Криви"
      ],
      [
        "В кого превращаются Гарри и Рон, выпив Оборотное зелье?",
        "В Крэбба и Гойла",
        "В Перси и Фреда Уизли",
        "В Драко и Люциуса Малфоев"
      ],
      [
        "Кем оказывается Том Реддл, чей дневник попадает к Джинни Уизли?",
        "Будущим Волан-де-Мортом",
        "Отцом Гарри Поттера",
        "Братом Альбуса Дамблдора"
      ],
      [
        "Где находится вход в Тайную комнату?",
        "В женском туалете Плаксы Миртл",
        "В теплице профессора Стебль",
        "Под Гремучей ивой"
      ],
      [
        "Чем Гарри уничтожает дневник Тома Реддла?",
        "Клыком василиска",
        "Заклинанием «Экспеллиармус»",
        "Заклинанием Локхарта"
      ],
      [
        "На чём Гарри и Рон летят в Хогвартс, когда платформа 9¾ закрыта?",
        "На летающем автомобиле",
        "На мотоцикле Хагрида",
        "На поезде «Хогвартс-экспресс»",
        {
          "type": "image",
          "src": "tv-packs/harry-chamber/media/q06.jpg",
          "alt": "Светлый автомобиль летит над тёмным озером на фоне ночного неба",
          "fallback": "Без картинки: платформа 9¾ закрылась, и друзья летят в Хогвартс по воздуху на машине главы семейства Уизли.",
          "when": "answer"
        }
      ],
      [
        "Какое растение в теплице оглушительно кричит, а из него делают лекарство для окаменевших?",
        "Мандрагора",
        "Сон-трава",
        "Бешеная мята",
        {
          "type": "image",
          "src": "tv-packs/harry-chamber/media/q07.jpg",
          "alt": "Женщина в шляпе держит над горшком кричащее растение с корешком в виде человечка",
          "fallback": "Без картинки: на уроке травологии ученики в наушниках пересаживают кричащие корни, из которых позже варят лекарство для окаменевших.",
          "when": "answer"
        }
      ],
      [
        "Какие слова произносит Добби, получив от хозяина одежду?",
        "«Хозяин подарил Добби одежду, и теперь Добби свободен!»",
        "«Хозяин подарил Добби одежду, и теперь Добби служит Гарри!»",
        "«Хозяин подарил Добби одежду, и теперь Добби возвращается в Хогвартс!»",
        {
          "type": "audio",
          "src": "tv-packs/harry-chamber/media/q08.mp3",
          "alt": "Отрывок разговора Добби с Люциусом Малфоем о подаренной одежде и свободе",
          "fallback": "Без звука: Люциус Малфой отдаёт Добби дневник, внутри которого спрятан носок, и говорит, что ничего ему не давал. Добби отвечает, что хозяин подарил ему одежду, и объявляет, что теперь он больше не служит.",
          "when": "answer"
        }
      ],
      [
        "На каком языке Гарри говорит со змеёй, которую Драко вызывает на дуэльном клубе?",
        "На змеином языке",
        "На языке гоблинов",
        "На древнеэльфийском языке",
        {
          "type": "video",
          "src": "tv-packs/harry-chamber/media/q09.mp4",
          "alt": "Гарри Поттер на дуэльном клубе обращается к большой змее, а затем профессор Снейп убирает змею",
          "fallback": "Без видео: на дуэльном клубе Драко вызывает змею; Гарри обращается к ней на языке, которого не понимают остальные, и змея его слушается.",
          "when": "answer"
        }
      ],
      [
        "Какой предмет Гарри достаёт из Распределяющей шляпы в Тайной комнате?",
        "Меч Гриффиндора",
        "Мантия-невидимка",
        "Волшебная палочка Дамблдора",
        {
          "type": "video",
          "src": "tv-packs/harry-chamber/media/q10.mp4",
          "alt": "Гарри Поттер вынимает меч из Распределяющей шляпы, лежащей на каменном полу пещеры",
          "fallback": "Без видео: Фоукс приносит Гарри шляпу, и из неё появляется оружие, которым Гарри сражается с василиском.",
          "when": "answer"
        }
      ]
    ]
  },
  {
    "id": "home",
    "title": "Один дома",
    "year": 1990,
    "questions": [
      [
        "В какой город Маккаллистеры летят на Рождество?",
        "В Париж",
        "В Лондон",
        "В Нью-Йорк"
      ],
      [
        "Из-за какой еды Кевин ссорится с Баззом перед поездкой?",
        "Из-за пиццы",
        "Из-за мороженого",
        "Из-за макарон"
      ],
      [
        "Куда мама отправляет Кевина спать после ссоры?",
        "На чердак",
        "В подвал",
        "В комнату Базза"
      ],
      [
        "Почему утром вся семья проспала?",
        "Ночью отключился свет",
        "Кевин переставил часы",
        "Все перепутали часовые пояса"
      ],
      [
        "Кого при подсчёте детей принимают за Кевина?",
        "Соседского мальчика",
        "Двоюродного брата",
        "Мальчика из аэропорта"
      ],
      [
        "Что Кевин случайно уносит из магазина, испугавшись соседа?",
        "Зубную щётку",
        "Зубную пасту",
        "Ёлочную игрушку",
        {
          "type": "image",
          "src": "tv-packs/home/media/q06.jpg",
          "alt": "Кевин в магазине держит вертикально красную зубную щётку над стеклянным прилавком",
          "fallback": "Без картинки: Кевин вертит в руках длинный красный предмет с ручкой и выясняет у продавцов, одобрен ли он Ассоциацией американских стоматологов, а потом убегает, не заплатив.",
          "when": "answer"
        }
      ],
      [
        "Какой питомец живёт в комнате Базза?",
        "Паук",
        "Игуана",
        "Хомяк",
        {
          "type": "image",
          "src": "tv-packs/home/media/q07.jpg",
          "alt": "В стеклянном террариуме на полке сидит большой чёрный мохнатый паук, на него указывает рука человека в клетчатой рубашке",
          "fallback": "Без картинки: Базз обещает скормить Кевину своего питомца, который, по его словам, недавно съел целую мышь.",
          "when": "answer"
        }
      ],
      [
        "Зачем сосед Марли приходит в церковь в канун Рождества?",
        "Послушать, как поёт внучка",
        "Встретить сына с поезда",
        "Найти пропавшего Кевина",
        {
          "type": "audio",
          "src": "tv-packs/home/media/q08.mp3",
          "alt": "Отрывок разговора Кевина и Марли в церкви: Марли объясняет, зачем пришёл",
          "fallback": "Без звука: в церкви Марли рассказывает Кевину, что много лет не разговаривает с сыном и в дом к нему не вхож, а сегодня в храме поёт детский хор.",
          "when": "answer"
        }
      ],
      [
        "С кем мама Кевина добирается из Скрэнтона до Чикаго?",
        "С музыкантами, играющими польку",
        "С хоккейной командой",
        "С гастролирующим цирком",
        {
          "type": "video",
          "src": "tv-packs/home/media/q09.mp4",
          "alt": "Кейт Маккаллистер разговаривает в аэропорту с мужчиной в жёлтой куртке, позади стоят люди в таких же жёлтых куртках",
          "fallback": "Без видео: в аэропорту Скрэнтона к Кейт подходит руководитель оркестра из Милуоки и предлагает подвезти её до Чикаго на фургоне, который его музыканты берут напрокат.",
          "when": "answer"
        }
      ],
      [
        "Когда мама понимает, что забыла Кевина?",
        "Во время полёта",
        "У стойки регистрации",
        "В парижском такси",
        {
          "type": "video",
          "src": "tv-packs/home/media/q10.mp4",
          "alt": "Кейт Маккаллистер в салоне самолёта с тревогой говорит мужу, что они забыли Кевина",
          "fallback": "Без видео: Кейт и Питер уже сидят в самолёте, когда Кейт снова охватывает тревога; после разговора с бортпроводницей она понимает, что Кевина с ними нет.",
          "when": "answer"
        }
      ]
    ]
  },
  {
    "id": "home-alone-2",
    "title": "Один дома 2. Затерянный в Нью-Йорке",
    "year": 1992,
    "questions": [
      [
        "Куда семья Маккаллистеров отправлялась на Рождество?",
        "Во Флориду",
        "В Нью-Йорк",
        "В Чикаго"
      ],
      [
        "Что случилось с Кевином в аэропорту?",
        "Он сел не на тот самолёт",
        "Он опоздал на рейс и остался в Чикаго",
        "Он улетел вместе с семьёй"
      ],
      [
        "В каком отеле Кевин живёт в Нью-Йорке?",
        "«Плаза»",
        "«Уолдорф-Астория»",
        "«Карлтон»",
        {
          "type": "image",
          "src": "tv-packs/home-alone-2/media/q03.jpg",
          "alt": "Белый козырёк отеля с надписью The Plaza, гирляндами и красными бантами; у входа швейцары с багажом.",
          "fallback": "Без картинки: Кевин останавливается в знаменитом отеле на Пятой авеню, напротив Центрального парка. Название отеля написано на белом козырьке над входом.",
          "when": "answer"
        }
      ],
      [
        "Чьей кредитной картой Кевин платит за номер в отеле?",
        "Отца",
        "Матери",
        "Старшего брата"
      ],
      [
        "Какую фразу из старого гангстерского фильма Кевин записывает в отеле?",
        "Счастливого Рождества, мерзкая гадина! И с Новым годом!",
        "Счастливого Рождества, милая дама! И с Новым годом!",
        "Счастливого Рождества, мистер Гарри! И с Новым годом!",
        {
          "type": "audio",
          "src": "tv-packs/home-alone-2/media/q05.mp3",
          "alt": "Отрывок из старого чёрно-белого гангстерского фильма: герой поздравляет собеседницу с Рождеством и Новым годом.",
          "fallback": "Без звука: в чёрно-белом гангстерском фильме герой после счёта до трёх поздравляет собеседницу с праздниками, а затем стреляет. Обращение к ней в переводе грубое, имя Гарри не звучит.",
          "when": "answer"
        }
      ],
      [
        "Куда мистер Данкан передаёт рождественскую выручку магазина?",
        "В детскую больницу",
        "В приют для бездомных",
        "В школу, где учится Кевин"
      ],
      [
        "Что мистер Данкан дарит Кевину в магазине игрушек?",
        "Пару керамических горлиц",
        "Деревянного солдатика",
        "Стеклянную снежную шкатулку",
        {
          "type": "image",
          "src": "tv-packs/home-alone-2/media/q07.jpg",
          "alt": "Пожилой продавец в зелёном пиджаке держит в руках по белой керамической птице.",
          "fallback": "Без картинки: подарок мистера Данкана — два одинаковых белых сувенира в виде птиц. Он советует одну оставить себе, а вторую отдать хорошему человеку.",
          "when": "answer"
        }
      ],
      [
        "Как Кевин заставляет сработать сигнализацию в магазине игрушек?",
        "Разбивает витрину",
        "Звонит в полицию",
        "Кричит и зовёт прохожих",
        {
          "type": "video",
          "src": "tv-packs/home-alone-2/media/q08.mp4",
          "alt": "Ночная улица у магазина игрушек: Кевин бросает тяжёлый предмет в витрину, стекло разлетается, грабители внутри пугаются.",
          "fallback": "Без видео: ночью Гарри и Марв уже хозяйничают в магазине игрушек. Кевин стоит снаружи и бросает в стекло тяжёлый предмет; витрина разлетается, и срабатывает сигнализация.",
          "when": "answer"
        }
      ],
      [
        "Кто приходит Кевину на помощь в Центральном парке?",
        "Женщина, которая кормит голубей",
        "Владелец магазина игрушек",
        "Сотрудник отеля",
        {
          "type": "video",
          "src": "tv-packs/home-alone-2/media/q09.mp4",
          "alt": "Женщина в красной накидке бросает из ведра корм для голубей в сторону двух мужчин; на них набрасывается стая птиц.",
          "fallback": "Без видео: когда грабители уже схватили Кевина, на помощь приходит жительница парка, которая всюду носит с собой ведро с кормом. Она обрушивает на преступников птичью стаю.",
          "when": "answer"
        }
      ],
      [
        "Где мама находит Кевина в рождественскую ночь?",
        "У ёлки Рокфеллер-центра",
        "В номере отеля",
        "В Центральном парке"
      ]
    ]
  },
  {
    "id": "ice-age",
    "title": "Ледниковый период",
    "year": 2002,
    "questions": [
      [
        "Что случилось с семьёй Сида в начале фильма?",
        "Они мигрировали, не взяв его с собой",
        "Они погибли под снежным обвалом в горах",
        "Он отстал от них во время сильного бурана"
      ],
      [
        "Что зверёк с саблезубыми клыками пытается спрятать в начале фильма?",
        "Жёлудь",
        "Кедровую шишку",
        "Гриб",
        {
          "type": "image",
          "src": "tv-packs/ice-age/media/q02.jpg",
          "alt": "Серый зверёк с длинными клыками и пушистым хвостом держит в лапах крупный коричневый плод в шершавой шапочке и высовывает язык.",
          "fallback": "Без картинки: в начале фильма зверёк с саблезубыми клыками бережно несёт по снегу крупный коричневый плод в ребристой шапочке и пытается его припрятать.",
          "when": "answer"
        }
      ],
      [
        "Как Мэнни относится к тем, кто убивает ради забавы?",
        "Не любит таких",
        "Уважает таких",
        "Считает таких слабыми"
      ],
      [
        "Как Сид велит называть себя после того, как добыл огонь?",
        "Сид – Властелин Огня",
        "Сид – Повелитель Пламени",
        "Сид – Хозяин Костров",
        {
          "type": "audio",
          "src": "tv-packs/ice-age/media/q04.mp3",
          "alt": "Аудиофрагмент: Сид торжественно объявляет, как его теперь называть, а Мэнни делает замечание про его хвост.",
          "fallback": "Без звука: написав углём ленивца, Сид случайно добывает огонь и торжественно присваивает себе новый титул, а Мэнни напоминает, что у Сида горит хвост.",
          "when": "answer"
        }
      ],
      [
        "Кого вожак саблезубых тигров Сото требует привести живым?",
        "Человеческого детёныша",
        "Мамонта",
        "Ленивца"
      ],
      [
        "Что дронты считают своим запасом на Ледниковый период?",
        "Арбузы",
        "Тыквы",
        "Кокосы",
        {
          "type": "image",
          "src": "tv-packs/ice-age/media/q06.jpg",
          "alt": "Стая птиц додо с большими красными клювами окружила гнездо с двумя зелёными полосатыми плодами.",
          "fallback": "Без картинки: дронты с большими клювами стерегут гнездо с крупными круглыми зелёными плодами в тёмную полоску.",
          "when": "answer"
        }
      ],
      [
        "Что Мэнни отвечает на вопрос, зачем он бросился спасать Диего?",
        "У нас так принято. Помогать друг другу",
        "Ты теперь должен мне за спасённый обед",
        "Так мне велел Сид, когда мы шли",
        {
          "type": "video",
          "src": "tv-packs/ice-age/media/q07.mp4",
          "alt": "Диего лежит на льду, рядом стоят Мэнни, Сид и малыш; звучит разговор о спасении.",
          "fallback": "Без видео: Мэнни вытащил Диего с лавового уступа. На вопрос, зачем он так рисковал, мамонт отвечает, что в их стае принято выручать друг друга.",
          "when": "answer"
        }
      ],
      [
        "Куда ушли люди из племени отца малыша?",
        "На север",
        "На юг",
        "На запад"
      ],
      [
        "Что Диего отвечает Мэнни на вопрос, зачем он заслонил его от Сото?",
        "Мы же одна стая",
        "Я хотел вернуть старый долг",
        "Так велел малыш",
        {
          "type": "video",
          "src": "tv-packs/ice-age/media/q09.mp4",
          "alt": "Раненый Диего лежит на снегу рядом с малышом; звучит его короткий ответ Мэнни.",
          "fallback": "Без видео: Диего снова защищает Мэнни и получает удар от Сото. На вопрос, зачем он это сделал, тигр напоминает, что они теперь не просто попутчики.",
          "when": "answer"
        }
      ],
      [
        "Зачем Диего вызвался проводить Мэнни и Сида к людям?",
        "Он собирался заманить их в засаду стаи",
        "Он хотел вернуть ребёнка его отцу и племени",
        "Он искал короткую дорогу на юг, чтобы обогнать стаю"
      ]
    ]
  },
  {
    "id": "irony",
    "title": "Ирония судьбы, или С лёгким паром!",
    "year": 1975,
    "questions": [
      [
        "С кем Женя Лукашин собирался встретить Новый год в начале фильма?",
        "С Галей",
        "С Надей",
        "С мамой и Павлом"
      ],
      [
        "Куда друзья по традиции ходят 31 декабря?",
        "В баню",
        "В ресторан",
        "На каток"
      ],
      [
        "Что Женя показывает Наде, чтобы доказать, где он живёт?",
        "Паспорт",
        "Авиабилет",
        "Квитанцию за квартиру",
        {
          "type": "image",
          "src": "tv-packs/irony/media/q03.jpg",
          "alt": "Женя Лукашин держит раскрытый красный паспорт и протягивает его Наде.",
          "fallback": "Без картинки: в споре о том, где он живёт, Женя предъявляет Наде документ, где указана его московская прописка.",
          "when": "answer"
        }
      ],
      [
        "Кем работает Женя Лукашин?",
        "Хирургом",
        "Терапевтом",
        "Стоматологом"
      ],
      [
        "Кто из друзей должен был лететь к жене в Ленинград?",
        "Павел",
        "Миша",
        "Саша",
        {
          "type": "audio",
          "src": "tv-packs/irony/media/q05.mp3",
          "alt": "Отрывок разговора Жени и Нади: Женя говорит, что Ира вышла замуж за Павла, а Надя уточняет, что это тот самый Павел, вместо которого Женя улетел в Ленинград.",
          "fallback": "Без звука: Женя рассказывает Наде, что его школьная любовь Ира вышла замуж за Павла — того самого друга, вместо которого Женя улетел в Ленинград.",
          "when": "answer"
        }
      ],
      [
        "Кто приходит к Наде, пока она пытается разобраться, откуда взялся Женя?",
        "Ипполит",
        "Павел",
        "Михаил",
        {
          "type": "image",
          "src": "tv-packs/irony/media/q06.jpg",
          "alt": "Мужчина в меховой шапке и коричневом пальто с меховым воротником улыбается в подъезде.",
          "fallback": "Без картинки: в подъезде появляется мужчина в меховой шапке и пальто с меховым воротником — жених Нади, с которым она собиралась встречать Новый год.",
          "when": "answer"
        }
      ],
      [
        "Как Женя открывает дверь чужой квартиры?",
        "Своим ключом",
        "Ключом из-под коврика",
        "С помощью соседки",
        {
          "type": "video",
          "src": "tv-packs/irony/media/q07.mp4",
          "alt": "Женя Лукашин подбирает ключи у двери квартиры в ленинградском подъезде и открывает замок.",
          "fallback": "Без видео: Женя достаёт связку ключей, подбирает нужный, поворачивает его в замке, и дверь открывается.",
          "when": "answer"
        }
      ],
      [
        "Какую улицу Женя называет водителю такси?",
        "3-ю улицу Строителей",
        "2-ю Парковую улицу",
        "1-ю улицу Строителей"
      ],
      [
        "Какой номер у квартиры, куда попадает Женя?",
        "12",
        "25",
        "32"
      ],
      [
        "Что Ипполит говорит, когда вода в душе становится тёплой?",
        "«Ой, тёпленькая пошла»",
        "«Потрите мне спинку, пожалуйста»",
        "«Ну, не мелочись, Наденька»",
        {
          "type": "video",
          "src": "tv-packs/irony/media/q10.mp4",
          "alt": "Ипполит стоит под душем в пальто и меховой шапке, вода стекает по его лицу и шапке.",
          "fallback": "Без видео: Ипполит стоит под душем в ванной; вода становится тёплой, и он говорит: «Ой, тёпленькая пошла».",
          "when": "answer"
        }
      ]
    ]
  },
  {
    "id": "ivan",
    "title": "Иван Васильевич меняет профессию",
    "year": 1973,
    "questions": [
      [
        "Какая фамилия у изобретателя машины времени?",
        "Тимофеев",
        "Шпак",
        "Якин"
      ],
      [
        "Кем работает Бунша?",
        "Управдомом",
        "Директором магазина",
        "Главным инженером"
      ],
      [
        "Чем занимается сосед Шурика Шпак?",
        "Лечит зубы",
        "Снимает кино",
        "Ремонтирует телевизоры",
        {
          "type": "image",
          "src": "tv-packs/ivan/media/q03.jpg",
          "alt": "Шпак в белом халате сидит рядом с пациентом в стоматологическом кресле; над креслом лампа, у стены медсестра в белой шапочке с телефонной трубкой.",
          "fallback": "Без кадра: Шпак в белом халате принимает пациента в кресле под медицинской лампой, рядом медсестра.",
          "when": "answer"
        }
      ],
      [
        "Кто оказывается в квартире Шпака, когда исчезает стена?",
        "Жорж Милославский",
        "Режиссёр Якин",
        "Ульяна Андреевна",
        {
          "type": "image",
          "src": "tv-packs/ivan/media/q04.jpg",
          "alt": "Милославский в коричневом пальто и зелёном шарфе стоит в комнате рядом с Шпаком, который держит папку.",
          "fallback": "Без кадра: в квартире Шпака после исчезновения стены стоит мужчина в пальто и зелёном шарфе; в дверях появляется Шпак с папкой.",
          "when": "answer"
        }
      ],
      [
        "Какой царь попадает в московскую квартиру?",
        "Иван Грозный",
        "Пётр Первый",
        "Борис Годунов"
      ],
      [
        "Кого Милославский заставляет одеться царём?",
        "Буншу",
        "Шурика",
        "Шпака"
      ],
      [
        "Куда, по словам Зины, она уезжает с Якиным?",
        "В Гагры",
        "В Ялту",
        "В Сочи",
        {
          "type": "audio",
          "src": "tv-packs/ivan/media/q07.mp3",
          "alt": "Отрывок разговора Зины с Шуриком о поездке с Якиным.",
          "fallback": "Без звука: Зина говорит, что сегодня они с Якиным уезжают выбирать место для съёмок в абхазский курорт.",
          "when": "answer"
        }
      ],
      [
        "Какую икру объявляют заморской на царском пиру?",
        "Баклажанную",
        "Кабачковую",
        "Щучью",
        {
          "type": "video",
          "src": "tv-packs/ivan/media/q08.mp4",
          "alt": "Царский пир: гости за столом перечисляют блюда, на столе чёрная и красная икра.",
          "fallback": "Без видео: на царском пиру среди блюд называют заморскую икру из «синеньких» – небольшого сине-фиолетового овоща.",
          "when": "answer"
        }
      ],
      [
        "Что просит подписать Шпак у царя?",
        "Список украденных вещей",
        "Заявку на ремонт лифта",
        "Жалобу на Шурика"
      ],
      [
        "Кому милиционеры показывают обоих Иванов Васильевичей для опознания?",
        "Ульяне Андреевне",
        "Зине",
        "Шпаку",
        {
          "type": "video",
          "src": "tv-packs/ivan/media/q10.mp4",
          "alt": "Лейтенант милиции говорит с Ульяной Андреевной; в кадре два похожих мужчины в белых халатах, один с бородой.",
          "fallback": "Без видео: лейтенант просит женщину ещё раз опознать мужчину, она отвечает: «Муж мой Иван Васильевич Бунша». Рядом стоит второй мужчина, похожий на первого.",
          "when": "answer"
        }
      ]
    ]
  },
  {
    "id": "narnia",
    "title": "Хроники Нарнии. Лев, колдунья и волшебный шкаф",
    "year": 2005,
    "questions": [
      [
        "Из какого города детей эвакуируют в начале фильма?",
        "Из Лондона",
        "Из Оксфорда",
        "Из Эдинбурга"
      ],
      [
        "Во что играют дети, когда Люси впервые попадает в Нарнию?",
        "В прятки",
        "В крикет",
        "В жмурки"
      ],
      [
        "Что светится среди заснеженных деревьев недалеко от входа в Нарнию?",
        "Уличный фонарь",
        "Окно домика",
        "Маяк",
        {
          "type": "image",
          "src": "tv-packs/narnia/media/q03.jpg",
          "alt": "Заснеженный лес; среди деревьев горит фонарь на столбе, к нему идёт девочка в пальто",
          "fallback": "Без картинки: в заснеженном лесу недалеко от входа в Нарнию светится огонёк на высоком столбе.",
          "when": "answer"
        }
      ],
      [
        "Кого Люси встречает в заснеженном лесу?",
        "Фавна",
        "Бобра",
        "Гнома",
        {
          "type": "image",
          "src": "tv-packs/narnia/media/q04.jpg",
          "alt": "Герой с рогами, острыми ушами и красным шарфом крупным планом в заснеженном лесу",
          "fallback": "Без картинки: у фонаря Люси встречает героя с рогами и козьими ногами.",
          "when": "answer"
        }
      ],
      [
        "Кто из детей попадает в Нарнию вторым?",
        "Эдмунд",
        "Питер",
        "Сьюзен"
      ],
      [
        "Какую сладость Белая колдунья предлагает Эдмунду?",
        "Рахат-лукум",
        "Мармелад",
        "Имбирное печенье",
        {
          "type": "audio",
          "src": "tv-packs/narnia/media/q06.mp3",
          "alt": "Отрывок разговора Белой колдуньи и Эдмунда о лакомстве",
          "fallback": "Без звука: Белая колдунья рассказывает Эдмунду о дворце, где целые комнаты набиты сладостями, а он просит добавки.",
          "when": "answer"
        }
      ],
      [
        "Почему все четверо прячутся в шкафу?",
        "Они разбили окно",
        "Их напугала гроза",
        "Они потеряли ключ от комнаты"
      ],
      [
        "Кто рассказывает детям об Аслане у себя дома за ужином?",
        "Бобры",
        "Лисы",
        "Барсуки",
        {
          "type": "video",
          "src": "tv-packs/narnia/media/q08.mp4",
          "alt": "Бобр и его жена ужинают с детьми в своём доме и говорят об Аслане",
          "fallback": "Без видео: за ужином об Аслане рассказывают двое зверей, которые приютили детей в своём доме у реки.",
          "when": "answer"
        }
      ],
      [
        "Что Белая колдунья делает с пленниками во дворе замка?",
        "Превращает в камень",
        "Заковывает в лёд",
        "Превращает в деревья",
        {
          "type": "video",
          "src": "tv-packs/narnia/media/q09.mp4",
          "alt": "Эдмунд проходит по заснеженному двору замка мимо каменных статуй существ, среди которых волк",
          "fallback": "Без видео: во дворе замка Эдмунд видит множество неподвижных фигур существ и волка.",
          "when": "answer"
        }
      ],
      [
        "За каким животным повзрослевшие дети отправляются на охоту перед возвращением домой?",
        "За белым оленем",
        "За белым волком",
        "За золотым львом"
      ]
    ]
  },
  {
    "id": "stone",
    "title": "Гарри Поттер и философский камень",
    "year": 2001,
    "questions": [
      [
        "Где Гарри спит в начале фильма в доме Дурслей?",
        "В чулане под лестницей",
        "На чердаке",
        "В комнате Дадли"
      ],
      [
        "С кем Гарри неожиданно заговаривает в зоопарке?",
        "Со змеёй",
        "С совой",
        "С тигром"
      ],
      [
        "Кто приносит Гарри письмо в дом на скале?",
        "Хагрид",
        "Макгонагалл",
        "Дамблдор",
        {
          "type": "image",
          "src": "tv-packs/stone/media/q03.jpg",
          "alt": "В тёмной хижине огромный бородатый мужчина в плаще держит в руках конверт с письмом",
          "fallback": "Без картинки: в хижине на скале Гарри получает письмо из Хогвартса от огромного бородатого незнакомца в плаще",
          "when": "answer"
        }
      ],
      [
        "В каком банке хранится наследство Гарри?",
        "«Гринготтс»",
        "«Олливандер»",
        "«Флориш и Блоттс»"
      ],
      [
        "С какой платформы отправляется поезд в Хогвартс?",
        "9¾",
        "9½",
        "10¼"
      ],
      [
        "Что Гарри ловит на первом уроке полётов?",
        "Напоминалку Невилла",
        "Золотой снитч",
        "Письмо из дома"
      ],
      [
        "Кого Гарри и Рон спасают от тролля?",
        "Гермиону",
        "Джинни",
        "Лаванду",
        {
          "type": "video",
          "src": "tv-packs/stone/media/q07.mp4",
          "alt": "Гарри запрыгивает на спину тролля в разгромленном туалете, рядом Гермиона и Рон",
          "fallback": "Без видео: в туалете на первоклассников нападает горный тролль; Гарри и Рон бросаются на помощь девочке, которая весь год помогает им с учёбой и заклинаниями",
          "when": "answer"
        }
      ],
      [
        "Что Гарри получает на Рождество в анонимном свёртке?",
        "Мантию-невидимку",
        "Метлу",
        "Волшебную палочку",
        {
          "type": "image",
          "src": "tv-packs/stone/media/q08.jpg",
          "alt": "Гарри у рождественской ёлки держит в руках длинную переливающуюся ткань, Рон смотрит на него",
          "fallback": "Без картинки: на Рождество среди подарков Гарри находит безымянный свёрток с длинной серебристой тканью, которая раньше принадлежала его отцу",
          "when": "answer"
        }
      ],
      [
        "Кого Гарри видит рядом с собой, впервые заглянув в зеркало Еиналеж?",
        "Родителей",
        "Друзей",
        "Дурслей",
        {
          "type": "audio",
          "src": "tv-packs/stone/media/q09.mp3",
          "alt": "Отрывок: Гарри у зеркала Еиналеж говорит о тех, кого видит в отражении",
          "fallback": "Без звука: у зеркала Еиналеж Гарри говорит о людях, которых никогда не знал, а Дамблдор объясняет, что зеркало показывает самое заветное желание",
          "when": "answer"
        }
      ],
      [
        "Какая игра помогает Рону провести друзей к камню?",
        "Шахматы",
        "Квиддич",
        "Карты",
        {
          "type": "video",
          "src": "tv-packs/stone/media/q10.mp4",
          "alt": "Рон, Гермиона и Гарри у гигантских шахматных фигур на доске",
          "fallback": "Без видео: на пути к философскому камню друзья становятся фигурами на огромной доске и разыгрывают партию; Рон жертвует собой, чтобы остальные прошли дальше",
          "when": "answer"
        }
      ]
    ]
  },
  {
    "id": "zima-v-prostokvashino",
    "title": "Зима в Простоквашино",
    "year": 1984,
    "questions": [
      [
        "Почему у Матроскина и Шарика одна пара валенок на двоих?",
        "Шарик купил кеды вместо валенок",
        "Шарик потерял валенки на охоте",
        "Матроскин отдал валенки Печкину"
      ],
      [
        "Что удерживало маму в городе на Новый год?",
        "Выступление на «Голубом огоньке»",
        "Ремонт квартиры",
        "Подготовка к экзаменам"
      ],
      [
        "Кого Печкин принёс в город в посылке?",
        "Галчонка",
        "Котёнка",
        "Щенка",
        {
          "type": "image",
          "src": "tv-packs/zima-v-prostokvashino/media/q03.jpg",
          "alt": "Печкин держит картонную посылку, на краю которой сидит галчонок с белым листком в клюве",
          "fallback": "Без картинки: в посылке из Простоквашино сидит птица, которую в мультфильме называют говорящим письмом.",
          "when": "answer"
        }
      ],
      [
        "Куда Матроскин просит Шарика сходить в телеграмме?",
        "За ёлкой в лес",
        "За молоком на рынок",
        "За газетой на почту"
      ],
      [
        "Как Матроскин отвечает Печкину про деньги?",
        "Средства у нас есть. У нас ума не хватает",
        "Средства у нас есть. У нас совести не хватает",
        "Средства у нас есть. У нас времени не хватает",
        {
          "type": "audio",
          "src": "tv-packs/zima-v-prostokvashino/media/q05.mp3",
          "alt": "Отрывок разговора Матроскина с Печкиным о деньгах и уме",
          "fallback": "Без звука: Печкин спрашивает, хватает ли Матроскину денег. Матроскин отвечает, что средства есть, но кое-чего им всё-таки не хватает.",
          "when": "answer"
        }
      ],
      [
        "Какая машина стоит в комнате у Дяди Фёдора?",
        "«Запорожец»",
        "«Москвич»",
        "«Жигули»",
        {
          "type": "image",
          "src": "tv-packs/zima-v-prostokvashino/media/q06.jpg",
          "alt": "Синий автомобиль стоит в красной комнате рядом с диваном и мальчиком",
          "fallback": "Без картинки: в городской квартире стоит небольшой синий автомобиль советского производства, на котором семья поедет в Простоквашино.",
          "when": "answer"
        }
      ],
      [
        "Что Матроскин пишет в поздравительной телеграмме Шарику?",
        "Поздравляю тебя, Шарик, ты балбес!",
        "Поздравляю тебя, Шарик, ты герой!",
        "Поздравляю тебя, Шарик, ты молодец!",
        {
          "type": "video",
          "src": "tv-packs/zima-v-prostokvashino/media/q07.mp4",
          "alt": "Матроскин за столом пишет поздравительную телеграмму Шарику",
          "fallback": "Без видео: Матроскин заполняет поздравительный бланк для Шарика. Последнее слово телеграммы он произносит с особым нажимом.",
          "when": "answer"
        }
      ],
      [
        "Что Шарик отвечает на вопрос, что это за народное творчество?",
        "Это индейская национальная народная изба",
        "Это деревенская баня по-чёрному",
        "Это будка для почтальона",
        {
          "type": "video",
          "src": "tv-packs/zima-v-prostokvashino/media/q08.mp4",
          "alt": "Шарик стоит у стены с нарисованными индейскими жилищами",
          "fallback": "Без видео: Шарик объясняет Матроскину, что означает его рисунок на стене. Название жилища заканчивается фразой «Фиг вам называется».",
          "when": "answer"
        }
      ],
      [
        "Почему Печкин собирался уйти домой перед Новым годом?",
        "Телевизор не работал",
        "Ёлка не была украшена",
        "Его не позвали за стол"
      ],
      [
        "Как мама всё-таки добралась до Простоквашино?",
        "На лыжах",
        "На электричке",
        "На «Запорожце»"
      ]
    ]
  }
]) {
  const i = tvFilms.findIndex(item => item.id === film.id);
  if (i >= 0) tvFilms[i] = film; else tvFilms.push(film);
}
;
// tv-ads.js
// Реклама в эфире НГ ТВ. Пути – относительно docs/new-year/index.html.
// Выбор Кирилла 19.12.2026: номера 01, 02, 03, 04, 07, 09, 11, 13, 17, 18, 19, 20.
// Источники и годы – в ads/README.md.
const tvCommercials=[
  'ads/coca-cola-1999.mp4',
  'ads/mms-2005.mp4',
  'ads/coca-cola-2004.mp4',
  'ads/pepsi-2003.mp4',
  'ads/kinder-2009.mp4',
  'ads/milky-way-1999.mp4',
  'ads/coca-cola-2008.mp4',
  'ads/whiskas-snegopad.mp4',
  'ads/mts-2005.mp4',
  'ads/lays-2009.mp4',
  'ads/megafon-2002.mp4',
  'ads/eldorado-2006.mp4'
];
;
// cinema.js
const Cinema=(()=>{
 const tv=document.getElementById('cinema'),screen=tv.querySelector('.crt'),guide=tv.querySelector('[data-tv="guide"]');
 const find=id=>tvFilms.find(f=>f.id===id);
 const pick=list=>list[Math.floor(Math.random()*list.length)];
 function shuffle(size){
   const a=Array.from({length:size},(_,i)=>i);
   for(let i=size-1;i>0;i--){
     const j=Math.floor(Math.random()*(i+1));
     [a[i],a[j]]=[a[j],a[i]];
   }
   return a;
 }
  let state,key,score,view,breakTimer,adToken=0,returnToGuide=false;
  const AD_CARD_MS=1400;
 const clips=[];
 const memory={};
 const wins=()=>tvFilms.filter(f=>state.stats[f.id]?.wins).length;
 const unlocked=()=>Boolean(window.mountPrizePreview)||wins()>=3;
 const tally=run=>run.answers.filter(a=>a===0).length;
 function save(){
   memory[key]=state;
   try{roomStore.setItem(key,JSON.stringify(state))}catch{}
 }
 function load(){
   let saved=memory[key];
   try{saved=JSON.parse(roomStore.getItem(key))||saved}catch{}
   state=saved?.stats?saved:{stats:{},run:null};
   if(state.run&&!find(state.run.id))state.run=null;
 }
 const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Novosibirsk',year:'numeric',month:'2-digit',day:'2-digit'});
 const today=()=>localDate.format(Date.now());
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 function dailyFilm(){
   const day=today();
   if(state.daily?.day===day&&find(state.daily.id))return find(state.daily.id);
   const pool=score>=30?tvFilms:tvFilms.slice(0,3);
   const film=pool[Math.floor(Date.parse(day)/86400000)%pool.length];
   state.daily={day,id:film.id};
   return film;
 }
 function tune(film){
   const chosen=film||(unlocked()?pick(tvFilms.filter(f=>f.id!==state.run?.id)):dailyFilm());
   state.run={id:chosen.id,day:today(),order:shuffle(10),options:Array.from({length:10},()=>shuffle(3)),
     answers:[],feedback:false,adAt:Math.random()<.35?2+Math.floor(Math.random()*7):0,finished:false};
   save();
   play();
 }
 function button(action,text,cls=''){
   return `<button type="button" data-tv="${action}" class="${cls}">${text}</button>`;
 }
  function paint(mode,html){
    view=mode;
   guide.disabled=mode==='ad'||(!unlocked()&&mode!=='guide');
   guide.innerHTML=mode==='guide'?'К эфиру':unlocked()?'Телепрограмма':'Телепрограмма<small>'+wins()+' / 3 побед</small>';
   tv.querySelector('[data-tv="advert"]').disabled=mode==='ad';
   tv.querySelector('[data-tv="preview-guide"]').disabled=mode==='ad';
   tv.querySelector('.tv-display').textContent=mode==='ad'?'РЕК':mode==='guide'?'ТВ':String(tvFilms.indexOf(find(state.run.id))+1).padStart(2,'0');
    screen.dataset.view=mode;
    delete screen.dataset.reveal;
    screen.innerHTML=html;
    screen.scrollTop=0;
    screen.focus({preventScroll:true});
  }
 function heading(label){
   return `<div class="on-air"><b>✳ НГ <em>ТВ</em></b><span>${label}</span></div>`;
 }
 function attachMedia(media){
   const slot=screen.querySelector('.tv-media');
   const el=document.createElement(media.type==='image'?'img':media.type);
   if(media.type==='image')el.alt=media.alt;
   else{
     el.controls=true;
     el.preload=media.when==='answer'?'auto':'metadata';
     el.playsInline=true;
     el.autoplay=media.when==='answer';
     el.setAttribute('aria-label',media.alt);
   }
   el.onerror=()=>{slot.textContent='Не удалось открыть файл. '+media.fallback};
   el.src=media.src;
   slot.append(el);
 }
 function play(){
   const run=state.run,film=find(run.id);
   if(run.finished)return result();
   const n=run.answers.length-Number(run.feedback),q=film.questions[run.order[n]];
    const prompt=q[0],options=q.slice(1,4),media=q[4];
    const choice=run.answers[n];
    const questionMedia=media&&media.when!=='answer';
    if(media&&media.when==='answer'&&run.feedback){
      paint('quiz',`<div class="tv-reveal" data-kind="${media.type}"><div class="tv-media tv-media-full"></div>
        <div class="tv-reveal-hud"><span>${choice===0?'Верно!':'Ошибка'} · ${n+1} / 10</span>${button('next',n===9?'Мой результат':'Дальше →','lit')}</div></div>`);
      screen.dataset.reveal='1';
      attachMedia(media);
      return;
    }
    const list=run.options[n].map((v,i)=>{
     const tag=!run.feedback?'':v===0?'right':v===choice?'wrong':'';
     return `<button data-tv="answer" data-value="${v}" class="${tag}" ${run.feedback?'disabled':''}><b>${tag==='right'?'✓':tag==='wrong'?'×':'АБВ'[i]}</b>${escape(options[v])}</button>`;
   }).join('');
   const foot=run.feedback?`<strong>${choice===0?'Верно!':'Ошибка'}</strong>${button('next',n===9?'Мой результат':'Дальше →','lit')}`:
     `<span>Верных ответов · ${tally(run)}</span><span>Для победы · 9 из 10</span>`;
   paint('quiz',heading('ВОПРОС '+(n+1)+' / 10')+`
     <div class="tv-track">${run.order.map((_,i)=>`<i class="${i<run.answers.length?run.answers[i]===0?'yes':'no':i===n?'now':''}"></i>`).join('')}</div>
     <div class="movie">${escape(film.title)} · ${film.year}</div>
      <h2>${escape(prompt)}</h2>${questionMedia?'<div class="tv-media"></div>':''}<div class="tv-options">${list}</div><div class="tv-foot">${foot}</div>`);
    if(questionMedia)attachMedia(media);
  }
 function answer(value){
   const run=state.run;
   if(view!=='quiz'||run.feedback||run.finished||run.answers.length>=10)return;
   run.answers.push(value);run.feedback=true;
   if(run.answers.length===10){
     const s=state.stats[run.id]??={tries:0,wins:0,best:0};
     s.tries++;s.last=tally(run);s.best=Math.max(s.best,s.last);
     if(s.last>=9)s.wins++;
     run.opened=wins()===3&&s.wins===1&&s.last>=9;
   }
   save();play();
 }
 function next(){
   const run=state.run;
   if(!run.feedback||view!=='quiz')return;
   run.feedback=false;
   run.finished=run.answers.length===10;
   save();
   if(run.answers.length===run.adAt)return commercial();
   play();
 }
 function result(){
   const run=state.run,film=find(run.id),points=tally(run);
   const line=run.opened?'Телепрограмма открыта! Теперь можно выбрать любой фильм.':
     unlocked()?'Пройдено фильмов · '+wins()+' из '+tvFilms.length:
     'Побед · '+wins()+' из 3. Чтобы открыть телепрограмму, набери хотя бы 9 из 10 по трём фильмам.';
   paint('result',heading('ИТОГИ ЭФИРА')+`<div class="movie">${escape(film.title)}</div><h2>${points} из 10 · ${points>=9?'Победа!':'Попробуй ещё'}</h2>
     <p>${line}</p>${unlocked()?'':'<p class="tv-today">По всем каналам один и тот же фильм!<br>Завтра покажут другой.</p>'}
     <div class="tv-buttons">${button('retry','Ещё раз','lit')}${unlocked()?button('guide','Телепрограмма')+button('random','Случайный фильм'):''}</div>`);
 }
 function program(){
   if((student&&!unlocked())||view==='ad')return;
   const rows=tvFilms.map((f,i)=>{
     const s=state.stats[f.id];
     return `<button data-tv="select" data-film="${f.id}"><span>${String(i+1).padStart(2,'0')}</span><b>${escape(f.title)}</b>
        <small>${s?'Попыток '+s.tries+' · побед '+s.wins+' · последний '+s.last+'/10':'Ещё не играли'}</small>
        <strong>${s?.wins?'✓ ':''}${s?s.best+'/10':'—'}</strong></button>`;
   }).join('');
   paint('guide',heading('ПРОЙДЕНО '+wins()+' / '+tvFilms.length)+
     `<div class="guide-title"><h2>Телепрограмма</h2><span>Лучший</span></div><div class="tv-list">${rows}</div>`);
 }
 function stopAd(){
   adToken++;
   clearTimeout(breakTimer);
   const video=screen.querySelector('video');
   if(video){video.pause();video.removeAttribute('src');video.load()}
 }
 function resume(){
   if(view!=='ad')return;
   stopAd();
   if(returnToGuide){view='guide';program()}
   else play();
 }
  function commercial(){
    returnToGuide=view==='guide';
    const token=++adToken;
    const src=pick(clips.length?clips:tvCommercials);
    paint('ad',`<div class="ad-card">
      <span class="ad-card-brand" aria-hidden="true">✳ НГ <em>ТВ</em></span>
      <strong>РЕКЛАМА</strong>
      <span class="ad-card-rule" aria-hidden="true"></span>
      <small>Сейчас продолжим</small>
    </div>`);
    breakTimer=setTimeout(()=>showAd(token,src),AD_CARD_MS);
  }
  function showAd(token,src){
    if(token!==adToken)return;
    let ended = false;
    function bumper(){
      if(token!==adToken || ended)return;
      ended = true;
      paint('ad','<div class="bumper"><i>✳</i><h2>С наступающим!</h2><p>Через пару секунд продолжим киноквиз</p></div>');
      breakTimer=setTimeout(resume,4000);
    }
    if(!src)return bumper();
    paint('ad','<div class="ad-stage"></div>');
    const stage=screen.querySelector('.ad-stage');
    const video=document.createElement('video');
    video.controls=false;video.playsInline=true;video.preload='auto';
    video.setAttribute('aria-label','Реклама');
    video.onended=()=>{if(token===adToken)resume()};
    video.onerror=bumper;
    stage.append(video);video.src=src;
    video.play().catch(bumper);
  }
 tv.querySelector('input').onchange=e=>{
   clips.splice(0).forEach(url=>URL.revokeObjectURL(url));
   for(const f of e.target.files)clips.push(URL.createObjectURL(f));
   tv.querySelector('.clip-count').textContent='Роликов · '+clips.length;
 };
 tv.addEventListener('click',e=>{
   const b=e.target.closest('[data-tv]');
   if(!b||b.disabled)return;
   if(!unlocked()&&state.run.day!==today()&&b.dataset.tv!=='off'){
     stopAd();return tune();
   }
   switch(b.dataset.tv){
     case 'answer':return answer(+b.dataset.value);
     case 'next':return next();
     case 'retry':return tune(find(state.run.id));
     case 'random':if(unlocked())tune();return;
     case 'guide':return view==='guide'?play():program();
     case 'preview-guide':if(!student)program();return;
      case 'select':if(view==='guide'&&(unlocked()||!student))tune(find(b.dataset.film));return;
      case 'advert':if(!student)commercial();return;
      case 'off':tv.close();return;
   }
 });
 tv.onclose=()=>{stopAd();screen.replaceChildren()};
 function open(n){
   score=n;
   key='winter-tv-v1-'+(student?'student':'preview');
   load();
   tv.querySelector('.tv-debug').hidden=student;
   tv.showModal();
   if(!state.run||state.run.finished||(!unlocked()&&state.run.day!==today()))tune();
   else play();
   if(window.mountPrizePreview)program();
 }
 return {open};
})();
;
// pc-art.js
// Small canvases keep the same pixel grid on the desktop, puzzle and atlas.
const PCArt=(()=>{
  function sheet(w,h,seed=17){
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d');
    const rand=n=>Math.floor(((seed=seed*16807%2147483647)/2147483647)*n);
    function box(x,y,w,h,color){
      c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
    }
    function oval(x,y,a,b,color){
      for(let i=-b;i<=b;i++){
        const r=Math.round(a*Math.sqrt(1-i*i/(b*b)));
        box(x-r,y+i,2*r+1,1,color);
      }
    }
    function fade(y,h,...colors){
      const g=c.createLinearGradient(0,y,0,y+h);
      colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
      return g;
    }
    function pine(x,y,s){
      oval(x+3,y,s,2,'#23498055');
      box(x-1,y-6,3,7,'#453452');
      for(let j=0;j<3;j++){
        const r=Math.ceil(s*(1-j*.22)),base=y-3-j*s;
        for(let i=0;i<r*2;i++){
          const a=r-Math.floor(i/2);
          box(x-a,base-i,2*a+1,1,i<3?'#14365a':i<6?'#376094':'#83b6e5');
          if(i>=4)box(x-a,base-i,a+1,1,i<6?'#79a2d5':'#e2faff');
        }
      }
    }
    function block(x,y,w,h,lit=true){
      box(x,y-h,w,h,'#586690');box(x+w-7,y-h,7,h,'#334571');
      for(let i=4;i<h;i+=8)for(let j=3;j<w-9;j+=6){
        box(x+j,y-h+i,4,5,'#28395d');
        if(lit&&rand(3))box(x+j,y-h+i,3,4,rand(2)?'#ffc078':'#fff8ad');
      }
      box(x+4,y-h-6,4,6,'#384676');box(x-2,y-h-2,w+4,3,'#fff');
    }
    return {canvas,c,box,oval,fade,pine,block,rand};
  }
  function hills(){
    const {canvas,box,oval,fade,rand}=sheet(640,400);
    box(0,0,640,400,fade(0,280,'#0757bb','#319afb','#a4e9ff'));
    for(const [x,y,s] of [[200,90,22],[520,46,13],[440,153,34],[68,182,16],[590,187,14],[314,133,9]]){
      for(let i=0;i<40;i++){
        const a=rand(6*s)-3*s,r=Math.floor((1-Math.abs(a)/4/s)*(s+rand(s)));
        oval(x+a,y-r/2,r,Math.ceil(r*.65),fade(y-s,s,'#fff','#c0e3ff'));
      }
      for(let j=0;j<12;j++)box(x+rand(s*6)-s*4,y+rand(12),rand(60),1,'#fff9');
    }
    for(let x=0;x<640;x++){
      const y=Math.round(249+27*Math.sin(x/113-3.25)+6*Math.sin(x/63));
      box(x,246+14*Math.cos(x/70)+rand(3),1,170,'#418b6c');
      box(x,y,1,200,fade(y,160,'#afe13e','#6fb920','#349120','#166d35'));
      for(let j=0;j<42;j++)box(x,y+rand(163),rand(4)+1,1,rand(2)?'#faff712d':'#16400720');
      if(rand(6)===0){
        const h=y+24+rand(133);
        box(x,h,1,4,'#185c29');box(x-1,h,3,2,rand(3)?'#fffbdc':'#ffd137');
      }
    }
    return canvas.toDataURL();
  }
  function snow(forest){
    const {canvas,box,oval,fade,pine,block,rand}=sheet(320,320);
    box(0,0,320,320,fade(0,178,'#13285c','#645da2','#ffa884'));
    oval(224,65,24,24,'#ffecaa26');oval(224,65,18,18,'#fff5c8');
    for(let i=0;i<150;i++)box(rand(320),rand(136),1,1,'white');
    for(let i=0;i<24;i++)block(i*16,187,26,18+rand(55));
    box(0,181,320,140,fade(180,140,'#81a6da','#d7edff'));
    if(!forest){block(-8,204,98,137);block(249,211,91,107)}
    for(let i=0;i<36;i++){
      let x=rand(320);
      if(forest||x<127||x>208)pine(x,190+rand(34),6+rand(11));
    }
    for(let i=0;i<112;i++)box(145+Math.sin(i/22)*30-i/3,209+i,21+i,1,'#7293c3');
    pine(38,304,46);pine(295,290,40);
    for(let i=0;i<28;i++)box(36+rand(51)-26,203+rand(86),3,3,['#ff6750','#ffd474','#49fff9'][i%3]);
    for(const [x,y] of [[207,248],[114,228]]){
      box(x-2,y-62,5,63,'#263361');oval(x,y-59,22,22,'#ffb73638');
      box(x-7,y-68,15,17,'#283157');box(x-5,y-66,11,13,'#ffed8a');box(x-9,y-70,19,3,'white');
      oval(x,y,20,4,'#ffeb9855');
    }
    oval(243,294,29,6,'#4978aa');oval(240,274,22,22,'#badcf4');oval(236,271,18,18,'white');
    box(224,254,32,6,'#bc2931');oval(239,243,14,14,'white');
    box(225,226,28,9,'#cf2c44');box(230,221,18,6,'#ee4853');box(235,216,7,6,'white');
    box(230,240,3,3,'#232449');box(240,240,3,3,'#232449');box(220,245,17,3,'#ff7926');
    for(let i=0;i<350;i++)box(rand(320),rand(320),2,2,'#ffffffbb');
    return canvas.toDataURL();
  }
  function icon(key){
    const {canvas,box:b,oval:o}=sheet(32,32);
    const ink='#142954',white='#fff',blue='#1676d0',gold='#ffb526';
    if(key==='system'){
      b(3,22,27,8,ink);b(4,23,25,5,'#cbcfd8');b(18,24,9,2,ink);
      b(4,2,24,21,ink);b(5,3,22,18,'#efeedf');b(7,5,18,14,'#8798ac');
      b(8,6,16,12,blue);b(9,7,14,6,'#40cfff');b(9,7,8,2,white);
    }else if(key==='disc'){
      for(const [r,v] of [[14,ink],[13,white],[12,'#91bfff'],[9,'#cdd6fb'],[6,'#f7ceff'],[4,white],[3,ink]])o(16,16,r,r,v);
      for(let i=4;i<13;i++){b(16-i,16-i/2,i/2,2,'#fffaaa');b(16+i/2,16+i/2,i/2,2,'#6beee1')}
    }else if(key==='friends'){
      for(const [x,y,v] of [[21,9,'#57ae33'],[11,12,blue]]){
        o(x,y+11,9,7,ink);o(x,y+10,8,6,v);o(x,y,7,8,ink);o(x,y,6,7,'#ffd393');b(x-6,y-5,13,4,'#9c4928');b(x-4,y-7,9,2,'#ce6924');
      }
    }else if(key==='lights'){
      o(16,12,11,11,'#843617');o(16,12,10,10,gold);o(15,11,8,8,'#fff366');o(13,8,4,3,white);
      b(10,21,13,8,ink);for(let i=0;i<3;i++)b(11,21+i*3,11,2,'#d5e2ff');
    }else if(key==='snake'){
      for(const [x,y] of [[5,9],[5,15],[5,21],[11,24],[17,24],[23,24],[24,18],[24,12],[24,6]]){
        o(x,y,5,5,ink);o(x,y,4,4,'#8fe039');
      }
      b(21,4,2,3,ink);b(26,4,2,3,ink);o(12,7,5,5,'#ff7a16');
    }else if(key==='tiles'){
      for(let i=0;i<8;i++)b(2+i%3*10,2+Math.floor(i/3)*10,9,9,[gold,blue,'#ef4854'][i%3]);
    }else{
      b(1,6,12,6,'#8d4c10');b(2,7,10,5,gold);b(1,9,29,19,'#834314');b(2,10,27,17,gold);
      b(4,12,23,12,white);b(2,14,29,13,'#c87816');b(3,15,27,11,'#ffe477');b(3,16,27,1,white);
      if(key==='music'){b(18,5,11,4,blue);for(const x of [18,27]){b(x,6,2,16,blue);o(x-2,22,4,3,blue)}}
      if(key==='photos'){b(12,12,18,14,white);b(13,13,16,12,blue);o(23,17,2,2,gold);b(13,21,16,4,'#75bc32')}
      if(key==='study'){b(13,11,16,16,ink);b(14,12,14,14,white);for(let i=0;i<3;i++)b(16,15+i*3,9,1,blue)}
      if(key==='games'){o(19,22,12,7,ink);b(13,18,3,9,white);b(10,21,9,3,white);o(24,21,2,2,'#fa4141')}
    }
    return canvas.toDataURL();
  }
  const icons={};
  return {sheet,hill:hills(),yard:snow(false),forest:snow(true),icon:k=>icons[k]??=icon(k)};
})();
;
// pc-games.js
const PCGames=(()=>{
  let tileMeme='';
  function start(id,{pane,btn,state,hw,save,onTileSolved,track=()=>{}}){
    const upgrade=id==='snake'?hw.cpu:id==='lights'&&hw.ram;
    let extra=false,n,cells,finished,turns,board,flags,marked,mines,showing;
    let body,food,dir,next,timer,paused,touch;
    let tileAspect=1;
    const records=state.records;
    let started;
    function begin(){
      if(!started)track({[id+'Starts']:1});
      started=true;
    }
    const recordKey=()=>id+(extra?'Plus':'');
    const pick=a=>a[Math.floor(Math.random()*a.length)];
    function record(value,lower=false){
      const k=recordKey();
      if(records[k]==null||(lower?value<records[k]:value>records[k])){
        records[k]=value;save();
      }
      best();
    }
    function best(){
      pane.querySelector('.best').textContent='Рекорд · '+(records[recordKey()]??'—')+
        (id==='tiles'?' (ходы)':id==='lights'?' (открыто)':'');
    }
    const status=t=>pane.querySelector('.status').textContent=t;
    const toggle=t=>pane.querySelector('[data-game=toggle]').textContent=t;
    const control=(k,t)=>btn(k,t).replace('data-pc','data-game');
    function near(i,diagonal=false){
      return cells.filter(j=>j!==i&&Math.abs(i%n-j%n)<=1&&Math.abs(Math.floor(i/n)-Math.floor(j/n))<=1&&(diagonal||i%n===j%n||Math.floor(i/n)===Math.floor(j/n)));
    }
    // Картинка пятнашек — из выбранного набора. Квадрат «contain»: картинка
    // видна целиком, а свободные поля закрывает фон игрового поля.
    function tilePicture(){
      const target=board;
      tileAspect=1;
      if(typeof NewYearMemes==='undefined'||!NewYearMemes.files.length){
        target.style.setProperty('--yard','url('+PCArt.yard+')');return;
      }
      const name=NewYearMemes.pick(tileMeme);
      tileMeme=name;
      target.style.setProperty('--yard','url("'+NewYearMemes.url(name)+'")');
      const img=new Image();
      img.onload=()=>{
        if(target!==board||!target.isConnected||!img.naturalWidth)return;
        tileAspect=img.naturalWidth/img.naturalHeight||1;
        tiles();
      };
      img.onerror=()=>{
        if(target!==board||!target.isConnected)return;
        tileAspect=1;target.style.setProperty('--yard','url('+PCArt.yard+')');tiles();
      };
      img.src=NewYearMemes.url(name);
    }
    function init(){
      pane.focus({preventScroll:true});
      clearInterval(timer);started=false;finished=false;turns=0;touch=null;
      n=id==='lights'?(extra?12:8):id==='snake'?12:4;
      cells=Array.from({length:n*n},(_,i)=>i);
      pane.innerHTML=`<div class="controls">${control('new','Заново')}${control('toggle','Старт')}${upgrade?control('mode',id==='snake'?(extra?'Обычная скорость':'Турбо'):(extra?'Поле 8 × 8':'Поле 12 × 12')):''}</div>
        <b class="status" role="status"></b><div class="board" style="--n:${n}"></div><span class="best"></span>
        <div class="hint">${id==='lights'?'Цифра показывает, сколько рядом перегоревших ламп. Отмечай их флажком.':id==='tiles'?'Сдвигай плитки на пустое место.':'Стрелки, WASD или свайп по полю.'}</div>`;
      board=pane.querySelector('.board');
      board.innerHTML=cells.map(i=>id==='snake'?'<i></i>':`<button aria-label="Клетка ${i+1}" data-cell="${i}"></button>`).join('');
      if(id==='lights'){
        mines=null;marked=new Set();flags=false;toggle('Ставить флажки');lights();
      }else if(id==='tiles'){
        tilePicture();
        showing=false;toggle('Оригинал');
        let prev=-1;
        board.order=cells.slice();
        do{
          for(let i=0;i<36;i++){
            const j=board.order.indexOf(15);
            swap(j,pick(near(j).filter(k=>k!==prev)));prev=j;
          }
        }while(solved());
        tiles();
      }else{
        paused=true;body=[65,64,63];food=68;dir=next=1;snake();
      }
      best();
    }
    const count=()=>extra?20:8;
    function lights(){
      status(finished?(turns===cells.length-count()?'Все лампочки горят!':'Лампочка перегорела!'):'Флажки '+marked.size+' / '+count()+' · Открыто '+turns);
      for(const i of cells){
        const el=board.children[i];
        if(finished&&mines?.has(i)){el.className='burnt';el.textContent='×'}
        else if(!el.className)el.textContent=marked.has(i)?'⚑':'';
      }
    }
    function flag(i){
      if(finished||board.children[i].className)return;
      if(marked.has(i))marked.delete(i);
      else if(marked.size<count())marked.add(i);
      lights();
    }
    function reveal(i){
      if(flags)return flag(i);
      if(marked.has(i))return;
      if(!mines){
        begin();
        mines=new Set();
        while(mines.size<count())mines.add(pick(cells.filter(j=>j!==i&&!mines.has(j))));
      }
      if(mines.has(i))finished=true;
      else{
        const queue=[i];
        while(queue.length){
          const j=queue.pop(),el=board.children[j];
          if(el.className||marked.has(j))continue;
          const around=near(j,true),v=around.filter(k=>mines.has(k)).length;
          el.className='lit';el.textContent=v||'';el.style.color=['','#184aba','#287821','#cc2727'][v]||'#781674';
          turns++;
          if(!v)queue.push(...around);
        }
        finished=turns===cells.length-count();
      }
      if(finished&&!mines.has(i))track({lightsWins:1});
      record(turns);lights();
    }
    function swap(i,j){[board.order[i],board.order[j]]=[board.order[j],board.order[i]]}
    const solved=()=>board.order.every((v,i)=>v===i);
    function tiles(){
      board.classList.toggle('original',showing||finished);
      const a=tileAspect,wide=a>=1;
      const sizeX=wide?400:400*a,sizeY=wide?400/a:400;
      for(const [i,v] of board.order.entries()){
        const el=board.children[i];
        const col=v%4,row=Math.floor(v/4);
        const x=wide?col/3:(2*(1-a)+col)/(4*a-1);
        const y=wide?(2*(1-1/a)+row)/(4/a-1):row/3;
        el.style.backgroundSize=sizeX+'% '+sizeY+'%';
        el.style.backgroundPosition=(x*100)+'% '+(y*100)+'%';
        el.className=v===15?'blank':'';
        el.textContent=v===15?'':v+1;
      }
      status((finished?'Двор собран! · мем в «Фотках» · ':'')+'Ходов · '+turns);
    }
    function move(i){
      const j=board.order.indexOf(15);
      if(showing||!near(j).includes(i))return;
      begin();
      swap(i,j);turns++;
      if(solved()){track({tilesWins:1});finished=true;record(turns,true);onTileSolved?.(tileMeme)}
      tiles();
    }
    function snake(){
      for(const i of cells)board.children[i].className=i===food?'fruit':body[0]===i?'head':body.includes(i)?'tail':'';
      status((finished?(body.length===cells.length?'Победа!':'Столкновение!'):paused?'Пауза':extra?'Турбо':'В пути')+' · Мандарины '+turns);
    }
    function step(){
      dir=next;
      const h=body[0]+dir,eat=h===food;
      if(!near(body[0]).includes(h)||body.slice(0,eat?body.length:-1).includes(h))finished=true;
      else{
        body.unshift(h);
        if(eat){
          track({snakeFruit:1});
          record(++turns);food=pick(cells.filter(i=>!body.includes(i)));
          if(food==null)finished=true;
        }else body.pop();
      }
      if(finished){clearInterval(timer);toggle('Ещё раз')}
      snake();
    }
    function pause(){
      if(id!=='snake'||finished)return;
      clearInterval(timer);paused=true;toggle('Продолжить');snake();
    }
    function run(d){
      if(finished)return;
      if(d&&d!==-dir)next=d;
      if(paused){
        begin();
        paused=false;toggle('Пауза');snake();timer=setInterval(step,extra?115:235);
      }
    }
    pane.onclick=e=>{
      const {cell,game}=e.target.dataset;
      if(game==='mode'){extra=!extra;return init()}
      if(game==='new')return init();
      if(finished){if(id==='snake'&&game)return init();return}
      if(game==='toggle'){
        if(id==='lights'){flags=!flags;toggle(flags?'Открывать лампы':'Ставить флажки');e.target.classList.toggle('on',flags)}
        if(id==='tiles'){showing=!showing;toggle(showing?'К игре':'Оригинал');tiles()}
        if(id==='snake')paused?run():pause();
      }
      if(cell!=null)(id==='tiles'?move:reveal)(+cell);
    };
    pane.oncontextmenu=e=>{
      if(id==='lights'&&e.target.dataset.cell!=null){e.preventDefault();flag(+e.target.dataset.cell)}
    };
    pane.onpointerdown=e=>{
      if(id==='snake'&&board.contains(e.target)){touch=[e.clientX,e.clientY];board.setPointerCapture(e.pointerId)}
    };
    pane.onpointerup=e=>{
      if(!touch)return;
      const dx=e.clientX-touch[0],dy=e.clientY-touch[1];touch=null;
      if(Math.max(Math.abs(dx),Math.abs(dy))>12)run(Math.abs(dx)>Math.abs(dy)?Math.sign(dx):n*Math.sign(dy));
    };
    init();
    return {pause,destroy:()=>clearInterval(timer),key(e){
      if(id!=='snake')return;
      const d={ArrowUp:-n,ArrowDown:n,ArrowLeft:-1,ArrowRight:1,KeyW:-n,KeyS:n,KeyA:-1,KeyD:1}[e.code];
      if(d){e.preventDefault();run(d)}
    }};
  }
  return {start};
})();
;
// pc-map.js
const PCMap=(()=>{
  // Своя копия помощника из room.js: карту можно открыть и без комнаты (школьный квест).
  function taskWord(n){
    if(n%100>=11&&n%100<=14)return 'задач';
    return n%10===1?'задача':[2,3,4].includes(n%10)?'задачи':'задач';
  }
  const names=['Каток','Панельки','Лес','Прорубь','Станция','Кинотеатр','Лыжня','Компьютерный клуб','Дворец культуры','Родное окно'];
  const notes=['На бортике забыли варежку. Внутри лежит ключ от шкафчика.','Девятый этаж мигает в такт гирлянде.','На самой высокой ёлке сидит снегирь.','Из лунки торчит серый провод.','Электричка до станции «Ёлочная» отправится в 23:59.','Сегодня вход по кинооткрытке. Первый ряд заняли снеговики.','Кто-то прошёл всю трассу на одной лыже.','Все места заняты. Из наушников слышно «Я уже выхожу!»','На утреннике два Деда Мороза. Оба ищут третьего.','В окне горит лампа. Кажется, дома освободили компьютер.'];
  const roads=[[ [40,80],[133,57],[222,84],[300,69],[394,58],[477,87],[560,64] ],
    [[40,174],[126,153],[215,185],[300,162],[387,181],[475,152],[560,175]],
    [[40,270],[128,291],[215,258],[300,280],[392,269],[473,296],[560,264]]];
  const points=roads.flat(),sites=[1,2,5,8,9,11,12,15,16,19],secrets=[4,10,18];
  const edges=points.map(()=>[]);
  function connect(a,b){edges[a].push(b);edges[b].push(a)}
  points.forEach((_,i)=>{
    if(i%7)connect(i-1,i);
    if(i>=7&&[0,3,6].includes(i%7))connect(i-7,i);
  });
  function route(from,to){
    const queue=[[from]],seen=new Set([from]);
    while(queue.length){
      const path=queue.shift(),last=path.at(-1);
      if(last===to)return path;
      for(const j of edges[last])if(!seen.has(j)){seen.add(j);queue.push([...path,j])}
    }
  }
  function start({pane,btn,state,save,score,hw},place){
    const profile=[['Учебник',34],['Зимние задачи',score],['Тренировка ЕГЭ',47]],fixed=3;
    const caches=['Провод','Замёрзший курсор','Сугроб'];
    const found=['Ты потянул за провод. В панельке погас свет.','Курсор примёрз к стеклу. Пришлось отогреть его дыханием.','На сугробе табличка «Идёт загрузка». Под ней ещё один сугроб.'];
    const controls=(k,t)=>btn(k,t).replace('data-pc','data-trip');
    pane.innerHTML='<div class="routes">'+profile.map(([name,n],i)=>controls('r'+i,name+' · '+n)).join('')+'</div>'+
      '<div class="viewport"><div class="land"></div></div><div class="trip" role="status"></div>'+
      '<div class="extras">'+controls('fish',score>=40?'Мышь с шариком':'Мышь · шаг 40')+controls('ski',score>=80?'Дискета':'Дискета · шаг 80')+
      '<span>Демопрофиль · Исправлено ошибок · '+fixed+'</span></div>';
    const land=pane.querySelector('.land'),trip=pane.querySelector('.trip'),view=land.parentNode;
    const {canvas}=PCArt.sheet(600,340);
    const night=hw.gpu;
    let here=7,frame,journey,paused=false,ski=false;
    function line(ctx,a,b,w,col){
      ctx.strokeStyle=col;ctx.lineWidth=w;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();
    }
    function river(y){return Math.round(300+Math.sin(y/33)*19)}
    function draw(){
      const {canvas:scene,c,box,oval,rand,pine,block,fade}=PCArt.sheet(600,340);
      box(0,0,600,340,fade(0,340,'#8fbee3','#d7f2fe','#87b6de'));
      for(let i=0;i<650;i++)oval(rand(600),rand(340),rand(8),1,'#ffffff54');
      for(let y=0;y<340;y++){
        const x=river(y);
        box(x-24,y,48,1,'#fff');box(x-21,y,42,1,'#4885bc');box(x-17,y,35,1,'#69b4df');
        box(x+rand(25)-15,y,rand(9),1,'#ace7ff');
      }
      for(let y=0;y<365;y+=8)for(let x=0;x<600;x+=13){
        if(Math.abs(x-river(y))<26||[40,560].some(v=>Math.abs(x-v)<18)||rand(4)===0)continue;
        const s=5+rand(8);
        if(roads.some(road=>road.slice(1).some(([b,h],i)=>{
          const [a,k]=road[i],dy=y-(k+(x-a)/(b-a)*(h-k));
          return x>=a-12&&x<b+12&&dy>=-16&&dy<=4*s+9;
        })))continue;
        pine(x+rand(8),y,s);
      }
      for(const [w,col] of [[18,'#6796bf'],[15,'#f4fcff'],[10,'#c3d9ee']]){
        edges.forEach((links,i)=>links.filter(j=>j>i).forEach(j=>line(c,points[i],points[j],w,col)));
      }
      for(let y=49;y<300;y+=4){
        box(291,y,18,4,'#613e40');box(292,y,16,3,'#ae7952');
      }
      for(const y of [69,162,280])for(let x=257;x<345;x+=4){
        const i=[69,162,280].indexOf(y)*7+(x<300?2:3);
        const [a,b]=points[i],[d,e]=points[i+1],h=b+(x-a)*(e-b)/(d-a);
        box(x,h-8,4,17,'#543443');box(x,h-7,3,14,'#c38a58');
      }
      if(night)box(0,0,600,340,'#10175193');
      sites.forEach((p,i)=>{
        const [x,y]=points[p];
        if(score<i*10+7)return;
        const t=y-15;
        oval(x,t,25,7,night?'#25375a':'#799cc1');
        if(i===0||i===3){
          oval(x,t-2,23,7,i?'#162849':'#82e7ff');
          if(!i){
            for(let k=-18;k<=18;k+=9)box(x+k,t-11,2,7,'#ab3740');
            box(x-18,t-11,38,2,'#fff');
          }
          for(let j=0;j<4;j++)box(x-14+j*6,t-5+j,9,1,night?'#ffcd7c':'#fff');
          if(i===3&&night)for(let j=0;j<6;j++)box(x+9-rand(5),t-6+j*2,rand(9)+2,1,'#fff48e');
        }else if(i===2){pine(x-12,t,8);pine(x+11,t,9);pine(x,t+4,12);box(x,t-34,5,3,'red')}
        else if(i===6){
          for(const offset of [0,5])line(c,[x-18,t-21+offset],[x+15,t+offset],2,'#fff');
          box(x-15,t-32,2,19,'#58233b');box(x-13,t-32,12,7,'#ff3a3a');
        }else{
          block(x-18,t,37,i===1?36:21,i!==1||!state.found.includes(0));
          if(i===1)block(x+5,t+3,24,30,!state.found.includes(0));
          else if(i===4){oval(x,t-24,8,8,'#69293a');oval(x,t-24,6,6,'white');box(x,t-29,1,6,'black')}
          else if(i===8){for(let j=-16;j<18;j+=8)box(x+j,t-21,4,21,'#fff')}
          else if(i===9){box(x-9,t-18,16,15,'#ffde67');box(x-2,t-18,2,15,'#56263a')}
          else{box(x-18,t-28,36,12,i===5?'#bd2542':'#363683');c.fillStyle='white';c.font='bold 9px monospace';c.fillText(['КИНО','КЛУБ'][i===5?0:1],x-11,t-19)}
        }
      });
      profile.forEach(([,n],i)=>{
        const count=i===1?10:Math.min(12,Math.ceil(n/10));
        for(let j=0;j<count;j++){
          const pos=(j+.5)*6/(i===1?10:12),k=Math.floor(pos);
          const [a,b]=roads[i][k],[d,e]=roads[i][k+1];
          const x=a+(d-a)*(pos-k),y=b+(e-b)*(pos-k)+19;
          box(x-1,y-12,3,13,'#323554');box(x-4,y-16,9,8,'#313856');
          if(i!==1||n>=(j+1)*10){
            oval(Math.round(x),Math.round(y)-12,11,11,'#ffbf444d');box(x-3,y-15,7,6,'#fff580');
          }
        }
      });
      if(ski){
        c.setLineDash([5,4]);
        for(const [i,j] of [[12,13],[13,20],[20,19],[19,18],[18,17]])line(c,points[i],points[j],3,'#fc3850');
        c.setLineDash([]);
      }
      canvas.getContext('2d').drawImage(scene,0,0);
    }
    draw();land.append(canvas);
    function marker(i,text,title,cls){
      const el=document.createElement('button');
      el.textContent=text;el.title=title;el.setAttribute('aria-label',title);
      el.className=cls;el.dataset.trip=i;
      position(el,points[i]);land.append(el);
    }
    function position(el,[x,y]){
      el.style.left=x/6+'%';el.style.top=y/3.4+'%';
    }
    sites.forEach((p,i)=>{
      const n=7+10*i;
      marker(p,n,names[i]+' · шаг '+n,score>=n?'site':'locked');
    });
    secrets.slice(0,fixed).forEach((p,i)=>marker(p,state.found.includes(i)?'✓':'?',caches[i],'cache'));
    const hero=document.createElement('i');hero.className='walker';land.append(hero);position(hero,points[here]);
    function focus(x){
      if(view.clientWidth<land.clientWidth)view.scrollLeft=x/600*land.clientWidth-view.clientWidth/2;
    }
    function arrive(action){
      const i=sites.indexOf(here),s=secrets.indexOf(here);
      if(action==='fish')trip.textContent='Прорубь · За проводом из воды вытянулась вторая мышь. Шарик на месте!';
      else if(action==='ski')trip.textContent='Лыжня · Красный пунктир ведёт вдоль опушки к деревянному мосту.';
      else if(action.startsWith('r')){
        const [name,n]=profile[+action[1]];
        trip.textContent=name+' · Решено '+n+' '+taskWord(n)+(action==='r1'?' из 100':'');
      }else if(s>=0){
        if(state.found.includes(s))trip.textContent=caches[s]+' · Тайник пуст. Находка уже у тебя.';
        else{
          state.found.push(s);save();trip.textContent=found[s];
          land.querySelector('[data-trip="'+here+'"]').textContent='✓';
          if(s===0)draw();
        }
      }else trip.textContent=names[i]+' · '+(score<7+i*10?'Откроется на шаге '+(7+i*10):i===1&&state.found.includes(0)?'В доме темно. Зато теперь видно звёзды.':notes[i]);
    }
    function walk(time){
      if(paused||!journey)return;
      const j=journey;
      if(j.path.length){
        const [x,y]=points[here],[a,b]=points[j.path[0]];
        j.t=Math.min(1,j.t+(j.last?Math.min(time-j.last,60):0)/(Math.hypot(a-x,b-y)*3));
        j.last=time;
        const pos=[x+(a-x)*j.t,y+(b-y)*j.t];
        position(hero,pos);focus(pos[0]);
        if(j.t===1){here=j.path.shift();j.t=0}
        frame=requestAnimationFrame(walk);
      }else{journey=null;arrive(j.action)}
    }
    function visit(action){
      if(journey)return;
      if(action==='fish'&&score<40||action==='ski'&&score<80){
        trip.textContent=action==='fish'?'Мышь откроется на шаге 40.':'Дискета откроется на шаге 80.';return;
      }
      const dest=({fish:8,ski:12,r0:6,r1:13,r2:20})[action]??+action;
      if(action==='ski'){ski=true;draw()}
      if(matchMedia('(prefers-reduced-motion: reduce)').matches){
        here=dest;position(hero,points[here]);focus(points[here][0]);return arrive(action);
      }
      trip.textContent='Идём по тропинке…';
      journey={action,path:route(here,dest).slice(1),t:0};walk();
    }
    pane.onclick=e=>{if(e.target.dataset.trip)visit(e.target.dataset.trip)};
    trip.textContent='Выбери дорогу или номер. Знак «?» отмечает тайник.';
    if(view.clientWidth<land.clientWidth)trip.textContent+=' Листай карту вбок.';
    if(place!=null)visit(String(sites[place]));
    return {pause(){paused=true;cancelAnimationFrame(frame)},resume(){
      if(!paused)return;paused=false;if(journey){journey.last=null;walk()}
    },destroy(){cancelAnimationFrame(frame)}};
  }
  return {start,names};
})();
;
// answer-fields.js
const QuestAnswer = (() => {
  function fields(task, saved = []) {
    const game = task.type === '№ 19–21';
    const [rows, cols] = task.shape || [1, 1];
    const count = game ? 4 : rows * cols;
    // Старые черновики хранили пары чисел в одном поле.
    const split = value => (value || '').trim().split(/[\s,;]+/);
    let values = saved;
    if (game && saved.length === 3) {
      const pair = split(saved[1]);
      values = [saved[0], pair[0], pair[1], saved[2]];
    } else if (count > 1 && saved.length === 1) {
      values = split(saved[0]);
    }
    const box = document.createElement('div');
    box.className = 'questAnswer';
    function cell(label, index) {
      const input = document.createElement('input');
      input.name = 'answer';
      input.required = true;
      input.maxLength = count > 1 ? 40 : 512;
      input.spellcheck = false;
      input.setAttribute('aria-label', label);
      input.setAttribute('value', values[index] || '');
      if (count > 1) {
        input.inputMode = 'numeric';
        input.pattern = '-?[0-9]+';
        input.title = 'Введи одно целое число';
      }
      return input;
    }
    if (count === 1) {
      const label = document.createElement('label');
      label.append('Ответ ', cell('Ответ', 0));
      return label.outerHTML;
    }
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Ответ');
    let index = 0;
    const widths = game ? [1, 2, 1] : Array(rows).fill(cols);
    widths.forEach((width, r) => {
      const row = table.insertRow();
      const title = game ? '№ ' + (19+r) : 'Строка ' + (r+1);
      if (game) {
        const th = document.createElement('th');
        th.scope = 'row';
        th.textContent = title;
        row.append(th);
      }
      for (let c = 0; c < width; c++) {
        const td = row.insertCell();
        td.append(cell(title + ', столбец ' + (c+1), index++));
      }
    });
    box.append('Ответ', table);
    box.insertAdjacentHTML('beforeend', '<small>Можно вставить весь вывод программы.</small> <button type="button" class="clearCells">Очистить</button>');
    return box.outerHTML;
  }

  const inputs = form => Array.from(form.querySelectorAll('input[name=answer]'));
  const values = form => inputs(form).map(input => input.value.trim());
  document.addEventListener('paste', event => {
    const target = event.target;
    if (!target.matches('.questAnswer input') || target.readOnly) return;
    const parts = event.clipboardData.getData('text').trim().split(/[\s,;]+/);
    if (parts.length < 2) return;
    event.preventDefault();
    const cells = inputs(target.form);
    const start = cells.indexOf(target);
    if (start + parts.length > cells.length) {
      target.setCustomValidity('Для вставки не хватает ячеек. Проверь количество чисел.');
      target.reportValidity();
      target.setCustomValidity('');
      return;
    }
    parts.forEach((value, i) => cells[start+i].value = value);
    target.dispatchEvent(new Event('input', {bubbles:true}));
  });
  document.addEventListener('click', event => {
    if (!event.target.matches('.clearCells')) return;
    const cells = inputs(event.target.form);
    if (cells[0].readOnly) return;
    cells.forEach(input => input.value = '');
    cells[0].focus();
    cells[0].dispatchEvent(new Event('input', {bubbles:true}));
  });
  return {fields, values};
})();
;
// rewards.js
const Rewards = (() => {
  const food = (step,index) => ({
    step, index, key:index===10?'fruit':'dish'+index, type:'food', category:'Блюдо',
    get name(){return index===10?'Мандарины':Supper.reward(index)[0]},
    action:'table', label:'К столу', target:'#deskFood [data-bite="'+index+'"]',
    note:index===10?'Нажми на мандарин, чтобы снять кожуру. Только не оставляй её на столе!':
      'Я поставил блюдо в передний ряд. На столе можно поменять блюда местами.'
  });
  const toy = (step,index) => ({
    step, index, key:index===0?'ball':'toy'+index, type:'toy', category:'Ёлочная игрушка',
    get name(){return index===0?'Стеклянный шар':Fir.reward(index,0)[0]},
    action:'fir', label:'К ёлке', target:'#tree [data-ornament="'+index+'"]',
    note:'Игрушка уже на ёлке. Если захочешь, перевесь её на другую ветку.'
  });
  const disc = (step,game,id) => ({
    step, game, key:game==='snake'?'disc':game, type:'disc', category:'Диск',
    get name(){return Family.names[game]},
    label:'Вставить диск', target:'#'+id, note:'Диск лежит на столе. Вставь его в компьютер, чтобы установить игру.'
  });
  const gear = (step,key,name,label) => ({
    step, key, name, type:key, action:key, category:key==='film'?name:'Подарок',
    label, target:'#room [data-go="'+key+'"]',
    note:{
      sled:'Санки у батареи. Нажми на них, чтобы отправиться на горку.',
      ski:'Лыжи стоят у окна. Нажми на них, чтобы выйти на старт биатлона.',
      ice:'Коньки висят на батарее. Нажми на них, чтобы отправиться на каток.',
      film:'Телевизор уже на тумбе. Включай и попробуй угадать фильм.'
    }[key]
  });
  const all = [
    disc(5,'snake','gameDisc'), food(6,10), gear(7,'sled','Санки','На горку'),
    toy(8,0), food(9,0), gear(10,'film','Телевизор','Включить телевизор'),
    {step:GARLAND_STEP,key:'garland',type:'garland',name:'Гирлянда на ёлке',category:'Гирлянда на ёлке',
      action:'fir',label:'К ёлке',target:'#tree .wire',note:'Гирлянда висит на ёлке. Нажми на ёлку, чтобы зажечь её, погасить или выбрать узор.'},
    toy(12,1), disc(15,'tiles','tilesDisc'), food(16,1), toy(18,2),
    gear(20,'ski','Лыжи и биатлон','На лыжню'), food(23,2), toy(28,3),
    disc(30,'lights','lightsDisc'), food(31,3), toy(35,4), food(39,4),
    gear(40,'ice','Коньки','На каток'), toy(43,5), food(47,5),
    {step:50,key:'tinsel',type:'tinsel',name:'Мишура на ёлку',category:'Подарок',
      action:'fir',label:'К ёлке',target:'#tree .foil',note:'Я украсил ветки мишурой. Нажми на ёлку, чтобы снять её или повесить снова.'},
    toy(55,6),food(60,6),toy(65,7),food(70,7),toy(75,8),food(80,8),food(85,9),toy(90,9),
    {step:100,key:'star',type:'star',name:'Звезда на ёлку',category:'Звезда на ёлку',
      action:'fir',label:'К ёлке',target:'#tree .ruby',note:'Все 100 задач решены! Звезда на верхушке, олени у двери. С Новым годом!'}
  ];
  const excuses = [
    'Выйди на минутку в коридор и посчитай, сколько там оленей. У меня по списку девять, а из-под ёлки почему-то торчит десятый хвост.',
    'Загляни на кухню. Снегурочка спросила, сколько класть горошка в оливье, а я по ошибке ответил «два ведра». Беги, пока она не открыла второе!',
    'Проверь, пожалуйста, коврик у двери. Я вытер ноги, а на коврике остались следы копыт. Кажется, я опять перепутал валенки.',
    'Посмотри в коридоре, кто там звонит. Если это опять олень, скажи ему, что звонок работает. Мы уже поняли.',
    'Сходи на кухню и выключи чайник. Он уже третий раз свистит «В лесу родилась ёлочка», а я всё время вступаю не там.',
    'Проверь, не замёрз ли снеговик на лестничной площадке. Только в квартиру его не пускай. В прошлый раз мы его шваброй собирали.',
    'Загляни в прихожую. Если увидишь там мой мешок, сделай вид, что не видел. Мы играем в прятки.',
    'Сбегай на кухню за ложкой. Маленькой! С большой Снегурочка меня к торту больше не подпускает.',
    'Выйди в коридор и громко досчитай до десяти. Я тут кое-что уронил, и мне нужно понять, насколько хорошо слышно через дверь.',
    'Проверь, не убежали ли мои валенки. Я их на ночь поставил у двери, а утром один уже в лифте ехал.'
  ];
  function place(gift) {
    if(gift.type==='food') Supper.placeDish(gift.index);
    if(gift.type==='toy') Fir.hangToy(gift.index);
    if(gift.type==='tinsel') Fir.addTinsel();
    if(gift.type==='garland') Fir.addGarland();
  }
  return {all,place,excuse:gift=>excuses[all.indexOf(gift)%excuses.length]};
})();
;
// room-editor-loader.js
// CodeMirror и редактор задачи грузятся один раз — при первом нажатии
// «Python / C++». На старте комнаты их нет в основном бандле.
const RoomEditor = (() => {
  let loading = null;
  function load() {
    if (window.CodeMirror && typeof window.codeRunner === 'function' && typeof window.pythonDesk === 'function') {
      return Promise.resolve();
    }
    loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'room.editor.bundle.js';
      script.async = true;
      script.onload = () => {
        if (window.CodeMirror && typeof window.codeRunner === 'function' && typeof window.pythonDesk === 'function') resolve();
        else reject(new Error('editor bundle'));
      };
      script.onerror = () => {
        loading = null;
        script.remove();
        reject(new Error('editor bundle'));
      };
      document.head.append(script);
    });
    return loading;
  }
  return {load};
})();
;
// pc-tasks.js
const QuestBook = (() => {
  const key = 'pc-answers-v1';
  let bank, csrf, variants, selected, prizeContents = {};
  const local = () => JSON.parse(roomStore.getItem(key) || '{}');
  const save = (id, entry) => roomStore.setItem(key, JSON.stringify({...local(), [id]:entry}));
  const normalize = s => s.trim().toLowerCase().replace(/ё/g,'е').replace(/[\s,;]+/g,' ');

  async function load() {
    if (bank) return;
    if (!playerId) {
      bank = window.SCHOOL_TASKS;
      return;
    }
    const response = await fetch('tasks/');
    if (!response.ok) throw Error();
    const data = await response.json();
    csrf = data.csrf;
    bank = data.tasks;
    prizeContents = data.prizeContents || {};
    if(preview){
      const state=local();
      for(const t of bank.slice(4,preview.count)) state[t.id] ??= {correct:true,values:[]};
      roomStore.setItem(key,JSON.stringify(state));
    }
  }
  async function check(task, answer) {
    if (!playerId) return normalize(answer) === normalize(task.answer.replace(/(19|20|21) – /g,''));
    const response = await fetch('tasks/', {
      method:'POST', headers:{'X-CSRFToken':csrf},
      body:new URLSearchParams({task:task.id, answer})
    });
    if (!response.ok) throw Error();
    return (await response.json()).correct;
  }

  // В автономном макете и у ученика видны только категории сюрпризов.
  const levels = [[4,'Компьютер'], ...Rewards.all.map(g=>[g.step,g.category])];

  function prizes(pane, total) {
    const next = levels.find(([step]) => step>total);
    function label([step,category]) {
      const name = Intro.openedName(step) || prizeContents[step];
      return name && name!==category ? category+' · '+name : category;
    }
    const rows = levels.map(level => {
      const step = level[0], more = step-total;
      const received = step===4 || !!Intro.openedName(step);
      const status = received ? '✓ Получено' : more<=0 ? 'Заработано' :
        'Ещё '+more+' '+taskWord(more);
      return `<li value="${step}" class="${more<=0?'earned':level===next?'upcoming':''}">
        <b>${step}</b><span>${label(level)}</span><em>${status}</em></li>`;
    });
    pane.innerHTML = `<div class="prizeBanner">
      <span class="giftIcon" aria-hidden="true"></span>
      <div>Решено ${total} из ${bank.length}
        <strong>${next?'Следующий приз – '+label(next):'Все задачи решены!'}</strong>
        <progress value="${total}" max="${bank.length}"></progress>
      </div>
    </div>
    <div class="prizeColumns"><span>Решено</span><span>Приз</span><span>Статус</span></div>
    <ol class="prizeList" aria-label="Призы за решённые задачи" tabindex="0">${rows.join('')}</ol>`;
    const list = pane.querySelector('.prizeList');
    const target = list.querySelector('.upcoming') || list.lastElementChild;
    list.scrollTop = target.offsetTop - list.clientHeight/2 + target.offsetHeight/2;
  }

  function start(pane, app) {
    let reading = false, editor;
    function destroy() {
      editor?.destroy();
      editor = null;
    }
    const q = selector => pane.querySelector(selector);
    const solved = (t,state) => t.paper || state[t.id]?.correct;
    function firstOpen(indices, state) {
      return indices.find(i => !solved(bank[i], state));
    }
    function map() {
      destroy();
      reading = false;
      const state = local();
      const total = bank.filter(t => solved(t,state)).length;
      const tabs = variants.map((indices, i) => {
        const count = indices.filter(n => solved(bank[n], state)).length;
        return `<button data-variant="${i}" aria-pressed="${selected===i}">
          <b>Вариант ${i+1}</b><span>${count===indices.length?'✓ ':''}${count} из ${indices.length}</span>
          <progress aria-label="Решено в варианте ${i+1}" value="${count}" max="${indices.length}"></progress></button>`;
      });
      const current = variants[selected];
      const first = firstOpen(current, state);
      const rows = current.map(n => {
        const t = bank[n], done = solved(t,state);
        const status = done ? (t.paper ? '✓ Листок' : '✓') : state[t.id]?.values.some(Boolean) ? 'Черновик' : '→';
        return `<button data-task="${n}" class="${done?'finished':''}"><b>${t.type}</b><span>${t.title}</span>
          <strong>${status}</strong></button>`;
      });
      pane.innerHTML = `<div class="variantHeader"><div class="bookHead"><b>Всего решено ${total} из ${bank.length}</b>
        <progress aria-label="Общий прогресс" value="${total}" max="${bank.length}"></progress>
        ${total===bank.length?'Все задачи решены!':first===undefined?'Вариант решён!':'<button data-task="'+first+'">К первой нерешённой →</button>'}</div>
        <div class="variants" role="group" aria-label="Варианты">${tabs.join('')}</div></div>
        <div class="bookList">${rows.join('')}</div>`;
      pane.scrollTop = 0;
    }
    function task(index) {
      destroy();
      reading = true;
      selected = variants.findIndex(indices => indices.includes(index));
      roomStore.setItem('quest-variant', String(selected));
      const t = bank[index], entry = local()[t.id];
      pane.innerHTML = `<div class="bookHead"><button data-list>← Вариант ${selected+1}</button>
        <b>Задание ${t.type}</b>
        ${t.paper?'':'<button class="pythonToggle" aria-expanded="false">Python / C++</button>'}</div>
        <div class="workspace">
        <article><h3>${t.title}</h3><div class="statement"></div>
        <form autocomplete="off">${QuestAnswer.fields(t, entry?.values)}
        <button class="checkAnswer">Проверить</button></form><div role="status"></div></article></div>`;
      pane.scrollTop = 0;
      q('.statement').innerHTML = t.paper ? paperTasks.find(p => p.id===t.id).condition : t.condition;
      for (const a of pane.querySelectorAll('article a')) {
        if (!playerId) a.href = new URL(a.getAttribute('href'),new URL('school/',location.href));
        a.download = '';
      }
      if (!t.paper) {
        const toggle = q('.pythonToggle');
        toggle.onclick = async () => {
          const visible = toggle.getAttribute('aria-expanded') !== 'true';
          if (!editor) {
            const label = toggle.textContent;
            toggle.disabled = true;
            toggle.textContent = 'Загрузка редактора…';
            try {
              await RoomEditor.load();
              editor = pythonDesk(q('.workspace'), t, csrf);
            } catch {
              toggle.disabled = false;
              toggle.textContent = label;
              feedback.textContent = 'Редактор не загрузился. Попробуй ещё раз.';
              return;
            }
            toggle.disabled = false;
          }
          toggle.setAttribute('aria-expanded', String(visible));
          toggle.textContent = visible ? 'Скрыть редактор' : 'Python / C++';
          editor.show(visible);
        };
      }
      const form = q('form'), feedback = q('[role=status]');
      const inputs = Array.from(form.querySelectorAll('input,textarea'));
      const values = () => inputs.map(input => input.value);
      function success() {
        if (t.paper) form.hidden = true;
        inputs.forEach(input => input.readOnly = true);
        form.querySelector('.checkAnswer').hidden = true;
        const state = local();
        const current = variants[selected];
        const next = firstOpen(current.slice(current.indexOf(index)+1), state) ?? firstOpen(current, state);
        const other = variants.findIndex(indices => firstOpen(indices,state) !== undefined);
        feedback.className = 'passed';
        feedback.innerHTML = (t.paper?'✓ Решено на листке.':'✓ Верно!') +
          (next !== undefined ? ` <button data-task="${next}">Следующая нерешённая →</button>` :
            other < 0 ? ' Все 100 задач решены!' :
              ` Вариант решён! <button data-variant="${other}">К варианту ${other+1} →</button>`);
      }
      if (solved(t,local())) return success();
      form.oninput = () => {
        feedback.textContent = '';
        save(t.id, {values:values()});
      };
      form.onsubmit = async e => {
        e.preventDefault();
        const answer = values();
        const button = form.querySelector('.checkAnswer');
        button.disabled = true;
        inputs.forEach(input => input.readOnly = true);
        try {
          const correct = await check(t,answer.join(' '));
          RoomStats.add({checks:1,wrong:Number(!correct)});
          if (!form.isConnected) return;
          if (correct) {
            save(t.id, {values:answer,correct:true});
            success();
            Intro.offerGift();
            feedback.scrollIntoView({block:'nearest'});
            return;
          }
          feedback.textContent = 'Неверно. Попробуй ещё раз.';
        } catch {
          feedback.textContent = 'Не удалось проверить ответ. Попробуй ещё раз.';
        }
        inputs.forEach(input => input.readOnly = false);
        button.disabled = false;
        feedback.scrollIntoView({block:'nearest'});
      };
    }
    pane.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-list')) map();
      if (b.hasAttribute('data-variant')) {
        selected = Number(b.dataset.variant);
        roomStore.setItem('quest-variant', String(selected));
        map();
      }
      if (b.hasAttribute('data-task')) task(Number(b.dataset.task));
    };
    async function init() {
      pane.textContent = 'Открываем карту…';
      try { await load(); }
      catch {
        pane.innerHTML = 'Карта не загрузилась. <button>Попробовать ещё раз</button>';
        q('button').onclick = init;
        return;
      }
      if (!pane.isConnected) return;
      if (app==='prizes') {
        const state = local();
        prizes(pane, bank.filter(t => solved(t,state)).length);
      } else {
        if (!variants) {
          variants = groupTasks();
          const saved = roomStore.getItem('quest-variant');
          const state = local();
          selected = saved !== null && variants[Number(saved)] ? Number(saved) :
            Math.max(0, variants.findIndex(indices => firstOpen(indices, state) !== undefined));
        }
        map();
      }
    }
    init();
    return {destroy, back() { if (!reading) return false; map(); return true; }};
  }
  function solutionCount() {
    return preview && !bank ? preview.count : paperTasks.length + Object.values(local()).filter(entry => entry.correct).length;
  }
  function answers(){
    const entries=Object.entries(local()).filter(([,a])=>a.correct);
    return Object.fromEntries(entries.map(([id,a])=>[id,a.values.join(' ')]));
  }
  function groupTasks(){
    // В каждом типе первая задача идёт в первый вариант, вторая во второй и т. д.
    const counts = new Map();
    const groups = [];
    bank.forEach((t, index) => {
      const variant = counts.get(t.type) || 0;
      (groups[variant] ??= []).push(index);
      counts.set(t.type, variant+1);
    });
    return groups;
  }
  async function variantProgress(){
    await load();
    const state = local();
    return (variants || groupTasks()).map(group =>
      group.filter(i => bank[i].paper || state[bank[i].id]?.correct).length);
  }
  return {start, solutionCount, answers, variantProgress};
})();
;
// computer.js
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
;
// ../../static/js/marker.js
/**
 * Маркер поверх страницы: учитель обводит условие у проектора, ученик черкает
 * на уроке у себя. Подмешивается в presentMode() (present-mode.js), поэтому
 * есть везде, где есть режим проектора: статья, тренировка, вариант, практикум.
 * Разметка – слой и панель – в _present_mode.html.
 *
 * Слой – SVG внутри .present-root размером со всё содержимое, и едет он вместе
 * с текстом сам, силами браузера. Первая версия держала холст размером с окно
 * и перерисовывала его на scroll – но браузер прокручивает страницу в своём
 * потоке и сообщает скрипту кадром позже, и рисунок заметно отставал от
 * текста, пока крутят колесо. Холст же во всю высоту длинной статьи упирается
 * в предел около 16 000 px; у SVG предела нет – контуры не хранят пикселей.
 *
 * Ластик – штрих в <mask>: всё нарисованное до него заворачивается в
 * <g mask>, нарисованное после лежит снаружи. Так «Отменить» снимает ластик
 * как обычный штрих, а по стёртому можно рисовать заново.
 *
 * Все имена с префиксом marker: состояние родителя Alpine ищет через общий
 * прокси, и поле `color` у компонента страницы молча перекрыло бы наше.
 *
 * ponytail: рисунок живёт до перезагрузки, на сервер и в localStorage не
 * уходит – так решено; сохранять, если попросят, – сериализовать `sheets`.
 */
const MARKER_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#111827', '#ffffff'];
const MARKER_SIZES = [2, 4, 8, 14, 24];
const SVG_NS = 'http://www.w3.org/2000/svg';

function markerMode({ surface, onToggle } = {}) {
    // Штрихи и узлы – в замыкании, не в состоянии Alpine: тысячи точек в
    // реактивном Proxy тормозят, а DOM-узел в нём перестаёт равняться себе
    // (та же грабля, что в present-mode.js про fullscreenElement).
    const sheets = {};          // ключ задачи/слайда -> массив штрихов
    let key = '';
    let stroke = null;          // штрих, который сейчас ведут
    let svg = null, root = null, offset = 0;
    const paths = new WeakMap(); // штрих -> его <path>, чтобы дописывать точки

    const strokes = () => (sheets[key] ||= []);
    const editable = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const node = (tag, attrs) => {
        const n = document.createElementNS(SVG_NS, tag);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        return n;
    };
    // Точка без движения – тоже штрих: круглый конец рисует кружок.
    const pathD = (pts) => 'M' + pts.map(p => p[0] + ' ' + p[1]).join('L') + (pts.length === 1 ? 'l0.01 0' : '');

    // Точки храним от левого края .present-root, а слой растянут на всю
    // ширину окна: у страниц задач корень – центрированная колонка
    // max-w-7xl, и без этого поля слева и справа от неё были бы не для
    // рисования. Сдвиг колонки возвращает transform группы.
    function point(e) {
        const r = svg.getBoundingClientRect();
        return [Math.round(e.clientX - r.left - offset), Math.round(e.clientY - r.top)];
    }

    // Слой по размеру содержимого. У полноэкранного корня своя прокрутка, и
    // высота берётся из scrollHeight – но слой сам входит в него, поэтому
    // сначала сжимаем его в ноль, иначе он никогда не станет короче.
    function sync() {
        svg.style.width = svg.style.height = '0';
        const r = root.getBoundingClientRect();
        offset = surface ? 0 : Math.max(0, r.left);
        svg.style.left = -offset + 'px';
        svg.style.width = (surface ? root.clientWidth : Math.max(root.scrollWidth + offset, document.documentElement.clientWidth)) + 'px';
        svg.style.height = root.scrollHeight + 'px';
        if (svg.lastChild) svg.lastChild.setAttribute('transform', `translate(${offset} 0)`);
    }

    function render() {
        const defs = node('defs');
        let group = node('g');
        strokes().forEach((s, i) => {
            const p = node('path', { d: pathD(s.pts), 'stroke-width': s.size });
            paths.set(s, p);
            if (!s.erase) {
                p.setAttribute('stroke', s.color);
                group.append(p);
                return;
            }
            // Белое – видно, чёрное – стёрто. Прямоугольник с запасом во все
            // стороны: координаты маски живут в сдвинутой группе.
            const mask = node('mask', { id: 'marker-m' + i, maskUnits: 'userSpaceOnUse', x: -1e5, y: -1e5, width: 2e5, height: 2e5 });
            p.setAttribute('stroke', '#000');
            mask.append(node('rect', { x: -1e5, y: -1e5, width: 2e5, height: 2e5, fill: '#fff' }), p);
            defs.append(mask);
            const wrapped = node('g', { mask: `url(#marker-m${i})` });
            wrapped.append(group);
            group = node('g');
            group.append(wrapped);
        });
        group.setAttribute('transform', `translate(${offset} 0)`);
        svg.replaceChildren(defs, group);
    }

    return {
        markerOn: false,
        markerColor: MARKER_COLORS[0],
        markerSize: MARKER_SIZES[1],
        markerErase: false,
        markerColors: MARKER_COLORS,
        markerSizes: MARKER_SIZES,

        markerInit() {
            root = surface || document.querySelector('.present-root');
            svg = root && root.querySelector('.marker-layer');
            if (!svg) return;
            sync();

            svg.addEventListener('pointerdown', (e) => {
                if (!this.markerOn || e.button > 0) return;
                svg.setPointerCapture(e.pointerId);
                // Ластик шире маркера: линия с круглыми концами шире своей
                // середины, и ластик той же толщины оставлял бы ореол.
                stroke = {
                    color: this.markerColor, erase: this.markerErase,
                    size: this.markerErase ? Math.max(20, this.markerSize * 3) : this.markerSize,
                    pts: [point(e)],
                };
                strokes().push(stroke);
                render();
            });
            svg.addEventListener('pointermove', (e) => {
                if (!stroke) return;
                // Быстрое движение браузер склеивает в одно событие – без
                // промежуточных точек окружность выходит многоугольником.
                const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
                for (const ev of (evs.length ? evs : [e])) stroke.pts.push(point(ev));
                paths.get(stroke).setAttribute('d', pathD(stroke.pts));
            });
            const end = () => { stroke = null; };
            svg.addEventListener('pointerup', end);
            svg.addEventListener('pointercancel', end);

            // Содержимое растёт без смены размера окна: открыли разбор,
            // догрузилась картинка, сменилась задача. Корень в полном экране
            // размером с окно и сам не растёт – следим и за его детьми.
            const ro = new ResizeObserver(() => sync());
            ro.observe(root);
            [...root.children].forEach(c => ro.observe(c));
            window.addEventListener('resize', sync);
            document.addEventListener('fullscreenchange', sync);

            document.addEventListener('keydown', (e) => {
                if (surface && !surface.getClientRects().length) return;
                if (editable(e.target) || e.target.closest?.('.CodeMirror')) return;
                if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    this.markerToggle();
                } else if (this.markerOn && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
                    e.preventDefault();
                    this.markerUndo();
                }
            });
        },

        markerToggle() {
            this.markerOn = !this.markerOn;
            onToggle?.(this.markerOn);
            stroke = null;
            if (svg) sync();
        },

        // Ключ собирает _present_mode.html: полный экран или нет + номер
        // задачи/слайда. Рисунок у доски и рисунок в обычной вёрстке – разные:
        // текст там лежит в других местах.
        markerKey(k) {
            key = String(k);
            stroke = null;
            if (svg) { sync(); render(); }
        },

        markerPick(color) { this.markerColor = color; this.markerErase = false; },
        markerUndo() { strokes().pop(); render(); },
        markerClear() { sheets[key] = []; if (svg) render(); },
    };
}
;
// paper.js
const Paper = (() => {
  const el = id => document.getElementById(id);
  const surface = el('paperSurface');
  const pen = markerMode({surface, onToggle(on) {
    el('penSwitch').setAttribute('aria-pressed', on);
    el('pens').hidden = !on;
    surface.querySelector('svg.marker-layer').classList.toggle('drawing', on);
  }});
  pen.markerInit();
  const [colors, sizes] = el('pens').querySelectorAll('select');
  const names = ['Красный','Оранжевый','Жёлтый','Зелёный','Синий','Фиолетовый','Чёрный','Белый'];
  pen.markerColors.forEach((c,i) => colors.add(new Option(names[i], c)));
  pen.markerSizes.forEach(n => sizes.add(new Option(n+' пкс', n)));
  sizes.value = pen.markerSize;
  colors.onchange = () => {
    pen.markerPick(colors.value);
    el('eraser').setAttribute('aria-pressed', false);
  };
  sizes.onchange = () => pen.markerSize = Number(sizes.value);
  el('penSwitch').onclick = () => pen.markerToggle();
  el('eraser').onclick = () => {
    pen.markerErase = !pen.markerErase;
    el('eraser').setAttribute('aria-pressed', pen.markerErase);
  };
  el('undoInk').onclick = () => pen.markerUndo();
  el('clearInk').onclick = () => pen.markerClear();

  // Координаты задают только раскладку. Все рёбра и веса берём из условия.
  const layouts = {
    P01: ['ДПКМОЁСТ', [[27,140],[126,32],[126,269],[220,100],[363,32],[412,157],[353,269],[554,137]]],
    D01: ['АБВГДЕЖЗК', [[27,151],[115,32],[115,295],[212,32],[259,205],[370,310],[388,134],[377,28],[550,196]]],
    D02: ['АБВГДЕЖЗ', [[28,124],[138,32],[166,147],[149,269],[317,32],[336,151],[357,269],[541,133]]],
    D03: ['АБВГДЕЖЗИК', [[26,123],[103,32],[119,215],[218,32],[240,215],[342,32],[364,160],[467,265],[481,104],[554,184]]]
  };
  function readEdges(table, directed) {
    const edges = [];
    for (const row of table.tBodies[0].rows) {
      const [a,b] = Array.from(row.cells, c => c.textContent.trim());
      if (directed) {
        for (const [,to,w] of b.matchAll(/([А-ЯЁ])\s*–\s*(\d+)/g)) edges.push([a,to,Number(w)]);
      } else edges.push([...a.split('–'),Number(b)]);
    }
    return edges;
  }
  function graph(id, table) {
    const [letters, points] = layouts[id];
    const directed = id !== 'D02';
    const edges = readEdges(table, directed);
    const xy = name => points[letters.indexOf(name)];
    let lines = '', labels = '', nodes = '';
    const height = Math.max(...points.map(p => p[1]))+32;
    for (const [a,b,w] of edges) {
      const [x,y] = xy(a), [u,v] = xy(b);
      const dx = u-x, dy = v-y, len = Math.hypot(dx,dy);
      const end = directed ? 23 : 20;
      lines += '<line x1="'+(x+20*dx/len)+'" y1="'+(y+20*dy/len)+'" x2="'+(u-end*dx/len)+'" y2="'+(v-end*dy/len)+'"'+(directed?' marker-end="url(#roadArrow)"':'')+'/>';
      // Сдвигаем подпись вдоль ребра, если середина попала на перекрёсток.
      const f = [.5,.37,.63,.29,.71].find(t => edges.every(([c,d]) => {
        if (c===a && d===b) return true;
        const [i,j]=xy(c), [k,l]=xy(d);
        const px=x+t*dx-i, py=y+t*dy-j;
        const s=Math.max(0,Math.min(1,(px*(k-i)+py*(l-j))/((k-i)**2+(l-j)**2)));
        return Math.hypot(px-s*(k-i),py-s*(l-j))>24;
      })) ?? .5;
      labels += '<text x="'+(x+f*dx)+'" y="'+(y+f*dy)+'">'+w+'</text>';
    }
    for (const letter of letters) {
      const [x,y] = xy(letter);
      nodes += '<g transform="translate('+x+' '+y+')"><circle r="20"/><text>'+letter+'</text></g>';
    }
    return '<svg class="roads" viewBox="0 0 582 '+height+'" role="img" aria-label="'+
      (directed?'Дороги со стрелками. Время в минутах':'Линии гирлянды. Длина в метрах')+'">'+
      '<defs><marker id="roadArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path fill="#324d70" d="M0 0L10 5 0 10Z"/></marker></defs>'+
      '<g stroke="#324d70" stroke-width="2.5">'+lines+'</g><g class="weights">'+labels+'</g>'+nodes+'</svg>';
  }
  function open(t) {
    if (pen.markerOn) pen.markerToggle();
    el('worksheet').hidden = false;
    const problem = el('problem');
    problem.innerHTML = t.condition;
    const table = problem.querySelector('table');
    table.insertAdjacentHTML('beforebegin', graph(t.id, table));
    pen.markerKey(t.id);
  }
  // Отдельные учебные графы. Каждый кадр хранит состояние после шага,
  // чтобы стрелка «назад» восстанавливала и метки, и выбранные рёбра.
  const shortest = {
    points: {А:[38,110], Б:[133,52], В:[133,170], Г:[246,52], Д:[320,170]},
    weights: {АБ:7, АВ:2, ВБ:2, ВГ:6, ВД:12, БГ:1, ГД:3},
    frames: [
      {times:[0,'∞','∞','∞','∞'], text:'Найдём кратчайший путь из А в Д. В А ставим 0 минут. Знак ∞ означает, что путь в этот пункт пока неизвестен.'},
      {times:[0,7,2,'∞','∞'], visited:'А', taken:['АБ','АВ'],
       text:'Из А до Б ехать 7 минут, до В – 2 минуты. Выбираем В, потому что 2 меньше 7.'},
      {times:[0,4,2,8,14], visited:'АВ', taken:['АВ','ВБ','ВГ','ВД'],
       text:'Из В проверяем три дороги. До Б теперь 2 + 2 = 4 минуты вместо 7. До Г получаем 2 + 6 = 8, до Д – 2 + 12 = 14. У Б наименьшая метка из оставшихся.'},
      {times:[0,4,2,5,14], visited:'АВБ', taken:['АВ','ВБ','БГ','ВД'],
       text:'Через Б до Г получается 4 + 1 = 5 минут вместо 8. Заменяем стрелку В → Г на Б → Г. Теперь выбираем Г.'},
      {times:[0,4,2,5,8], visited:'АВБГ', taken:['АВ','ВБ','БГ','ГД'],
       text:'Через Г до Д ехать 5 + 3 = 8 минут. По дороге В → Д получалось 14 минут. Меняем метку Д на 8.'},
      {times:[0,4,2,5,8], visited:'АВБГД', taken:['АВ','ВБ','БГ','ГД'],
       text:'Обводим Д. Чтобы восстановить маршрут, идём от финиша против зелёных стрелок. Получаем Д ← Г ← Б ← В ← А.'},
      {times:[0,4,2,5,8], visited:'АВБГД', taken:['АВ','ВБ','БГ','ГД'],
       text:'Кратчайший маршрут А → В → Б → Г → Д занимает 2 + 2 + 1 + 3 = 8 минут.'}
    ]
  };
  const garland = {
    points: {Д:[38,35], Е:[38,150], А:[316,90], Б:[178,35], В:[178,150]},
    weights: {ДЕ:2, БВ:3, АБ:4, АВ:5, ВД:6, ДБ:8, ЕВ:11},
    frames: [
      {text:'Соединим пять площадок. Будем брать линии от самой короткой к самой длинной и пропускать те, что замыкают цикл.'},
      {taken:['ДЕ'], text:'Берём самую короткую линию Д–Е. Пока нужно 2 м гирлянды.'},
      {taken:['ДЕ','БВ'], text:'Берём Б–В. Теперь есть две отдельные пары площадок. Итого 2 + 3 = 5 м.'},
      {taken:['ДЕ','БВ','АБ'], text:'Присоединяем А к Б. Теперь из А можно дойти до В через Б. Итого 5 + 4 = 9 м.'},
      {taken:['ДЕ','БВ','АБ'], skip:'АВ', text:'Пропускаем А–В (5 м). Уже есть путь А–Б–В, поэтому новая линия замкнула бы цикл. Длина остаётся прежней – 9 м.'},
      {taken:['ДЕ','БВ','АБ','ВД'], text:'Линия В–Д соединяет две группы площадок. Все пять площадок связаны четырьмя линиями. Минимальная длина гирлянды равна 2 + 3 + 4 + 6 = 15 м.'}
    ]
  };
  function example(id, hint) {
    const tree = id === 'D02';
    const {points, weights, frames} = tree ? garland : shortest;
    const demo = document.createElement('div');
    demo.className = 'walk';
    hint.querySelector('summary').after(demo);
    demo.innerHTML = `<div class="walkTitle">Пример · ${tree?'Пять площадок':'Путь из А в Д'}</div>
      <svg viewBox="0 0 360 ${tree?188:224}" role="img" aria-label="Учебный граф с пятью вершинами"></svg>
      <div class="walkButtons"><button type="button">▶ Показать шаги</button>
      <button type="button" aria-label="Предыдущий шаг">←</button><span></span>
      <button type="button" aria-label="Следующий шаг">→</button></div>
      <p aria-live="polite"></p>`;
    const [play,back,next] = demo.querySelectorAll('button');
    let step = 0, timer;
    function pause() {
      clearInterval(timer);
      timer = null;
      play.textContent = step===frames.length-1 ? '↻ Повторить' : '▶ Показать шаги';
    }
    function render(n) {
      step = n;
      const {visited='', taken=[], skip, times, text} = frames[n];
      const active = new Set(tree ? taken.join('') : visited);
      let lines = '', labels = '', nodes = '';
      for (const [edge,w] of Object.entries(weights)) {
        const [a,b] = edge;
        const [x,y] = points[a], [u,v] = points[b];
        const dx=u-x, dy=v-y, len=Math.hypot(dx,dy);
        const replay = !tree && n===frames.length-1;
        const fresh = replay || !frames[n-1]?.taken?.includes(edge);
        const line = `x1="${x+dx*19/len}" y1="${y+dy*19/len}" x2="${u-dx*22/len}" y2="${v-dy*22/len}"`;
        lines += `<line ${line} ${tree?'':'marker-end="url(#roadArrow)"'}/>`;
        if (taken.includes(edge)) lines += `<line ${line} pathLength="1" style="animation-delay:${replay?taken.indexOf(edge)*.7:0}s" class="taken ${fresh?'tracing':''}"/>`;
        if (skip===edge) lines += `<line ${line} class="skipped"/>`;
        labels += `<text class="cost" x="${(x+u)/2}" y="${(y+v)/2}">${w}</text>`;
      }
      Object.entries(points).forEach(([name,[x,y]],i) => {
        nodes += `<g transform="translate(${x} ${y})" class="${active.has(name)?'visited':''}">
          <circle r="19"/><text>${name}</text>
          ${tree?'':`<text class="time" y="${y<100?-36:37}">${times[i]} мин</text>`}</g>`;
      });
      demo.querySelector('svg').innerHTML = lines + labels + nodes;
      demo.querySelector('span').textContent = step ? `Шаг ${step} из ${frames.length-1}` : 'Старт';
      demo.querySelector('p').textContent = text;
      back.disabled = step===0;
      next.disabled = step===frames.length-1;
      if (next.disabled) pause();
    }
    back.onclick = () => { pause(); render(step-1); };
    next.onclick = () => { pause(); render(step+1); };
    play.onclick = () => {
      if (timer) return pause();
      if (next.disabled) render(0);
      play.textContent = 'Ⅱ Пауза';
      timer = setInterval(() => {
        if (!hint.open || !demo.getClientRects().length) return pause();
        render(step+1);
      }, 6500);
      render(step+1);
    };
    hint.ontoggle = () => {
      if (!hint.open) pause();
      else hint.scrollIntoView({block:'start'});
    };
    render(0);
  }
  return {open, example};
})();
;
// intro-tasks.js
const paperTasks = [
  {
    "id": "P01",
    "title": "Дорога на каток",
    "answer": "12 6",
    "condition": "<p>Дед Мороз выезжает из пункта Д в пункт Т. Дороги односторонние. Для каждого пункта в таблице перечислены все выходящие из него дороги и время в пути по каждой дороге.</p>\r\n<table>\r\n<thead>\r\n<tr>\r\n<th>Из пункта</th>\r\n<th>Дороги: куда – сколько минут</th>\r\n</tr>\r\n</thead>\r\n<tbody>\r\n<tr>\r\n<td>Д</td>\r\n<td>П – 3; К – 5; М – 8</td>\r\n</tr>\r\n<tr>\r\n<td>П</td>\r\n<td>К – 2; М – 5</td>\r\n</tr>\r\n<tr>\r\n<td>К</td>\r\n<td>М – 2; О – 6; С – 10</td>\r\n</tr>\r\n<tr>\r\n<td>М</td>\r\n<td>О – 3; Ё – 7; С – 4</td>\r\n</tr>\r\n<tr>\r\n<td>О</td>\r\n<td>Ё – 1; Т – 2</td>\r\n</tr>\r\n<tr>\r\n<td>Ё</td>\r\n<td>Т – 1; С – 3</td>\r\n</tr>\r\n<tr>\r\n<td>С</td>\r\n<td>Т – 1</td>\r\n</tr>\r\n</tbody>\r\n</table>\r\n<p>Маршрут – это последовательность пунктов, по которой можно проехать из Д в Т по указанным дорогам. Различные маршруты различаются хотя бы одним пунктом в последовательности.</p>\r\n<p>Найдите наименьшее возможное время в пути и число различных маршрутов с таким временем в пути. В ответе запишите два числа: сначала время, затем число маршрутов.</p>",
    "shape": [
      1,
      2
    ]
  },
  {
    "id": "D01",
    "title": "Дорога к ёлке",
    "answer": "21",
    "condition": "<p>Дед Мороз выезжает из пункта А в пункт К. Дороги односторонние. В таблице для каждого пункта перечислены все выходящие из него дороги и время в пути по каждой дороге в минутах; других дорог нет.</p>\r\n<table>\r\n<thead>\r\n<tr>\r\n<th>Из пункта</th>\r\n<th>Дороги: куда – сколько минут</th>\r\n</tr>\r\n</thead>\r\n<tbody>\r\n<tr>\r\n<td>А</td>\r\n<td>Б – 4; В – 9</td>\r\n</tr>\r\n<tr>\r\n<td>Б</td>\r\n<td>В – 3; Г – 8; Д – 12</td>\r\n</tr>\r\n<tr>\r\n<td>В</td>\r\n<td>Г – 2; Д – 7; Е – 13</td>\r\n</tr>\r\n<tr>\r\n<td>Г</td>\r\n<td>Д – 4; Е – 9; Ж – 11</td>\r\n</tr>\r\n<tr>\r\n<td>Д</td>\r\n<td>Е – 2; Ж – 8; З – 12</td>\r\n</tr>\r\n<tr>\r\n<td>Е</td>\r\n<td>Ж – 3; К – 6</td>\r\n</tr>\r\n<tr>\r\n<td>Ж</td>\r\n<td>З – 4; К – 9</td>\r\n</tr>\r\n<tr>\r\n<td>З</td>\r\n<td>К – 3</td>\r\n</tr>\r\n<tr>\r\n<td>К</td>\r\n<td>–</td>\r\n</tr>\r\n</tbody>\r\n</table>\r\n<p>Маршрут – последовательность пунктов, по которой можно проехать из А в К по указанным дорогам. Найдите наименьшее возможное время в пути из А в К. В ответе запишите одно целое число – время в минутах.</p>",
    "shape": null
  },
  {
    "id": "D02",
    "title": "Гирлянда над городком",
    "answer": "31",
    "condition": "<p>В снежном городке есть восемь площадок: А, Б, В, Г, Д, Е, Ж, З. Между некоторыми парами площадок можно протянуть гирлянду. Возможные линии и их длины в метрах перечислены в таблице; каждая линия двусторонняя, и других линий нет.</p>\r\n<table>\r\n<thead>\r\n<tr>\r\n<th>Линия</th>\r\n<th style=\"text-align: right;\">Длина, м</th>\r\n</tr>\r\n</thead>\r\n<tbody>\r\n<tr>\r\n<td>А–Б</td>\r\n<td style=\"text-align: right;\">4</td>\r\n</tr>\r\n<tr>\r\n<td>А–В</td>\r\n<td style=\"text-align: right;\">7</td>\r\n</tr>\r\n<tr>\r\n<td>А–Г</td>\r\n<td style=\"text-align: right;\">9</td>\r\n</tr>\r\n<tr>\r\n<td>Б–В</td>\r\n<td style=\"text-align: right;\">3</td>\r\n</tr>\r\n<tr>\r\n<td>Б–Д</td>\r\n<td style=\"text-align: right;\">8</td>\r\n</tr>\r\n<tr>\r\n<td>В–Г</td>\r\n<td style=\"text-align: right;\">5</td>\r\n</tr>\r\n<tr>\r\n<td>В–Д</td>\r\n<td style=\"text-align: right;\">6</td>\r\n</tr>\r\n<tr>\r\n<td>В–Е</td>\r\n<td style=\"text-align: right;\">11</td>\r\n</tr>\r\n<tr>\r\n<td>Г–Е</td>\r\n<td style=\"text-align: right;\">12</td>\r\n</tr>\r\n<tr>\r\n<td>Г–Ж</td>\r\n<td style=\"text-align: right;\">10</td>\r\n</tr>\r\n<tr>\r\n<td>Д–Е</td>\r\n<td style=\"text-align: right;\">2</td>\r\n</tr>\r\n<tr>\r\n<td>Д–Ж</td>\r\n<td style=\"text-align: right;\">13</td>\r\n</tr>\r\n<tr>\r\n<td>Д–З</td>\r\n<td style=\"text-align: right;\">9</td>\r\n</tr>\r\n<tr>\r\n<td>Е–Ж</td>\r\n<td style=\"text-align: right;\">4</td>\r\n</tr>\r\n<tr>\r\n<td>Е–З</td>\r\n<td style=\"text-align: right;\">8</td>\r\n</tr>\r\n<tr>\r\n<td>Ж–З</td>\r\n<td style=\"text-align: right;\">7</td>\r\n</tr>\r\n</tbody>\r\n</table>\r\n<p>Нужно выбрать набор линий так, чтобы от любой площадки можно было добраться до любой другой по выбранным линиям, а суммарная длина выбранных линий была наименьшей. Найдите эту наименьшую суммарную длину. В ответе запишите одно целое число – метры.</p>",
    "shape": null
  },
  {
    "id": "D03",
    "title": "За Снегурочкой",
    "answer": "28",
    "condition": "<p>Дед Мороз выезжает из пункта А в пункт К. Дороги односторонние; в таблице для каждого пункта перечислены все выходящие из него дороги и время в пути в минутах. Других дорог нет.</p>\r\n<table>\r\n<thead>\r\n<tr>\r\n<th>Из пункта</th>\r\n<th>Дороги: куда – сколько минут</th>\r\n</tr>\r\n</thead>\r\n<tbody>\r\n<tr>\r\n<td>А</td>\r\n<td>Б – 3; В – 6</td>\r\n</tr>\r\n<tr>\r\n<td>Б</td>\r\n<td>В – 2; Г – 7</td>\r\n</tr>\r\n<tr>\r\n<td>В</td>\r\n<td>Г – 3; Д – 9</td>\r\n</tr>\r\n<tr>\r\n<td>Г</td>\r\n<td>Д – 2; Е – 8</td>\r\n</tr>\r\n<tr>\r\n<td>Д</td>\r\n<td>Ж – 4; З – 9</td>\r\n</tr>\r\n<tr>\r\n<td>Е</td>\r\n<td>Ж – 3; И – 10</td>\r\n</tr>\r\n<tr>\r\n<td>Ж</td>\r\n<td>З – 2; И – 6</td>\r\n</tr>\r\n<tr>\r\n<td>З</td>\r\n<td>И – 3; К – 7</td>\r\n</tr>\r\n<tr>\r\n<td>И</td>\r\n<td>К – 4</td>\r\n</tr>\r\n<tr>\r\n<td>К</td>\r\n<td>–</td>\r\n</tr>\r\n</tbody>\r\n</table>\r\n<p>По пути из А в К Дед Мороз обязательно должен заехать в пункт Е за Снегурочкой. Найдите наименьшее возможное время в пути такого маршрута (маршрута из А в К, проходящего через Е). Время маршрута – сумма времён всех пройденных дорог. В ответе запишите одно целое число – минуты.</p>",
    "shape": null
  }
];
;
// unbox.js
async function unwrapGift(start, wrap, item, view, frame, gift) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = document.getElementById('unbox');
  const box = stage.querySelector('.package');
  const flying = stage.querySelector('.flyingPC');
  const kind = gift?.type || 'computer';
  stage.dataset.item = kind;
  flying.removeAttribute('style');
  flying.replaceChildren();
  if (kind==='toy') flying.innerHTML=Fir.icon(gift.index);
  flying.classList.toggle('mandarins',kind==='food' && gift.index===10);
  if (kind==='food' && gift.index!==10) flying.style.backgroundPosition=(gift.index%4*100/3)+'% '+(Math.floor(gift.index/4)*50)+'%';
  if (kind==='disc') flying.style.backgroundImage=getComputedStyle(item).backgroundImage;
  if (kind==='tinsel') flying.innerHTML='<svg viewBox="28 42 235 264">'+Fir.tinsel+'</svg>';
  if (kind==='star') flying.innerHTML='<svg viewBox="120 0 54 54">'+Fir.topper+'</svg>';
  box.dataset.wrap = wrap;
  const motions = [];
  const sparks = [];
  let skipped = false;
  function skip(e) {
    e.preventDefault();
    skipped = true;
    for (const motion of motions) motion.finish();
  }
  function move(node, keys, duration, delay=0, easing='ease-in-out') {
    const motion = node.animate(keys, {duration, delay, easing, fill:'both'});
    motions.push(motion);
    return motion.finished;
  }
  stage.oncancel = skip;
  stage.querySelector('button').onclick = skip;
  stage.showModal();
  try {
    const w = stage.clientWidth, h = stage.clientHeight;
    const size = box.offsetWidth;
    // Кнопка охватывает только правые 66% коробки, выступающие из-за ёлки.
    const x = start.right - start.height/2 - w/2;
    const y = start.top + start.height/2 - h/2;
    const scale = start.height/size;
    const dark = stage.querySelector('.burst');
    move(dark, [{opacity:0},{opacity:1}],520);
    move(box, [
      {transform:`translate(${x}px,${y}px) scale(${scale})`},
      {transform:'translateY(-5%) scale(1.06) rotate(-4deg)',offset:.64},
      {transform:'none',offset:.8},
      {transform:'rotate(4deg)',offset:.9},
      {transform:'rotate(-3deg) scale(.96)'}
    ],920);
    move(box.querySelector('.lid'), [
      {transform:'none'}, {transform:'translate(12%,-48%) rotate(18deg)',opacity:1},
      {transform:'translate(65%,-100%) rotate(65deg)',opacity:0}
    ],680,920,'ease-out');
    move(box.querySelector('.bottom'), [
      {transform:'none'}, {transform:'translateY(16%)',opacity:1},
      {transform:'translateY(64%) scale(.84)',opacity:0}
    ],850,920);
    for (let i=0; i<20; i++) {
      const star = document.createElement('span');
      star.className = 'spark';
      star.textContent = i%3 ? '✦' : '❄';
      star.style.fontSize = (13+i%4*5)+'px';
      stage.insertBefore(star, flying);
      sparks.push(star);
      const a = i*Math.PI/10, r = size*(.66+(i%3)*.16);
      move(star, [{opacity:0,transform:'scale(.2)'},{opacity:1,offset:.2},
        {opacity:0,transform:`translate(${r*Math.cos(a)}px,${r*Math.sin(a)}px) rotate(135deg)`}],
        900+i%4*110,990+i%5*28,'ease-out');
    }
    await move(flying, [
      {transform:'translateY(25%) scale(.08)',opacity:0},
      {transform:'translateY(-15%) scale(.55)',opacity:1,offset:.31},
      {transform:'translateY(-6%) scale(1.04)',opacity:1,offset:.8},
      {transform:'none',opacity:1}
    ],790,1100,'ease-out');
    if (skipped) return;
    // Переводим камеру к столу, пока подарок остаётся в центре экрана.
    const from = view.scrollLeft;
    frame(view);
    const to = view.scrollLeft;
    view.scrollLeft = from;
    const begin = performance.now();
    while (!skipped) {
      const now = await new Promise(requestAnimationFrame);
      const t = Math.min(1, (now-begin)/760);
      view.scrollLeft = from+(to-from)*t*t*(3-2*t);
      if (t>=1) break;
    }
    if (skipped) return;
    const target = item.getBoundingClientRect();
    const dx = target.left+target.width/2-w/2;
    const dy = target.top+target.height/2-h/2;
    const tilt = kind==='disc' ? ' rotate(8deg) skewX(-17deg) scaleY(.5)' : '';
    const dest = `translate(${dx}px,${dy}px) scale(${(kind==='disc'?item.offsetWidth:target.width)/flying.offsetWidth})`+tilt;
    move(dark,[{opacity:1},{opacity:0}],640);
    await move(flying,[{transform:'none'}, {transform:dest,offset:.83},
      {transform:dest+' translateY(-2%)',offset:.92},{transform:dest}],850);
    if (!skipped) {
      stage.querySelector('button').style.visibility = 'hidden';
      await move(flying,[{opacity:1},{opacity:1}],700);
    }
  } finally {
    stage.close();
    flying.replaceChildren();
    stage.querySelector('button').style.visibility = '';
    for (const motion of motions) motion.cancel();
    for (const star of sparks) star.remove();
  }
}
;
// intro.js
const Intro = (() => {
  const sheet = document.getElementById('post');
  const room = document.getElementById('room');
  const letter = document.getElementById('letter');
  const parcel = document.getElementById('parcel');
  const rewards = Rewards.all;
  const byGame = id => rewards.find(g=>g.game===id);
  const hasDisc = id => received(byGame(id));
  const installed = id => state[byGame(id).key]==='installed';
  const hasFood = index => rewards.some(g=>g.type==='food' && g.index===index && received(g));
  const hasToy = index => rewards.some(g=>g.type==='toy' && g.index===index && received(g));
  const hasGarland = () => !!rewards.find(g=>g.type==='garland' && received(g));
  const toyLevel = () => rewards.filter(g=>g.type==='toy' && received(g)).length;
  const received = gift => state[gift.key]==='opened' || state[gift.key]==='installed';
  const openedName = step => rewards.find(g => g.step===step && received(g))?.name;
  const waiting = () => rewards.find(g => state[g.key]==='gift');
  function install(id) {
    if (!hasDisc(id)) return;
    state[byGame(id).key] = 'installed';
    save();
    render();
  }
  const key = 'intro-2007-v1';
  let active = false;
  let state = {solved: [], stage: 'paper'};
  const save = () => roomStore.setItem(key, JSON.stringify(state));
  const hasComputer = () => active && state.stage === 'opened';

  function render() {
    room.classList.toggle('intro', active);
    letter.hidden = !active || state.stage !== 'paper' || state.solved.length === paperTasks.length;
    for (const g of rewards) {
      if (g.game) room.querySelector(g.target).hidden = !hasComputer() || state[g.key]!=='opened';
      if (['sled','ski','ice','film'].includes(g.type)) room.classList.toggle('has-'+g.key,hasComputer() && received(g));
    }
    room.classList.toggle('has-food',hasComputer() && !!openedName(6));
    room.classList.toggle('has-toy',hasComputer() && !!openedName(8));
    parcel.hidden = !active || (state.stage!=='gift' && !waiting());
    if (!parcel.hidden) {
      // Уже выданная коробка сохраняет обёртку до распаковки.
      if (state.wrap == null) {
        const last = roomStore.getItem('last-wrap');
        const choices = ['0','1','2','3'].filter(w => w !== last);
        state.wrap = choices[Math.floor(Math.random() * choices.length)];
        roomStore.setItem('last-wrap', state.wrap);
        save();
      }
      parcel.dataset.wrap = state.wrap;
    }
    document.querySelector('[data-go="computer"]').hidden = active && !hasComputer();
    draw();
  }
  function enter(on) {
    active = on && (playerId ? document.body.classList.contains('theme-aplus') : location.hash !== '#feast');
    if (active) state = JSON.parse(roomStore.getItem(key)) || state;
    if (active) {
      score = 0;
      RoomStats.begin();
    }
    if (active && preview && !roomStore.getItem(key)) {
      room.classList.add('intro');
      state.solved=paperTasks.slice(0,preview.count).map(t=>t.id);
      const last=preview.animate ? preview.count : -1;
      state.stage=preview.count<4?'paper':last===4?'gift':'opened';
      for (const gift of rewards.filter(g=>g.step<=preview.count)) {
        state[gift.key]=gift.step===last?'gift':gift.game?'installed':'opened';
        if (received(gift)) Rewards.place(gift);
      }
      save();
    }
    render();
    const firstVisit = active && state.stage==='paper' && !state.solved.length && !roomStore.getItem('memory-read');
    // Примерка призов и старые сохранения могут пропустить вступление.
    if (active) displayYear(firstVisit ? '2027' : roomStore.getItem('calendar-year') || '2007');
    if (firstVisit) {
      showMemory(false);
    } else if (hasComputer() && openedName(100) && !preview && !roomStore.getItem('square-seen')) {
      showMemory(true);
    }
    if (active && state.stage === 'paper' && letter.hidden) leave();
    if (hasComputer()) offerGift();
  }
  function frame(view) {
    if (!active) return;
    const landing = room.querySelector('[data-arriving]');
    const x = !parcel.hidden ? .11 : landing ?
      (landing.getBoundingClientRect().left+landing.getBoundingClientRect().width/2-room.getBoundingClientRect().left)/room.clientWidth :
      state.stage==='opened' ? .735 : .78;
    view.scrollLeft = x * room.clientWidth - view.clientWidth / 2;
  }
  function exit() {
    if (!active) return;
    if (state.stage==='paper' && state.solved.length===paperTasks.length) state.stage = 'gift';
    else {
      const pending = rewards.find(g => state[g.key]==='pending');
      if (!hasComputer() || !pending) return;
      state[pending.key] = 'gift';
    }
    delete state.wrap;
    save();
  }
  function show(title, content) {
    document.getElementById('worksheet').hidden = true;
    document.getElementById('noteText').innerHTML = content;
    document.getElementById('postTitle').textContent = title;
    document.getElementById('closeNote').onclick = () => sheet.close();
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    document.getElementById('postTitle').focus({preventScroll:true});
  }
  function leave() {
    show('Есть ещё одно дело…', '<p>Сбегай на кухню, проверь, не убежало ли оливье. Я тут пока… ёлку подержу.</p><p>И дверь за собой прикрой. У меня скотч очень громкий.</p><button class="gold" id="out">Выйти из комнаты</button>');
    document.getElementById('out').onclick = () => {
      sheet.close();
      changeMode(false);
    };
  }
  function offerGift() {
    if (!hasComputer() || waiting() || rewards.some(g => state[g.key]==='pending')) return;
    const count = QuestBook.solutionCount();
    if(count===100)Square.join();
    const gift = rewards.find(g => count>=g.step && !received(g));
    if (!gift) return;
    state[gift.key] = 'pending';
    save();
    show('Уже '+count+' '+taskWord(count)+'!', '<p>'+Rewards.excuse(gift)+'</p><p class="signature">Дед Мороз</p><button class="gold" id="out">Выйти из комнаты</button>');
    document.getElementById('out').onclick = () => {
      sheet.close();
      Family.off();
      changeMode(false);
    };
  }
  // Если несколько порогов пройдены подряд, выдаём коробки по одной.
  for (const dialog of document.querySelectorAll('#post,#family,#supper,#workshop,#race,#slide,#rink,#cinema')) {
    dialog.addEventListener('close', () => {
      if (!document.querySelector('dialog[open]')) offerGift();
    });
  }
  function read() {
    if (state.solved.length === paperTasks.length) return leave();
    show('Выручай!', '<p>До Нового года пара часов, а я застрял у катка. Олени съели мою карту. Хорошо хоть таблицы с дорогами остались.</p>' +
      '<p>Помоги мне выбраться, забрать Снегурочку и успеть к ёлке. Заодно прикинь, сколько метров гирлянды купить. Карандаш у тебя есть?</p><p class="signature">Дед Мороз</p>' +
      '<p>Реши четыре задачи и выйди из комнаты. Когда вернёшься, загляни под ёлку.</p>' +
      '<p>Комната и черновики сохраняются в этом браузере. Продолжай здесь же.</p>' +
      paperTasks.map((t,i) => '<button class="road" data-page="'+i+'">'+(i+1)+'. '+t.title+(state.solved.includes(t.id)?' <b>✓ Решено</b>':'')+'</button>').join(''));
    sheet.querySelectorAll('.road').forEach(b => b.onclick = () => task(paperTasks[b.dataset.page]));
  }
  function hint(id) {
    if (id === 'D02') return `<details class="roadHint">
      <summary>Подсказка · алгоритм Краскала</summary>
      <p>Здесь важна общая длина гирлянды. Начни с самой короткой линии и перебирай остальные от коротких к длинным.</p>
      <p>Если две площадки уже соединены цепочкой выбранных линий, пропусти эту линию. Иначе обведи её маркером. Когда все площадки окажутся связаны, сложи длины обведённых линий.</p>
    </details>`;
    const extra = {
      P01: 'Рядом со временем записывай число кратчайших маршрутов. В пункте Д начни с одного. Если нашёл путь быстрее, замени счётчик соседа счётчиком текущего пункта. Если время совпало, прибавь к счётчику соседа счётчик текущего пункта.',
      D01: 'Когда обведёшь пункт К, число рядом с ним покажет минимальное время в пути.',
      D03: 'Сначала найди кратчайшее время от А до Е. Затем начни заново с нуля в Е и найди время от Е до К. Сложи оба результата.'
    };
    return `<details class="roadHint">
      <summary>Подсказка · алгоритм Дейкстры</summary>
      <ol>
        <li>У старта поставь 0, у остальных пунктов – ∞. Это лучшее время, за которое пока удалось добраться до каждого пункта.</li>
        <li>Выбери ещё не обведённый пункт с наименьшим временем и обведи его.</li>
        <li>Пройди по каждой стрелке из него. К времени в пункте прибавь время на стрелке. Если сумма меньше числа у соседа, запиши её вместо прежнего числа.</li>
        <li>Повторяй шаги 2 и 3, пока не обведёшь финиш.</li>
      </ol><p>${extra[id]}</p>
    </details>`;
  }
  function task(t) {
    const done = state.solved.includes(t.id);
    show(t.title, '');
    Paper.open(t);
    const area = document.getElementById('answerArea');
    area.innerHTML = hint(t.id) + `<div class="grading">
      <form autocomplete="off">${QuestAnswer.fields(t)}
      <button class="gold">Проверить</button></form>
      <div role="status"></div></div>`;
    Paper.example(t.id, area.querySelector('.roadHint'));
    const form = area.querySelector('form');
    const result = area.querySelector('[role=status]');
    document.getElementById('returnNote').onclick = read;
    function stamp(correct) {
      result.innerHTML = `<span class="seal ${correct?'right':'wrong'}"><strong>${correct?'Верно':'Неверно'}</strong></span>`;
      if (correct) {
        form.innerHTML = `<p>Ответ <b>${t.answer}</b></p><button type="button" class="gold">${state.solved.length===paperTasks.length?'Что дальше?':'К записке'}</button>`;
        form.querySelector('button').onclick = read;
      }
      if (!done) area.querySelector('.grading').scrollIntoView({block:'nearest'});
    }
    if (done) return stamp(true);
    form.oninput = () => result.replaceChildren();
    form.onsubmit = e => {
      e.preventDefault();
      const answer = QuestAnswer.values(form).join(' ').replace(/[\s,;]+/g,' ');
      if (answer !== t.answer) return stamp(false);
      if (!state.solved.includes(t.id)) state.solved.push(t.id);
      save();
      letter.hidden = state.solved.length === paperTasks.length;
      stamp(true);
    };
  }
  letter.onclick = read;
  parcel.onclick = async () => {
    const gift = waiting();
    if (!gift && state.stage!=='gift') return;
    const kind = gift?.key || 'computer';
    const start = parcel.getBoundingClientRect();
    if (gift) state[kind] = 'opened';
    else state.stage = 'opened';
    if (gift) Rewards.place(gift);
    save();
    render();
    const target = room.querySelector(gift?.target || '#pc');
    const view = document.getElementById('panorama');
    target.dataset.arriving = '';
    try {
      await unwrapGift(start, state.wrap, target, view, frame, gift);
    } finally {
      frame(view);
      delete target.dataset.arriving;
    }
    if (kind==='star') return showMemory(true,target);
    if (gift) {
      const action = gift.game ? 'insertDisc' : 'visitGift';
      show(gift.name, '<p>'+gift.note+'</p><p class="signature">Дед Мороз</p><button id="'+action+'" class="gold">'+gift.label+'</button>');
      document.getElementById(action).onclick = () => {
        sheet.close();
        if (gift.game) target.click();
        else panel(gift.action);
      };
      return;
    }
    show('Твой первый компьютер!', '<p>Я хотел оставить тебе ещё 96 задач на бумаге, но олени уже жуют инструкцию к принтеру. Я спрятал задачи в «Карте задач» на рабочем столе.</p><p class="signature">Дед Мороз</p><button class="gold" id="sit">Сесть за компьютер</button>');
    document.getElementById('sit').onclick = () => { sheet.close(); panel('computer'); };
  };
  for(const g of rewards.filter(g=>g.game)){
    room.querySelector(g.target).onclick = () => Family.open(0,true,g.game,QuestBook);
  }
  function paperAnswers(){
    return Object.fromEntries(paperTasks.filter(t=>state.solved.includes(t.id))
      .map(t=>[t.id,t.answer]));
  }
  return {paperAnswers, enter, exit, frame, hasComputer, offerGift, openedName, hasDisc, installed, install, hasFood, hasToy, hasGarland, toyLevel};
})();
;
// square.js
const Square=(()=>{
  const crowd=document.getElementById('squareFriends');
  const caption=document.getElementById('squareCount');
  // Two atlas cells contain pairs. Each participant needs a single figure.
  const cells=[8,1,2,3,4,6,7,0,9,10,11,12,13,15];
  const note=document.getElementById('memoryNote');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let pending, timer, visible=false, firstFrame, manual=false;

  function fireworks(){
    const sky=document.querySelector('#skyShow .bursts');
    if(sky.childElementCount)return;
    for(const [x,y,r,color,delay] of [
      [28,24,25,'#ffb45f',.55],[406,38,39,'#ffc474',.85],
      [195,47,20,'#85dfff',1.1],[373,76,24,'#ff8880',1.4],[255,67,17,'#ffcb63',1.6]
    ]){
      const burst=document.createElementNS(sky.namespaceURI,'g');
      burst.style.cssText='color:'+color+';animation-delay:'+delay+'s';
      for(let i=0;i<24;i++){
        const a=i*Math.PI/12, length=r*(.68+.32*Math.sin(i*4)**2);
        const dx=Math.cos(a)*length, dy=Math.sin(a)*length;
        const ray=document.createElementNS(sky.namespaceURI,'path');
        ray.setAttribute('d',`M${x+dx*.16} ${y+dy*.16} q${dx*.5} ${dy*.5-r*.16} ${dx*.84} ${dy*.84}`);
        burst.append(ray);
      }
      sky.append(burst);
    }
  }

  function total(count){
    const plural=new Intl.PluralRules('ru').select(count);
    return 'Квест '+(plural==='one'?'прошёл ':'прошли ')+count+(plural==='few'?' человека':' человек');
  }

  function slider(){
    return document.querySelector('#crowdControl input');
  }

  function draw(count,arrival){
    const people=document.createDocumentFragment();
    for(let i=0;i<count;i++){
      const cell=cells[i%cells.length];
      const person=document.createElement('i');
      // Stable positions. Later arrivals can overlap; nearer rows cover distant ones.
      const depth=i===0 ? .42 : ((.38+i*.41421356)%1)**1.6;
      const left=depth>.76?53:depth>.35?31:7;
      const x=i===0?52:left+(89-left)*((i*.61803399)%1);
      const y=47+depth*48;
      person.style.cssText='left:'+x+'%;top:'+y+'%;width:'+(10+depth*16)+'%;z-index:'+Math.round(y*100)+
        ';background-position:'+(cell%4*100/3)+'% '+(Math.floor(cell/4)*100/3)+'%';
      if(i+1===arrival)person.className='arriving';
      people.append(person);
    }
    crowd.replaceChildren(people);
    crowd.classList.add('ready');
  }

  async function sync(){
    if(!playerId)return {count:100,position:100,demo:true};
    const response=await fetch('square/');
    if(!response.ok)throw Error();
    const data=await response.json();
    if(preview)return {count:100,position:100,actual:data.count};
    if(!data.student || data.joined)return data;
    const saved=await fetch('square/',{
      method:'POST',headers:{'X-CSRFToken':data.csrf},
      body:new URLSearchParams({...Intro.paperAnswers(),...QuestBook.answers()})
    });
    if(!saved.ok)throw Error();
    return saved.json();
  }

  function join(){
    if(pending)return;
    pending=sync().then(({count,demo,position,actual})=>{
      if(!visible)return;
      caption.textContent=demo?'Примерка · '+total(count):total(actual ?? count);
      if(manual)return;
      const control=slider();
      if(control){
        control.max=Math.max(500,count);
        control.value=count;
        document.querySelector('#crowdControl output').value=count;
      }
      if(firstFrame || crowd.childElementCount!==count){
        draw(count,firstFrame?position:count);
        firstFrame=false;
      }
    }).catch(()=>{
      if(visible)caption.textContent='Не удалось обновить площадь. Попробуем ещё раз через 15 секунд.';
    }).finally(()=>{pending=null});
  }

  function open(source){
    visible=true;
    firstFrame=true;
    manual=false;
    crowd.replaceChildren();
    crowd.classList.remove('ready');
    caption.textContent='';
    fireworks();
    if(source && !reduced.matches){
      const from=source.getBoundingClientRect(), to=note.getBoundingClientRect();
      const dx=from.left+from.width/2-to.left-to.width/2;
      const dy=from.top+from.height/2-to.top-to.height/2;
      note.animate([
        {transform:`translate(${dx}px,${dy}px) scale(.06) rotate(-8deg)`,opacity:0},
        {transform:'none',opacity:1}
      ],{duration:790,easing:'cubic-bezier(.18,.78,.27,1)'});
    }
    const control=slider();
    if(control){
      control.oninput=()=>{
        manual=true;
        document.querySelector('#crowdControl output').value=control.value;
        draw(control.valueAsNumber);
      };
    }
    join();
    if(playerId)timer=setInterval(()=>{if(!document.hidden)join()},15000);
  }
  function close(){
    clearInterval(timer);
    visible=false;
  }
  return {join,open,close};
})();
;
// room.js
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
