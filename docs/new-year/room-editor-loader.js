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