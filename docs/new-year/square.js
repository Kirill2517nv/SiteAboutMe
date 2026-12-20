const Square=(()=>{
  const crowd=document.getElementById('squareFriends');
  const caption=document.getElementById('squareCount');
  // Two atlas cells contain pairs. Each participant needs a single figure.
  const cells=[8,1,2,3,4,6,7,0,9,10,11,12,13,15];
  const note=document.getElementById('memoryNote');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let pending, timer, visible=false, firstFrame, manual=false;

  function fireworks(){
    const sky=document.querySelector('#skyShow .bursts');
    if(sky.childElementCount)return;
    for(const [x,y,r,color,delay] of [
      [28,24,25,'#ffb45f',.55],[406,38,39,'#ffc474',.85],
      [195,47,20,'#85dfff',1.1],[373,76,24,'#ff8880',1.4],[255,67,17,'#ffcb63',1.6]
    ]){
      const burst=document.createElementNS(sky.namespaceURI,'g');
      burst.style.cssText='color:'+color+';animation-delay:'+delay+'s';
      for(let i=0;i<24;i++){
        const a=i*Math.PI/12, length=r*(.68+.32*Math.sin(i*4)**2);
        const dx=Math.cos(a)*length, dy=Math.sin(a)*length;
        const ray=document.createElementNS(sky.namespaceURI,'path');
        ray.setAttribute('d',`M${x+dx*.16} ${y+dy*.16} q${dx*.5} ${dy*.5-r*.16} ${dx*.84} ${dy*.84}`);
        burst.append(ray);
      }
      sky.append(burst);
    }
  }

  function total(count){
    const plural=new Intl.PluralRules('ru').select(count);
    return 'Квест '+(plural==='one'?'прошёл ':'прошли ')+count+(plural==='few'?' человека':' человек');
  }

  function slider(){
    return document.querySelector('#crowdControl input');
  }

  function draw(count,arrival){
    const people=document.createDocumentFragment();
    for(let i=0;i<count;i++){
      const cell=cells[i%cells.length];
      const person=document.createElement('i');
      // Stable positions. Later arrivals can overlap; nearer rows cover distant ones.
      const depth=i===0 ? .42 : ((.38+i*.41421356)%1)**1.6;
      const left=depth>.76?53:depth>.35?31:7;
      const x=i===0?52:left+(89-left)*((i*.61803399)%1);
      const y=47+depth*48;
      person.style.cssText='left:'+x+'%;top:'+y+'%;width:'+(10+depth*16)+'%;z-index:'+Math.round(y*100)+
        ';background-position:'+(cell%4*100/3)+'% '+(Math.floor(cell/4)*100/3)+'%';
      if(i+1===arrival)person.className='arriving';
      people.append(person);
    }
    crowd.replaceChildren(people);
    crowd.classList.add('ready');
  }

  async function sync(){
    if(!playerId)return {count:100,position:100,demo:true};
    const response=await fetch('square/');
    if(!response.ok)throw Error();
    const data=await response.json();
    if(preview)return {count:100,position:100,actual:data.count};
    if(!data.student || data.joined)return data;
    const saved=await fetch('square/',{
      method:'POST',headers:{'X-CSRFToken':data.csrf},
      body:new URLSearchParams({...Intro.paperAnswers(),...QuestBook.answers()})
    });
    if(!saved.ok)throw Error();
    return saved.json();
  }

  function join(){
    if(pending)return;
    pending=sync().then(({count,demo,position,actual})=>{
      if(!visible)return;
      caption.textContent=demo?'Примерка · '+total(count):total(actual ?? count);
      if(manual)return;
      const control=slider();
      if(control){
        control.max=Math.max(500,count);
        control.value=count;
        document.querySelector('#crowdControl output').value=count;
      }
      if(firstFrame || crowd.childElementCount!==count){
        draw(count,firstFrame?position:count);
        firstFrame=false;
      }
    }).catch(()=>{
      if(visible)caption.textContent='Не удалось обновить площадь. Попробуем ещё раз через 15 секунд.';
    }).finally(()=>{pending=null});
  }

  function open(source){
    visible=true;
    firstFrame=true;
    manual=false;
    crowd.replaceChildren();
    crowd.classList.remove('ready');
    caption.textContent='';
    fireworks();
    if(source && !reduced.matches){
      const from=source.getBoundingClientRect(), to=note.getBoundingClientRect();
      const dx=from.left+from.width/2-to.left-to.width/2;
      const dy=from.top+from.height/2-to.top-to.height/2;
      note.animate([
        {transform:`translate(${dx}px,${dy}px) scale(.06) rotate(-8deg)`,opacity:0},
        {transform:'none',opacity:1}
      ],{duration:790,easing:'cubic-bezier(.18,.78,.27,1)'});
    }
    const control=slider();
    if(control){
      control.oninput=()=>{
        manual=true;
        document.querySelector('#crowdControl output').value=control.value;
        draw(control.valueAsNumber);
      };
    }
    join();
    if(playerId)timer=setInterval(()=>{if(!document.hidden)join()},15000);
  }
  function close(){
    clearInterval(timer);
    visible=false;
  }
  return {join,open,close};
})();
