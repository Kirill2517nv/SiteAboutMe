const Supper=(()=>{
 const box=document.getElementById('supper'),desk=document.getElementById('deskFood');
 const foods=[
   ['Оливье','Миска опять полная! Сколько же мы его нарезали?',1],
   ['Банка ананасов','',.76],
   ['Бутерброды со шпротами','',1.03],
   ['Селёдка под шубой','',1.04],
   ['Шоколадные конфеты','',.87],
   ['Холодец','',1.03],
   ['Красная икра','',.67],
   ['Нарезка колбасы','',1.01],
   ['Торт «Наполеон»','',.88],
   ['Банка компота','На дне остались вишни.',1.03],
   ['Мандарины','',.94]
 ];
 const storage='winter-supper-v1';
 let state={places:[3,4,5,6,7,8,9,0,10,1,2],away:[],found:[]};
 try{
   const s=JSON.parse(roomStore.getItem(storage));
   if(s?.places?.length===10&&!s.places.includes(10))s.places.push(10);
   if(s?.places?.length===foods.length&&foods.every((_,i)=>s.places.includes(i))&&Array.isArray(s.away)&&Array.isArray(s.found))state=s;
 }catch{}
 const save=()=>{try{roomStore.setItem(storage,JSON.stringify(state))}catch{}};
 let score=0,slot=-1,editing=false,undo=null,timer,remarkId=0;
 const threshold=i=>10*i+2;
 const inRoom=()=>document.getElementById('room').classList.contains('intro');
 const available=i=>inRoom() ? Intro.hasFood(i) : i===10||(i>=0&&i<10&&score>=threshold(i));
 function placeDish(i){
   const old=state.places.indexOf(i);
   const edge=i===10?8:[9,7,8][i%3];
   [state.places[old],state.places[edge]]=[state.places[edge],i];
   state.away=state.away.filter(a=>a!==i);
   save();
 }
 const placed=i=>available(i)&&!state.away.includes(i);
 const dishAt=s=>placed(state.places[s])?state.places[s]:-1;
 const name=i=>foods[i]?.[0]||'Свободное место';
 const art=i=>`<span class="food-art" style="background-position:${i%4*100/3}% ${Math.floor(i/4)*50}%" aria-hidden="true"></span>`;
 function serving(i){
   if(i===0)return Olivier.bowl();
   if(i===1)return Pineapple.can();
   if(i===2)return Sprats.plate();
   if(i===3)return Herring.plate();
   if(i===4)return Candy.bowl();
   if(i===5)return Aspic.plate();
   if(i===6)return Caviar.tin();
   if(i===7)return Sausage.plate();
   if(i===8)return Cake.plate();
   if(i===9)return Compote.jar();
   return i===10?Mandarin.fruit():art(i);
 }
 const size=i=>`--size:${foods[i]?.[2]||1};--flat:${[2,3,5,7].includes(i)?.79:.96}`;
 // Eight settings at the back and three along the front edge facing the room.
 const front=[7,8,9];
 // Relative width, base of the object in its sprite cell, and contact shadow width.
 const profiles=[[1,.94,.52],[.84,.94,.62],[1.1,.87,.83],[1.06,.91,.75],
   [.9,.86,.44],[1.04,.75,.82],[.65,.76,.73],[1.06,.75,.86],
   [.88,.77,.78],[1.02,.86,.54],[.98,.9,.78]];
 const places=[[21,26],[42,20],[62,22],[80,29],[13,53],[36,50],[68,49],[24,76],[49,75],[74,77],[88,57]];
 function reward(i){return [name(i),'Выбери место в переднем ряду, чтобы блюдо было видно из комнаты.',art(i)]}
 function draw(n){
   score=n;
   desk.innerHTML=front.map(s=>{
     const i=dishAt(s);
     if(i<0)return '';
     const [width,base,shadow]=profiles[i];
     return `<button data-bite="${i}" data-edge="${s}" style="--size:${width};--base:${(1-base)*100}%;--foot:${shadow*100}%" aria-label="${name(i)}">${serving(i)}</button>`;
   }).join('');
 }
 function place(s){
   const i=dishAt(s),[x,y]=places[s];
   if(!editing&&i<0)return '';
   const attrs=editing?`data-place="${s}" aria-pressed="${s===slot}"`:`data-bite="${i}"`;
   const label=editing?(front.includes(s)?'Передний ряд '+(s-6):'Стол '+(s+1))+', ':'';
   return `<button class="setting ${i<0?'vacant':''}" style="left:${x}%;top:${y}%;${size(i)};--shade:${.84+x*.0025}" ${attrs} title="${name(i)}" aria-label="${label+name(i)}">${i<0?'＋':serving(i)}</button>`;
 }
 let positionRemark=null;
 window.addEventListener('resize',()=>positionRemark?.());
 function dismiss(){
   positionRemark=null;
   remarkId++;
   clearTimeout(timer);
   document.querySelectorAll('.remark').forEach(b=>b.hidden=true);
 }
 function comment(button){
   const i=+button.dataset.bite;
   const closeUp=box.open;
   if((closeUp&&editing)||!placed(i))return;
   if(i===0&&Olivier.empty())return;
   const plate=i===7?Sausage:i===2?Sprats:null;
   if((plate||i===3)&&catBusy)return;
   dismiss();
   const current=remarkId;
   function found(){
     if(!state.found.includes(i)){state.found.push(i);save()}
   }
   if(i===5){
     const eat=()=>Aspic.eat(button,text=>remark(button,text));
     if(Aspic.started())return eat();
     remark(button,'Холодец',[
       ['Достать горчицу',()=>{found();eat()}],
       ['Дотронуться',()=>{
         found();
         const id=remarkId;
         Aspic.touch(button,()=>{
           if(id===remarkId&&button.isConnected&&box.open===closeUp)remark(button,'еще посидит');
         });
       }]
     ]);
     return;
   }
   if(i===6){
     if(Caviar.take(button,text=>{
       if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
     }))found();
     return;
   }
   if(i===3&&!Herring.take(button,text=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
   }))return;
   if(i===8&&!Cake.take(button,text=>remark(button,text)))return;
   if(i===1&&!Pineapple.take(button,(text,choices)=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text,choices);
   }))return;
   if(plate){
     plate.take(button,text=>{
       if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,text);
     });
   }
   if(i===9&&!Compote.drink(button,()=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,foods[i][1],[
       ['Открыть новую банку',()=>remark(button,Compote.finish(button,false))],
       ['Съесть ягоды',()=>remark(button,Compote.finish(button,true))]
     ]);
   }))return;
   if(i===0&&!Olivier.eat(button,()=>{
     if(current===remarkId&&button.isConnected&&box.open===closeUp)remark(button,foods[i][1]);
   }))return;
   if(i===4){
     Candy.take(button,found);
     return;
   }
   if(i===10&&!Mandarin.take(button,(text,choices)=>remark(button,text,choices)))return;
   found();
   if(foods[i][1]&&i!==0&&i!==9)remark(button,foods[i][1]);
 }
 function remark(button,text,choice=false){
   const closeUp=box.open,i=+button.dataset.bite;
   const surface=closeUp?box.querySelector('.spread'):document.getElementById('room');
   const bubble=surface.querySelector('.remark');
   bubble.hidden=false;bubble.textContent=text;
   if(choice){
     const actions=document.createElement('div');
     actions.className='food-actions';
     for(const [label,choose] of choice){
       const action=document.createElement('button');
       action.textContent=label;
       action.onclick=e=>{
         e.stopPropagation();
         dismiss();
         button.focus({preventScroll:true});
         choose();
       };
       actions.append(action);
     }
     bubble.append(actions);
   }else if(!closeUp){
     const link=document.createElement('button');
     link.dataset.go='table';link.textContent='К столу →';
     bubble.append(link);
   }
   positionRemark=()=>{
     const bounds=surface.getBoundingClientRect(),b=button.getBoundingClientRect();
     bubble.style.left=Math.max(6,Math.min(bounds.width-bubble.offsetWidth-6,b.left-bounds.left+(b.width-bubble.offsetWidth)/2))+'px';
     const above=b.top-bounds.top-bubble.offsetHeight-6;
     bubble.style.top=(above>0?above:Math.min(bounds.height-bubble.offsetHeight-4,b.bottom-bounds.top+5))+'px';
   };
   positionRemark();
   if(choice){bubble.querySelector('button').focus({preventScroll:true});return}
   timer=setTimeout(dismiss,closeUp?4200:6500);
   if(![0,1,3,5,6].includes(i)&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
     const target=button.querySelector('.food-art');
     target?.animate([0,1,-1,.6,-.4,0].map(k=>({translate:k+'px '+(-Math.abs(k)*3)+'px',rotate:k*3+'deg'})),{duration:460});
   }
 }
 function render(){
   dismiss();
   const i=dishAt(slot),count=state.places.filter(available).length;
   const hint=!inRoom()&&count===1&&slot<0?'Мандарин уже доступен. Реши две задачи, чтобы открыть оливье.':slot<0?'Выбери место на столе, затем блюдо.':'Выбери блюдо внизу. Если оно уже стоит на столе, блюда поменяются местами.';
   box.classList.toggle('editing',editing);
   box.innerHTML=`<div class="spread">
     ${places.map((_,s)=>place(s)).join('')}
     ${editing?'<div class="edge-label">Эти три места видны из комнаты</div>':'<div class="remark" role="status" hidden></div>'}
    </div>
    ${editing?`<section class="pantry">
     <div class="line"><small>РАССТАНОВКА　/　${count} ИЗ 11</small><button class="dark" data-finish>Готово</button></div>
     <h2>${slot<0?'Новогодний стол':name(i)}</h2>
     <p role="status">${hint}</p>
     <div class="cupboard">${foods.map(([label],j)=>inRoom()&&!available(j)?'':`<button data-food="${j}" aria-pressed="${j===i}" title="${label}" aria-label="${label}${available(j)?'':', нужно решений '+threshold(j)}" class="${available(j)?'':'locked'}">${art(j)}<b>${available(j)?placed(j)?'✓':'':threshold(j)}</b></button>`).join('')}</div>
     <div class="actions">
       <button data-away ${i>=0?'':'disabled'}>Убрать</button>
       <button data-lay ${!state.away.some(available)?'disabled':''}>Поставить всё</button>
       <button data-undo ${undo?'':'disabled'}>Отменить</button>
     </div>
     <div class="line supper-links">${inRoom()?'':'<button data-book>К наградам</button>'}<button data-close>В комнату →</button></div>
    </section>`:`<div class="supper-bar"><button data-close>← Комната</button><button data-edit>Расставить блюда</button></div>`}
   `;
   draw(score);
   Pineapple.refresh();
   Cake.refresh();
   Herring.refresh();
   Aspic.refresh();
   Caviar.refresh();
 }
 function change(fn){
   undo={places:[...state.places],away:[...state.away]};fn();save();
   RoomStats.add({tableChanges:1});
 }
 document.getElementById('room').addEventListener('click',e=>{
   const pile=e.target.closest('[data-pile]');
   if(pile){dismiss();return Cake.wipe(pile)}
   const b=e.target.closest('[data-bite]');
   if(b)comment(b);else dismiss();
 });
 box.onclick=e=>{
   const b=e.target.closest('button');
   if(!b){dismiss();return}
   const d=b.dataset;
   if('pile'in d){dismiss();return Cake.wipe(b)}
   if('bite'in d)return comment(b);
   if('close'in d)return box.close();
   if('edit'in d||'finish'in d){
     editing='edit'in d;slot=-1;render();box.scrollTop=0;
     return;
   }
   if('book'in d){box.close();return map(slot>=0&&state.places[slot]!==10?threshold(state.places[slot]):Math.min(score+1,100))}
   if('place'in d)slot=+d.place;
   if('food'in d){
     const i=+d.food;
     if(!available(i)){box.close();return map(threshold(i))}
     if(slot<0){box.querySelector('[role=status]').textContent='Сначала выбери место на столе.';return}
     change(()=>{
       const other=state.places.indexOf(i);
       state.places[other]=state.places[slot];state.places[slot]=i;
       state.away=state.away.filter(a=>a!==i);
     });
   }
   if('away'in d)change(()=>state.away.push(state.places[slot]));
   if('lay'in d)change(()=>state.away=state.away.filter(i=>!available(i)));
   if('undo'in d&&undo){Object.assign(state,undo);undo=null;save()}
   const a=b.getAttributeNames().find(n=>n.startsWith('data-'));
   render();
   box.querySelector('['+a+'="'+b.getAttribute(a)+'"]')?.focus({preventScroll:true});
 };
 function open(n,from){
   score=n;undo=null;slot=-1;editing=from.startsWith('dish');
   if(editing)slot=state.places.indexOf(+from.slice(4));
   render();box.showModal();box.scrollTop=0;
 }
 box.onclose=dismiss;
 return {open,draw,reward,placeDish};
})();
