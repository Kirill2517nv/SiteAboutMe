/*
 * Анимации итога самостоятельной – «что крутится, пока проверяют».
 *
 * Каждая анимация – фабрика create(el, max) → { start, stop, set, destroy }:
 *   start()        – крутиться, пока результат неизвестен;
 *   stop(score)    – плавно встать на score, Promise – когда встала;
 *                    повторный вызов с другим числом перенацеливает;
 *   set(score)     – сразу показать score без анимации (повторный заход,
 *                    prefers-reduced-motion);
 *   destroy()      – остановить кадры.
 * Опрос сервера, localStorage «уже видел» и прочее живут в странице
 * (classwork_result.html), анимация ничего о них не знает. Новая анимация –
 * ещё одна запись в REELS; выбор – ResultReels.current.
 */
(function () {
    const SVG = 'http://www.w3.org/2000/svg';

    function svg(tag, attrs, parent) {
        const node = document.createElementNS(SVG, tag);
        for (const key in attrs) node.setAttribute(key, attrs[key]);
        if (parent) parent.appendChild(node);
        return node;
    }

    function reducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    // --- Конфетти: пара сотен квадратиков из центра элемента, Web Animations API.
    function confetti(el) {
        if (reducedMotion() || !el.animate) return;
        const box = el.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const colors = ['#22c55e', '#3b82f6', '#eab308', '#ef4444', '#a855f7', '#06b6d4'];
        for (let i = 0; i < 120; i++) {
            const bit = document.createElement('div');
            const size = 6 + Math.random() * 6;
            bit.style.cssText = `position:fixed;left:${cx}px;top:${cy}px;width:${size}px;`
                + `height:${size * 0.6}px;background:${colors[i % colors.length]};`
                + 'pointer-events:none;z-index:60;border-radius:1px;';
            document.body.appendChild(bit);
            const angle = Math.random() * Math.PI * 2;
            const speed = 180 + Math.random() * 320;
            const dx = Math.cos(angle) * speed;
            const dy = Math.sin(angle) * speed - 200;
            const spin = (Math.random() - 0.5) * 1440;
            bit.animate([
                { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
                { transform: `translate(${dx}px,${dy + 420}px) rotate(${spin}deg)`, opacity: 0 },
            ], { duration: 1600 + Math.random() * 900, easing: 'cubic-bezier(.15,.6,.4,1)' })
                .onfinish = () => bit.remove();
        }
    }

    // --- Колесо фортуны --------------------------------------------------------
    //
    // Сектор числа n занимает долю (max + 1 - n) / Σ: у 0 баллов самый большой
    // кусок, у максимума – самый узкий, между ними площадь убывает линейно
    // (при max = 5 – веса 6:5:4:3:2:1, «0» в шесть раз больше «5»).
    //
    // Угол θ – поворот колеса по часовой стрелке; указатель стоит наверху и
    // смотрит на точку колеса с углом (-θ) mod 360.
    //
    // Остановка без рывка: путь D проходится за время T по кубическому
    // ease-out f(u) = 1 - (1 - u)^3. Скорость в начале торможения – 3D/T, и T
    // подбирается так, чтобы она равнялась текущей скорости вращения: колесо
    // не дёргается, а плавно сбавляет ход, как настоящее.
    function wheel(el, max) {
        const SIZE = 280, R = 130, C = SIZE / 2;
        const SPEED = 540;          // град/с, пока проверяют
        const MIN_TRAVEL = 720;     // не меньше двух оборотов на торможение

        const weights = [];
        for (let n = 0; n <= max; n++) weights.push(max + 1 - n);
        const total = weights.reduce((a, b) => a + b, 0);
        const sectors = [];
        let acc = 0;
        weights.forEach((w, n) => {
            const span = 360 * w / total;
            sectors.push({ n, from: acc, to: acc + span });
            acc += span;
        });

        el.innerHTML = '';
        el.style.position = 'relative';
        const root = svg('svg', { viewBox: `0 0 ${SIZE} ${SIZE + 16}`, width: SIZE, height: SIZE + 16,
                                  role: 'img', 'aria-label': 'Колесо с баллами' }, el);
        const spinG = svg('g', {}, root);
        const plate = svg('g', { transform: `translate(${C} ${C + 16})` }, spinG);
        const paths = [];
        const point = (deg, r) => {
            const rad = (deg - 90) * Math.PI / 180;
            return [r * Math.cos(rad), r * Math.sin(rad)];
        };
        sectors.forEach((s) => {
            // Цвет – от красного (0) к зелёному (максимум) по тону HSL.
            const hue = max ? Math.round(140 * s.n / max) : 140;
            const fill = `hsl(${hue} 75% 48%)`;
            let shape;
            if (sectors.length === 1) {
                shape = svg('circle', { r: R, fill }, plate);
            } else {
                const [x1, y1] = point(s.from, R);
                const [x2, y2] = point(s.to, R);
                const large = s.to - s.from > 180 ? 1 : 0;
                shape = svg('path', {
                    d: `M0 0 L${x1} ${y1} A${R} ${R} 0 ${large} 1 ${x2} ${y2} Z`,
                    fill, stroke: '#0f172a', 'stroke-width': 2,
                }, plate);
            }
            shape.style.transition = 'filter .3s, opacity .3s';
            paths.push(shape);
            // Подпись по радиусу, к ободу: на узком секторе цифра всё равно влезает.
            const mid = (s.from + s.to) / 2;
            const [lx, ly] = point(mid, R * 0.72);
            const label = svg('text', {
                x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'central',
                transform: `rotate(${mid} ${lx} ${ly})`,
                fill: '#fff', 'font-size': 24, 'font-weight': 700,
                stroke: 'rgba(0,0,0,.35)', 'stroke-width': 3, 'paint-order': 'stroke',
            }, plate);
            label.textContent = String(s.n);
        });
        svg('circle', { r: R, fill: 'none', stroke: '#0f172a', 'stroke-width': 4 }, plate);
        // Ступица: «?» пока крутится, итог – после остановки.
        const hub = svg('g', { transform: `translate(${C} ${C + 16})` }, root);
        svg('circle', { r: 34, fill: '#0f172a', stroke: '#fff', 'stroke-width': 3 }, hub);
        const hubText = svg('text', {
            'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#fff',
            'font-size': 30, 'font-weight': 800,
        }, hub);
        hubText.textContent = '?';
        hubText.style.transition = 'transform .45s cubic-bezier(.3,1.6,.5,1)';
        hubText.style.transformOrigin = 'center';
        hubText.style.transformBox = 'fill-box';
        // Указатель – треугольник над ободом, качается на оси сверху.
        const pointer = svg('path', {
            d: `M${C - 13} 4 L${C + 13} 4 L${C} 40 Z`, fill: '#f8fafc',
            stroke: '#0f172a', 'stroke-width': 2.5, 'stroke-linejoin': 'round',
        }, root);
        pointer.style.transformOrigin = `${C}px 6px`;

        let theta = 0, kick = 0, raf = null, last = 0;
        let plan = null;            // торможение: { from, dist, dur, start, resolve }
        let velocity = 0;

        const sectorAt = (deg) => {
            const a = ((-deg % 360) + 360) % 360;
            return sectors.findIndex((s) => a >= s.from && a < s.to);
        };
        let lastSector = sectorAt(0);

        function draw() {
            plate.setAttribute('transform', `translate(${C} ${C + 16}) rotate(${theta})`);
            pointer.style.transform = `rotate(${kick}deg)`;
        }

        // Щелчок: на каждой границе сектора указатель отбрасывает назад,
        // и он пружинит обратно; чем быстрее колесо, тем сильнее удар.
        function tick() {
            const now = sectorAt(theta);
            if (now !== lastSector) {
                lastSector = now;
                kick = -Math.min(28, 8 + velocity / 30);
            }
            kick *= 0.82;
        }

        function frame(now) {
            const dt = Math.min(50, now - last) / 1000;
            last = now;
            if (plan) {
                const u = Math.min(1, (now - plan.start) / plan.dur);
                const prev = theta;
                theta = plan.from + plan.dist * (1 - Math.pow(1 - u, 3));
                velocity = dt ? (theta - prev) / dt : 0;
                tick();
                draw();
                if (u >= 1) {
                    raf = null;
                    kick = 0;
                    draw();
                    finish(plan.score);
                    plan.resolve();
                    return;
                }
            } else {
                velocity = SPEED;
                theta += SPEED * dt;
                tick();
                draw();
            }
            raf = requestAnimationFrame(frame);
        }

        // Точка внутри сектора, а не середина: на узком секторе колесо
        // встаёт «впритирку», и это интереснее, чем всегда в центр.
        function restAngle(score, from, minTravel) {
            const s = sectors[Math.max(0, Math.min(max, score))];
            const span = s.to - s.from;
            const spot = s.from + span * (0.2 + Math.random() * 0.6);
            let target = -spot;
            target += Math.ceil((from + minTravel - target) / 360) * 360;
            return target;
        }

        function finish(score) {
            hubText.textContent = String(score);
            hubText.style.transform = 'scale(1.5)';
            setTimeout(() => { hubText.style.transform = 'scale(1)'; }, 450);
            paths.forEach((p, n) => {
                p.style.opacity = n === score ? '1' : '0.45';
                p.style.filter = n === score ? 'brightness(1.15) drop-shadow(0 0 8px rgba(255,255,255,.6))' : '';
            });
            if (score === max && max > 0) confetti(el);
        }

        // Снова «?» и все секторы яркие – колесо закрутили ещё раз.
        function reset() {
            hubText.textContent = '?';
            paths.forEach((p) => { p.style.opacity = '1'; p.style.filter = ''; });
        }

        return {
            start() {
                // Прежний план торможения сбрасываем: иначе первый же кадр
                // увидел бы его законченным и сразу остановил колесо.
                plan = null;
                reset();
                if (raf) return;
                last = performance.now();
                raf = requestAnimationFrame(frame);
            },
            stop(score) {
                return new Promise((resolve) => {
                    const now = performance.now();
                    // Колесо стоит – тормозим как с полного хода, иначе путь
                    // в два оборота при скорости около нуля растянулся бы на
                    // десятки секунд.
                    if (!raf) { velocity = SPEED; reset(); }
                    const v = Math.max(velocity, 120);
                    const target = restAngle(score, theta, MIN_TRAVEL);
                    const dist = target - theta;
                    plan = { from: theta, dist, dur: 3 * dist / v * 1000, start: now, resolve, score };
                    if (!raf) { last = now; raf = requestAnimationFrame(frame); }
                });
            },
            set(score) {
                if (raf) cancelAnimationFrame(raf);
                raf = null;
                plan = null;
                const s = sectors[Math.max(0, Math.min(max, score))];
                theta = -(s.from + s.to) / 2;
                kick = 0;
                draw();
                hubText.textContent = String(score);
                paths.forEach((p, n) => { p.style.opacity = n === score ? '1' : '0.45'; });
            },
            destroy() {
                if (raf) cancelAnimationFrame(raf);
                raf = null;
            },
        };
    }

    // --- Барабан (прежняя анимация): лента чисел 0..max едет вверх. ----------------
    function drum(el, max) {
        const H = 80, CYCLE = (max + 1) * H;
        el.innerHTML = '';
        const win = document.createElement('div');
        win.style.cssText = `height:${H}px;overflow:hidden;position:relative;user-select:none;width:100%`;
        const strip = document.createElement('div');
        for (let k = 0; k < 3; k++) {
            for (let n = 0; n <= max; n++) {
                const cell = document.createElement('div');
                cell.className = 'flex items-center justify-center text-6xl font-bold tabular-nums text-brand-600 dark:text-brand-400';
                cell.style.height = H + 'px';
                cell.textContent = n;
                strip.appendChild(cell);
            }
        }
        win.appendChild(strip);
        el.appendChild(win);

        let offset = 0, raf = null, last = 0, plan = null;
        const draw = () => { strip.style.transform = `translateY(-${offset}px)`; };

        function frame(now) {
            const dt = Math.min(50, now - last);
            last = now;
            if (plan) {
                const k = Math.min(1, (now - plan.start) / 2500);
                offset = plan.from + (plan.to - plan.from) * (1 - Math.cos(k * Math.PI / 2));
                draw();
                if (k >= 1) { raf = null; plan.resolve(); return; }
            } else {
                offset += dt * 0.45;
                if (offset >= CYCLE) offset -= CYCLE;
                draw();
            }
            raf = requestAnimationFrame(frame);
        }

        // Ближайшее впереди место с числом; меньше четверти оборота – ещё круг.
        function target(score, from) {
            const stop = score * H;
            let t = stop >= from ? stop : stop + CYCLE;
            if (t - from < CYCLE * 0.25) t += CYCLE;
            return t;
        }

        return {
            start() {
                plan = null;   // как у колеса: старый план не должен сразу остановить ленту
                offset %= CYCLE;
                if (raf) return;
                last = performance.now();
                raf = requestAnimationFrame(frame);
            },
            stop(score) {
                return new Promise((resolve) => {
                    plan = { from: offset, to: target(score, offset), start: performance.now(), resolve };
                    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
                });
            },
            set(score) {
                if (raf) cancelAnimationFrame(raf);
                raf = null;
                plan = null;
                offset = CYCLE + score * H;
                draw();
            },
            destroy() {
                if (raf) cancelAnimationFrame(raf);
                raf = null;
            },
        };
    }

    const REELS = { wheel, drum };

    window.ResultReels = {
        current: 'wheel',   // ponytail: выбор одной константой; поле у работы – когда понадобится
        names: Object.keys(REELS),
        create(el, max, name) {
            return (REELS[name || this.current] || wheel)(el, max);
        },
    };
})();
