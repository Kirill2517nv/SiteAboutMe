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
