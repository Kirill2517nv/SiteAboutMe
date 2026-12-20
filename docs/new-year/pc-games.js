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
