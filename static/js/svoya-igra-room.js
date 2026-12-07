function svoyaIgraRoom() {
    const config = JSON.parse(document.getElementById('room-config').textContent);
    let specialTimer;
    return {
        state: config.state,
        busy: false,
        error: '',
        offline: false,
        audioBlocked: false,
        teamName: '',
        selectedTeam: '',
        scoreEdit: null,
        stake: config.state.current?.points ?? '',
        specialPlaying: false,
        specialDelay: 0,
        lightTheme: false,
        get current() { return this.state.current; },
        get stage() { return this.state.stage; },
        get questionVisible() { return this.current?.kind === 'normal' || this.current?.revealed || this.current?.responding != null; },
        get eligible() { return this.state.teams.filter(team => !this.current?.wrong?.includes(team.id)); },
        get sortedTeams() { return [...this.state.teams].sort((a, b) => b.score - a.score); },
        get winners() {
            const top = this.sortedTeams[0]?.score;
            return this.sortedTeams.filter(team => team.score === top).map(team => team.name).join(', ');
        },
        get captainStatus() {
            if (this.offline) return 'Связь потеряна. Подключаемся снова…';
            if (this.stage === 'finished') return 'Партия завершена';
            if (this.state.pending) return 'Ждём подтверждения ведущего';
            if (!this.state.team) return 'Выберите свою команду';
            if (this.state.can_buzz) return 'Кнопка открыта';
            if (this.stage === 'answering' && this.current?.responding === this.state.team) return 'Ваше право ответа';
            if (this.stage === 'answering') return `Отвечает ${this.teamNameFor(this.current?.responding)}`;
            return 'Ждите сигнала ведущего';
        },
        get answerStatus() {
            if (this.stage === 'buzz') return 'Кнопки открыты';
            const team = this.teamNameFor(this.current?.responding);
            return this.current?.buzzed ? `Команда «${team}» нажала кнопку и готова отвечать` : `Отвечает команда «${team}»`;
        },
        buzzFromKey(event) {
            if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                event.target.closest('button, input, select, textarea, a, [contenteditable]') ||
                !this.state.can_buzz || this.busy || this.offline) return;
            event.preventDefault();
            this.send('buzz');
        },
        teamNameFor(id) { return this.state.teams.find(team => team.id === id)?.name || ''; },
        async init() {
            if (config.role === 'screen') {
                try {
                    this.lightTheme = localStorage.getItem('svoya-igra-screen-theme') === 'light';
                } catch {}
                document.documentElement.classList.toggle('room-light', this.lightTheme);
            }
            this.syncSpecial();
            while (true) {
                const interval = this.stage === 'finished' ? 2000 : this.stage === 'lobby' ? 900 : 500;
                await new Promise(resolve => setTimeout(resolve, interval));
                if (this.busy) continue;
                try {
                    this.apply(await this.fetchState());
                    this.offline = false;
                } catch {
                    this.offline = true;
                }
            }
        },
        async fetchState(data) {
            const options = { signal: AbortSignal.timeout(7000), cache: 'no-store' };
            if (data) Object.assign(options, {
                method: 'POST', body: JSON.stringify(data),
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRFToken': document.querySelector('[name=csrfmiddlewaretoken]').value,
                },
            });
            const response = await fetch(config.url, options);
            if (response.redirected) throw new Error('Войдите на сайт заново.');
            if (response.status === 409) throw new Error((await response.json()).error);
            if (!response.ok) throw new Error('Действие не выполнено. Проверьте связь и попробуйте ещё раз.');
            return response.json();
        },
        apply(next) {
            if (next.revision <= this.state.revision) return;
            const previous = this.current;
            this.state = next;
            if (previous?.id !== this.current?.id || !this.current?.special_ms) this.syncSpecial();
            if (previous?.id !== this.current?.id) {
                this.selectedTeam = '';
                this.stake = this.current?.points ?? '';
                this.audioBlocked = false;
            }
            const current = this.current;
            const previousAudio = current?.id === previous?.id ? previous?.audio : 0;
            if (config.role === 'screen' && current?.audio > (previousAudio || 0)) {
                this.$nextTick(async () => {
                    const audio = this.$root.querySelector('.question-media audio');
                    if (!audio || this.current?.id !== current.id || this.current.audio !== current.audio) return;
                    if (current.audio_paused) {
                        audio.pause();
                        this.audioBlocked = false;
                        return;
                    }
                    try {
                        await audio.play();
                        this.audioBlocked = false;
                    } catch {
                        this.audioBlocked = true;
                    }
                });
            }
        },
        syncSpecial() {
            clearTimeout(specialTimer);
            const remaining = this.current?.special_ms || 0;
            this.specialPlaying = remaining > 0;
            if (this.specialPlaying) {
                this.specialDelay = remaining - this.current.special_duration_ms;
                specialTimer = setTimeout(() => { this.specialPlaying = false; }, remaining);
            }
        },
        async send(action, fields = {}) {
            if (this.busy) return false;
            this.busy = true;
            this.error = '';
            try {
                this.apply(await this.fetchState({
                    action, question: this.current?.id, round: this.state.round,
                    window: this.current?.buzz_id, ...fields,
                }));
                this.offline = false;
                return true;
            } catch (error) {
                this.error = error.message;
                return false;
            } finally {
                this.busy = false;
            }
        },
        async addTeam() {
            if (await this.send('add_team', { name: this.teamName })) this.teamName = '';
        },
        editScore(team) {
            this.error = '';
            this.scoreEdit = { team: team.id, original: team.score, score: team.score };
        },
        async saveScore() {
            const { team, original, score } = this.scoreEdit;
            if (await this.send('change_score', { team, previous_score: original, score: Number(score) })) {
                this.scoreEdit = null;
            }
        },
        advance() {
            const count = this.state.categories.flatMap(category => category.cells)
                .filter(cell => !this.state.used.includes(cell.id)).length;
            if (!count || window.confirm(`Осталось неоткрытых вопросов: ${count}. Завершить раунд?`)) this.send('advance');
        },
        fullscreen() {
            if (document.fullscreenElement) document.exitFullscreen();
            else document.documentElement.requestFullscreen?.().catch(() => {});
        },
        toggleScreenTheme() {
            this.lightTheme = !this.lightTheme;
            document.documentElement.classList.toggle('room-light', this.lightTheme);
            try {
                localStorage.setItem('svoya-igra-screen-theme', this.lightTheme ? 'light' : 'dark');
            } catch {}
        },
    };
}
