async function unwrapGift(start, wrap, item, view, frame, gift) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = document.getElementById('unbox');
  const box = stage.querySelector('.package');
  const flying = stage.querySelector('.flyingPC');
  const kind = gift?.type || 'computer';
  stage.dataset.item = kind;
  flying.removeAttribute('style');
  flying.replaceChildren();
  if (kind==='toy') flying.innerHTML=Fir.icon(gift.index);
  flying.classList.toggle('mandarins',kind==='food' && gift.index===10);
  if (kind==='food' && gift.index!==10) flying.style.backgroundPosition=(gift.index%4*100/3)+'% '+(Math.floor(gift.index/4)*50)+'%';
  if (kind==='disc') flying.style.backgroundImage=getComputedStyle(item).backgroundImage;
  if (kind==='tinsel') flying.innerHTML='<svg viewBox="28 42 235 264">'+Fir.tinsel+'</svg>';
  if (kind==='star') flying.innerHTML='<svg viewBox="120 0 54 54">'+Fir.topper+'</svg>';
  box.dataset.wrap = wrap;
  const motions = [];
  const sparks = [];
  let skipped = false;
  function skip(e) {
    e.preventDefault();
    skipped = true;
    for (const motion of motions) motion.finish();
  }
  function move(node, keys, duration, delay=0, easing='ease-in-out') {
    const motion = node.animate(keys, {duration, delay, easing, fill:'both'});
    motions.push(motion);
    return motion.finished;
  }
  stage.oncancel = skip;
  stage.querySelector('button').onclick = skip;
  stage.showModal();
  try {
    const w = stage.clientWidth, h = stage.clientHeight;
    const size = box.offsetWidth;
    // Кнопка охватывает только правые 66% коробки, выступающие из-за ёлки.
    const x = start.right - start.height/2 - w/2;
    const y = start.top + start.height/2 - h/2;
    const scale = start.height/size;
    const dark = stage.querySelector('.burst');
    move(dark, [{opacity:0},{opacity:1}],520);
    move(box, [
      {transform:`translate(${x}px,${y}px) scale(${scale})`},
      {transform:'translateY(-5%) scale(1.06) rotate(-4deg)',offset:.64},
      {transform:'none',offset:.8},
      {transform:'rotate(4deg)',offset:.9},
      {transform:'rotate(-3deg) scale(.96)'}
    ],920);
    move(box.querySelector('.lid'), [
      {transform:'none'}, {transform:'translate(12%,-48%) rotate(18deg)',opacity:1},
      {transform:'translate(65%,-100%) rotate(65deg)',opacity:0}
    ],680,920,'ease-out');
    move(box.querySelector('.bottom'), [
      {transform:'none'}, {transform:'translateY(16%)',opacity:1},
      {transform:'translateY(64%) scale(.84)',opacity:0}
    ],850,920);
    for (let i=0; i<20; i++) {
      const star = document.createElement('span');
      star.className = 'spark';
      star.textContent = i%3 ? '✦' : '❄';
      star.style.fontSize = (13+i%4*5)+'px';
      stage.insertBefore(star, flying);
      sparks.push(star);
      const a = i*Math.PI/10, r = size*(.66+(i%3)*.16);
      move(star, [{opacity:0,transform:'scale(.2)'},{opacity:1,offset:.2},
        {opacity:0,transform:`translate(${r*Math.cos(a)}px,${r*Math.sin(a)}px) rotate(135deg)`}],
        900+i%4*110,990+i%5*28,'ease-out');
    }
    await move(flying, [
      {transform:'translateY(25%) scale(.08)',opacity:0},
      {transform:'translateY(-15%) scale(.55)',opacity:1,offset:.31},
      {transform:'translateY(-6%) scale(1.04)',opacity:1,offset:.8},
      {transform:'none',opacity:1}
    ],790,1100,'ease-out');
    if (skipped) return;
    // Переводим камеру к столу, пока подарок остаётся в центре экрана.
    const from = view.scrollLeft;
    frame(view);
    const to = view.scrollLeft;
    view.scrollLeft = from;
    const begin = performance.now();
    while (!skipped) {
      const now = await new Promise(requestAnimationFrame);
      const t = Math.min(1, (now-begin)/760);
      view.scrollLeft = from+(to-from)*t*t*(3-2*t);
      if (t>=1) break;
    }
    if (skipped) return;
    const target = item.getBoundingClientRect();
    const dx = target.left+target.width/2-w/2;
    const dy = target.top+target.height/2-h/2;
    const tilt = kind==='disc' ? ' rotate(8deg) skewX(-17deg) scaleY(.5)' : '';
    const dest = `translate(${dx}px,${dy}px) scale(${(kind==='disc'?item.offsetWidth:target.width)/flying.offsetWidth})`+tilt;
    move(dark,[{opacity:1},{opacity:0}],640);
    await move(flying,[{transform:'none'}, {transform:dest,offset:.83},
      {transform:dest+' translateY(-2%)',offset:.92},{transform:dest}],850);
    if (!skipped) {
      stage.querySelector('button').style.visibility = 'hidden';
      await move(flying,[{opacity:1},{opacity:1}],700);
    }
  } finally {
    stage.close();
    flying.replaceChildren();
    stage.querySelector('button').style.visibility = '';
    for (const motion of motions) motion.cancel();
    for (const star of sparks) star.remove();
  }
}
