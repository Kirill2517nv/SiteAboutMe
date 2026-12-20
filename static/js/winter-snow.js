// Decorative only. The two layers never receive focus, pointer events or quiz data.
(() => {
    const sky = document.getElementById('winter-snow');
    if (!sky) return;
    const windowView = sky.hasAttribute('data-window-snow');
    const caps = document.getElementById('winter-drifts') || sky;
    const air = sky.getContext('2d');
    const ground = caps.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const surfaces = [
        '.cnode', '.cnode__pins', '.ny-welcome > .border', '.ny-wall', '[data-window]', '.ny-grid form',
        '#winter details', '.ny-panorama', '.ny-gift', 'main hr', 'main section.border-t',
        'main div.border-t.pt-6', 'main header .border-t', 'main .rounded-xl.border', 'main .rounded-2xl.border',
        'main .rounded-2xl.bg-gradient-to-r', '.article-summary-card', '.article-lead',
        '.article-outlook-panel', 'body > footer',
    ].join(',');
    const piles = new WeakMap();
    const quietAreas = document.querySelectorAll(
        'main h1, main .ny-welcome > div:first-child, main .article-column, main .prose, main .task-text'
    );
    let width, height, flakes, edges = [], targets = [], quiet = [], dirty = true;
    let frame = 0, previous = 0, lastLayout = 0, age = 0;

    function flake(initial) {
        const depth = Math.random();
        return {
            x: Math.random() * width, y: initial ? Math.random() * height : -6,
            r: .9 + depth * depth * (windowView ? 1.25 : 2.25),
            speed: (windowView ? 15 : 27) + depth * (windowView ? 35 : 53),
            phase: Math.random() * Math.PI * 2,
            crystal: !windowView && depth > .87,
        };
    }

    function resize() {
        width = sky.clientWidth;
        height = sky.clientHeight;
        const ratio = Math.min(devicePixelRatio || 1, 2);
        for (const canvas of new Set([sky, caps])) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
        }
        const count = Math.min(360, Math.round(width * height / (windowView ? 2400 : 4700)));
        flakes = Array.from({length: count}, () => flake(true));
        invalidate();
    }

    // Snow is attached to the block, so scrolling and reflow move it with the block.
    function edge(node, x, y, length, limit, seed) {
        let pile = piles.get(node);
        if (!pile) {
            pile = {seed: seed * 2.73, deposits: new Float32Array(Math.ceil(length / 6) + 1)};
            piles.set(node, pile);
        }
        edges.push({x, y, length, limit, ...pile});
    }

    function measure() {
        edges = [];
        // В комнате снег идёт за стеклом. Нижняя граница холста проходит над подоконником.
        if (windowView) return;
        quiet = [];
        for (const node of quietAreas) {
            const box = node.getBoundingClientRect();
            if (box.bottom > 0 && box.top < height) quiet.push(box);
        }
        for (const [i, node] of targets.entries()) {
            const box = node.getBoundingClientRect();
            if (box.width < 130 || box.top < 0 || box.top > height + 20 || !box.height) continue;
            const insideCard = node.matches('.cnode__pins');
            if (insideCard && node.closest('.is-flipped')) continue;
            const isLine = insideCard || node.matches('hr,.border-t,footer');
            const inset = isLine ? 0 : 14;
            const limit = isLine ? 6 : node.matches('.cnode,.ny-welcome > div') ? 16 : 10;
            const top = node.matches('.cnode') ? node.querySelector('.cnode__inner').getBoundingClientRect().top : box.top;
            edge(node, box.left + inset, top + 1, box.width - 2 * inset, limit, i);
        }
    }

    function deposit(f) {
        if (f.y < 0) return false;
        for (const e of edges) {
            if (f.y < e.y - e.limit - 2 || f.y > e.y + 6 || f.x < e.x || f.x > e.x + e.length) continue;
            const a = e.deposits;
            const i = Math.round((f.x - e.x) / e.length * (a.length - 1));
            if (f.y + f.r < e.y - Math.min(e.limit, a[i] * .62 + growth() * e.limit * .76)) continue;
            for (let j = Math.max(0, i - 3); j <= Math.min(i + 3, a.length - 1); j++) {
                a[j] = Math.min(e.limit, a[j] + f.r * .68 * (1 - Math.abs(i - j) / 4));
            }
            return true;
        }
        return false;
    }

    function growth() {
        return reduced.matches ? .64 : .12 + .6 * (1 - Math.exp(-age / 27));
    }

    function drawPile(e, dark) {
        // Broad wind-shaped banks under the individual clumps left by landed flakes.
        const {x, y, length, limit, seed, deposits} = e;
        const base = growth() * limit;
        const step = length / (deposits.length - 1);
        const path = new Path2D();
        path.moveTo(x, y);
        let last = 0;
        for (let i = 1; i < deposits.length; i++) {
            const u = step * i;
            const wave = .76 + .25 * Math.sin(u / 33 + seed) + .18 * Math.sin(u / 13 - seed);
            const taper = Math.min(1, u / 18, (length - u) / 18);
            const h = taper * Math.min(limit, base * wave + deposits[i] * .62);
            path.quadraticCurveTo(x + u - step, y - last, x + u - step / 2, y - (last + h) / 2);
            last = h;
        }
        path.lineTo(x + length, y);
        path.closePath();
        const fill = ground.createLinearGradient(0, y - limit * .55, 0, y + 1);
        fill.addColorStop(0, '#ffffff');
        fill.addColorStop(.66, dark ? '#d8efff' : '#e6f5ff');
        fill.addColorStop(1, dark ? '#83b6dc' : '#9ac6e6');
        ground.fillStyle = fill;
        ground.fill(path);
        ground.strokeStyle = dark ? '#d5edffac' : '#86b5d887';
        ground.lineWidth = .85;
        ground.stroke(path);
    }

    function tick(now) {
        frame = 0;
        const still = reduced.matches;
        if (!still) frame = requestAnimationFrame(tick);
        if (!dirty && !still && now - previous < 32) return;
        const dt = previous ? Math.min(.06, (now - previous) / 1000) : 0;
        previous = now;
        if (!still) age += dt;
        if (dirty || now - lastLayout > 350) {
            measure();
            lastLayout = now;
            dirty = false;
        }
        const dark = windowView || document.documentElement.classList.contains('dark');
        air.clearRect(0, 0, width, height);
        if (!windowView) ground.clearRect(0, 0, width, height);
        air.fillStyle = dark ? '#edf8ff' : '#78afd7';
        air.lineCap = 'round';
        for (let i = 0; i < flakes.length; i++) {
            const f = flakes[i];
            if (!still) {
                f.x += dt * (7 + 15 * Math.sin(age * .92 + f.phase) + 6 * Math.cos(age * .52));
                f.y += dt * f.speed;
                if (f.x > width) f.x -= width;
                if (f.x < 0) f.x += width;
                if (f.y > height + 6) {
                    flakes[i] = flake(false);
                    continue;
                }
                if (deposit(f)) {
                    // Feed the open gaps farther down, even under a full-width row.
                    flakes[i] = flake(false);
                    if (!windowView && f.y + 48 < height) {
                        flakes[i].x = f.x;
                        flakes[i].y = f.y + 30;
                    }
                    continue;
                }
            }
            air.globalAlpha = (dark ? .26 : .23) + f.r * .15;
            for (const box of quiet) {
                if (f.y > box.top - 4 && f.y < box.bottom + 4 && f.x > box.left - 4 && f.x < box.right + 4) {
                    air.globalAlpha *= .15;
                    break;
                }
            }
            air.beginPath();
            if (f.crystal) {
                for (let j = 0; j < 3; j++) {
                    const angle = j * Math.PI / 3 + f.phase + age * .3;
                    const dx = Math.cos(angle) * f.r * 1.65, dy = Math.sin(angle) * f.r * 1.65;
                    air.moveTo(f.x - dx, f.y - dy);
                    air.lineTo(f.x + dx, f.y + dy);
                }
                air.strokeStyle = dark ? '#f4fcff' : '#6fa8d0';
                air.lineWidth = 1.35;
                air.stroke();
            } else {
                air.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                air.fill();
            }
        }
        air.globalAlpha = 1;
        for (const e of edges) drawPile(e, dark);
    }

    function invalidate() {
        dirty = true;
        if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
    }

    if (!windowView) {
        const visible = new Set();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) visible.add(entry.target);
                else visible.delete(entry.target);
            }
            targets = [...visible];
            invalidate();
        }, {rootMargin: '32px'});
        document.querySelectorAll(surfaces).forEach(el => {
            if (!el.closest('dialog,.fixed,.CodeMirror,.article-body,.prose,[role="dialog"]')) observer.observe(el);
        });
        document.addEventListener('scroll', invalidate, {capture: true, passive: true});
        document.addEventListener('transitionend', invalidate);
        new MutationObserver(invalidate).observe(document.documentElement, {attributes:true, attributeFilter:['class']});
    }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            cancelAnimationFrame(frame);
            previous = frame = 0;
        } else invalidate();
    });
    reduced.addEventListener('change', invalidate);
    new ResizeObserver(resize).observe(sky);
    resize();
})();
