// Active-consent 8s invitation window for high-pressure events (time_rift / density_surge).
// Standard 5-chapter mode only (Chapter 2+), max 2 offers/run, max 1/chapter.
// Consuming marks spent BEFORE executing action to prevent duplicate triggers.

const SFX = require('./SFX');
const { getClarity } = require('./VisualClarity');

const OFFERABLE = Object.freeze({
    time_rift:     { duration: 10, title: '急潮之隙', summary: '10秒敌人移速×2 · 经验×3' },
    density_surge: { duration: 20, title: '万兽入林', summary: '20秒刷怪激增 · 经验×2' },
});

const WINDOW_SEC = 8.0;
const states = new WeakMap();

function getState(game) {
    if (!game) return null;
    let st = states.get(game);
    if (!st) {
        st = { lastTime: 0, offersUsed: 0, offeredChapters: new Set(), pending: null };
        states.set(game, st);
    }
    return st;
}

function resetChoice(game) {
    if (!game) return;
    states.set(game, { lastTime: 0, offersUsed: 0, offeredChapters: new Set(), pending: null });
}

function isStandardFiveChapter(game) {
    return !!(game && game.stageSystem && !game.bossRushMode && !game.isSpeedRunMode && !game.endlessMode && !game.isDailyMode);
}

function isEffectActive(game, id) {
    if (id === 'time_rift') return !!game.timeRift;
    if (id === 'density_surge') return !!game._densitySurge;
    return false;
}

function canOffer(game, event) {
    if (!event || !OFFERABLE[event.id] || !isStandardFiveChapter(game)) return false;
    if (!game.isRunning || game._runSettled) return false;
    const st = getState(game);
    if (st.pending || st.offersUsed >= 2) return false;
    const stageIdx = game.stageSystem.currentStage || 0;
    if (stageIdx < 1 || st.offeredChapters.has(stageIdx)) return false;
    if (isEffectActive(game, event.id)) return false;
    const cfg = game.stageSystem.getCurrentStage ? game.stageSystem.getCurrentStage() : null;
    if (cfg && cfg.duration > 0) {
        const remaining = Math.max(0, cfg.duration - (game.stageSystem.stageTime || 0));
        if (remaining < WINDOW_SEC + OFFERABLE[event.id].duration) return false;
    }
    return true;
}

function tryOffer(game, event) {
    if (!canOffer(game, event)) return false;
    const st = getState(game);
    const stageIdx = game.stageSystem.currentStage || 0;
    const meta = OFFERABLE[event.id];
    st.offersUsed++;
    st.offeredChapters.add(stageIdx);
    st.pending = {
        id: event.id,
        title: meta.title,
        summary: meta.summary,
        stageIdx,
        timer: WINDOW_SEC,
        maxTimer: WINDOW_SEC,
        event,
    };
    const urgent = getClarity(game).bossUrgencyActive;
    if (!urgent && SFX.sfxBountyMark) SFX.sfxBountyMark();
    return true;
}

function getPending(game) {
    const st = game ? states.get(game) : null;
    return st ? st.pending : null;
}

function accept(game) {
    const st = game ? states.get(game) : null;
    if (!st || !st.pending) return false;
    // Pause / upgrade / non-playing scene: neither execute nor consume invitation
    if (!game.isRunning || game.isPaused || game._runSettled) return false;
    if (game.sceneManager && game.sceneManager.currentSceneName && game.sceneManager.currentSceneName !== 'playing') return false;
    if (st.pending.timer <= 0) { st.pending = null; return false; }
    // Mark consumed FIRST to prevent double-click / key-repeat re-execution
    const req = st.pending;
    st.pending = null;
    if ((game.stageSystem?.currentStage || 0) !== req.stageIdx) return false;
    if (isEffectActive(game, req.id)) return false;

    if (SFX.sfxCurse) SFX.sfxCurse();
    if (game.eventSystem) {
        game.eventSystem.eventBanner = { text: `${req.title}：${req.summary}`, timer: 3.0 };
    }
    if (req.event && typeof req.event.action === 'function') {
        req.event.action(game);
    }
    return true;
}

function dismiss(game) {
    const st = game ? states.get(game) : null;
    if (!st || !st.pending) return false;
    st.pending = null;
    return true;
}

function update(game, dt) {
    const st = game ? states.get(game) : null;
    if (!st) return;
    const now = game.time || 0;
    if (now < st.lastTime - 0.5) {
        resetChoice(game);
        return;
    }
    st.lastTime = now;
    if (!st.pending) return;
    if (!game.isRunning || game._runSettled || (game.stageSystem?.currentStage || 0) !== st.pending.stageIdx) {
        st.pending = null;
        return;
    }
    st.pending.timer -= Math.max(0, Math.min(0.1, dt || 0));
    if (st.pending.timer <= 0) {
        st.pending = null;
    }
}

module.exports = {
    OFFERABLE,
    WINDOW_SEC,
    resetChoice,
    canOffer,
    tryOffer,
    getPending,
    accept,
    dismiss,
    update,
};
