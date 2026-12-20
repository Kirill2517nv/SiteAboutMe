// node quizzes/tests_winter_streak.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

let sparks = 0;
let reduced = false;
const scope = {
    window: {matchMedia: () => ({matches: reduced})},
    innerWidth: 1440,
    document: {
        body: {append() { sparks++; }},
        createElement() { return {style: {}, animate() { return {}; }}; },
        querySelectorAll() { return []; },
    },
    clearTimeout,
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/js/streak.js'), 'utf8'), scope);
const fx = scope.streakFx(true, false, '', '', 'winter');
fx.init();
function answer(id, correct = true, firstTry = true) {
    sparks = 0;
    fx.verdict({id, correct, firstTry});
    return sparks;
}
assert.equal(answer(1), 0);
for (let i = 2; i <= 9; i++) {
    assert.equal(answer(i), Math.min(i, 8) * 12);
    assert.equal(answer(i), 0);
    assert.equal(fx.count, i);
}
answer(9, false);
assert.equal(fx.count, 9);
answer(10, false);
assert.equal(fx.count, 0);
answer(10, true, false);
assert.equal(fx.count, 0);
reduced = true;
answer(11);
assert.equal(answer(12), 0);
assert.equal(fx.count, 2);
assert.equal(fx.phrase, false);
assert.equal(fx._sent, false);
console.log('Winter streak OK');
