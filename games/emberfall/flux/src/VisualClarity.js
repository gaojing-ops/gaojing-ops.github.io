// Presentation-only visual clarity, weapon identity profiles, bounded trails,
// upgrade-to-first-attack reveal bridge, zone lifecycle & crowd/boss denoising.
// Strictly zero combat RNG consumption and zero mutation of gameplay entities.

const TAU = Math.PI * 2;

const WEAPON_VISUAL_PROFILES = Object.freeze({
    // 穿刺、箭矢类
    flux_bolt:           { family: 'pierce', maxLen: 44, widthRatio: 0.42, accent: 'twin' },
    ice_shard:           { family: 'pierce', maxLen: 46, widthRatio: 0.38, accent: 'twin' },
    venom_sting:         { family: 'pierce', maxLen: 40, widthRatio: 0.36, accent: 'twin' },
    rocket_swarm:        { family: 'pierce', maxLen: 48, widthRatio: 0.52, accent: 'twin' },
    fusion_frost_storm:  { family: 'pierce', maxLen: 48, widthRatio: 0.46, accent: 'twin' },
    // 近战横扫类
    plasma_arc:          { family: 'slash',  maxLen: 42, widthRatio: 0.65, accent: 'edge' },
    phase_blade:         { family: 'slash',  maxLen: 44, widthRatio: 0.60, accent: 'edge' },
    boomerang:           { family: 'slash',  maxLen: 40, widthRatio: 0.55, accent: 'edge' },
    fusion_meat_grinder: { family: 'slash',  maxLen: 44, widthRatio: 0.68, accent: 'edge' },
    fusion_solar_blade:  { family: 'slash',  maxLen: 46, widthRatio: 0.66, accent: 'edge' },
    // 重击、落石/投掷类
    napalm:              { family: 'heavy',  maxLen: 36, widthRatio: 0.68, accent: 'crack' },
    acid_pool:           { family: 'heavy',  maxLen: 34, widthRatio: 0.62, accent: 'crack' },
    holy_water:          { family: 'heavy',  maxLen: 34, widthRatio: 0.60, accent: 'crack' },
    gravity_cannon:      { family: 'heavy',  maxLen: 38, widthRatio: 0.72, accent: 'crack' },
    fusion_supernova:    { family: 'heavy',  maxLen: 40, widthRatio: 0.74, accent: 'crack' },
    fusion_void_eclipse: { family: 'heavy',  maxLen: 40, widthRatio: 0.70, accent: 'crack' },
    // 连锁、雷电类
    chain_spark:         { family: 'chain',  maxLen: 42, widthRatio: 0.34, accent: 'spark' },
    soul_drain:          { family: 'chain',  maxLen: 38, widthRatio: 0.36, accent: 'spark' },
    fusion_thunder_god:  { family: 'chain',  maxLen: 46, widthRatio: 0.38, accent: 'spark' },
    // 环绕、护身类
    frozen_orb:          { family: 'orbit',  maxLen: 38, widthRatio: 0.48, accent: 'wake' },
    nano_swarm:          { family: 'orbit',  maxLen: 32, widthRatio: 0.40, accent: 'wake' },
    chain_drill:         { family: 'orbit',  maxLen: 40, widthRatio: 0.56, accent: 'wake' },
    shadow_clone:        { family: 'orbit',  maxLen: 34, widthRatio: 0.44, accent: 'wake' },
    fusion_cryo_toxic:   { family: 'orbit',  maxLen: 38, widthRatio: 0.50, accent: 'wake' },
    // 持续范围类
    pulse_ring:          { family: 'zone',   maxLen: 32, widthRatio: 0.42, accent: 'sigil' },
    radiation_field:     { family: 'zone',   maxLen: 32, widthRatio: 0.42, accent: 'sigil' },
    glacial_nova:        { family: 'zone',   maxLen: 34, widthRatio: 0.44, accent: 'sigil' },
    toxin_spray:         { family: 'zone',   maxLen: 32, widthRatio: 0.40, accent: 'sigil' },
});

