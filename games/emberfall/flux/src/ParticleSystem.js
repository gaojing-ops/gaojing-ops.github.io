const { fastSin, fastCos } = require('./MathLUT');
const { drawImpact, drawDeathShatter } = require('./SpellVfx');
// ─── 粒子特效系统 ──────────────────────────
// 轻量级粒子系统，用于爆炸、命中、收集等效果

class ParticleSystem {
    constructor() {
        this.particles = [];
        this.maxParticles = 80; // 性能保护：最大粒子数
        this.feedback = [];
        this.deathShatters = [];
        this._fxSeq = 1;
        this._lastCritTime = -1;
    }

    /** 发射粒子 */
    emit(x, y, config) {
        // 性能保护：粒子数量上限
        if (this.particles.length >= this.maxParticles) return;

        const count = Math.min(config.count || 8, this.maxParticles - this.particles.length);
        for (let i = 0; i < count; i++) {
            const angle = config.angle !== undefined
                ? config.angle + (Math.random() - 0.5) * (config.spread || Math.PI * 2)
                : Math.random() * Math.PI * 2;
            const speed = (config.speed || 100) * (0.5 + Math.random() * 0.5);

            this.particles.push({
                x, y,
                vx: fastCos(angle) * speed,
                vy: fastSin(angle) * speed,
                life: config.life || 0.5,
                maxLife: config.life || 0.5,
                size: config.size || 2,
                sizeEnd: config.sizeEnd || 0,
                color: config.color || '#ffcc00',
                gravity: config.gravity || 0,
                friction: config.friction || 0.98,
            });
        }
    }

    /** 敌人死亡爆炸 */
    enemyDeath(x, y, color) {
        this.emit(x, y, {
            count: 4, speed: 150, life: 0.25,
            size: 2.5, sizeEnd: 0, color,
        });
    }

    /** 命中火花 */
    hitSpark(x, y, color) {
        if (this.particles.length > 20) return;
        this.emit(x, y, {
            count: 1, speed: 60, life: 0.08,
            size: 1.5, sizeEnd: 0, color,
        });
        this._feedback(x, y, color, 'hit');
    }

    /** 终极武器命中特效（优化：减少粒子数） */
    evolvedHit(x, y, color) {
        if (this.particles.length > 50) return;
        this.emit(x, y, {
            count: 3, speed: 150, life: 0.2,
            size: 2.5, sizeEnd: 0, color,
        });
        // 核心爆发
        this.emit(x, y, {
            count: 1, speed: 80, life: 0.12,
            size: 2, sizeEnd: 0, color: '#ffffff',
        });
        this._feedback(x, y, color, 'evolved');
    }

    /** 冰冻命中 */
    freezeHit(x, y) {
        if (this.particles.length > 40) return;
        this.emit(x, y, {
            count: 3, speed: 100, life: 0.2,
            size: 2, sizeEnd: 0, color: '#88ddff',
        });
        this._feedback(x, y, '#88ddff', 'frost');
    }

    /** 毒素命中 */
    poisonHit(x, y) {
        if (this.particles.length > 40) return;
        this.emit(x, y, {
            count: 3, speed: 40, life: 0.3,
            size: 3, sizeEnd: 1, color: '#88ff00',
            gravity: -20,
        });
        this._feedback(x, y, '#88ff00', 'grove');
    }

    /** 宝石收集 */
    gemCollect(x, y) {
        this.emit(x, y, {
            count: 2, speed: 40, life: 0.15,
            size: 1.5, sizeEnd: 0, color: '#aaff44',
        });
    }

    /** Boss 死亡大爆炸 */
    bossExplosion(x, y, color) {
        this.emit(x, y, {
            count: 12, speed: 250, life: 0.5,
            size: 4, sizeEnd: 1, color,
        });
        this.emit(x, y, {
            count: 6, speed: 80, life: 0.6,
            size: 2, sizeEnd: 0, color: '#ffffff',
        });
    }

