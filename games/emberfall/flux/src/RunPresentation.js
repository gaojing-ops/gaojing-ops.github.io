// Presentation-only run pacing, 5-chapter marks, Blood Moon -> Dawn arc,
// special enemy identity arbitration, 10 Boss emblems & shatter-seal, and
// live micro-objectives. Zero combat RNG, zero entity mutation.

const SFX = require('./SFX');
const { getClarity } = require('./VisualClarity');

const TAU = Math.PI * 2;

const CHAPTER_THEMES = Object.freeze([
    { id: 0, name: '灰烬林地', tagline: '长夜初燃', color: '#d4ac68', motif: 'ember' },
    { id: 1, name: '腐根沼泽', tagline: '腐根潜行', color: '#84a36d', motif: 'root' },
    { id: 2, name: '霜裂遗迹', tagline: '霜封旧境', color: '#8abfd0', motif: 'frost' },
    { id: 3, name: '虚渊墓境', tagline: '虚渊将至', color: '#8f78ad', motif: 'void' },
    { id: 4, name: '黎明圣城', tagline: '黎明在望', color: '#e3bd74', motif: 'dawn' },
]);

const BOSS_PROFILES = Object.freeze([
    { emblem: 'core',    tagline: '熔火正在苏醒',       color: '#e08b5c' },
    { emblem: 'rings',   tagline: '大地深处传来回响',   color: '#9c8db8' },
    { emblem: 'hydra',   tagline: '群首循火而来',       color: '#d9a462' },
    { emblem: 'crown',   tagline: '寒霜封住归途',       color: '#8cc7d4' },
    { emblem: 'roots',   tagline: '腐根之下，万物蠢动', color: '#8da868' },
    { emblem: 'rift',    tagline: '夜空裂开了一道缝',   color: '#b08ccf' },
    { emblem: 'shield',  tagline: '旧日军阵再次集结',   color: '#cfa86b' },
    { emblem: 'eye',     tagline: '深渊正在凝视你',     color: '#7daab5' },
    { emblem: 'blades',  tagline: '灯火之外，脚步渐近', color: '#a58fb5' },
    { emblem: 'eclipse', tagline: '长夜仍不肯退去',     color: '#c95c5e' },
]);

const gameStates = new WeakMap();

function createState() {
    return {
        lastTime: 0,
        chapterIndex: -1,
        chapterClosing: 0,
        chapterClosingChimed: false,
        chapterTransition: null, // { index, age, duration: 1.2 }
        chapterBaseline: { kills: 0, bossKills: 0, bounties: 0, peakCombo: 0, bloodMoon: false },
        lastChapterRecap: '',
        bountyClaimsTotal: 0,
        bossKillsTotal: 0,

        bloodMoonActive: false,
        bloodMoonEnded: false,
        bloodMoonBlend: 0, // 0..1 smooth border transition (450ms)
        dawnPending: false,
        dawnAnim: null, // { age, duration: 0.85 }
        dawnCompleted: false,

        reaperSeenCount: 0,
        reaperNotice: null, // { text, age, duration }

        bossStates: new WeakMap(), // boss -> { phase, pulseAge, pulsePhase, artIndex, name, radius, x, y }
        activeBossSet: new Set(),
        seenBossArt: new Set(),
        bossDeathFx: [], // max 2: { artIndex, x, y, radius, color, age, duration: 0.65 }

        specialEnemies: new WeakMap(), // enemy -> 'reaper' | 'vanguard' | 'challenge'
        bountyFx: [], // max 2: { kind: 'claim'|'escape', x, y, text, age, duration }
        bountyMarked: null,
        bountyLastSec: -1,

        objectives: [], // readonly snapshot for HUD (max 3 sorted)
        lastAccentTime: -10,
        lastAccentPriority: 0,
        lastBossDamagePanelStart: 0,
        lastBossDamageRef: null,
    };
}

function getPresentation(game) {
    if (!game) return null;
    let st = gameStates.get(game);
    if (!st) {
        st = createState();
        gameStates.set(game, st);
    }
    return st;
}

