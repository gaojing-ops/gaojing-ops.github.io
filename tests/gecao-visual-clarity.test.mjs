import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../games/emberfall/flux/entry.js', import.meta.url));
const VC = require('./src/VisualClarity');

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
        player: { x: 0, y: 0, radius: 15, area: 1, weapons: [] },
        bosses: [],
        pantheon: { effects: [] },
    };
}

test('weapon visual profiles classify families and preserve entity immutability without RNG', () => {
    assert.equal(VC.getWeaponProfile('flux_bolt').family, 'pierce');
    assert.equal(VC.getWeaponProfile('plasma_arc').family, 'slash');
    assert.equal(VC.getWeaponProfile('napalm').family, 'heavy');
    assert.equal(VC.getWeaponProfile('chain_spark').family, 'chain');
    assert.equal(VC.getWeaponProfile('frozen_orb').family, 'orbit');
    assert.equal(VC.getWeaponProfile('radiation_field').family, 'zone');

    const g = makeGame(2), c = fakeCtx(), bul = { x: 10, y: 20, radius: 6, weaponId: 'flux_bolt' };
    const before = JSON.stringify(bul);
    const origRandom = Math.random;
    Math.random = () => { throw new Error('trail consumed combat RNG'); };
    try {
        VC.beginClarityFrame(g);
        VC.drawWeaponTrail(c, g, bul, 10, 20, '#88ddff', 6, 'flux_bolt', 'bolt', false);
        VC.drawWeaponTrail(c, g, bul, 35, 20, '#88ddff', 6, 'flux_bolt', 'bolt', false);
    } finally {
        Math.random = origRandom;
    }
    assert.equal(JSON.stringify(bul), before);
    assert.equal(c.globalAlpha, 1);
    assert.ok(c.ops.some(op => op[0] === 'fill'));
});

test('upgrade reveal highlights at most 3 subjects once and yields during boss final 250ms beat', () => {
    const g = makeGame(10);
    VC.beginClarityFrame(g);
    VC.registerWeaponReveal(g, 'ice_shard');
    const s1 = {}, s2 = {}, s3 = {}, s4 = {};
    assert.equal(VC.consumeRevealForSubject(g, 'ice_shard', s1), true);
    assert.equal(VC.consumeRevealForSubject(g, 'ice_shard', s2), true);
    assert.equal(VC.consumeRevealForSubject(g, 'ice_shard', s3), true);
    assert.equal(VC.consumeRevealForSubject(g, 'ice_shard', s4), false);

    // Boss entering final 250ms suppresses reveal & drops decorationScale to 0.25
    g.bosses.push({ active: true, telegraph: { type: 'circle', timer: 0.2 } });
    g.time = 10.05;
    const st = VC.beginClarityFrame(g);
    assert.equal(st.bossUrgencyActive, true);
    assert.equal(st.decorationScale, 0.25);
    assert.equal(VC.consumeRevealForSubject(g, 'ice_shard', s1), false);
});

test('crowd hysteresis steps up after 100ms, scales trails/zones, and protects player silhouette', () => {
    const g = makeGame(1);
    g.player.weapons.push({
        id: 'napalm',
        _firePools: [
            { x: 0, y: 0, radius: 60, timer: 2 },
            { x: 20, y: 10, radius: 60, timer: 2 },
            { x: -15, y: 5, radius: 60, timer: 2 },
            { x: 40, y: -10, radius: 60, timer: 2 },
        ],
    });
    // Step 120ms to pass 100ms enter hysteresis
    VC.beginClarityFrame(g);
    g.time = 1.06; VC.beginClarityFrame(g);
    g.time = 1.13; const st = VC.beginClarityFrame(g);
    assert.equal(st.crowdLevel, 2);
    assert.equal(st.trailBudget, 8);
    assert.ok(st.playerProtect > 0.5);

    const pool = g.player.weapons[0]._firePools[0];
    const expand = VC.getZoneStage(g, pool, 2.0);
    g.time = 1.5;
    const sustain = VC.getZoneStage(g, pool, 1.5);
    assert.ok(sustain.fillMult < expand.fillMult);
    assert.equal(sustain.rotMult, 0.35);
});
