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
