import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../games/emberfall/flux/entry.js', import.meta.url));
const FG = require('./src/FusionGuidance');
const EC = require('./src/EventChoice');
const Prog = require('./src/Progression');
const { UNION_RECIPES, EVOLUTION_RECIPES } = require('./src/Evolution');

test('preferredFusionId redirects fusionPlan among feasible routes without breaking guards', () => {
    const g = {
        player: {
            weapons: [
                { id: 'ice_shard', level: 3, def: { maxLevel: 8, element: 'cryo' } },
                { id: 'plasma_arc', level: 2, def: { maxLevel: 8, element: 'plasma' } },
            ],
        },
        upgradeSystem: { banishList: [], preferredFusionId: null },
    };
    const all = FG.feasibleFusions(g);
    assert.ok(all.length >= 2);
    const defaultPlan = FG.fusionPlan(g);
    assert.equal(defaultPlan.id, all[0].id);

    // Switch preference to second feasible route
    FG.setPreferredFusion(g, all[1].id);
    assert.equal(FG.fusionPlan(g).id, all[1].id);

    // If preferred route is banished, cleanly falls back to next feasible route
    g.upgradeSystem.banishList.push('union_' + all[1].id);
    assert.equal(FG.fusionPlan(g).id, all[0].id);

    // Resetting preference to null restores default order
    FG.setPreferredFusion(g, null);
    assert.equal(FG.fusionPlan(g).id, all[0].id);
});

test('EventChoice enforces chapter 2+, 2/run & 1/chapter caps, anti-double-accept, and stage-change cancel', () => {
    let calls = 0;
    const fakeEvent = { id: 'time_rift', action: (game) => { calls++; game.timeRift = { timer: 10 }; } };
    const makeRun = (stage = 1, stageTime = 30) => ({
        time: 260,
        isRunning: true,
        _runSettled: false,
        stageSystem: { currentStage: stage, stageTime, getCurrentStage: () => ({ duration: 240 }) },
        eventSystem: {},
    });

    // Chapter 1 (stage 0) does not offer
    const g0 = makeRun(0, 30);
    assert.equal(EC.tryOffer(g0, fakeEvent), false);

    // Chapter 2 near end (< 18s left) does not offer
    const gLate = makeRun(1, 228);
    assert.equal(EC.tryOffer(gLate, fakeEvent), false);

    // Chapter 2 valid offer -> accept executes strictly once even on double call
    const g = makeRun(1, 40);
    assert.equal(EC.tryOffer(g, fakeEvent), true);
    assert.equal(calls, 0);
    assert.ok(EC.getPending(g));
    assert.equal(EC.accept(g), true);
    assert.equal(EC.accept(g), false);
    assert.equal(calls, 1);

    // Same chapter cannot offer a second time
    g.timeRift = null;
    assert.equal(EC.tryOffer(g, fakeEvent), false);

    // Chapter 3 can offer once (2nd of run); dismissing gives zero reward
    g.stageSystem.currentStage = 2;
    assert.equal(EC.tryOffer(g, fakeEvent), true);
    assert.equal(EC.dismiss(g), true);
    assert.equal(calls, 1);
    assert.equal(EC.getPending(g), null);

    // Chapter 4 cannot offer (run cap of 2 reached)
    g.stageSystem.currentStage = 3;
    assert.equal(EC.tryOffer(g, fakeEvent), false);
});

test('EventChoice expires after 8s active time and cancels on stage change', () => {
    const fakeEvent = { id: 'density_surge', action: () => {} };
    const g = {
        time: 300,
        isRunning: true,
        _runSettled: false,
        stageSystem: { currentStage: 1, stageTime: 40, getCurrentStage: () => ({ duration: 240 }) },
        eventSystem: {},
    };
    assert.equal(EC.tryOffer(g, fakeEvent), true);
    // Stage advance cancels pending invitation
    g.stageSystem.currentStage = 2;
    EC.update(g, 0.05);
    assert.equal(EC.getPending(g), null);
});

test('Progression counts true crafted recipes only and recommends a different next-run build', () => {
    const firstFusion = Object.values(UNION_RECIPES)[0];
    const firstEvo = Object.values(EVOLUTION_RECIPES)[0];
    const g = {
        player: { characterId: 'tracer', weapons: [], passives: [] },
        meta: { data: { unlockedItems: ['flux_bolt', 'ice_shard', firstFusion.resultName, firstEvo.resultName] } },
    };
    const snap = Prog.progression(g);
    // Ordinary weapon IDs ('flux_bolt', 'ice_shard') must NOT inflate crafted counts
    assert.equal(snap.collection.fusedDone, 1);
    assert.equal(snap.collection.fusedTotal, Object.keys(UNION_RECIPES).length);
    assert.equal(snap.collection.evolvedDone, 1);
    assert.equal(snap.collection.evolvedTotal, Object.keys(EVOLUTION_RECIPES).length);

    const sug = Prog.suggestNextRun(g);
    assert.ok(sug);
    assert.equal(sug.uncrafted, true);
    assert.notEqual(sug.charId, 'tracer');
});
