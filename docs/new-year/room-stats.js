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
