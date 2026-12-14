// Read the same recipes and counters as the actual reward actions.
const { EVOLUTION_RECIPES, UNION_RECIPES, getEvolutionProgress } = require('./Evolution');
const { weapons } = require('./WeaponData');
const { SYNERGY_RULES } = require('./SynergySystem');
const { CHARACTERS } = require('./Character');
const FG = require('./FusionGuidance');

const RESONANCES = {
    flux: ['武器冷却缩减 +15 个百分点', '武器冷却缩减 +25 个百分点'],
    cryo: ['冻结时长 +15%', '冻结时长 +30%'],
    toxic: ['荆毒伤害 +15%', '荆毒伤害 +25%，中毒敌人死亡时传染'],
    plasma: ['攻击范围 +12%', '攻击范围 +20%'],
    void: ['伤害加成 +10 个百分点', '每次击败恢复至多 2 生命'],
};

const FUSION_STARTER_GUIDE = Object.freeze([
    { fusionId: 'ice_shard',    charId: 'cryomancer', patronId: 'moon',  style: '冻结与荆毒持续领域' },
    { fusionId: 'plasma_arc',   charId: 'berserker',  patronId: 'ember', style: '大范围炽焰横扫' },
    { fusionId: 'flux_bolt',    charId: 'tracer',     patronId: 'storm', style: '高频追踪与连雷爆发' },
    { fusionId: 'chain_spark',  charId: 'gunner',     patronId: 'storm', style: '全屏连锁雷暴' },
    { fusionId: 'chain_drill',  charId: 'walker',     patronId: 'forge', style: '近身护体绞杀' },
    { fusionId: 'shadow_clone', charId: 'assassin',   patronId: 'night', style: '虚影齐射与奇点牵引' },
]);

function isRecipeCrafted(meta, recipe) {
    const unlocked = meta?.data?.unlockedItems;
    if (!Array.isArray(unlocked) || !recipe) return false;
    return !!(recipe.resultName && unlocked.includes(recipe.resultName));
}

function progression(game) {
    const p = game.player || { weapons: [], passives: [] };
    const carried = p.weapons || [], counts = {};
    for (const w of carried) if (w.def?.element) counts[w.def.element] = (counts[w.def.element] || 0) + 1;
    const routes = [];
    let evolvedDone = 0, evolvedTotal = 0, fusedDone = 0, fusedTotal = 0;
    for (const [isUnion, recipes] of [[false, EVOLUTION_RECIPES], [true, UNION_RECIPES]]) {
        for (const [id, recipe] of Object.entries(recipes)) {
            const primary = carried.find(w => w.id === id);
            const secondary = isUnion ? carried.find(w => w.id === recipe.requireWeapon) : null;
            const passive = !isUnion && (p.passives || []).some(item => item.id === recipe.requirePassive);
            const complete = isUnion ? carried.some(w => w.id === recipe.resultId) : !!primary?.evolved;
            const everCrafted = complete || isRecipeCrafted(game.meta, recipe);
            if (isUnion) { fusedTotal++; if (everCrafted) fusedDone++; }
            else { evolvedTotal++; if (everCrafted) evolvedDone++; }
            const level = primary?.level || 0, max = weapons[id].maxLevel;
            const secondaryMax = isUnion ? weapons[recipe.requireWeapon].maxLevel : 0;
            const progress = getEvolutionProgress(id, isUnion, p, game);
            const materials = level >= max && (isUnion ? (secondary?.level || 0) >= secondaryMax : passive);
            routes.push({ id, isUnion, recipe, complete, everCrafted, level, max, passive, secondaryLevel: secondary?.level || 0,
                secondaryMax, relevant: !!primary || !!secondary, progress,
                ready: !complete && materials && progress.unlocked });
        }
    }
    return {
        routes,
        collection: { evolvedDone, evolvedTotal, fusedDone, fusedTotal },
        resonances: Object.entries(RESONANCES).map(([element, bonuses]) => ({
            element, count: counts[element] || 0, tier: Math.min(3, (counts[element] || 0) >= 2 ? counts[element] : 0), bonuses,
        })),
        reactions: SYNERGY_RULES.map(rule => ({ ...rule, available: rule.elements.every(el => counts[el] > 0) })),
    };
}

function suggestNextRun(game) {
    const snap = progression(game);
    const curChar = game.player?.characterId || '';
    const uncrafted = snap.routes.filter(r => r.isUnion && !r.everCrafted);
    const pool = uncrafted.length ? uncrafted : snap.routes.filter(r => r.isUnion);
    if (!pool.length) return null;
    // Prefer a fusion whose starter hero differs from the just-finished run
    const ranked = pool.map(r => {
        const guide = FUSION_STARTER_GUIDE.find(g => g.fusionId === r.id) || FUSION_STARTER_GUIDE[0];
        const char = CHARACTERS[guide.charId];
        const diffHero = guide.charId !== curChar ? 2 : 0;
        const starterMatch = char && (char.startWeapon === r.id || char.startWeapon === r.recipe.requireWeapon) ? 1 : 0;
        return { r, guide, score: diffHero + starterMatch };
    }).sort((a, b) => b.score - a.score);
    const pick = ranked[0];
    return {
        fusionId: pick.r.id,
        resultId: pick.r.recipe.resultId,
        requireWeapon: pick.r.recipe.requireWeapon,
        charId: pick.guide.charId,
        patronId: pick.guide.patronId,
        style: pick.guide.style,
        uncrafted: !pick.r.everCrafted,
    };
}

module.exports = {
    progression,
    suggestNextRun,
    RESONANCES,
    fusionPlan: FG.fusionPlan,
    feasibleFusions: FG.feasibleFusions,
    setPreferredFusion: FG.setPreferredFusion,
};