    /** 升级闪光 */
    levelUp(x, y) {
        this.emit(x, y, {
            count: 8, speed: 200, life: 0.4,
            size: 2, sizeEnd: 0, color: '#ffcc00',
        });
        this.emit(x, y, {
            count: 4, speed: 120, life: 0.5,
            size: 2, sizeEnd: 0, color: '#ffffff',
        });
    }

    /** 暴击/重击定向切痕（真实暴击 85ms 频控，非暴击重击 150ms 频控，零 Math.random） */
    critSlash(x, y, dirX = 1, dirY = 0, color = '#e3b664', nowSec = 0, isTrueCrit = false) {
        const minGap = isTrueCrit ? 0.085 : 0.15;
        if (nowSec > 0 && nowSec - this._lastCritTime < minGap) return false;
        this._lastCritTime = nowSec;
        if (this.feedback.length >= 28) this.feedback.shift();
        this.feedback.push({ x, y, color, kind: 'crit', isCrit: true, dirX, dirY, seed: this._fxSeq++, age: 0, life: 0.16 });
        return true;
    }

    /** 怪物死亡切面崩解（独立轻量视觉记录，零 Math.random） */
    deathShatter(x, y, dirX = 0, dirY = 0, main = '#7c8191', light = '#d2ddbc', radius = 12, isElite = false) {
        if (this.deathShatters.length >= 18) {
            if (!isElite) return;
            this.deathShatters.shift();
        }
        this.deathShatters.push({
            x, y, dirX, dirY, hasDir: dirX !== 0 || dirY !== 0,
            main, light, radius, isElite,
            seed: this._fxSeq++, age: 0, life: isElite ? 0.24 : 0.18,
        });
    }

    _feedback(x, y, color, kind, dirX, dirY) {
        if (this.feedback.length >= 24) return;
        const last = this.feedback[this.feedback.length - 1];
        if (last && last.age < .06 && Math.hypot(x - last.x, y - last.y) < 14) return;
        this.feedback.push({ x, y, color, kind, dirX, dirY, seed: this._fxSeq++, age: 0, life: .26 });
    }

    update(dt) {
        let visible = 0;
        for (const fx of this.feedback) if ((fx.age += dt) < fx.life) this.feedback[visible++] = fx;
        this.feedback.length = visible;
        let shatters = 0;
        for (const fx of this.deathShatters) if ((fx.age += dt) < fx.life) this.deathShatters[shatters++] = fx;
        this.deathShatters.length = shatters;
        // 原地更新，避免创建新数组
        let alive = 0;
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            const _f = 1 - (1 - p.friction) * dt * 60; // 线性近似替代 Math.pow，误差<0.2%
            p.vx *= _f;
            p.vy *= _f;
            p.vy += p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life -= dt;
            if (p.life > 0) {
                this.particles[alive++] = p;
            }
        }
        this.particles.length = alive;
    }

    draw(ctx, detail = true) {
        for (let i = 0; i < this.deathShatters.length; i++) {
            drawDeathShatter(ctx, this.deathShatters[i], detail);
        }
        for (let i = Math.max(0, this.feedback.length - (detail ? 24 : 12)); i < this.feedback.length; i++) {
            drawImpact(ctx, this.feedback[i], detail);
        }
        ctx.save();
        ctx.globalCompositeOperation = 'lighter'; // 💥 让特效叠加发亮，有更强视觉冲击
        for (const p of this.particles) {
            const t = p.life / p.maxLife;
            const size = p.sizeEnd + (p.size - p.sizeEnd) * t;
            ctx.globalAlpha = t;
            ctx.fillStyle = p.color;
            ctx.beginPath();

            // 如果速度足够大，画成拉长火花状，而不是圆形
            const speedSq = p.vx * p.vx + p.vy * p.vy;
            if (speedSq > 10000 && p.color !== '#ffffff') { // 速度 > 100
                const angle = Math.atan2(p.vy, p.vx);
                const stretch = Math.min(size * 3, Math.sqrt(speedSq) * 0.05); // 根据速度拉伸
                ctx.ellipse(p.x, p.y, stretch, size * 0.6, angle, 0, Math.PI * 2);
            } else {
                ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
            }
            ctx.fill();
        }
        ctx.restore();
    }
}

module.exports = ParticleSystem;
