import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../games/emberfall/flux/entry.js', import.meta.url));
const RP = require('./src/RunPresentation');

function fakeCtx() {
    const ops = [], stack = [], state = { globalAlpha: 1 };
    return new Proxy({
        ops,
        save() { stack.push({ ...state }); },
        restore() { Object.assign(state, stack.pop() || {}); },
    }, {
        get: (o, k) => k in o ? o[k] : k in state ? state[k] : (...args) => ops.push([k, ...args]),
        set: (o, k, v) => (state[k] = v, true),
    });
}

function makeGame(time = 1) {
    return {
        time,
        width: 1000,
        height: 620,
        camera: { x: -500, y: -310 },
        player: { x: 0, y: 0, radius: 15, area: 1, kills: 0, weapons: [] },
        enemies: [],
        bosses: [],
        highestCombo: 0,
        stageSystem: {
            currentStage: 0,
            stageTime: 0,
            getCurrentStage() { return { duration: 240 }; },
        },
        eventEnhancer: { activeEvents: [], reaperCount: 0 },
        eventSystem: {},
    };
}

test('five-chapter transitions trigger once per real stage advance and track 20s closing', () => {
    const g = makeGame(1);
    let st = RP.updatePresentation(g, 0.016);
    assert.equal(st.chapterIndex, 0);
    assert.equal(st.chapterTransition, null);

    // Last 10s of chapter 0 -> closingStrength = 0.5
    g.stageSystem.stageTime = 230;
    g.time = 230;
    st = RP.updatePresentation(g, 0.016);
    assert.ok(Math.abs(st.chapterClosing - 0.5) < 0.01);

    // Advance to chapter 1 -> single transition + recap
    g.stageSystem.currentStage = 1;
    g.stageSystem.stageTime = 0;
    g.highestCombo = 55;
    g.time = 240.1;
    st = RP.updatePresentation(g, 0.016);
    assert.equal(st.chapterIndex, 1);
    assert.equal(st.chapterTransition.index, 1);
    assert.ok(st.lastChapterRecap.includes('灰烬林地已穿越'));
});

test('blood moon to dawn handles out-of-order chapter 5 timing without replaying', () => {
    const g = makeGame(900);
    g.stageSystem.currentStage = 3;
    g.eventEnhancer.activeEvents.push({ type: 'bloodMoon', timer: 60 });
    let st = RP.updatePresentation(g, 0.016);
    assert.equal(st.bloodMoonActive, true);
    assert.equal(st.dawnAnim, null);

    // Enter Chapter 5 while Blood Moon is still active -> dawn waits
    g.stageSystem.currentStage = 4;
    g.time = 955;
    st = RP.updatePresentation(g, 0.016);
    assert.equal(st.dawnPending, true);
    assert.equal(st.dawnAnim, null);

    // Blood Moon ends -> dawn triggers once
    g.eventEnhancer.activeEvents.length = 0;
    g.time = 961;
    st = RP.updatePresentation(g, 0.016);
    assert.equal(st.bloodMoonActive, false);
    assert.equal(st.dawnCompleted, true);
    assert.ok(st.dawnAnim !== null);

    // Subsequent ticks do not retrigger dawn
    g.time = 965;
    st = RP.updatePresentation(g, 0.016);
    assert.equal(st.dawnCompleted, true);
});

test('bounty claim vs escape and special enemy pool reuse clear stale identities', () => {
    const g = makeGame(50);
    const e = { x: 40, y: 50, active: true, isElite: true, _isBounty: false };
    RP.markSpecialEnemy(g, e, 'reaper');
    assert.equal(RP.getEnemyIdentity(g, e), 'reaper');

    // Bounty takes priority over reaper
    e._isBounty = true;
    assert.equal(RP.getEnemyIdentity(g, e), 'bounty');

    // Pool release clears WeakMap identity so recycled normal enemy is clean
    e._isBounty = false;
    e.isElite = false;
    RP.clearSpecialEnemy(g, e);
    assert.equal(RP.getEnemyIdentity(g, e), null);

    // Claim vs Escape produce distinct visual fx
    RP.onBountyClaimed(g, e, '赏金兑现 · 宝箱已掉落');
    RP.onBountyEscaped(g, e);
    const st = RP.getPresentation(g);
    assert.equal(st.bountyClaimsTotal, 1);
    assert.equal(st.bountyFx.length, 2);
    assert.equal(st.bountyFx[0].kind, 'claim');
    assert.equal(st.bountyFx[1].kind, 'escape');
});

test('boss direct 1->3 phase jump, death shatter capture, and zero-RNG rendering', () => {
    const g = makeGame(100);
    const b1 = { active: true, hp: 2000, maxHp: 2000, phase: 1, artIndex: 3, name: '霜冠泰坦', x: 50, y: 60, radius: 36 };
    g.bosses.push(b1);
    RP.updatePresentation(g, 0.016);

    // Direct jump from phase 1 to phase 3
    b1.phase = 3;
    g.time = 100.1;
    RP.updatePresentation(g, 0.016);
    const pulse = RP.getBossPhasePulse(g, b1);
    assert.ok(pulse && pulse.phase === 3);

    // Boss dies -> captures shatter-seal fx and cancels phase pulse
    b1.hp = 0; b1.active = false;
    g.time = 100.2;
    const st = RP.updatePresentation(g, 0.016);
    assert.equal(st.bossDeathFx.length, 1);
    assert.equal(st.bossDeathFx[0].artIndex, 3);
    assert.equal(RP.getBossPhasePulse(g, b1), null);

    // Render all 10 emblems & world presentation without consuming combat RNG
    const c = fakeCtx();
    const origRandom = Math.random;
    Math.random = () => { throw new Error('presentation render consumed RNG'); };
    try {
        for (let i = 0; i < 10; i++) RP.drawBossEmblem(c, i, 0, 0, 32, null, 0.3);
        RP.drawWorldPresentation(c, g);
    } finally {
        Math.random = origRandom;
    }
    assert.equal(c.globalAlpha, 1);
    assert.ok(c.ops.length > 20);
});

test('dynamic micro-objectives prioritize urgent challenges and cap to 2 entries', () => {
    const g = makeGame(400);
    g.eventSystem = {
        _nestChallenge: { kills: 17, killsRequired: 20, timer: 9 },
        _survivalTest: { timer: 2.5, failed: false },
        activeZone: { stayTimer: 2.2, stayRequired: 3, timer: 10 },
    };
    g.timeRift = { timer: 8 };
    const st = RP.updatePresentation(g, 0.016);
    assert.equal(st.objectives.length, 2);
    assert.equal(st.objectives[0].id, 'survival');
    assert.equal(st.objectives[0].urgent, true);
});