function canPlayAccent(st, now, bossUrgent, priority = 2) {
    if (bossUrgent) return false;
    // Higher-priority accents (e.g. A: dawn_break = 4) can override a lower-priority 600ms cooldown
    if (now - st.lastAccentTime < 0.60 && priority <= (st.lastAccentPriority || 0)) return false;
    st.lastAccentTime = now;
    st.lastAccentPriority = priority;
    return true;
}

function markSpecialEnemy(game, enemy, role) {
    if (!game || !enemy || !role) return;
    getPresentation(game).specialEnemies.set(enemy, role);
}

function clearSpecialEnemy(game, enemy) {
    if (!game || !enemy) return;
    const st = gameStates.get(game);
    if (st) st.specialEnemies.delete(enemy);
}

function getEnemyIdentity(game, enemy) {
    if (!enemy) return null;
    if (enemy._isBounty) return 'bounty';
    const st = game ? gameStates.get(game) : null;
    const tracked = st ? st.specialEnemies.get(enemy) : null;
    if (tracked === 'reaper') return 'reaper';
    if (tracked === 'vanguard') return 'vanguard';
    if (tracked === 'challenge') return 'challenge';
    if (enemy.isElite) return 'elite';
    return null;
}

function onBountyClaimed(game, enemy, summaryText) {
    if (!game) return;
    const st = getPresentation(game);
    st.bountyClaimsTotal++;
    st.bountyMarked = null;
    const now = game.time || 0;
    const urgent = getClarity(game).bossUrgencyActive;
    if (canPlayAccent(st, now, urgent, 2) && SFX.sfxBountyClaim) SFX.sfxBountyClaim();
    if (st.bountyFx.length >= 2) st.bountyFx.shift();
    st.bountyFx.push({
        kind: 'claim',
        x: enemy ? enemy.x : (game.player?.x || 0),
        y: enemy ? enemy.y : (game.player?.y || 0),
        text: summaryText || '赏金兑现',
        age: 0,
        duration: 0.9,
    });
}

function onBountyEscaped(game, enemy) {
    if (!game) return;
    const st = getPresentation(game);
    st.bountyMarked = null;
    if (st.bountyFx.length >= 2) st.bountyFx.shift();
    st.bountyFx.push({
        kind: 'escape',
        x: enemy ? enemy.x : (game.player?.x || 0),
        y: enemy ? enemy.y : (game.player?.y || 0),
        text: '',
        age: 0,
        duration: 0.25,
    });
}

function buildChapterRecap(st, game, prevIndex) {
    const theme = CHAPTER_THEMES[prevIndex];
    if (!theme) return '';
    const base = st.chapterBaseline;
    const parts = [`${theme.name}已穿越`];
    const dBoss = st.bossKillsTotal - base.bossKills;
    const dBounty = st.bountyClaimsTotal - base.bounties;
    const peak = Math.max(game.highestCombo || 0, base.peakCombo);
    if (base.bloodMoon || st.bloodMoonEnded) parts.push('熬过血月');
    if (dBoss > 0) parts.push(`击退 ${dBoss} 名首领`);
    if (dBounty > 0) parts.push(`兑现 ${dBounty} 次赏金`);
    if (parts.length < 3 && peak >= 30) parts.push(`最高 ${peak} 连斩`);
    return parts.slice(0, 3).join(' · ');
}

function snapshotBaseline(st, game) {
    st.chapterBaseline = {
        kills: game.player?.kills || 0,
        bossKills: st.bossKillsTotal,
        bounties: st.bountyClaimsTotal,
        peakCombo: game.highestCombo || 0,
        bloodMoon: st.bloodMoonActive,
    };
}