const DEFAULT_PROFILE = Object.freeze({ family: 'pierce', maxLen: 38, widthRatio: 0.44, accent: 'twin' });

function getWeaponProfile(weaponId, shape) {
    if (weaponId && WEAPON_VISUAL_PROFILES[weaponId]) return WEAPON_VISUAL_PROFILES[weaponId];
    if (shape === 'crescent' || shape === 'slash' || shape === 'boomerang') return WEAPON_VISUAL_PROFILES.plasma_arc;
    if (shape === 'flask' || shape === 'singularity') return WEAPON_VISUAL_PROFILES.napalm;
    if (shape === 'saw' || shape === 'crystal' || shape === 'orb') return WEAPON_VISUAL_PROFILES.frozen_orb;
    if (shape === 'cloud' || shape === 'zero_domain' || shape === 'orbital_beam') return WEAPON_VISUAL_PROFILES.radiation_field;
    return DEFAULT_PROFILE;
}

const gameStates = new WeakMap();
const zoneBornTimes = new WeakMap();
const trailCache = new WeakMap();

function getState(game) {
    if (!game) return null;
    let st = gameStates.get(game);
    if (!st) {
        st = {
            lastTime: 0,
            crowdLevel: 0,
            enterTimer: 0,
            exitTimer: 0,
            crowdScale: 1,
            bossUrgencyScale: 1,
            bossUrgencyActive: false,
            decorationScale: 1,
            trailBudget: 24,
            trailAlphaScale: 1,
            trailsUsed: 0,
            playerProtect: 0,
            pendingReveals: new Map(),
        };
        gameStates.set(game, st);
    }
    return st;
}

function isRectVisible(g, x, y, r) {
    const cam = g.camera || { x: 0, y: 0 };
    const w = g.width || 800, h = g.height || 600;
    return x + r >= cam.x && x - r <= cam.x + w && y + r >= cam.y && y - r <= cam.y + h;
}

