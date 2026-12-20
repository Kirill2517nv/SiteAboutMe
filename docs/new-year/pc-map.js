const PCMap=(()=>{
  // Своя копия помощника из room.js: карту можно открыть и без комнаты (школьный квест).
  function taskWord(n){
    if(n%100>=11&&n%100<=14)return 'задач';
    return n%10===1?'задача':[2,3,4].includes(n%10)?'задачи':'задач';
  }
  const names=['Каток','Панельки','Лес','Прорубь','Станция','Кинотеатр','Лыжня','Компьютерный клуб','Дворец культуры','Родное окно'];
  const notes=['На бортике забыли варежку. Внутри лежит ключ от шкафчика.','Девятый этаж мигает в такт гирлянде.','На самой высокой ёлке сидит снегирь.','Из лунки торчит серый провод.','Электричка до станции «Ёлочная» отправится в 23:59.','Сегодня вход по кинооткрытке. Первый ряд заняли снеговики.','Кто-то прошёл всю трассу на одной лыже.','Все места заняты. Из наушников слышно «Я уже выхожу!»','На утреннике два Деда Мороза. Оба ищут третьего.','В окне горит лампа. Кажется, дома освободили компьютер.'];
  const roads=[[ [40,80],[133,57],[222,84],[300,69],[394,58],[477,87],[560,64] ],
    [[40,174],[126,153],[215,185],[300,162],[387,181],[475,152],[560,175]],
    [[40,270],[128,291],[215,258],[300,280],[392,269],[473,296],[560,264]]];
  const points=roads.flat(),sites=[1,2,5,8,9,11,12,15,16,19],secrets=[4,10,18];
  const edges=points.map(()=>[]);
  function connect(a,b){edges[a].push(b);edges[b].push(a)}
  points.forEach((_,i)=>{
    if(i%7)connect(i-1,i);
    if(i>=7&&[0,3,6].includes(i%7))connect(i-7,i);
  });
  function route(from,to){
    const queue=[[from]],seen=new Set([from]);
    while(queue.length){
      const path=queue.shift(),last=path.at(-1);
      if(last===to)return path;
      for(const j of edges[last])if(!seen.has(j)){seen.add(j);queue.push([...path,j])}
    }
  }
  function start({pane,btn,state,save,score,hw},place){
    const profile=[['Учебник',34],['Зимние задачи',score],['Тренировка ЕГЭ',47]],fixed=3;
    const caches=['Провод','Замёрзший курсор','Сугроб'];
    const found=['Ты потянул за провод. В панельке погас свет.','Курсор примёрз к стеклу. Пришлось отогреть его дыханием.','На сугробе табличка «Идёт загрузка». Под ней ещё один сугроб.'];
    const controls=(k,t)=>btn(k,t).replace('data-pc','data-trip');
    pane.innerHTML='<div class="routes">'+profile.map(([name,n],i)=>controls('r'+i,name+' · '+n)).join('')+'</div>'+
      '<div class="viewport"><div class="land"></div></div><div class="trip" role="status"></div>'+
      '<div class="extras">'+controls('fish',score>=40?'Мышь с шариком':'Мышь · шаг 40')+controls('ski',score>=80?'Дискета':'Дискета · шаг 80')+
      '<span>Демопрофиль · Исправлено ошибок · '+fixed+'</span></div>';
    const land=pane.querySelector('.land'),trip=pane.querySelector('.trip'),view=land.parentNode;
    const {canvas}=PCArt.sheet(600,340);
    const night=hw.gpu;
    let here=7,frame,journey,paused=false,ski=false;
    function line(ctx,a,b,w,col){
      ctx.strokeStyle=col;ctx.lineWidth=w;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();
    }
    function river(y){return Math.round(300+Math.sin(y/33)*19)}
    function draw(){
      const {canvas:scene,c,box,oval,rand,pine,block,fade}=PCArt.sheet(600,340);
      box(0,0,600,340,fade(0,340,'#8fbee3','#d7f2fe','#87b6de'));
      for(let i=0;i<650;i++)oval(rand(600),rand(340),rand(8),1,'#ffffff54');
      for(let y=0;y<340;y++){
        const x=river(y);
        box(x-24,y,48,1,'#fff');box(x-21,y,42,1,'#4885bc');box(x-17,y,35,1,'#69b4df');
        box(x+rand(25)-15,y,rand(9),1,'#ace7ff');
      }
      for(let y=0;y<365;y+=8)for(let x=0;x<600;x+=13){
        if(Math.abs(x-river(y))<26||[40,560].some(v=>Math.abs(x-v)<18)||rand(4)===0)continue;
        const s=5+rand(8);
        if(roads.some(road=>road.slice(1).some(([b,h],i)=>{
          const [a,k]=road[i],dy=y-(k+(x-a)/(b-a)*(h-k));
          return x>=a-12&&x<b+12&&dy>=-16&&dy<=4*s+9;
        })))continue;
        pine(x+rand(8),y,s);
      }
      for(const [w,col] of [[18,'#6796bf'],[15,'#f4fcff'],[10,'#c3d9ee']]){
        edges.forEach((links,i)=>links.filter(j=>j>i).forEach(j=>line(c,points[i],points[j],w,col)));
      }
      for(let y=49;y<300;y+=4){
        box(291,y,18,4,'#613e40');box(292,y,16,3,'#ae7952');
      }
      for(const y of [69,162,280])for(let x=257;x<345;x+=4){
        const i=[69,162,280].indexOf(y)*7+(x<300?2:3);
        const [a,b]=points[i],[d,e]=points[i+1],h=b+(x-a)*(e-b)/(d-a);
        box(x,h-8,4,17,'#543443');box(x,h-7,3,14,'#c38a58');
      }
      if(night)box(0,0,600,340,'#10175193');
      sites.forEach((p,i)=>{
        const [x,y]=points[p];
        if(score<i*10+7)return;
        const t=y-15;
        oval(x,t,25,7,night?'#25375a':'#799cc1');
        if(i===0||i===3){
          oval(x,t-2,23,7,i?'#162849':'#82e7ff');
          if(!i){
            for(let k=-18;k<=18;k+=9)box(x+k,t-11,2,7,'#ab3740');
            box(x-18,t-11,38,2,'#fff');
          }
          for(let j=0;j<4;j++)box(x-14+j*6,t-5+j,9,1,night?'#ffcd7c':'#fff');
          if(i===3&&night)for(let j=0;j<6;j++)box(x+9-rand(5),t-6+j*2,rand(9)+2,1,'#fff48e');
        }else if(i===2){pine(x-12,t,8);pine(x+11,t,9);pine(x,t+4,12);box(x,t-34,5,3,'red')}
        else if(i===6){
          for(const offset of [0,5])line(c,[x-18,t-21+offset],[x+15,t+offset],2,'#fff');
          box(x-15,t-32,2,19,'#58233b');box(x-13,t-32,12,7,'#ff3a3a');
        }else{
          block(x-18,t,37,i===1?36:21,i!==1||!state.found.includes(0));
          if(i===1)block(x+5,t+3,24,30,!state.found.includes(0));
          else if(i===4){oval(x,t-24,8,8,'#69293a');oval(x,t-24,6,6,'white');box(x,t-29,1,6,'black')}
          else if(i===8){for(let j=-16;j<18;j+=8)box(x+j,t-21,4,21,'#fff')}
          else if(i===9){box(x-9,t-18,16,15,'#ffde67');box(x-2,t-18,2,15,'#56263a')}
          else{box(x-18,t-28,36,12,i===5?'#bd2542':'#363683');c.fillStyle='white';c.font='bold 9px monospace';c.fillText(['КИНО','КЛУБ'][i===5?0:1],x-11,t-19)}
        }
      });
      profile.forEach(([,n],i)=>{
        const count=i===1?10:Math.min(12,Math.ceil(n/10));
        for(let j=0;j<count;j++){
          const pos=(j+.5)*6/(i===1?10:12),k=Math.floor(pos);
          const [a,b]=roads[i][k],[d,e]=roads[i][k+1];
          const x=a+(d-a)*(pos-k),y=b+(e-b)*(pos-k)+19;
          box(x-1,y-12,3,13,'#323554');box(x-4,y-16,9,8,'#313856');
          if(i!==1||n>=(j+1)*10){
            oval(Math.round(x),Math.round(y)-12,11,11,'#ffbf444d');box(x-3,y-15,7,6,'#fff580');
          }
        }
      });
      if(ski){
        c.setLineDash([5,4]);
        for(const [i,j] of [[12,13],[13,20],[20,19],[19,18],[18,17]])line(c,points[i],points[j],3,'#fc3850');
        c.setLineDash([]);
      }
      canvas.getContext('2d').drawImage(scene,0,0);
    }
    draw();land.append(canvas);
    function marker(i,text,title,cls){
      const el=document.createElement('button');
      el.textContent=text;el.title=title;el.setAttribute('aria-label',title);
      el.className=cls;el.dataset.trip=i;
      position(el,points[i]);land.append(el);
    }
    function position(el,[x,y]){
      el.style.left=x/6+'%';el.style.top=y/3.4+'%';
    }
    sites.forEach((p,i)=>{
      const n=7+10*i;
      marker(p,n,names[i]+' · шаг '+n,score>=n?'site':'locked');
    });
    secrets.slice(0,fixed).forEach((p,i)=>marker(p,state.found.includes(i)?'✓':'?',caches[i],'cache'));
    const hero=document.createElement('i');hero.className='walker';land.append(hero);position(hero,points[here]);
    function focus(x){
      if(view.clientWidth<land.clientWidth)view.scrollLeft=x/600*land.clientWidth-view.clientWidth/2;
    }
    function arrive(action){
      const i=sites.indexOf(here),s=secrets.indexOf(here);
      if(action==='fish')trip.textContent='Прорубь · За проводом из воды вытянулась вторая мышь. Шарик на месте!';
      else if(action==='ski')trip.textContent='Лыжня · Красный пунктир ведёт вдоль опушки к деревянному мосту.';
      else if(action.startsWith('r')){
        const [name,n]=profile[+action[1]];
        trip.textContent=name+' · Решено '+n+' '+taskWord(n)+(action==='r1'?' из 100':'');
      }else if(s>=0){
        if(state.found.includes(s))trip.textContent=caches[s]+' · Тайник пуст. Находка уже у тебя.';
        else{
          state.found.push(s);save();trip.textContent=found[s];
          land.querySelector('[data-trip="'+here+'"]').textContent='✓';
          if(s===0)draw();
        }
      }else trip.textContent=names[i]+' · '+(score<7+i*10?'Откроется на шаге '+(7+i*10):i===1&&state.found.includes(0)?'В доме темно. Зато теперь видно звёзды.':notes[i]);
    }
    function walk(time){
      if(paused||!journey)return;
      const j=journey;
      if(j.path.length){
        const [x,y]=points[here],[a,b]=points[j.path[0]];
        j.t=Math.min(1,j.t+(j.last?Math.min(time-j.last,60):0)/(Math.hypot(a-x,b-y)*3));
        j.last=time;
        const pos=[x+(a-x)*j.t,y+(b-y)*j.t];
        position(hero,pos);focus(pos[0]);
        if(j.t===1){here=j.path.shift();j.t=0}
        frame=requestAnimationFrame(walk);
      }else{journey=null;arrive(j.action)}
    }
    function visit(action){
      if(journey)return;
      if(action==='fish'&&score<40||action==='ski'&&score<80){
        trip.textContent=action==='fish'?'Мышь откроется на шаге 40.':'Дискета откроется на шаге 80.';return;
      }
      const dest=({fish:8,ski:12,r0:6,r1:13,r2:20})[action]??+action;
      if(action==='ski'){ski=true;draw()}
      if(matchMedia('(prefers-reduced-motion: reduce)').matches){
        here=dest;position(hero,points[here]);focus(points[here][0]);return arrive(action);
      }
      trip.textContent='Идём по тропинке…';
      journey={action,path:route(here,dest).slice(1),t:0};walk();
    }
    pane.onclick=e=>{if(e.target.dataset.trip)visit(e.target.dataset.trip)};
    trip.textContent='Выбери дорогу или номер. Знак «?» отмечает тайник.';
    if(view.clientWidth<land.clientWidth)trip.textContent+=' Листай карту вбок.';
    if(place!=null)visit(String(sites[place]));
    return {pause(){paused=true;cancelAnimationFrame(frame)},resume(){
      if(!paused)return;paused=false;if(journey){journey.last=null;walk()}
    },destroy(){cancelAnimationFrame(frame)}};
  }
  return {start,names};
})();