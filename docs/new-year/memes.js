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
