const GARLAND_STEP = 11;
const Fir=(()=>{
  const box=document.getElementById('workshop');
  const palette=[['Рубин','#ee3433'],['Янтарь','#ffac20'],['Изумруд','#11b889'],['Кобальт','#337eff'],['Сирень','#bb69f2'],['Жемчуг','#e9eee7']];
  const shapes=[
    ['Шар','M29 16H51L66 27 72 47 66 65 51 78H29L14 65 8 47 14 27Z'],
    ['Сосулька','M34 15H46L55 32 49 56 40 84 31 56 25 32Z'],
    ['Колокольчик','M31 16H49L57 25 63 53 73 66V71H7V66L17 53 23 25Z','<path fill="#ffcd45" d="M33 71H47L44 79H36Z"/><path stroke="#ffda76" stroke-width="4" d="M9 65H71"/>'],
    ['Ракета','M40 12L55 33V51L66 65V78L49 70H31L14 78V65L25 51V33Z','<circle cx="40" cy="38" r="9" fill="#1e3458" stroke="#ffe9a0" stroke-width="4"/><path fill="#ffb432" d="M34 70H46L40 85Z"/>'],
    ['Домик','M40 14L74 43H65V75H15V43H6Z','<path fill="#fff3d6" d="M3 42L40 10 77 42H65L40 23 15 42Z"/><path fill="#ffcf52" stroke="#713d25" stroke-width="3" d="M29 47H51V67H29ZM40 47V67M29 57H51"/>'],
    ['Шишка','M32 15H48L60 25 64 46 54 68 40 81 26 68 16 46 20 25Z','<path fill="none" stroke="#fff3ad" opacity=".75" stroke-width="3" d="M21 29L40 42 59 29M18 44L40 57 62 44M25 62L40 72 55 62"/>'],
    ['Огурец','M38 16L49 15 59 24 61 46 50 67 30 80 19 75 17 64 31 50 35 37 30 24Z','<path fill="none" stroke="#ffffaf" stroke-width="4" stroke-dasharray="3 7" d="M47 24Q56 49 27 70"/>'],
    ['Фонарик','M22 18H58L68 33 58 68 40 80 22 68 12 33Z','<path fill="#ffd882" d="M25 34H55L49 58H31Z"/><path stroke="#75361d" stroke-width="4" d="M40 34V58"/>'],
    ['Сердце','M40 27L54 16 69 21 76 36 70 53 40 79 10 53 4 36 11 21 26 16Z'],
    ['Шар «2007»','M29 16H51L66 27 72 47 66 65 51 78H29L14 65 8 47 14 27Z','<text x="40" y="55" font-size="20" text-anchor="middle" fill="#fff4b2" stroke="#4b2617" stroke-width="3" paint-order="stroke" font-weight="bold">2007</text>']
  ];
  const finishes=['Стекло','Полосы','Искры'];
  // Centre of the ornament followed by the branch attachment point.
  const hooks=[[104,60,119,26],[175,89,178,50],[75,139,83,96],[149,162,149,119],[210,139,205,98],[107,216,112,182],[201,235,199,198],[68,283,84,239],[144,293,144,253],[225,310,218,268]];
  // The panorama and the workshop have different branches but share slot IDs.
  const roomHooks=[[123,61,124,47],[183,90,184,68],[104,143,103,121],[156,166,156,139],[211,142,210,115],
    [119,221,119,201],[220,224,221,198],[104,290,104,262],[159,299,159,274],[231,290,231,258]];
  const key='winter-tree-v1';
  const defaults=()=>({toys:shapes.map((_,i)=>({color:[0,5,1,3,0,1,2,4,0,3][i],pattern:0,slot:-1})),light:true,tinsel:false});
  let state=defaults();
  try{
    const saved=JSON.parse(roomStore.getItem(key));
    if(saved?.toys?.length===10)state={...defaults(),...saved};
  }catch{}
  if(typeof state.light!=='boolean')state.light=true;
  let level=0,slot=-1,serial=0,undo=null;
  const inQuest=()=>document.getElementById('room').classList.contains('intro');
  const unlocked=i=>inQuest()?Intro.hasToy(i):level>=i*10+1;
  const starAvailable=()=>inQuest()?!!Intro.openedName(100):level>=90;
  const foilAvailable=()=>inQuest()?!!Intro.openedName(50):level>=70;
  const garlandAvailable=()=>inQuest()?Intro.hasGarland():level>=GARLAND_STEP;
  const at=slot=>state.toys.findIndex((t,i)=>t.slot===slot&&unlocked(i));
  const allows=(i,p)=>inQuest()?p===0:level>=i*10+[1,4,8][p];
  const reward=(i,j)=>[shapes[i][0]+(j?' · '+finishes[j===3?1:2]:''),j?'Выбери новый узор для игрушки в коробке под ёлкой.':'Выбери цвет игрушки и повесь её на свободную ветку.','✦',palette[state.toys[i].color][1]];
  function icon(i){
    const [name,path,detail='']=shapes[i],toy=state.toys[i];
    const color=palette[toy.color][1],id='facet'+serial++;
    const pattern=allows(i,toy.pattern)?toy.pattern:0;
    return `<svg viewBox="0 0 80 88" aria-hidden="true">
      <defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs>
      <path stroke="#ffe591" stroke-width="2" fill="none" d="M36 14V6L40 2 44 6V14"/>
      <path fill="#f8b939" d="M30 19V11H50V19Z"/><path fill="#fff7d0" d="M33 11H38V19H33Z"/>
      <path fill="${color}" d="${path}"/>
      <g clip-path="url(#${id})">
        <radialGradient id="${id}Glass" cx="65%" cy="24%" r="75%">
          <stop stop-color="#ffce72" stop-opacity=".48"/>
          <stop offset=".42" stop-color="#ff962d" stop-opacity=".04"/>
          <stop offset="1" stop-color="#210906" stop-opacity=".73"/>
        </radialGradient>
        <path fill="url(#${id}Glass)" d="${path}"/>
        <path fill="#230d27" opacity=".46" d="M3 12L31 16 21 42 34 69 63 64 76 37V90H0Z"/>
        <path fill="#160e34" opacity=".23" d="M21 42L49 51 68 40 57 74 32 72Z"/>
        <path fill="#fff7b5" opacity=".4" d="M15 24L42 10 63 24 51 34 35 29Z"/>
        <path fill="#fff" opacity=".78" d="M41 22L50 21 56 27 44 30Z"/>
        <path fill="#fff" opacity=".26" d="M56 33L69 26 65 52 58 56Z"/>
        ${pattern===1?'<path stroke="#ffe482" stroke-width="5" d="M0 62L80 21M0 74L80 33"/>':pattern===2?'<path fill="#fff7cb" d="M22 39L25 46 32 49 25 52 22 59 19 52 12 49 19 46ZM45 49L49 56 56 59 49 62 45 69 42 62 35 59 42 56ZM50 29L54 36 61 39 54 42 50 49 47 42 40 39 47 36Z"/>':''}
      </g>${detail}</svg>`;
  }
  const topper=`<g class="ruby">
    <path fill="#51170c" d="M147 3L154 17 171 19 170 22 159 32 162 46 160 48 147 41 133 48 131 46 134 31 122 21 123 19 140 17Z"/>
    <path fill="#703312" d="M142 31H152L154 49H140Z"/>
    <path fill="#ffc961" d="M144 32H150V47H144Z"/>
    <path fill="#8f1012" stroke="#b25a25" stroke-width=".8" d="M147 2L154 16 171 19 159 30 162 46 147 38 132 46 135 30 123 19 140 16Z"/>
    <path fill="#e53111" d="M147 2V26L140 16ZM123 19L147 26 135 30ZM147 26L159 30 162 46Z"/>
    <path fill="#fc6423" d="M123 19L140 16 147 26ZM147 26L154 16 171 19Z"/>
    <path fill="#b7140b" d="M147 26L171 19 159 30ZM147 26L147 38 132 46Z"/>
    <path fill="#6e1010" d="M147 26L147 38 162 46ZM147 26L132 46 135 30Z"/>
    <path fill="#ffcf76" d="M147 4L146 20 143 14ZM125 19L139 17 142 21ZM154 17L166 19 151 21Z"/>
    <path fill="#ff963b" d="M147 2L154 16 150 14ZM154 16L171 19 160 20ZM159 30L162 46 157 36Z"/>
    <path fill="#ffdf93" d="M149 10L152 15 150 14ZM156 18L163 19 157 20Z"/>
    <path fill="#4a0a08" opacity=".44" d="M123 19L135 30 132 46 139 32 147 26Z"/>
    <g transform="translate(147 26) scale(.82)" fill="#ec9130" opacity=".86" stroke="#70141a" stroke-width=".8" paint-order="stroke">
      <path fill="#871305" d="M-12 -3L-7 -10 2 -12 10 -7 12 2 7 10 -2 12 -10 7Z"/>
      <path fill="#c6250c" stroke="none" d="M-12 -3L-7 -10 2 -12 10 -7 4 0 -8 4Z"/>
      <path d="M-1 -10C12 -4 12 5 5 8C1 10 -4 8 -6 6L-9 10 -11 8 -7 4 -8 2 -6 1C-3 6 3 7 6 2C8 -2 4 -7 -1 -10Z"/>
      <path d="M-9 -3L-3 -9 -0.5 -7 -3 -4.5 7.8 6.3 5.8 8.5 -5 -2.4 -7 0Z"/>
    </g>
  </g>`;
  // Keep every strip in place when the player moves an ornament.
  function foil(){
    let seed=2007;
    const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    const shades=['#354153','#737783','#9baec1','#e1e5de','#fff8cf','#d3b994','#677791'];
    const strips=shades.map(()=>[]);
    for(const [x,y,end,dy,sag] of [[100,81,199,-16,13],[88,167,224,-10,19],[84,250,247,-6,21]]){
      for(let i=x;i<end;i+=.65){
        const t=(i-x)/(end-x),h=y+dy*t+4*sag*t*(1-t);
        const side=rand()<.5?-1:1;
        const dx=Math.round(13*rand()-6),len=Math.round((2+rand()*4)*side);
        const shade=Math.floor(rand()*shades.length);
        strips[shade].push('M'+Math.round(i)+' '+Math.round(h)+'l'+dx+' '+len+' 2 '+side+' '+(1-dx)+' '+(-len)+'Z');
      }
    }
    return '<g class="foil">'+strips.map((pieces,i)=>'<path fill="'+shades[i]+'" d="'+pieces.join('')+'"/>').join('')+'</g>';
  }
  const tinsel=foil();
  const modes=[
    ['steady','Ровный свет',0],
    ['breathe','Дыхание',4],
    ['chase','Бегущий огонёк',3],
    ['pairs','Через одну',1.8],
    ['wave','Волна снизу вверх',3.6],
    ['spark','Мерцание',2.7]
  ];
  function garland(bulbs){
    const [mode,,period]=modes.find(([id])=>id===state.mode)||modes[0];
    const now=performance.now()/1000;
    const colors=['#ff5634','#ffdb55','#7be1ff','#77eb63'];
    return bulbs.map(([x,y],i)=>{
      if(!state.light)return `<circle cx="${x}" cy="${y}" r="4" fill="#635943"/>`;
      const phase={chase:i/bulbs.length,pairs:(i%2)/2,wave:1-y/350,spark:(i*.618)%1}[mode]||0;
      const cycle=mode==='spark'?period+(i%5)*.37:period;
      // Keep the phase when rebuilding the tree after a change of ornament.
      const delay=cycle?(now%cycle)-phase*cycle+cycle:0;
      return `<g class="bulb ${mode}" style="animation-duration:${cycle}s;animation-delay:-${delay}s" fill="${colors[i%4]}">
        <circle cx="${x}" cy="${y}" r="10" opacity=".28" style="filter:blur(4px)"/>
        <circle cx="${x}" cy="${y}" r="4.4"/>
        <circle cx="${x-1}" cy="${y-1}" r="1.8" fill="#fffad5"/>
      </g>`;
    }).join('');
  }
  function scene(edit){
    const branches=edit?hooks:roomHooks;
    const hasGarland=garlandAvailable();
    const wire=edit?'M76 31Q150 99 196 42M52 109Q128 181 218 94M57 171Q123 253 238 179M32 235Q121 310 238 252M52 309Q123 345 235 318':
      'M93 36Q155 91 208 54M82 112Q151 171 230 115M84 185Q159 245 247 186M84 248Q153 307 255 254M99 326Q150 339 223 328';
    const bulbs=edit?[[99,46],[147,66],[184,51],[72,123],[119,139],[199,112],[81,192],[162,215],[219,190],[55,252],[135,278],[225,260],[88,322],[175,325]]:
      [[103,44],[152,66],[198,60],[92,120],[136,141],[203,131],[95,193],[171,215],[235,194],[98,259],[143,278],[235,263],[118,330],[189,332]];
    const star=starAvailable()?topper:'';
    return (star&&!edit?`<svg class="fir-top" viewBox="122 2 49 47" aria-hidden="true">${star}</svg>`:'')+
      `<svg class="wire" viewBox="0 0 300 414" aria-hidden="true">
      ${edit?star:''}
      ${hasGarland?`<path d="${wire}" stroke="#522b0f" stroke-width="1.6" fill="none"/>`:''}
      ${foilAvailable()&&state.tinsel?tinsel:''}
      ${branches.map(([x,y,bx,by],i)=>at(i)<0?'':`<path d="M${bx} ${by}L${x} ${y-(edit?21:16)}" stroke="#af793a" stroke-width="1.1"/>`).join('')}
      ${hasGarland?garland(bulbs):''}
    </svg>`+branches.map(([x,y],s)=>{
      const i=at(s),pos=`left:${x/3}%;top:${y/4.14}%`;
      const toy=i<0?'':icon(i);
      if(!edit)return toy?`<div class="hook" data-ornament="${i}" style="${pos}">${toy}</div>`:'';
      return `<button data-hook="${s}" aria-pressed="${s===slot}" aria-label="Ветка ${s+1}, ${i<0?'свободна':shapes[i][0]}" class="hook ${s===slot?'picked':''}" style="${pos}">${toy||'<span>+</span>'}</button>`;
    }).join('');
  }
  function draw(n){
    level=n;
    document.getElementById('tree').innerHTML=scene(false);
  }
  function commit(change){
    undo=JSON.stringify(state);
    change();
    if(undo!==JSON.stringify(state))RoomStats.add({treeChanges:1});
    save();
  }
  function save(){
    try{roomStore.setItem(key,JSON.stringify(state))}catch{}
    draw(level);
  }
  function render(){
    const chosen=slot<0?-1:at(slot);
    const t=state.toys[chosen];
    const count=hooks.filter((_,s)=>at(s)>=0).length;
    const tip=!level?'Реши первую задачу, чтобы открыть шар.':
      slot<0?'Выбери место на ёлке':!t?'Выбери игрушку из ящика':'Ветка '+(slot+1)+' · '+shapes[chosen][0];
    const help=slot<0?'Нажми на «+» или на уже висящую игрушку.':
      !t?'Галочка означает, что игрушка уже висит. Если выбрать её, она переедет сюда.':
      'Можно изменить цвет и узор или выбрать замену в ящике. Две висящие игрушки поменяются местами.';
    box.innerHTML=`<div class="fir-view">${scene(true)}<span class="tree-count">${count} / 10</span></div>
      <section class="case"><div class="line"><small>ЁЛОЧНЫЕ ИГРУШКИ</small><button data-x aria-label="Закрыть">✕</button></div>
      <h2 role="status">${tip}</h2>
      <div class="cotton-note">Стеклянные игрушки заворачивали в вату, чтобы они не разбились до следующего Нового года.</div>
      <div class="box-grid">${shapes.map(([name],i)=>Intro.hasComputer()&&!unlocked(i)?'':`<button data-toy="${i}" ${slot<0||!unlocked(i)?'disabled':''} aria-label="${name}" title="${!unlocked(i)?'Нужно решить задач — '+(i*10+1):slot<0?'Сначала выбери ветку':name}" aria-pressed="${i===chosen}" class="${unlocked(i)?'':'locked'}">${icon(i)}${!unlocked(i)?'<b>'+ (i*10+1)+'</b>':state.toys[i].slot>=0?'<b>✓</b>':''}</button>`).join('')}</div>
      <p>${help}</p>
      ${t?`<h3>Цвет <span>· ${palette[t.color][0]}</span></h3>
      <div class="swatches">${palette.map(([name,c],i)=>`<button data-color="${i}" aria-label="${name}" title="${name}" aria-pressed="${i===t.color}" style="--paint:${c}"></button>`).join('')}</div>
      <div class="patterns">${finishes.map((p,i)=>Intro.hasComputer()&&!allows(chosen,i)?'':`<button data-pattern="${i}" aria-pressed="${i===(allows(chosen,t.pattern)?t.pattern:0)}" ${allows(chosen,i)?'':'disabled'}>${p}${allows(chosen,i)?'':' · '+(chosen*10+[1,4,8][i])}</button>`).join('')}</div>
      ` : ''}
      <div class="actions"><button data-fill class="dark" ${count>=shapes.filter((_,i)=>unlocked(i)).length?'disabled':''}>Развесить всё</button>
      <button data-remove ${t?'':'disabled'}>Снять</button><button data-undo ${undo?'':'disabled'}>Отменить</button></div>
      ${garlandAvailable()?`<div class="light-controls"><label for="lighting">Гирлянда</label>
      <select id="lighting">${modes.map(([id,label])=>`<option value="${id}" ${state.mode===id?'selected':''}>${label}</option>`).join('')}</select>
      <button data-lights>${state.light?'Погасить':'Зажечь'}</button></div>`:''}
      <div class="actions switches">${foilAvailable()?'<button data-tinsel>'+(state.tinsel?'Снять мишуру':'Добавить мишуру')+'</button>':''}
      <button data-x>В комнату →</button></div></section>`;
  }
  box.onchange=e=>{
    if(e.target.id!=='lighting')return;
    commit(()=>{state.mode=e.target.value;state.light=true});
    render();
    box.querySelector('#lighting').focus({preventScroll:true});
  };
  box.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const d=b.dataset;
    const t=slot<0?null:state.toys[at(slot)];
    if('x'in d)return box.close();
    if('hook'in d)slot=+d.hook;
    if('toy'in d&&slot>=0){
      const picked=state.toys[+d.toy];
      if(t!==picked)commit(()=>{
        // A hidden ornament from a higher preview level must not share this slot.
        const previous=state.toys.find(a=>a.slot===slot);
        if(previous)previous.slot=picked.slot;
        picked.slot=slot;
      });
    }
    if('color'in d)commit(()=>t.color=+d.color);
    if('pattern'in d)commit(()=>t.pattern=+d.pattern);
    if('remove'in d)commit(()=>t.slot=-1);
    if('lights'in d)commit(()=>state.light=!state.light);
    if('tinsel'in d)commit(()=>state.tinsel=!state.tinsel);
    if('fill'in d)commit(()=>state.toys.forEach((a,i)=>{
      if(unlocked(i)&&a.slot<0)a.slot=hooks.findIndex((_,s)=>state.toys.every(o=>o.slot!==s));
    }));
    if('undo'in d&&undo){state=JSON.parse(undo);undo=null;save()}
    const attr=b.getAttributeNames().find(a=>a.startsWith('data-'));
    render();
    box.querySelector('['+attr+'="'+b.getAttribute(attr)+'"]')?.focus({preventScroll:true});
  };
  function open(n,step=0){
    level=n;
    slot=step?state.toys[Math.floor((step-1)/10)].slot:-1;
    undo=null;
    render();
    box.showModal();
    box.scrollTop=0;
  }
  function hangToy(i){
    const order=[3,0,6,2,9,5,1,8,4,7];
    const slot=order.find(s=>!state.toys.some((t,j)=>j!==i && t.slot===s && unlocked(j)));
    const other=state.toys.find(t=>t.slot===slot);
    if(other)other.slot=-1;
    state.toys[i].slot=slot;
    save();
  }
  function addTinsel(){state.tinsel=true;save()}
  function addGarland(){state.light=true;save()}
  return {draw,open,reward,hangToy,addTinsel,addGarland,icon,topper,tinsel};
})();