function beginClarityFrame(game) {
    const st = getState(game);
    if (!st) return null;
    const now = game.time || 0;
    const dt = now >= st.lastTime ? Math.min(0.1, now - st.lastTime) : 0;
    if (now < st.lastTime) {
        // New run reset
        st.crowdLevel = 0;
        st.enterTimer = 0;
        st.exitTimer = 0;
        st.crowdScale = 1;
        st.bossUrgencyScale = 1;
        st.bossUrgencyActive = false;
        st.playerProtect = 0;
        st.pendingReveals.clear();
    }
    st.lastTime = now;
    st.trailsUsed = 0;

    // Prune expired weapon reveals
    for (const [id, rec] of st.pendingReveals) {
        if (now > rec.expiresAt || (rec.activeUntil > 0 && now > rec.activeUntil)) {
            st.pendingReveals.delete(id);
        }
    }

    const p = game.player;
    const px = p ? p.x : 0, py = p ? p.y : 0;
    const nearPad = (p ? p.radius : 15) * 3.0; // ~1.5 character diameters
    let visibleZones = 0;
    let nearZones = 0;

    const countZone = (x, y, r) => {
        if (!isRectVisible(game, x, y, r)) return;
        visibleZones++;
        const dx = x - px, dy = y - py, lim = r + nearPad;
        if (dx * dx + dy * dy <= lim * lim) nearZones++;
    };

    if (p && p.weapons) {
        for (const w of p.weapons) {
            if (w._firePools) for (const z of w._firePools) countZone(z.x, z.y, z.radius || 40);
            if (w._acidPools) for (const z of w._acidPools) countZone(z.x, z.y, z.radius || 40);
            if (w._gravityZones) for (const z of w._gravityZones) countZone(z.x, z.y, z.radius || 50);
            if (w.id === 'radiation_field' || w.id === 'fusion_meat_grinder' || w.id === 'fusion_cryo_toxic') {
                countZone(px, py, 140 * (p.area || 1));
            }
        }
    }
    if (game.pantheon && game.pantheon.effects) {
        for (const fx of game.pantheon.effects) countZone(fx.follow ? px : fx.x, fx.follow ? py : fx.y, fx.radius || 60);
    }

    // Determine target crowd level (0: Normal, 1: Crowded, 2: Extreme)
    const rawLevel = (visibleZones >= 7 || nearZones >= 3) ? 2 : ((visibleZones >= 4 || nearZones >= 2) ? 1 : 0);
    if (rawLevel > st.crowdLevel) {
        st.enterTimer += dt;
        st.exitTimer = 0;
        if (st.enterTimer >= 0.10) {
            st.crowdLevel = rawLevel;
            st.enterTimer = 0;
        }
    } else if (rawLevel < st.crowdLevel) {
        st.exitTimer += dt;
        st.enterTimer = 0;
        if (st.exitTimer >= 0.25) {
            st.crowdLevel = rawLevel;
            st.exitTimer = 0;
        }
    } else {
        st.enterTimer = 0;
        st.exitTimer = 0;
    }

    const targetCrowdScale = st.crowdLevel === 2 ? 0.30 : (st.crowdLevel === 1 ? 0.55 : 1.0);
    const crowdStep = dt > 0 ? Math.min(1, dt / 0.08) : 1;
    st.crowdScale += (targetCrowdScale - st.crowdScale) * crowdStep;

    // Boss final-250ms urgency detection (reuse existing telegraph.timer)
    let urgentBoss = false;
    if (game.bosses && game.bosses.length) {
        for (let i = 0; i < game.bosses.length; i++) {
            const b = game.bosses[i];
            const bt = b && b.active ? b.telegraph : null;
            if (bt && bt.type !== 'none' && typeof bt.timer === 'number' && bt.timer > 0 && bt.timer <= 0.25) {
                urgentBoss = true;
                break;
            }
        }
    }
    st.bossUrgencyActive = urgentBoss;
    if (urgentBoss) {
        st.bossUrgencyScale = 0.25;
    } else {
        const recStep = dt > 0 ? Math.min(1, dt / 0.12) : 1;
        st.bossUrgencyScale += (1.0 - st.bossUrgencyScale) * recStep;
    }

    // Non-multiplicative floor so effects never vanish completely
    st.decorationScale = Math.min(st.crowdScale, st.bossUrgencyScale);
    st.trailBudget = st.crowdLevel === 2 ? 8 : (st.crowdLevel === 1 ? 16 : 24);
    st.trailAlphaScale = urgentBoss ? 0.45 : 1.0;

    // Conditional player silhouette protection (80ms enter / 180ms exit)
    const needProtect = st.crowdLevel >= 1 || nearZones >= 2 || urgentBoss;
    if (needProtect) {
        st.playerProtect = Math.min(1, st.playerProtect + (dt > 0 ? dt / 0.08 : 1));
    } else {
        st.playerProtect = Math.max(0, st.playerProtect - (dt > 0 ? dt / 0.18 : 1));
    }
    return st;
}

function getClarity(game) {
    const st = getState(game);
    if (!st) return { crowdLevel: 0, decorationScale: 1, trailBudget: 24, trailAlphaScale: 1, playerProtect: 0, bossUrgencyActive: false };
    return st;
}

function registerWeaponReveal(game, weaponId) {
    if (!game || !weaponId) return;
    const st = getState(game);
    if (st.pendingReveals.size >= 3 && !st.pendingReveals.has(weaponId)) {
        const oldest = st.pendingReveals.keys().next().value;
        st.pendingReveals.delete(oldest);
    }
    st.pendingReveals.set(weaponId, {
        expiresAt: (game.time || 0) + 8.0,
        activeUntil: 0,
        subjects: new WeakSet(),
        subjectCount: 0,
    });
}