function updatePresentation(game, dt) {
    if (!game) return null;
    const st = getPresentation(game);
    const now = game.time || 0;
    const step = Math.max(0, Math.min(0.1, dt || 0));

    // Detect fresh run reset
    if (now < st.lastTime - 0.5) {
        const fresh = createState();
        gameStates.set(game, fresh);
        return updatePresentation(game, 0);
    }
    st.lastTime = now;

    const clarity = getClarity(game);
    const bossUrgent = !!clarity.bossUrgencyActive;
    const isNormalFiveChapter = !game.bossRushMode && !game.isSpeedRunMode && !game.endlessMode && !!game.stageSystem;

    // 1. Chapter transition & last-20s closing state
    if (isNormalFiveChapter) {
        const ss = game.stageSystem;
        const idx = ss.currentStage || 0;
        if (st.chapterIndex === -1) {
            st.chapterIndex = idx;
            snapshotBaseline(st, game);
        } else if (idx !== st.chapterIndex) {
            const prevIdx = st.chapterIndex;
            st.lastChapterRecap = buildChapterRecap(st, game, prevIdx);
            st.chapterIndex = idx;
            st.chapterClosing = 0;
            st.chapterClosingChimed = false;
            st.chapterTransition = { index: idx, age: 0, duration: 1.2 };
            snapshotBaseline(st, game);
            if (idx === 4) {
                if (st.bloodMoonActive) {
                    st.dawnPending = true;
                } else if (!st.dawnCompleted) {
                    st.dawnAnim = { age: 0, duration: 0.85 };
                    st.dawnCompleted = true;
                    if (canPlayAccent(st, now, bossUrgent, 4) && SFX.sfxDawnBreak) SFX.sfxDawnBreak();
                }
            } else if (canPlayAccent(st, now, bossUrgent, 2) && SFX.sfxChapterClear) {
                SFX.sfxChapterClear();
            }
        }
        const cfg = ss.getCurrentStage ? ss.getCurrentStage() : null;
        if (cfg && cfg.duration > 0) {
            const remaining = Math.max(0, cfg.duration - (ss.stageTime || 0));
            st.chapterClosing = remaining <= 20 ? Math.max(0, Math.min(1, 1 - remaining / 20)) : 0;
            if (remaining <= 20 && remaining > 0 && !st.chapterClosingChimed) {
                st.chapterClosingChimed = true;
            }
        } else {
            st.chapterClosing = 0;
        }
    } else {
        st.chapterClosing = 0;
    }

    if (st.chapterTransition) {
        st.chapterTransition.age += step;
        if (st.chapterTransition.age >= st.chapterTransition.duration) st.chapterTransition = null;
    }

    // 2. Blood Moon -> Dawn arc (driven strictly by real EventEnhancer state)
    const activeEv = game.eventEnhancer?.activeEvents || [];
    const hasBloodMoon = activeEv.some(e => e.type === 'bloodMoon' && (e.timer === undefined || e.timer > 0));
    if (hasBloodMoon && !st.bloodMoonActive) {
        st.bloodMoonActive = true;
        st.chapterBaseline.bloodMoon = true;
        if (canPlayAccent(st, now, bossUrgent, 3) && SFX.sfxBloodMoon) SFX.sfxBloodMoon();
    } else if (!hasBloodMoon && st.bloodMoonActive) {
        st.bloodMoonActive = false;
        st.bloodMoonEnded = true;
        if ((st.dawnPending || st.chapterIndex === 4) && !st.dawnCompleted) {
            st.dawnPending = false;
            st.dawnAnim = { age: 0, duration: 0.85 };
            st.dawnCompleted = true;
            if (canPlayAccent(st, now, bossUrgent, 4) && SFX.sfxDawnBreak) SFX.sfxDawnBreak();
        }
    }
    const targetBm = st.bloodMoonActive ? 1 : 0;
    const bmRate = step > 0 ? Math.min(1, step / 0.45) : 1;
    st.bloodMoonBlend += (targetBm - st.bloodMoonBlend) * bmRate;

    if (st.dawnAnim) {
        st.dawnAnim.age += step;
        if (st.dawnAnim.age >= st.dawnAnim.duration) st.dawnAnim = null;
    }

    // 3. First Reaper arrival & Bounty appearance clasp
    const rc = game.eventEnhancer?.reaperCount || 0;
    if (rc > st.reaperSeenCount) {
        const first = st.reaperSeenCount === 0;
        st.reaperSeenCount = rc;
        // Tag newly spawned reaper enemy in WeakMap
        if (game.enemies) {
            for (let i = game.enemies.length - 1; i >= 0; i--) {
                const e = game.enemies[i];
                if (e && e.active && e.isReaper && !st.specialEnemies.has(e)) {
                    st.specialEnemies.set(e, 'reaper');
                    break;
                }
            }
        }
        if (first) {
            st.reaperNotice = { text: '索魂者已循火而来', age: 0, duration: 2.6 };
            if (canPlayAccent(st, now, bossUrgent, 1) && SFX.sfxReaperArrive) SFX.sfxReaperArrive();
        }
    }
    if (st.reaperNotice) {
        st.reaperNotice.age += step;
        if (st.reaperNotice.age >= st.reaperNotice.duration) st.reaperNotice = null;
    }

    if (game._bountyTarget && game._bountyTarget.active && st.bountyMarked !== game._bountyTarget) {
        st.bountyMarked = game._bountyTarget;
        if (canPlayAccent(st, now, bossUrgent, 1) && SFX.sfxBountyMark) SFX.sfxBountyMark();
    } else if (!game._bountyTarget) {
        st.bountyMarked = null;
    }

    // Advance bounty claim/escape bursts
    let bfAlive = 0;
    for (let i = 0; i < st.bountyFx.length; i++) {
        const fx = st.bountyFx[i];
        fx.age += step;
        if (fx.age < fx.duration) st.bountyFx[bfAlive++] = fx;
    }
    st.bountyFx.length = bfAlive;

    // 4. Boss phase transitions & death shatter-seal capture (before compaction)
    const currentBosses = game.bosses || [];
    const seenThisFrame = new Set();
    for (let i = 0; i < currentBosses.length; i++) {
        const b = currentBosses[i];
        if (!b) continue;
        let rec = st.bossStates.get(b);
        if (!rec) {
            rec = {
                phase: b.phase || 1,
                pulseAge: -1,
                pulsePhase: 1,
                artIndex: b.artIndex || 0,
                name: b.name || '',
                radius: b.radius || 36,
                x: b.x || 0,
                y: b.y || 0,
                deadCaptured: false,
            };
            st.bossStates.set(b, rec);
            st.activeBossSet.add(b);
        }
        if (b.active && b.hp > 0) {
            seenThisFrame.add(b);
            rec.x = b.x; rec.y = b.y; rec.radius = b.radius || 36;
            const pNow = b.phase || 1;
            if (pNow > rec.phase) {
                // Direct 1 -> 3 jump only plays final reached phase
                rec.phase = pNow;
                rec.pulseAge = 0;
                rec.pulsePhase = pNow;
            }
            if (rec.pulseAge >= 0) {
                rec.pulseAge += step;
                if (rec.pulseAge >= (rec.pulsePhase >= 3 ? 0.26 : 0.18)) rec.pulseAge = -1;
            }
        } else if (!rec.deadCaptured) {
            rec.deadCaptured = true;
            rec.pulseAge = -1; // Cancel phase fx on same-frame death
            st.bossKillsTotal++;
            const prof = BOSS_PROFILES[Math.max(0, Math.min(BOSS_PROFILES.length - 1, rec.artIndex))];
            if (st.bossDeathFx.length >= 2) st.bossDeathFx.shift();
            st.bossDeathFx.push({
                artIndex: rec.artIndex,
                x: rec.x,
                y: rec.y,
                radius: rec.radius,
                color: prof.color,
                age: 0,
                duration: 0.65,
            });
            if (!bossUrgent && canPlayAccent(st, now, false, 3) && SFX.sfxBossShatter) SFX.sfxBossShatter();
        }
    }
    // Also detect any previously tracked boss removed from array
    for (const prevBoss of st.activeBossSet) {
        if (!seenThisFrame.has(prevBoss)) {
            const rec = st.bossStates.get(prevBoss);
            if (rec && !rec.deadCaptured && (!prevBoss.active || prevBoss.hp <= 0)) {
                rec.deadCaptured = true;
                st.bossKillsTotal++;
                const prof = BOSS_PROFILES[Math.max(0, Math.min(BOSS_PROFILES.length - 1, rec.artIndex))];
                if (st.bossDeathFx.length >= 2) st.bossDeathFx.shift();
                st.bossDeathFx.push({
                    artIndex: rec.artIndex,
                    x: rec.x,
                    y: rec.y,
                    radius: rec.radius,
                    color: prof.color,
                    age: 0,
                    duration: 0.65,
                });
            }
            st.activeBossSet.delete(prevBoss);
        }
    }

    let bdAlive = 0;
    for (let i = 0; i < st.bossDeathFx.length; i++) {
        const fx = st.bossDeathFx[i];
        fx.age += step;
        if (fx.age < fx.duration) st.bossDeathFx[bdAlive++] = fx;
    }
    st.bossDeathFx.length = bdAlive;

    // Track Boss damage panel appearance for 350ms bar reveal
    if (game._bossDamageDisplay && game._bossDamageDisplay !== st.lastBossDamageRef) {
        st.lastBossDamageRef = game._bossDamageDisplay;
        st.lastBossDamagePanelStart = now;
    } else if (!game._bossDamageDisplay) {
        st.lastBossDamageRef = null;
    }

    // 5. Build dynamic micro-objectives snapshot (sorted by urgency)
    const objs = [];
    const es = game.eventSystem;
    if (es) {
        if (es._nestChallenge && es._nestChallenge.timer > 0) {
            const n = es._nestChallenge;
            const ratio = Math.min(1, (n.kills || 0) / Math.max(1, n.killsRequired || 20));
            objs.push({
                id: 'nest',
                priority: 2,
                text: `群兽巢穴 ${n.kills || 0}/${n.killsRequired || 20} · ${Math.ceil(n.timer)}秒`,
                ratio,
                urgent: ratio >= 0.8 || n.timer <= 4,
            });
        }
        if (es._survivalTest && es._survivalTest.timer > 0 && !es._survivalTest.failed) {
            const s = es._survivalTest;
            objs.push({
                id: 'survival',
                priority: 1,
                text: `不沾尘誓 · 保持无伤 ${Math.ceil(s.timer)}秒`,
                ratio: Math.max(0, Math.min(1, 1 - s.timer / 15)),
                urgent: s.timer <= 3,
            });
        }
        if (es.activeZone && es.activeZone.timer > 0) {
            const z = es.activeZone;
            const req = z.stayRequired || 3;
            const stay = Math.min(req, z.stayTimer || 0);
            objs.push({
                id: 'zone',
                priority: 2,
                text: `驻留藏烬 ${stay.toFixed(1)}/${req}秒 · 剩 ${Math.ceil(z.timer)}秒`,
                ratio: stay / req,
                urgent: stay >= req * 0.65 || z.timer <= 4,
            });
        }
    }
    if (game._bountyTarget && game._bountyTarget.active && game._bountyTimeLeft > 0) {
        objs.push({
            id: 'bounty',
            priority: 3,
            text: `追猎赏金 · ${Math.ceil(game._bountyTimeLeft)}秒`,
            ratio: Math.max(0, Math.min(1, game._bountyTimeLeft / 15)),
            urgent: game._bountyTimeLeft <= 3,
        });
    }
    if (game.timeRift && game.timeRift.timer > 0) {
        objs.push({
            id: 'rift',
            priority: 4,
            text: `急潮之隙 · ${Math.ceil(game.timeRift.timer)}秒`,
            ratio: Math.max(0, Math.min(1, game.timeRift.timer / 15)),
            urgent: false,
        });
    }
    objs.sort((a, b) => a.priority - b.priority);
    st.objectives = objs.slice(0, 2);

    return st;
}

