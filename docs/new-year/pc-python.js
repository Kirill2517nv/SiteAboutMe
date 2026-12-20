// Пробный запуск не отправляет ответ и не меняет прогресс.
function pythonDesk(workspace, task, csrf) {
  const preference = 'editor-language';
  let language = roomStore.getItem(preference) === 'cpp' ? 'cpp' : 'python';
  const key = () => language + '-v1-' + task.id;
  const read = () => JSON.parse(roomStore.getItem(key()) || '{}');
  const draft = read();
  const mode = () => language === 'cpp' ? 'text/x-c++src' : 'python';
  const filename = task.filename || task.files?.[0]?.href.split('/').pop();
  const panel = document.createElement('section');
  panel.className = 'pythonDesk';
  panel.innerHTML = `
    <div class="pyTools"><select aria-label="Язык программы">
      <option value="python">Python 3</option><option value="cpp">C++17</option>
    </select>
      <button class="pyRun" title="Ctrl + Enter">▶ Запустить</button>
      <button class="pyStop" hidden>■ Остановить</button>
    </div>
    <div class="pySource"></div>
    <div class="pyTools">
      <button class="pyInput" aria-expanded="false">Ввод</button>
      ${filename?'<button class="pyFile" title="Вставить имя файла в кавычках"></button>':''}
    </div>
    <textarea aria-label="Ввод для программы" placeholder="Данные для input()" rows="3" maxlength="10000" hidden></textarea>
    <div class="pyTools"><b>Вывод</b><span class="pyStats"></span></div>
    <pre class="pyOutput" aria-live="polite"></pre>`;
  workspace.append(panel);
  const q = s => panel.querySelector(s);
  const stdin = q('textarea');
  const output = q('.pyOutput');
  const run = q('.pyRun'), stop = q('.pyStop');
  const runner = codeRunner(null, task.id, {url:'tasks/'+task.id+'/run/', csrf, changed:refresh});
  runner.codeOf = () => cm.getValue();
  runner.langOf = () => language;
  const cm = CodeMirror(q('.pySource'), {
    value:draft.code || '', mode:mode(), theme:'material-darker',
    lineNumbers:true, matchBrackets:true, autoCloseBrackets:true, lineWrapping:true,
    indentUnit:4, tabSize:4, indentWithTabs:false,
    extraKeys:{Tab:editor => editor.replaceSelection('    ','end'),
      'Ctrl-Enter':execute, 'Cmd-Enter':execute}
  });
  const selector = q('select');
  function labels() {
    selector.value = language;
    cm.getInputField().setAttribute('aria-label', language === 'cpp' ? 'Код C++' : 'Код Python');
    stdin.placeholder = language === 'cpp' ? 'Данные для cin' : 'Данные для input()';
  }
  labels();
  selector.onchange = () => {
    language = selector.value;
    roomStore.setItem(preference, language);
    const next = read();
    stdin.value = next.stdin || '';
    if (stdin.hidden === Boolean(stdin.value)) toggleInput();
    cm.swapDoc(new CodeMirror.Doc(next.code || '', mode()));
    labels();
    runner.runResult = null;
    runner.runError = '';
    refresh();
    cm.focus();
  };
  stdin.value = draft.stdin || '';
  function save() {
    roomStore.setItem(key(), JSON.stringify({code:cm.getValue(), stdin:stdin.value}));
    run.disabled = !cm.getValue().trim();
  }
  cm.on('change',save);
  stdin.oninput = save;
  function toggleInput() {
    stdin.hidden = !stdin.hidden;
    q('.pyInput').setAttribute('aria-expanded', String(!stdin.hidden));
  }
  q('.pyInput').onclick = toggleInput;
  if (stdin.value) toggleInput();
  if (filename) {
    q('.pyFile').textContent = '+ '+filename;
    q('.pyFile').onclick = () => {
      cm.replaceSelection(JSON.stringify(filename), 'end');
      cm.focus();
    };
  }
  let counted = null;
  function refresh() {
    const result = runner.runResult;
    if(result && result!==counted){
      counted = result;
      RoomStats.add({[language+'Runs']:1});
    }
    const error = runner.runError || result?.error;
    selector.disabled = runner.runBusy;
    run.hidden = runner.runBusy;
    stop.hidden = !runner.runBusy;
    stop.disabled = !runner._runToken;
    run.disabled = !cm.getValue().trim();
    q('.pyStats').textContent = runner.runMetrics();
    output.classList.toggle('failed',!!error);
    output.textContent = runner.runBusy ? 'Выполняется…' : error ||
      (result ? result.output || 'Программа ничего не вывела.' : 'Здесь появится результат запуска.');
  }
  function execute() {
    if (!playerId) {
      output.textContent = 'Для запуска программы открой комнату на сайте.';
      return;
    }
    runner.runStdin = stdin.value;
    runner.run();
    refresh();
  }
  run.onclick = execute;
  stop.onclick = () => { runner.runStop(); stop.disabled = true; };
  const observer = new ResizeObserver(() => { if (panel.offsetWidth) cm.refresh(); });
  observer.observe(q('.pySource'));
  refresh();
  return {
    show(visible) {
      panel.hidden = !visible;
      workspace.classList.toggle('withPython',visible);
      if (visible) {
        cm.refresh();
        panel.scrollIntoView({block:'nearest'});
      }
    },
    destroy() {
      observer.disconnect();
      runner.destroy();
    }
  };
}