function consumeRevealForSubject(game, weaponId, subject) {
    if (!game || !weaponId || !subject) return false;
    const st = getState(game);
    if (st.bossUrgencyActive || st.pendingReveals.size === 0) return false;
    const rec = st.pendingReveals.get(weaponId);
    if (!rec) return false;
    const now = game.time || 0;
    if (now > rec.expiresAt) { st.pendingReveals.delete(weaponId); return false; }
    if (rec.activeUntil > 0 && now > rec.activeUntil) { st.pendingReveals.delete(weaponId); return false; }
    if (rec.subjects.has(subject)) return true;
    if (rec.subjectCount < 3) {
        rec.subjects.add(subject);
        rec.subjectCount++;
        if (rec.activeUntil === 0) rec.activeUntil = now + 0.22;
        return true;
    }
    return false;
}

function clearTrail(entity) {
    if (entity) trailCache.delete(entity);
}

function drawWeaponTrail(ctx, game, entity, x, y, color, radius, weaponId, shape, isReveal = false) {
    if (!entity || !game) return;
    const st = getState(game);
    let rec = trailCache.get(entity);
    if (!rec) {
        // Stable allocation at creation time prevents flickering
        const allowed = isReveal || st.trailsUsed < st.trailBudget;
        const pts = [];
        if (entity.historyCount > 1 && entity.historyX && entity.historyY && entity.maxHistory) {
            const startIdx = entity.historyHead > 0
                ? ((entity.historyHead - entity.historyCount + entity.maxHistory) % entity.maxHistory)
                : 0;
            const take = Math.min(4, entity.historyCount);
            for (let i = entity.historyCount - take; i < entity.historyCount; i++) {
                const idx = (startIdx + i) % entity.maxHistory;
                pts.push({ x: entity.historyX[idx], y: entity.historyY[idx] });
            }
        } else {
            pts.push({ x, y });
        }
        rec = { pts, lastX: x, lastY: y, allowed };
        trailCache.set(entity, rec);
        if (pts.length < 2) {
            if (allowed) st.trailsUsed++;
            return;
        }
    } else {
        const dx = x - rec.lastX, dy = y - rec.lastY;
        const distSq = dx * dx + dy * dy;
        // Reset trail immediately on teleport or pooled object reuse
        if (distSq > 110 * 110) {
            rec.pts.length = 1;
            rec.pts[0] = { x, y };
            rec.lastX = x; rec.lastY = y;
            rec.allowed = isReveal || st.trailsUsed < st.trailBudget;
            if (rec.allowed) st.trailsUsed++;
            return;
        }
        if (distSq > 9) {
            rec.pts.push({ x, y });
            if (rec.pts.length > 4) rec.pts.shift();
            rec.lastX = x; rec.lastY = y;
        }
    }
    if (!rec.allowed && !isReveal) {
        // Crowd recovered: cleanly re-admit surviving entity with fresh trail history
        if (st.trailsUsed < st.trailBudget) {
            rec.allowed = true;
            rec.pts.length = 1;
            rec.pts[0] = { x, y };
            rec.lastX = x; rec.lastY = y;
            st.trailsUsed++;
        }
        return;
    }
    if (st.trailsUsed >= st.trailBudget && !isReveal) {
        rec.allowed = false;
        return;
    }
    st.trailsUsed++;
    if (rec.pts.length < 2) return;

    const prof = getWeaponProfile(weaponId, shape);
    const maxLen = prof.maxLen * (isReveal ? 1.25 : 1);
    const tail = rec.pts[0];
    let tdx = x - tail.x, tdy = y - tail.y;
    const totalLen = Math.hypot(tdx, tdy);
    if (totalLen < 2) return;
    let tailX = tail.x, tailY = tail.y;
    if (totalLen > maxLen) {
        const s = maxLen / totalLen;
        tailX = x - tdx * s;
        tailY = y - tdy * s;
    }
    const nx = -tdy / totalLen, ny = tdx / totalLen;
    const halfW = Math.max(1.2, Math.min(6, radius * prof.widthRatio));

    ctx.save();
    ctx.globalAlpha *= (isReveal ? 0.44 : 0.32) * st.trailAlphaScale;
    ctx.fillStyle = isReveal ? '#f4dfa0' : color;
    ctx.beginPath();
    ctx.moveTo(x + nx * halfW, y + ny * halfW);
    ctx.lineTo(tailX, tailY);
    ctx.lineTo(x - nx * halfW, y - ny * halfW);
    ctx.closePath();
    ctx.fill();
    // Bounded thin centerline stroke (width <= 3.2, alpha <= 0.16)
    ctx.globalAlpha = Math.min(0.16, ctx.globalAlpha * 0.5);
    ctx.strokeStyle = isReveal ? '#f4dfa0' : color;
    ctx.lineWidth = Math.min(3.2, Math.max(1.2, halfW * 0.8));
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.restore();
}

