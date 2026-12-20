function drinkGlass(button){
 const glass=`<svg class="tumbler" viewBox="0 0 100 125" aria-hidden="true">
   <path fill="#97caca" fill-opacity=".4" stroke="#fff4dc" stroke-width="3" d="M6 17H94L85 107Q50 129 15 107Z"/>
   <g class="juice"><path fill="#830522" d="M10 32H90L82 101Q50 119 18 101Z"/>
   <ellipse cx="50" cy="32" rx="40" ry="11" fill="#e62e46" stroke="#ff996e" stroke-width="2"/></g>
   <path fill="#fff5d9" opacity=".55" d="M10 24L22 29 27 104 18 100ZM31 32L35 35 37 106 34 103ZM73 30L87 25 79 100 71 104ZM20 106Q50 118 80 106L74 113 49 118 29 114Z"/>
   <ellipse cx="50" cy="17" rx="44" ry="13" fill="none" stroke="#ffefd3" stroke-width="3"/>
 </svg>`;
 button.insertAdjacentHTML('beforeend',glass);
 const cup=button.lastElementChild;
 cup.onanimationend=e=>{if(e.target===cup)cup.remove()};
}

const Compote=(()=>{
 // 0–3 glasses poured, 4 means even the cherries are gone.
 let count=0,opened=false;
 const cherry=`<path fill="#640619" d="M-16-4L-8-14 4-15 14-8 16 4 9 13-4 16-14 9Z"/>
   <path fill="#ab0d23" d="M-16-4L-8-14 4-15 14-8 9 6-5 11-14 5Z"/>
   <path fill="#d92e32" d="M-14-5L-7-13 5-13 12-7 2 0-8 1Z"/>
   <path fill="#ffb26a" d="M2-11L8-9 6-5 1-7Z"/>`;
 const fruit=[[67,143],[98,140],[132,142],[85,155],[115,158],[62,160],[139,157],[78,172],[108,174]]
   .map(([x,y],i)=>`<g class="cherry" style="--x:${x}px;--y:${y}px;--delay:${(8-i)*48}ms" transform="translate(${x} ${y}) rotate(${i*31%55-26})">${cherry}</g>`).join('');
 function jar(){
   if(!opened)return '<span class="food-art" style="background-position:33.33333% 100%" aria-hidden="true"></span>';
   const y=[76,103,137][count];
   return `<span class="food-art compote" aria-hidden="true"><svg viewBox="0 0 200 200">
     <path fill="#422e29" fill-opacity=".47" stroke="#eddeae" stroke-opacity=".62" stroke-width="2" d="M62 28H138V44L160 74V153L151 174 130 186 100 190 70 186 49 174 40 153V74L62 44Z"/>
     <path fill="#b5d5c7" opacity=".23" d="M63 40L82 46 70 81 69 181 49 169 43 150 42 76ZM122 44L138 39 159 75 158 152 147 174 131 181 132 85Z"/>
     <ellipse cx="100" cy="161" rx="55" ry="25" fill="#38211d" stroke="#d6b486" stroke-width="3"/>
     <ellipse cx="100" cy="163" rx="43" ry="17" fill="#986346" stroke="#866453" stroke-width="3"/>
     ${count<3?`<path fill="#64041e" d="M43 ${y}H157V154L147 173 122 184H78L53 173 43 154Z"/>
     <ellipse cx="100" cy="${y}" rx="57" ry="15" fill="#c41c36" stroke="#f76646" stroke-width="2"/>`:''}
     ${count<4?fruit:''}
     ${count<3?`<path fill="#600222" opacity=".56" d="M43 ${y}Q100 ${y+32} 157 ${y}V154L147 173 122 184H78L53 173 43 154Z"/>`:''}
     <path fill="#f8e7bd" opacity=".28" d="M42 75L53 78 54 166 43 151ZM128 84L151 78 149 168 130 180ZM63 44L76 50 60 78 45 74Z"/>
     <path fill="#fff9dc" opacity=".78" d="M119 50L133 46 151 70 141 76ZM145 82L151 79 149 136 145 121ZM47 81L51 84 49 119ZM68 181L87 185 112 186 93 188Z"/>
     <path fill="none" stroke="#ecd2a7" stroke-opacity=".55" stroke-width="3" d="M60 33Q100 54 140 33M59 39Q100 61 141 39M42 74Q100 99 158 74"/>
     <ellipse cx="100" cy="26" rx="41" ry="15" fill="#482a23" stroke="#dfc395" stroke-width="5"/>
     <ellipse cx="100" cy="25" rx="35" ry="10" fill="#251613" stroke="#986c4a" stroke-width="2"/>
     <path fill="#fffbd8" d="M62 25L68 19 82 15 70 22 68 28ZM113 38L132 31 137 32 129 37Z"/>
   </svg></span>`;
 }
 function update(){
   document.querySelectorAll('[data-bite="9"]').forEach(b=>{
     b.innerHTML=jar();
     b.setAttribute('aria-label',['Банка компота','Осталось два стакана компота','Остался стакан компота','Вишни на дне','Открыть новую банку'][count]);
   });
 }
 function drink(button,choose){
   opened=true;
   if(count===4){count=0;update();return false}
   if(count===3){choose();return true}
   count++;
   RoomStats.add({glasses:1,jars:Number(count===3)});
   update();
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     drinkGlass(button);
   }
   if(count===3)setTimeout(choose,reduced?0:1050);
   return count===3;
 }
 function finish(button,berries){
   const jar=button.querySelector('.compote');
   const animate=berries&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(berries && count===3)RoomStats.add({cherries:1});
   count=berries?4:0;
   update();
   if(animate){
     jar.classList.add('eating');
     button.replaceChildren(jar);
     jar.addEventListener('animationend',e=>e.target.remove());
   }
   return berries?'Вишни съел. Теперь бы вытащить руку из банки.':'— Бабуль, а сколько ещё банок?\n— За какой год?';
 }
 return {jar,drink,finish};
})();
