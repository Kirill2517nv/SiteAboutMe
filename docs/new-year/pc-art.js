// Small canvases keep the same pixel grid on the desktop, puzzle and atlas.
const PCArt=(()=>{
  function sheet(w,h,seed=17){
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d');
    const rand=n=>Math.floor(((seed=seed*16807%2147483647)/2147483647)*n);
    function box(x,y,w,h,color){
      c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
    }
    function oval(x,y,a,b,color){
      for(let i=-b;i<=b;i++){
        const r=Math.round(a*Math.sqrt(1-i*i/(b*b)));
        box(x-r,y+i,2*r+1,1,color);
      }
    }
    function fade(y,h,...colors){
      const g=c.createLinearGradient(0,y,0,y+h);
      colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
      return g;
    }
    function pine(x,y,s){
      oval(x+3,y,s,2,'#23498055');
      box(x-1,y-6,3,7,'#453452');
      for(let j=0;j<3;j++){
        const r=Math.ceil(s*(1-j*.22)),base=y-3-j*s;
        for(let i=0;i<r*2;i++){
          const a=r-Math.floor(i/2);
          box(x-a,base-i,2*a+1,1,i<3?'#14365a':i<6?'#376094':'#83b6e5');
          if(i>=4)box(x-a,base-i,a+1,1,i<6?'#79a2d5':'#e2faff');
        }
      }
    }
    function block(x,y,w,h,lit=true){
      box(x,y-h,w,h,'#586690');box(x+w-7,y-h,7,h,'#334571');
      for(let i=4;i<h;i+=8)for(let j=3;j<w-9;j+=6){
        box(x+j,y-h+i,4,5,'#28395d');
        if(lit&&rand(3))box(x+j,y-h+i,3,4,rand(2)?'#ffc078':'#fff8ad');
      }
      box(x+4,y-h-6,4,6,'#384676');box(x-2,y-h-2,w+4,3,'#fff');
    }
    return {canvas,c,box,oval,fade,pine,block,rand};
  }
  function hills(){
    const {canvas,box,oval,fade,rand}=sheet(640,400);
    box(0,0,640,400,fade(0,280,'#0757bb','#319afb','#a4e9ff'));
    for(const [x,y,s] of [[200,90,22],[520,46,13],[440,153,34],[68,182,16],[590,187,14],[314,133,9]]){
      for(let i=0;i<40;i++){
        const a=rand(6*s)-3*s,r=Math.floor((1-Math.abs(a)/4/s)*(s+rand(s)));
        oval(x+a,y-r/2,r,Math.ceil(r*.65),fade(y-s,s,'#fff','#c0e3ff'));
      }
      for(let j=0;j<12;j++)box(x+rand(s*6)-s*4,y+rand(12),rand(60),1,'#fff9');
    }
    for(let x=0;x<640;x++){
      const y=Math.round(249+27*Math.sin(x/113-3.25)+6*Math.sin(x/63));
      box(x,246+14*Math.cos(x/70)+rand(3),1,170,'#418b6c');
      box(x,y,1,200,fade(y,160,'#afe13e','#6fb920','#349120','#166d35'));
      for(let j=0;j<42;j++)box(x,y+rand(163),rand(4)+1,1,rand(2)?'#faff712d':'#16400720');
      if(rand(6)===0){
        const h=y+24+rand(133);
        box(x,h,1,4,'#185c29');box(x-1,h,3,2,rand(3)?'#fffbdc':'#ffd137');
      }
    }
    return canvas.toDataURL();
  }
  function snow(forest){
    const {canvas,box,oval,fade,pine,block,rand}=sheet(320,320);
    box(0,0,320,320,fade(0,178,'#13285c','#645da2','#ffa884'));
    oval(224,65,24,24,'#ffecaa26');oval(224,65,18,18,'#fff5c8');
    for(let i=0;i<150;i++)box(rand(320),rand(136),1,1,'white');
    for(let i=0;i<24;i++)block(i*16,187,26,18+rand(55));
    box(0,181,320,140,fade(180,140,'#81a6da','#d7edff'));
    if(!forest){block(-8,204,98,137);block(249,211,91,107)}
    for(let i=0;i<36;i++){
      let x=rand(320);
      if(forest||x<127||x>208)pine(x,190+rand(34),6+rand(11));
    }
    for(let i=0;i<112;i++)box(145+Math.sin(i/22)*30-i/3,209+i,21+i,1,'#7293c3');
    pine(38,304,46);pine(295,290,40);
    for(let i=0;i<28;i++)box(36+rand(51)-26,203+rand(86),3,3,['#ff6750','#ffd474','#49fff9'][i%3]);
    for(const [x,y] of [[207,248],[114,228]]){
      box(x-2,y-62,5,63,'#263361');oval(x,y-59,22,22,'#ffb73638');
      box(x-7,y-68,15,17,'#283157');box(x-5,y-66,11,13,'#ffed8a');box(x-9,y-70,19,3,'white');
      oval(x,y,20,4,'#ffeb9855');
    }
    oval(243,294,29,6,'#4978aa');oval(240,274,22,22,'#badcf4');oval(236,271,18,18,'white');
    box(224,254,32,6,'#bc2931');oval(239,243,14,14,'white');
    box(225,226,28,9,'#cf2c44');box(230,221,18,6,'#ee4853');box(235,216,7,6,'white');
    box(230,240,3,3,'#232449');box(240,240,3,3,'#232449');box(220,245,17,3,'#ff7926');
    for(let i=0;i<350;i++)box(rand(320),rand(320),2,2,'#ffffffbb');
    return canvas.toDataURL();
  }
  function icon(key){
    const {canvas,box:b,oval:o}=sheet(32,32);
    const ink='#142954',white='#fff',blue='#1676d0',gold='#ffb526';
    if(key==='system'){
      b(3,22,27,8,ink);b(4,23,25,5,'#cbcfd8');b(18,24,9,2,ink);
      b(4,2,24,21,ink);b(5,3,22,18,'#efeedf');b(7,5,18,14,'#8798ac');
      b(8,6,16,12,blue);b(9,7,14,6,'#40cfff');b(9,7,8,2,white);
    }else if(key==='disc'){
      for(const [r,v] of [[14,ink],[13,white],[12,'#91bfff'],[9,'#cdd6fb'],[6,'#f7ceff'],[4,white],[3,ink]])o(16,16,r,r,v);
      for(let i=4;i<13;i++){b(16-i,16-i/2,i/2,2,'#fffaaa');b(16+i/2,16+i/2,i/2,2,'#6beee1')}
    }else if(key==='friends'){
      for(const [x,y,v] of [[21,9,'#57ae33'],[11,12,blue]]){
        o(x,y+11,9,7,ink);o(x,y+10,8,6,v);o(x,y,7,8,ink);o(x,y,6,7,'#ffd393');b(x-6,y-5,13,4,'#9c4928');b(x-4,y-7,9,2,'#ce6924');
      }
    }else if(key==='lights'){
      o(16,12,11,11,'#843617');o(16,12,10,10,gold);o(15,11,8,8,'#fff366');o(13,8,4,3,white);
      b(10,21,13,8,ink);for(let i=0;i<3;i++)b(11,21+i*3,11,2,'#d5e2ff');
    }else if(key==='snake'){
      for(const [x,y] of [[5,9],[5,15],[5,21],[11,24],[17,24],[23,24],[24,18],[24,12],[24,6]]){
        o(x,y,5,5,ink);o(x,y,4,4,'#8fe039');
      }
      b(21,4,2,3,ink);b(26,4,2,3,ink);o(12,7,5,5,'#ff7a16');
    }else if(key==='tiles'){
      for(let i=0;i<8;i++)b(2+i%3*10,2+Math.floor(i/3)*10,9,9,[gold,blue,'#ef4854'][i%3]);
    }else{
      b(1,6,12,6,'#8d4c10');b(2,7,10,5,gold);b(1,9,29,19,'#834314');b(2,10,27,17,gold);
      b(4,12,23,12,white);b(2,14,29,13,'#c87816');b(3,15,27,11,'#ffe477');b(3,16,27,1,white);
      if(key==='music'){b(18,5,11,4,blue);for(const x of [18,27]){b(x,6,2,16,blue);o(x-2,22,4,3,blue)}}
      if(key==='photos'){b(12,12,18,14,white);b(13,13,16,12,blue);o(23,17,2,2,gold);b(13,21,16,4,'#75bc32')}
      if(key==='study'){b(13,11,16,16,ink);b(14,12,14,14,white);for(let i=0;i<3;i++)b(16,15+i*3,9,1,blue)}
      if(key==='games'){o(19,22,12,7,ink);b(13,18,3,9,white);b(10,21,9,3,white);o(24,21,2,2,'#fa4141')}
    }
    return canvas.toDataURL();
  }
  const icons={};
  return {sheet,hill:hills(),yard:snow(false),forest:snow(true),icon:k=>icons[k]??=icon(k)};
})();