function getZoneStage(game, zoneObj, remainingTimer) {
    const st = getState(game);
    const now = game ? (game.time || 0) : 0;
    let born = zoneObj ? zoneBornTimes.get(zoneObj) : undefined;
    if (zoneObj && (born === undefined || born > now)) {
        born = now;
        zoneBornTimes.set(zoneObj, born);
    }
    const age = born !== undefined ? Math.max(0, now - born) : 0.2;
    const dec = st ? st.decorationScale : 1;

    // Stage 1: Expand (0 - 150ms)
    if (age < 0.15) {
        const u = age / 0.15;
        return {
            fillMult: (0.7 + 0.3 * u) * dec,
            ornamentMult: (0.8 + 0.2 * u) * dec,
            edgeMult: 0.95,
            rotMult: 1.0,
            skipSecondary: false,
        };
    }
    // Stage 3: Fade (last 150ms when timer known)
    if (typeof remainingTimer === 'number' && remainingTimer >= 0 && remainingTimer < 0.15) {
        const u = Math.max(0, remainingTimer / 0.15);
        return {
            fillMult: 0.35 * u * dec,
            ornamentMult: 0.35 * u * dec,
            edgeMult: 0.65 * u,
            rotMult: 0.35,
            skipSecondary: true,
        };
    }
    // Stage 2: Sustain (calm reduced fill & ornament, clear boundary)
    return {
        fillMult: 0.38 * dec,
        ornamentMult: 0.42 * dec,
        edgeMult: 0.68,
        rotMult: 0.35,
        skipSecondary: st ? st.crowdLevel >= 2 : false,
    };
}

function drawPlayerOutlineProtection(ctx, player, protectAlpha) {
    if (!player || protectAlpha <= 0.02) return;
    const r = player.radius || 15;
    ctx.save();
    ctx.globalAlpha *= protectAlpha * 0.85;
    // Subtle dark backing contour around hero body (not a permanent foot ring)
    ctx.strokeStyle = '#101a16';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(player.x, player.y - r * 0.15, r * 0.88, r * 1.15, 0, 0, TAU);
    ctx.stroke();
    // Thin muted-brass upper-rim highlight for instant figure/ground separation
    ctx.strokeStyle = '#c5aa72';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(player.x, player.y - r * 0.15, r * 0.95, -Math.PI * 0.82, -Math.PI * 0.18);
    ctx.stroke();
    ctx.restore();
}

module.exports = {
    WEAPON_VISUAL_PROFILES,
    getWeaponProfile,
    beginClarityFrame,
    getClarity,
    registerWeaponReveal,
    consumeRevealForSubject,
    drawWeaponTrail,
    clearTrail,
    getZoneStage,
    drawPlayerOutlineProtection,
};
