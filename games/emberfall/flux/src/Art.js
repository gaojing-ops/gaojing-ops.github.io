// Shared native art, matching the first courtyard. Gameplay IDs remain unchanged.
const Facets=require('./FacetedArt');
const Vfx=require('./SpellVfx');
const RP=require('./RunPresentation');
module.exports={...Facets,...require('./BattleArt'),...require('./NightMagic'),...require('./WeaponArt'),drawImpact:Vfx.drawImpact,drawDeathShatter:Vfx.drawDeathShatter,runPresentation:RP,HEROES:Object.keys(Facets.HEROES),MONSTERS:Object.keys(Facets.MONSTERS)};
