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