function getBossPhasePulse(game, boss) {
    const st = game ? gameStates.get(game) : null;
    const rec = st ? st.bossStates.get(boss) : null;
    if (!rec || rec.pulseAge < 0) return null;
    const maxDur = rec.pulsePhase >= 3 ? 0.26 : 0.18;
    return { phase: rec.pulsePhase, ratio: Math.max(0, 1 - rec.pulseAge / maxDur) };
}

function getBossProfile(artIndex) {
    return BOSS_PROFILES[Math.max(0, Math.min(BOSS_PROFILES.length - 1, artIndex || 0))];
}

function drawBossEmblem(c, artIndex, cx, cy, size, overrideColor = null, fracture = 0) {
    const prof = getBossProfile(artIndex);
    const col = overrideColor || prof.color;
    const r = size * 0.45;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = col;
    c.fillStyle = col;
    c.lineWidth = Math.max(1.5, size * 0.065);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    const split = fracture > 0 ? fracture * r * 0.45 : 0;
    const drawHalf = (side) => {
        c.save();
        if (split > 0) c.translate(side * split, side * split * 0.35);
        const k = prof.emblem;
        if (k === 'core') {
            c.beginPath(); c.arc(0, 0, r * 0.85, side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, side < 0 ? Math.PI * 1.5 : Math.PI * 0.5); c.stroke();
            c.beginPath(); c.moveTo(side * r * 0.15, -r * 0.55); c.lineTo(side * r * 0.55, 0); c.lineTo(side * r * 0.15, r * 0.55); c.stroke();
        } else if (k === 'rings') {
            for (const m of [0.45, 0.72, 0.96]) {
                c.beginPath(); c.arc(0, 0, r * m, side < 0 ? 1.8 : -1.3, side < 0 ? 4.4 : 1.3); c.stroke();
            }
        } else if (k === 'hydra') {
            for (let i = -1; i <= 1; i++) {
                if ((side < 0 && i > 0) || (side > 0 && i < 0)) continue;
                const a = -Math.PI / 2 + i * 0.58;
                c.beginPath(); c.moveTo(0, r * 0.65); c.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); c.stroke();
                c.beginPath(); c.arc(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, r * 0.14, 0, TAU); c.fill();
            }
        } else if (k === 'crown') {
            c.beginPath();
            c.moveTo(0, -r * 0.95); c.lineTo(side * r * 0.48, -r * 0.25); c.lineTo(side * r * 0.88, -r * 0.55);
            c.lineTo(side * r * 0.72, r * 0.6); c.lineTo(0, r * 0.6); c.stroke();
        } else if (k === 'roots') {
            c.beginPath(); c.moveTo(0, -r * 0.75); c.lineTo(side * r * 0.25, 0); c.lineTo(side * r * 0.85, r * 0.75); c.stroke();
            c.beginPath(); c.moveTo(side * r * 0.25, 0); c.lineTo(side * r * 0.85, -r * 0.15); c.stroke();
        } else if (k === 'rift') {
            c.beginPath(); c.moveTo(0, -r); c.lineTo(side * r * 0.35, -r * 0.2); c.lineTo(side * r * 0.95, 0);
            c.lineTo(side * r * 0.35, r * 0.2); c.lineTo(0, r); c.stroke();
        } else if (k === 'shield') {
            c.beginPath(); c.moveTo(0, -r * 0.88); c.lineTo(side * r * 0.78, -r * 0.55); c.lineTo(side * r * 0.65, r * 0.32); c.lineTo(0, r * 0.9); c.stroke();
        } else if (k === 'eye') {
            c.beginPath(); c.moveTo(0, -r * 0.55); c.quadraticCurveTo(side * r * 0.95, 0, 0, r * 0.55); c.stroke();
            if (side > 0) { c.beginPath(); c.arc(0, 0, r * 0.22, 0, TAU); c.fill(); }
        } else if (k === 'blades') {
            c.beginPath(); c.moveTo(side * r * 0.85, -r * 0.85); c.lineTo(-side * r * 0.2, r * 0.1); c.lineTo(side * r * 0.45, r * 0.85); c.stroke();
        } else {
            // eclipse
            c.beginPath(); c.arc(0, 0, r * 0.85, side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, side < 0 ? Math.PI * 1.5 : Math.PI * 0.5); c.stroke();
            if (side > 0) { c.beginPath(); c.arc(r * 0.22, 0, r * 0.52, -1.1, 1.1); c.stroke(); }
        }
        c.restore();
    };
    drawHalf(-1);
    drawHalf(1);
    c.restore();
}

