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
