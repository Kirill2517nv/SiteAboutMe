// Проверка колеса итога (static/js/result-reels.js) без браузера: заглушка
// DOM и ручное время, кадры по 16 мс. Для каждого балла 0..5 по 20 остановок
// с разной фазой вращения: колесо обязано встать на свой сектор, а скорость
// между соседними кадрами – меняться плавно (без рывка в начале торможения).
// Дополнительно проверяем большое колесо зачёта и отсутствие цифр на секторах.
// Запуск: node quizzes/tests_result_reels.js static/js/result-reels.js;
// код выхода 1 – есть провал. Вызывает ResultReelsTests в tests_classwork_paper.py.
function node() { return { attrs: {}, style: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; },
  appendChild(c) { this.children.push(c); return c; }, set innerHTML(v) { this.children = []; },
  getBoundingClientRect() { return { left: 0, top: 0, width: 280, height: 296 }; } }; }
global.window = { matchMedia: () => ({ matches: false }) };
global.document = { createElementNS: () => node(), createElement: () => node(), body: node() };
let now = 0, queue = [];
global.performance = { now: () => now };
global.requestAnimationFrame = (f) => { queue.push(f); return 1; };
global.cancelAnimationFrame = () => { queue = []; };
global.setTimeout = () => 0;
require(require('path').resolve(process.argv[2]));
let failed = 0;
function step() { now += 16; const q = queue; queue = []; q.forEach((f) => f(now)); }

for (const score of [0, 1, 2, 3, 4, 5]) for (let trial = 0; trial < 20; trial++) {
  const el = node();
  const reel = window.ResultReels.create(el, 5);
  const plate = el.children[0].children[0].children[0];
  const theta = () => parseFloat(/rotate\(([-\d.e]+)\)/.exec(plate.attrs.transform)[1]);
  reel.start();
  for (let i = 0; i < 60 + trial * 7; i++) step();
  let done = false, prev = theta(), maxJump = 0, lastV = null, frames = 0;
  reel.stop(score).then(() => { done = true; });
  while (queue.length && frames < 2000) {
    step(); frames++;
    const t = theta(), v = (t - prev) / 0.016;
    if (lastV !== null) maxJump = Math.max(maxJump, Math.abs(v - lastV));
    lastV = v; prev = t;
  }
  // Сектор под указателем: те же веса 6..1.
  const w = [6, 5, 4, 3, 2, 1], tot = 21; let a = ((-theta() % 360) + 360) % 360, acc = 0, got = -1;
  for (let n = 0; n < 6; n++) { const span = 360 * w[n] / tot; if (a >= acc && a < acc + span) got = n; acc += span; }
  done = !queue.length;
  if (got !== score || !done || maxJump > 60) { failed++; console.log('FAIL', { score, got, done, maxJump: maxJump.toFixed(1), frames }); }
  if (trial === 0 && plate.children.length !== 7) {
    failed++;
    console.log('FAIL: wheel sectors must not contain number labels');
  }
  if (trial === 0) console.log(`score ${score}: встало на ${got}, торможение ${(frames * 16 / 1000).toFixed(1)} с, макс. скачок скорости между кадрами ${maxJump.toFixed(1)} °/с`);
}
const el = node();
const finalReel = window.ResultReels.create(el, 40);
const finalWheel = el.children[0];
const finalPlate = finalWheel.children[0].children[0];
const hubText = finalWheel.children[1].children[1];
finalReel.start();
for (let i = 0; i < 60; i++) step();
finalReel.stop(39);
for (let i = 0; i < 2000 && queue.length; i++) step();
if (finalPlate.children.length !== 42 || hubText.textContent !== '39' || queue.length) {
  failed++;
  console.log('FAIL: колесо зачёта должно показывать балл в центре и оставлять сектора без подписей');
}
console.log('проверена 121 остановка, провалов: ' + failed);
process.exit(failed ? 1 : 0);
