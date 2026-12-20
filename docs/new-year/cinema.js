const Cinema=(()=>{
 const tv=document.getElementById('cinema'),screen=tv.querySelector('.crt'),guide=tv.querySelector('[data-tv="guide"]');
 const find=id=>tvFilms.find(f=>f.id===id);
 const pick=list=>list[Math.floor(Math.random()*list.length)];
 function shuffle(size){
   const a=Array.from({length:size},(_,i)=>i);
   for(let i=size-1;i>0;i--){
     const j=Math.floor(Math.random()*(i+1));
     [a[i],a[j]]=[a[j],a[i]];
   }
   return a;
 }
  let state,key,score,view,breakTimer,adToken=0,returnToGuide=false;
  const AD_CARD_MS=1400;
 const clips=[];
 const memory={};
 const wins=()=>tvFilms.filter(f=>state.stats[f.id]?.wins).length;
 const unlocked=()=>Boolean(window.mountPrizePreview)||wins()>=3;
 const tally=run=>run.answers.filter(a=>a===0).length;
 function save(){
   memory[key]=state;
   try{roomStore.setItem(key,JSON.stringify(state))}catch{}
 }
 function load(){
   let saved=memory[key];
   try{saved=JSON.parse(roomStore.getItem(key))||saved}catch{}
   state=saved?.stats?saved:{stats:{},run:null};
   if(state.run&&!find(state.run.id))state.run=null;
 }
 const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Novosibirsk',year:'numeric',month:'2-digit',day:'2-digit'});
 const today=()=>localDate.format(Date.now());
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 function dailyFilm(){
   const day=today();
   if(state.daily?.day===day&&find(state.daily.id))return find(state.daily.id);
   const pool=score>=30?tvFilms:tvFilms.slice(0,3);
   const film=pool[Math.floor(Date.parse(day)/86400000)%pool.length];
   state.daily={day,id:film.id};
   return film;
 }
 function tune(film){
   const chosen=film||(unlocked()?pick(tvFilms.filter(f=>f.id!==state.run?.id)):dailyFilm());
   state.run={id:chosen.id,day:today(),order:shuffle(10),options:Array.from({length:10},()=>shuffle(3)),
     answers:[],feedback:false,adAt:Math.random()<.35?2+Math.floor(Math.random()*7):0,finished:false};
   save();
   play();
 }
 function button(action,text,cls=''){
   return `<button type="button" data-tv="${action}" class="${cls}">${text}</button>`;
 }
  function paint(mode,html){
    view=mode;
   guide.disabled=mode==='ad'||(!unlocked()&&mode!=='guide');
   guide.innerHTML=mode==='guide'?'К эфиру':unlocked()?'Телепрограмма':'Телепрограмма<small>'+wins()+' / 3 побед</small>';
   tv.querySelector('[data-tv="advert"]').disabled=mode==='ad';
   tv.querySelector('[data-tv="preview-guide"]').disabled=mode==='ad';
   tv.querySelector('.tv-display').textContent=mode==='ad'?'РЕК':mode==='guide'?'ТВ':String(tvFilms.indexOf(find(state.run.id))+1).padStart(2,'0');
    screen.dataset.view=mode;
    delete screen.dataset.reveal;
    screen.innerHTML=html;
    screen.scrollTop=0;
    screen.focus({preventScroll:true});
  }
 function heading(label){
   return `<div class="on-air"><b>✳ НГ <em>ТВ</em></b><span>${label}</span></div>`;
 }
 function attachMedia(media){
   const slot=screen.querySelector('.tv-media');
   const el=document.createElement(media.type==='image'?'img':media.type);
   if(media.type==='image')el.alt=media.alt;
   else{
     el.controls=true;
     el.preload=media.when==='answer'?'auto':'metadata';
     el.playsInline=true;
     el.autoplay=media.when==='answer';
     el.setAttribute('aria-label',media.alt);
   }
   el.onerror=()=>{slot.textContent='Не удалось открыть файл. '+media.fallback};
   el.src=media.src;
   slot.append(el);
 }
 function play(){
   const run=state.run,film=find(run.id);
   if(run.finished)return result();
   const n=run.answers.length-Number(run.feedback),q=film.questions[run.order[n]];
    const prompt=q[0],options=q.slice(1,4),media=q[4];
    const choice=run.answers[n];
    const questionMedia=media&&media.when!=='answer';
    if(media&&media.when==='answer'&&run.feedback){
      paint('quiz',`<div class="tv-reveal" data-kind="${media.type}"><div class="tv-media tv-media-full"></div>
        <div class="tv-reveal-hud"><span>${choice===0?'Верно!':'Ошибка'} · ${n+1} / 10</span>${button('next',n===9?'Мой результат':'Дальше →','lit')}</div></div>`);
      screen.dataset.reveal='1';
      attachMedia(media);
      return;
    }
    const list=run.options[n].map((v,i)=>{
     const tag=!run.feedback?'':v===0?'right':v===choice?'wrong':'';
     return `<button data-tv="answer" data-value="${v}" class="${tag}" ${run.feedback?'disabled':''}><b>${tag==='right'?'✓':tag==='wrong'?'×':'АБВ'[i]}</b>${escape(options[v])}</button>`;
   }).join('');
   const foot=run.feedback?`<strong>${choice===0?'Верно!':'Ошибка'}</strong>${button('next',n===9?'Мой результат':'Дальше →','lit')}`:
     `<span>Верных ответов · ${tally(run)}</span><span>Для победы · 9 из 10</span>`;
   paint('quiz',heading('ВОПРОС '+(n+1)+' / 10')+`
     <div class="tv-track">${run.order.map((_,i)=>`<i class="${i<run.answers.length?run.answers[i]===0?'yes':'no':i===n?'now':''}"></i>`).join('')}</div>
     <div class="movie">${escape(film.title)} · ${film.year}</div>
      <h2>${escape(prompt)}</h2>${questionMedia?'<div class="tv-media"></div>':''}<div class="tv-options">${list}</div><div class="tv-foot">${foot}</div>`);
    if(questionMedia)attachMedia(media);
  }
 function answer(value){
   const run=state.run;
   if(view!=='quiz'||run.feedback||run.finished||run.answers.length>=10)return;
   run.answers.push(value);run.feedback=true;
   if(run.answers.length===10){
     const s=state.stats[run.id]??={tries:0,wins:0,best:0};
     s.tries++;s.last=tally(run);s.best=Math.max(s.best,s.last);
     if(s.last>=9)s.wins++;
     run.opened=wins()===3&&s.wins===1&&s.last>=9;
   }
   save();play();
 }
 function next(){
   const run=state.run;
   if(!run.feedback||view!=='quiz')return;
   run.feedback=false;
   run.finished=run.answers.length===10;
   save();
   if(run.answers.length===run.adAt)return commercial();
   play();
 }
 function result(){
   const run=state.run,film=find(run.id),points=tally(run);
   const line=run.opened?'Телепрограмма открыта! Теперь можно выбрать любой фильм.':
     unlocked()?'Пройдено фильмов · '+wins()+' из '+tvFilms.length:
     'Побед · '+wins()+' из 3. Чтобы открыть телепрограмму, набери хотя бы 9 из 10 по трём фильмам.';
   paint('result',heading('ИТОГИ ЭФИРА')+`<div class="movie">${escape(film.title)}</div><h2>${points} из 10 · ${points>=9?'Победа!':'Попробуй ещё'}</h2>
     <p>${line}</p>${unlocked()?'':'<p class="tv-today">По всем каналам один и тот же фильм!<br>Завтра покажут другой.</p>'}
     <div class="tv-buttons">${button('retry','Ещё раз','lit')}${unlocked()?button('guide','Телепрограмма')+button('random','Случайный фильм'):''}</div>`);
 }
 function program(){
   if((student&&!unlocked())||view==='ad')return;
   const rows=tvFilms.map((f,i)=>{
     const s=state.stats[f.id];
     return `<button data-tv="select" data-film="${f.id}"><span>${String(i+1).padStart(2,'0')}</span><b>${escape(f.title)}</b>
        <small>${s?'Попыток '+s.tries+' · побед '+s.wins+' · последний '+s.last+'/10':'Ещё не играли'}</small>
        <strong>${s?.wins?'✓ ':''}${s?s.best+'/10':'—'}</strong></button>`;
   }).join('');
   paint('guide',heading('ПРОЙДЕНО '+wins()+' / '+tvFilms.length)+
     `<div class="guide-title"><h2>Телепрограмма</h2><span>Лучший</span></div><div class="tv-list">${rows}</div>`);
 }
 function stopAd(){
   adToken++;
   clearTimeout(breakTimer);
   const video=screen.querySelector('video');
   if(video){video.pause();video.removeAttribute('src');video.load()}
 }
 function resume(){
   if(view!=='ad')return;
   stopAd();
   if(returnToGuide){view='guide';program()}
   else play();
 }
  function commercial(){
    returnToGuide=view==='guide';
    const token=++adToken;
    const src=pick(clips.length?clips:tvCommercials);
    paint('ad',`<div class="ad-card">
      <span class="ad-card-brand" aria-hidden="true">✳ НГ <em>ТВ</em></span>
      <strong>РЕКЛАМА</strong>
      <span class="ad-card-rule" aria-hidden="true"></span>
      <small>Сейчас продолжим</small>
    </div>`);
    breakTimer=setTimeout(()=>showAd(token,src),AD_CARD_MS);
  }
  function showAd(token,src){
    if(token!==adToken)return;
    let ended = false;
    function bumper(){
      if(token!==adToken || ended)return;
      ended = true;
      paint('ad','<div class="bumper"><i>✳</i><h2>С наступающим!</h2><p>Через пару секунд продолжим киноквиз</p></div>');
      breakTimer=setTimeout(resume,4000);
    }
    if(!src)return bumper();
    paint('ad','<div class="ad-stage"></div>');
    const stage=screen.querySelector('.ad-stage');
    const video=document.createElement('video');
    video.controls=false;video.playsInline=true;video.preload='auto';
    video.setAttribute('aria-label','Реклама');
    video.onended=()=>{if(token===adToken)resume()};
    video.onerror=bumper;
    stage.append(video);video.src=src;
    video.play().catch(bumper);
  }
 tv.querySelector('input').onchange=e=>{
   clips.splice(0).forEach(url=>URL.revokeObjectURL(url));
   for(const f of e.target.files)clips.push(URL.createObjectURL(f));
   tv.querySelector('.clip-count').textContent='Роликов · '+clips.length;
 };
 tv.addEventListener('click',e=>{
   const b=e.target.closest('[data-tv]');
   if(!b||b.disabled)return;
   if(!unlocked()&&state.run.day!==today()&&b.dataset.tv!=='off'){
     stopAd();return tune();
   }
   switch(b.dataset.tv){
     case 'answer':return answer(+b.dataset.value);
     case 'next':return next();
     case 'retry':return tune(find(state.run.id));
     case 'random':if(unlocked())tune();return;
     case 'guide':return view==='guide'?play():program();
     case 'preview-guide':if(!student)program();return;
      case 'select':if(view==='guide'&&(unlocked()||!student))tune(find(b.dataset.film));return;
      case 'advert':if(!student)commercial();return;
      case 'off':tv.close();return;
   }
 });
 tv.onclose=()=>{stopAd();screen.replaceChildren()};
 function open(n){
   score=n;
   key='winter-tv-v1-'+(student?'student':'preview');
   load();
   tv.querySelector('.tv-debug').hidden=student;
   tv.showModal();
   if(!state.run||state.run.finished||(!unlocked()&&state.run.day!==today()))tune();
   else play();
   if(window.mountPrizePreview)program();
 }
 return {open};
})();