function drawWorldPresentation(c, game) {
    const st = game ? gameStates.get(game) : null;
    if (!st) return;

    // 1. Boss "破印" shatter-seal animation (0-650ms)
    for (let i = 0; i < st.bossDeathFx.length; i++) {
        const fx = st.bossDeathFx[i];
        const u = Math.max(0, Math.min(1, fx.age / fx.duration));
        c.save();
        if (u < 0.28) {
            // 0-180ms: emblem appears and cracks along two tangents
            const crack = Math.max(0, (u - 0.12) / 0.16);
            c.globalAlpha = Math.min(1, u / 0.08) * 0.95;
            drawBossEmblem(c, fx.artIndex, fx.x, fx.y - fx.radius * 0.5, Math.max(46, fx.radius * 1.6), '#f4dfa0', crack);
            if (crack > 0) {
                c.strokeStyle = '#fff0bd';
                c.lineWidth = 2;
                c.beginPath();
                c.moveTo(fx.x - fx.radius * 0.9 * crack, fx.y - fx.radius * 0.9 * crack);
                c.lineTo(fx.x + fx.radius * 0.9 * crack, fx.y + fx.radius * 0.2 * crack);
                c.stroke();
            }
        } else {
            // 180-650ms: 6 deterministic faceted shards scatter and dim
            const su = (u - 0.28) / 0.72;
            const alpha = (1 - su) * 0.9;
            c.globalAlpha = alpha;
            for (let k = 0; k < 6; k++) {
                const a = k * (TAU / 6) + fx.artIndex * 0.41;
                const dist = (14 + su * (fx.radius * 1.55 + (k % 2) * 18));
                const sx = fx.x + Math.cos(a) * dist;
                const sy = fx.y - fx.radius * 0.35 + Math.sin(a) * dist;
                const sz = (1 - su * 0.6) * (6 + (k % 3) * 2);
                c.fillStyle = k % 2 === 0 ? fx.color : '#e7bd70';
                c.beginPath();
                c.moveTo(sx, sy - sz);
                c.lineTo(sx + sz * 0.75, sy);
                c.lineTo(sx, sy + sz);
                c.lineTo(sx - sz * 0.75, sy);
                c.closePath();
                c.fill();
            }
        }
        c.restore();
    }

    // 2. Bounty claim/escape geometric seal burst
    for (let i = 0; i < st.bountyFx.length; i++) {
        const fx = st.bountyFx[i];
        const u = Math.max(0, Math.min(1, fx.age / fx.duration));
        c.save();
        if (fx.kind === 'claim') {
            const close = Math.min(1, u / 0.22);
            const fade = u > 0.7 ? (1 - u) / 0.3 : 1;
            const r = 20 * (1.25 - 0.45 * close);
            c.globalAlpha = fade * 0.9;
            c.strokeStyle = '#f0c97f';
            c.lineWidth = 2.2;
            c.beginPath();
            c.moveTo(fx.x, fx.y - r); c.lineTo(fx.x + r * 0.72, fx.y);
            c.lineTo(fx.x, fx.y + r); c.lineTo(fx.x - r * 0.72, fx.y);
            c.closePath();
            c.stroke();
        } else {
            const spread = u * 18;
            c.globalAlpha = (1 - u) * 0.65;
            c.strokeStyle = '#8c9a92';
            c.lineWidth = 1.6;
            for (const s of [-1, 1]) {
                c.beginPath();
                c.moveTo(fx.x + s * spread, fx.y - 10);
                c.lineTo(fx.x + s * (spread + 8), fx.y);
                c.lineTo(fx.x + s * spread, fx.y + 10);
                c.stroke();
            }
        }
        c.restore();
    }
}

module.exports = {
    CHAPTER_THEMES,
    BOSS_PROFILES,
    getPresentation,
    updatePresentation,
    markSpecialEnemy,
    clearSpecialEnemy,
    getEnemyIdentity,
    onBountyClaimed,
    onBountyEscaped,
    getBossPhasePulse,
    getBossProfile,
    drawBossEmblem,
    drawWorldPresentation,
};
