/*
 * Калькулятор самостоятельной с листком (classwork_manual_points > 0).
 *
 * Только то, что нужно в задачах на кодирование: + − × ÷, степень, скобки,
 * log₂, округления вверх и вниз. Ученик не уходит со страницы (уход
 * замораживает работу), а системный калькулятор – это другое окно.
 *
 * Выражение разбирается своим парсером, не eval/Function: строка набрана
 * учеником, а страница – под надзором.
 * Грамматика: expr = term (± term)*; term = unary (×÷ unary)*;
 * unary = -unary | pow; pow = atom (^ unary)?  (2^3^2 = 2^9, -2^2 = -4);
 * atom = число | (expr) | функция(expr).
 */
(function () {
    const FUNCS = {
        log2: Math.log2,
        ceil: Math.ceil,
        floor: Math.floor,
    };

    function tokenize(text) {
        const src = text
            .replace(/[×·*]/g, '*').replace(/[÷:/]/g, '/')
            .replace(/[−–]/g, '-').replace(/,/g, '.')
            .replace(/log₂/g, 'log2').replace(/⌈/g, 'ceil(').replace(/⌊/g, 'floor(')
            .replace(/[⌉⌋]/g, ')');
        const tokens = [];
        const re = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|(log2|ceil|floor)|([-+*/^()]))/y;
        let pos = 0;
        while (pos < src.length) {
            if (/^\s*$/.test(src.slice(pos))) break;
            re.lastIndex = pos;
            const m = re.exec(src);
            if (!m) throw new Error('Непонятный символ: ' + src.slice(pos).trim()[0]);
            if (m[1] !== undefined) tokens.push({ num: parseFloat(m[1]) });
            else if (m[2] !== undefined) tokens.push({ fn: m[2] });
            else tokens.push({ op: m[3] });
            pos = re.lastIndex;
        }
        return tokens;
    }

    function evaluate(text) {
        const tokens = tokenize(text);
        let i = 0;
        const peek = () => tokens[i];
        const isOp = (op) => tokens[i] && tokens[i].op === op;
        const expect = (op) => {
            if (!isOp(op)) throw new Error(op === ')' ? 'Не хватает закрывающей скобки' : 'Ожидалось «' + op + '»');
            i++;
        };

        function atom() {
            const t = peek();
            if (!t) throw new Error('Выражение оборвалось');
            if (t.num !== undefined) { i++; return t.num; }
            if (t.fn) { i++; expect('('); const v = expr(); expect(')'); return FUNCS[t.fn](v); }
            if (t.op === '(') { i++; const v = expr(); expect(')'); return v; }
            throw new Error('Лишний знак «' + t.op + '»');
        }
        // Минус слабее степени: -2^2 = -(2^2) = -4, а 2^-1 = 0,5.
        function pow() {
            const base = atom();
            if (isOp('^')) { i++; return Math.pow(base, unary()); }
            return base;
        }
        function unary() {
            if (isOp('-')) { i++; return -unary(); }
            if (isOp('+')) { i++; return unary(); }
            return pow();
        }
        function term() {
            let v = unary();
            while (isOp('*') || isOp('/')) {
                const op = tokens[i++].op;
                const r = unary();
                if (op === '/' && r === 0) throw new Error('Деление на ноль');
                v = op === '*' ? v * r : v / r;
            }
            return v;
        }
        function expr() {
            let v = term();
            while (isOp('+') || isOp('-')) {
                const op = tokens[i++].op;
                const r = term();
                v = op === '+' ? v + r : v - r;
            }
            return v;
        }

        if (!tokens.length) throw new Error('Пусто');
        const value = expr();
        if (i < tokens.length) throw new Error('Лишнее в конце выражения');
        if (!Number.isFinite(value)) throw new Error('Результат не число');
        return value;
    }

    // 12 значащих цифр срезают хвосты двоичной арифметики (0.1 + 0.2).
    function format(value) {
        return String(Number(value.toPrecision(12))).replace('.', ',');
    }

    window.paperCalc = function () {
        return {
            calcExpr: '',
            calcError: '',
            calcHistory: [],

            // Кнопки пишут туда, где стоит каретка, а не в конец строки.
            // У поля selectionStart/End сохраняются и после потери фокуса
            // (щелчок по кнопке уводит фокус), поэтому читаем их здесь.
            _calcEdit(from, to, insert) {
                const input = this.$refs.calcInput;
                this.calcExpr = this.calcExpr.slice(0, from) + insert + this.calcExpr.slice(to);
                const caret = from + insert.length;
                // x-model перепишет value на следующем тике – каретку ставим после.
                this.$nextTick(() => {
                    input.focus();
                    input.setSelectionRange(caret, caret);
                });
            },
            _calcCaret() {
                const input = this.$refs.calcInput;
                const end = this.calcExpr.length;
                return [input.selectionStart ?? end, input.selectionEnd ?? end];
            },
            calcPress(text) {
                this.calcError = '';
                const [from, to] = this._calcCaret();
                this._calcEdit(from, to, text);
            },
            calcBack() {
                const [from, to] = this._calcCaret();
                // Выделено – стираем выделение, иначе один знак перед кареткой.
                if (from !== to) this._calcEdit(from, to, '');
                else if (from > 0) this._calcEdit(from - 1, from, '');
            },
            calcClear() {
                this.calcExpr = '';
                this.calcError = '';
            },
            calcRun() {
                const text = this.calcExpr.trim();
                if (!text) return;
                try {
                    const value = format(evaluate(text));
                    this.calcHistory.unshift({ expr: text, value: value });
                    this.calcHistory = this.calcHistory.slice(0, 8);
                    this.calcExpr = value;
                    this.calcError = '';
                } catch (err) {
                    this.calcError = err.message;
                }
            },
        };
    };

    // Для проверки из консоли и тестов: paperCalc.evaluate('2^10 / 8').
    window.paperCalc.evaluate = evaluate;
    window.paperCalc.format = format;
})();
