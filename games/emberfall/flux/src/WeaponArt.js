// Friendly spell geometry follows live damage objects. Drawing never consumes combat RNG.
const F = require('./FacetedArt');
const V = require('./SpellVfx');
const C = require('./VisualClarity');
function visible(g, x, y, r) {
    const c = g.camera || {x: 0, y: 0};
    return x + r >= c.x && x - r <= c.x + g.width && y + r >= c.y && y - r <= c.y + g.height;
}
function area(c, w, x, y, r, color, kind = 'frost', zoneObj = null, remaining = undefined) {
    const g = w.game;
    if (!visible(g, x, y, r)) return;
    const count = g._friendlyAreaFills || 0;
    g._friendlyAreaFills = count + 1;
    const stage = C.getZoneStage(g, zoneObj || w, remaining);
    const baseFill = count < 3 ? (g.qualityLevel < .5 ? .035 : .075) : 0;
    F.drawArea(c, x, y, r, color, g.time * stage.rotMult, baseFill * stage.fillMult, g.qualityLevel >= .5 && !stage.skipSecondary);
    if (count < (g.qualityLevel >= .5 ? 6 : 2) && !stage.skipSecondary) {
        c.save();
        c.globalAlpha *= stage.ornamentMult;
        V.drawDomain(c, x, y, r, g.time * stage.rotMult, color, kind, g.qualityLevel >= .5);
        c.restore();
    }
}
function drawWeaponGround(c, w) {
    const g = w.game, p = g.player;
    if (!p) return;
    for (const pool of w._firePools) area(c, w, pool.x, pool.y, pool.radius, '#ff6600', 'fire', pool, pool.timer);
    for (const pool of w._acidPools) area(c, w, pool.x, pool.y, pool.radius, pool.isHolyWater ? '#88ddff' : '#88ff00', pool.isHolyWater ? 'holy' : 'grove', pool, pool.timer);
    for (const zone of w._gravityZones) area(c, w, zone.x, zone.y, zone.radius, '#aa44ff', 'gravity', zone, zone.timer);
    if (w.id === 'radiation_field') area(c, w, p.x, p.y, Math.min((75 + w.level * 8) * p.area * (w.evolved ? 1.35 : 1), 240), '#aa44ff', 'frost', w);
    if (w.id === 'fusion_meat_grinder') area(c, w, p.x, p.y, 145 * p.area, '#ff2288', 'fire', w);
    if (w.id === 'fusion_cryo_toxic') area(c, w, p.x, p.y, 220 * p.area, '#66ccff', 'frost', w);
}
function drawWeaponAir(c, w) {
    const g = w.game, p = g.player;
    if (!p) return;
    for (const clone of w._clones) {
        const x = p.x + Math.cos(clone.angle) * clone.dist, y = p.y + Math.sin(clone.angle) * clone.dist;
        if (visible(g, x, y, 30)) {
            F.drawHero(c, p.characterId, x, y, 13, clone.angle, true, g.time, .28);
            if (g.qualityLevel >= .5) V.drawCloneWake(c, x, y, clone.angle, g.time, clone.shootTimer > .38);
        }
    }
    for (const orb of w._orbList) if (visible(g, orb.x, orb.y, orb.radius)) {
        const rev = C.consumeRevealForSubject(g, w.id, orb);
        C.drawWeaponTrail(c, g, orb, orb.x, orb.y, '#88ddff', orb.radius, w.id, 'crystal', rev);
        F.drawProjectile(c, orb.x, orb.y, orb.radius, '#88ddff', 'crystal', g.time * .4, w.evolved && g.qualityLevel >= .5, g.time * 3, g.qualityLevel >= .5);
    }
    for (const bot of w._nanoSwarm) if (visible(g, bot.x, bot.y, bot.hitRadius)) {
        const rev = C.consumeRevealForSubject(g, w.id, bot);
        C.drawWeaponTrail(c, g, bot, bot.x, bot.y, '#88ff00', 5, w.id, 'sting', rev);
        F.drawProjectile(c, bot.x, bot.y, 5, '#88ff00', 'sting', bot.angle + Math.PI / 2, false, g.time * 3, g.qualityLevel >= .5);
        if (g.qualityLevel >= .5) { c.save(); c.globalAlpha *= .25 * C.getClarity(g).decorationScale; c.strokeStyle = '#b0cb84'; c.beginPath(); c.arc(bot.x, bot.y, bot.hitRadius, 0, Math.PI * 2); c.stroke(); c.restore(); }
    }
}
module.exports = { drawWeaponGround, drawWeaponAir };
