// Django подключает этот файл только для суперпользователя.
(() => {
  const params = new URLSearchParams(location.search);
  const count = Number(params.get('preview'));
  const watchTV = params.get('tv') === '1';
  if (watchTV) {
    window.prizePreview = {count:10, animate:false};
    document.addEventListener('DOMContentLoaded', () => Cinema.open(30), {once:true});
  } else if (params.has('preview') && Number.isInteger(count) && count>=0 && count<=100) {
    window.prizePreview = {count, animate:params.get('gift')==='1'};
  }

  window.mountPrizePreview = () => {
    const controls = document.createElement('label');
    controls.id = 'crowdControl';
    controls.htmlFor = 'crowdSize';
    controls.innerHTML = 'Фигурки на открытке <output></output><input id="crowdSize" type="range" min="0" max="500" aria-label="Число фигурок на открытке">';
    document.querySelector('#squareCount').after(controls);
    const trigger = document.createElement('button');
    trigger.id = 'prizeControl';
    trigger.textContent = preview ? 'Примерка · '+preview.count+' / 100' : 'Проверить призы';
    document.querySelector('.room-controls').append(trigger);
    const dialog = document.createElement('dialog');
    dialog.id = 'prizeSettings';
    dialog.setAttribute('aria-labelledby','prizeTitle');
    const gifts = [{step:4,name:'Компьютер'}, ...Rewards.all];
    dialog.innerHTML = `<div class="line"><h2 id="prizeTitle">Проверка призов</h2>
      <button type="button" aria-label="Закрыть">×</button></div>
      <p>Примерка не меняет ваши решения и предметы. При повторе комната собирается заново.</p>
      <p><a href="?tv=1">Все киноквизы НГ ТВ</a></p>
      <form>
        <label>Решено задач <input name="preview" type="number" required min="0" max="100" value="${preview?.count ?? 7}"></label>
        <label>Перейти к призу <select><option value="">Выберите приз</option>
          ${gifts.map(g=>`<option value="${g.step}">${g.step} · ${g.name}</option>`).join('')}
        </select></label>
        <label><input type="checkbox" name="gift" value="1" checked> Оставить последний подарок под ёлкой</label>
        <p role="status"></p>
        <div class="actions"><button class="gold">Показать комнату</button>
        ${preview?'<button type="button" data-reset>Вернуться к своему прогрессу</button>':''}</div>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const select = form.querySelector('select');
    const number = form.elements.preview;
    const box = form.elements.gift;
    const status = form.querySelector('[role=status]');
    function update(){
      const gift = gifts.find(g=>g.step===number.valueAsNumber);
      select.value = gift ? gift.step : '';
      box.disabled = !gift;
      status.textContent = !gift ? 'На этом шаге нового подарка нет.' :
        box.checked ? 'Нажмите на коробку в комнате, чтобы увидеть распаковку.' :
          'Все заработанные призы уже на местах.';
      form.querySelector('.gold').textContent = gift && box.checked ? 'Показать подарок' : 'Показать комнату';
    }
    number.oninput = box.onchange = update;
    select.onchange = () => {if(select.value) number.value=select.value;update()};
    trigger.onclick = () => {
      if (!preview) number.value = Intro.hasComputer()? QuestBook.solutionCount() : 7;
      if (preview) box.checked=preview.animate;
      update();
      dialog.showModal();
    };
    dialog.querySelector('button').onclick = () => dialog.close();
    if (preview) dialog.querySelector('[data-reset]').onclick = () => location.replace(location.pathname);
    form.onsubmit = event => {
      event.preventDefault();
      location.replace(location.pathname+'?'+new URLSearchParams(new FormData(form)));
    };
  };
})();
