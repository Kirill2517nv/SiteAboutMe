const Olivier=(()=>{
 // The two sprite sheets show the same dish from different angles.
 const glass=`<svg viewBox="0 0 362 362" preserveAspectRatio="none" class="glass">
   <path fill="#735542" d="M46 145L64 108 120 78 185 63 247 79 298 106 320 145 294 184 264 213 226 211 181 231 132 211 88 215 60 178Z"/>
   <path fill="#ac8c70" d="M46 145L106 150 64 108 144 133 120 78 181 123 185 63 220 130 247 79 258 145 298 106 320 145 254 161 294 184 222 181 264 213 186 190 181 231 145 186 88 215 110 169 60 178Z"/>
   <path fill="#d7c1a3" d="M64 108L106 150 88 108ZM120 78L150 118 145 89ZM185 63L200 94 180 120ZM247 79L250 119 221 131ZM298 106L276 151 257 146ZM294 184L253 162 236 177ZM226 211L209 185 190 192ZM132 211L156 185 112 175ZM60 178L107 152 89 175Z"/>
   <ellipse cx="182" cy="158" rx="79" ry="39" fill="#674533" stroke="#ebd3aa" stroke-width="4"/>
   <path fill="#97755b" d="M109 159L154 140 181 122 211 140 256 158 217 174 181 193 152 173Z"/>
   <path fill="#e7cca6" d="M125 157L165 151 181 125 189 151 238 158 191 163 181 187 171 163Z"/>
   <path fill="#7e9530" stroke="#545118" stroke-width="3" d="M211 169l7-4 6 4v7l-6 4-7-4Z"/>
 </svg>`;
 const spoon=`<svg viewBox="0 0 200 180" class="spoon" aria-hidden="true">
   <path fill="#87756c" stroke="#4a3428" stroke-width="2" d="M71 112L171 8Q197 1 191 24L85 125Q91 148 59 165Q14 185 10 151Q18 111 71 112Z"/>
   <path fill="#fdf4d7" d="M70 113L171 9Q187 5 190 14L80 119 69 155Q21 185 12 151L25 130Z"/>
   <path fill="#b1b4bb" d="M80 119L190 14 186 24 84 123 77 147 55 162 23 164Z"/>
   <path fill="#605566" d="M20 150L39 125 73 118 75 139 49 159 25 158Z"/>
   <g class="scoop" stroke="#986532" stroke-width="2">
    <path fill="#ffe4a8" d="M14 144L22 122 42 117 57 106 78 109 84 134 59 149 30 153Z"/>
    <path fill="#ec957a" d="M20 130L39 126 45 142 27 147Z"/>
    <path fill="#fa8729" d="M54 110L72 105 77 121 60 127Z"/>
    <path fill="#fff6ce" d="M38 115L54 110 60 128 42 132ZM61 134L77 125 82 137 66 145Z"/>
    <g fill="#829524" stroke="#596018"><circle cx="30" cy="117" r="9"/><circle cx="53" cy="140" r="9"/></g>
    <path fill="#fffba1" stroke="none" d="M24 115l4-5 5 4-6 2ZM47 138l5-5 4 4-6 3Z"/>
   </g>
 </svg>`;
 let bites=0;
 function bowl(){
   return `<span aria-hidden="true" class="food-art olivier" data-bites="${bites}">${glass}<span class="salad"></span></span>`;
 }
 function update(){
   document.querySelectorAll('.olivier').forEach(el=>{
     el.dataset.bites=bites;
     el.classList.toggle('refilled',bites===0);
   });
 }
 function eat(button,onRefill){
   if(bites===4)return false;
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   if(!reduced){
     button.querySelector('.spoon')?.remove();
     button.insertAdjacentHTML('beforeend',spoon);
     const node=button.lastElementChild;
     node.onanimationend=e=>{if(e.target===node)node.remove()};
   }
   bites++;
   RoomStats.add({olivier:1});
   update();
   if(bites<4)return false;
   setTimeout(()=>{bites=0;update();onRefill()},reduced?500:880);
   return true;
 }
 return {bowl,eat,empty:()=>bites===4};
})();
