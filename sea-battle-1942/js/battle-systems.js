/* ============================================================
 * 二战太平洋战区海战裁判引擎 —— 增强战斗系统
 * 覆盖：敌舰AI自动反击 / 完整夜战探照灯战术 / 损伤部位效果 /
 *       战役任务链 / 战斗回放与统计
 *
 * 依赖 game.html 提供的全局：gameState, addLog, updateBattleInfo,
 * renderShipStatus, getDistanceBand
 * 纯原生 JavaScript，无任何外部依赖，注释与文案均为简体中文。
 * ============================================================ */

(function () {
    'use strict';

    /* ==================== 数据定义 ==================== */

    // 美军敌舰编队（原型：第一次所罗门海战，诺里斯少将第6巡洋舰分队）
    const ENEMY_SHIPS = [
        {
            id: 'minneapolis', name: '明尼阿波利斯号', code: 'CA-36',
            type: '新奥尔良级重巡', hp: 125, maxHp: 125, armor: 127,
            fireControl: '优秀', fireControlMod: 2, isFlagship: true, sunk: false
        },
        {
            id: 'neworleans', name: '新奥尔良号', code: 'CA-32',
            type: '新奥尔良级重巡', hp: 120, maxHp: 120, armor: 127,
            fireControl: '良好', fireControlMod: 1, isFlagship: false, sunk: false
        },
        {
            id: 'astoria', name: '阿斯托利亚号', code: 'CA-34',
            type: '新奥尔良级重巡', hp: 115, maxHp: 115, armor: 127,
            fireControl: '良好', fireControlMod: 1, isFlagship: false, sunk: false
        },
        {
            id: 'quincy', name: '昆西号', code: 'CA-39',
            type: '新奥尔良级重巡', hp: 118, maxHp: 118, armor: 127,
            fireControl: '良好', fireControlMod: 1, isFlagship: false, sunk: false
        },
        {
            id: 'chicago', name: '芝加哥号', code: 'CA-29',
            type: '诺福克级重巡', hp: 108, maxHp: 108, armor: 76,
            fireControl: '普通', fireControlMod: 0, isFlagship: false, sunk: false
        }
    ];

    // 损伤部位效果表：每个部位命中后产生的具体效果
    const DAMAGE_EFFECTS = {
        '水线': {
            desc: '舰体进水，航速下降',
            apply: function (ship) {
                ship.flooding = (ship.flooding || 0) + 1;
                ship.speedPenalty = (ship.speedPenalty || 0) + 2;
                return `舰体进水，航速 -2 节（累计进水 ${ship.flooding} 处）`;
            },
            isFatal: function (ship) { return ship.flooding >= 3; },
            fatalText: '进水失控，舰体丧失浮力，本舰沉没！'
        },
        '炮塔': {
            desc: '主炮塔受损，攻击效率下降',
            apply: function (ship) {
                ship.gunPenalty = (ship.gunPenalty || 0) + 1;
                return `主炮塔受损，主炮判定 -1（累计 ${ship.gunPenalty} 座失效）`;
            },
            isFatal: function (ship) { return ship.gunPenalty >= 3; },
            fatalText: '主炮系统全部瘫痪，无法再射击！'
        },
        '火控': {
            desc: '火控系统损坏，命中率下降',
            apply: function (ship) {
                ship.fireControlPenalty = (ship.fireControlPenalty || 0) + 1;
                return `火控系统受损，火控判定 -${ship.fireControlPenalty}`;
            },
            isFatal: function (ship) { return ship.fireControlPenalty >= 3; },
            fatalText: '火控系统彻底失效，主炮只能盲目射击！'
        },
        '舵机': {
            desc: '舵机卡死，失去机动能力',
            apply: function (ship) {
                ship.rudderDamaged = true;
                ship.canManeuver = false;
                return '舵机卡死，无法改变航向与紧急机动！';
            },
            isFatal: function () { return false; },
            fatalText: ''
        },
        '弹药库': {
            desc: '弹药库殉爆，灾难性损伤',
            apply: function (ship) {
                ship.ammoExplosion = true;
                return '弹药库被击中，剧烈殉爆撕裂舰体！';
            },
            isFatal: function () { return true; },
            fatalText: '弹药库殉爆，本舰当场沉没！'
        },
        '引擎': {
            desc: '引擎受损，航速大幅下降甚至停转',
            apply: function (ship) {
                ship.engineDamage = (ship.engineDamage || 0) + 1;
                ship.speedPenalty = (ship.speedPenalty || 0) + 5;
                if (ship.engineDamage >= 2) {
                    ship.engineStopped = true;
                    ship.canManeuver = false;
                    return `引擎停转，航速归零（累计受损 ${ship.engineDamage} 次）！`;
                }
                return `引擎受损，航速 -5 节（累计受损 ${ship.engineDamage} 次）`;
            },
            isFatal: function () { return false; },
            fatalText: ''
        }
    };

    // 战役任务链：按第一次所罗门海战背景设计
    const MISSIONS = [
        { id: 'contact', name: '雷达接触', desc: '确认美军舰队位置', target: 1, progress: 0, done: false },
        { id: 'firstSalvo', name: '首轮齐射', desc: '主炮命中敌舰 1 次', target: 1, progress: 0, done: false },
        { id: 'torpedoKill', name: '雷击战果', desc: '用鱼雷击沉 1 艘敌舰', target: 1, progress: 0, done: false },
        { id: 'flagship', name: '旗舰对决', desc: '击沉旗舰明尼阿波利斯号', target: 1, progress: 0, done: false },
        { id: 'legend', name: '铁底湾传说', desc: '击沉 3 艘敌舰并存活', target: 3, progress: 0, done: false }
    ];

    const BODY_PARTS = ['水线', '炮塔', '火控', '舵机', '弹药库', '引擎'];

    /* ==================== 运行状态 ==================== */

    let state = {
        initialized: false,
        enemyShips: [],
        missions: [],
        searchLight: false,
        searchLightTicks: 0,
        tickCount: 0,
        lastEnemyAttackTick: -3,
        gameOver: false,
        stats: {
            mainGunFired: 0, mainGunHits: 0,
            torpedoFired: 0, torpedoHits: 0,
            damageDealt: 0, damageTaken: 0,
            shipsSunk: 0, enemyShotsFired: 0,
            startClock: '01:35'
        },
        replay: []
    };

    /* ==================== 工具函数 ==================== */

    function d6() { return Math.floor(Math.random() * 6) + 1; }
    function roll2d6() { return d6() + d6(); }
    function clock() { return gameState.time; }
    function aliveEnemies() { return state.enemyShips.filter(function (s) { return !s.sunk; }); }
    function signed(n) { return n >= 0 ? '+' + n : String(n); }

    // 距离带修正（与主程序一致）
    function distanceModifier() {
        switch (gameState.distanceBand) {
            case '接舷': return 4;
            case '近': return 2;
            case '中': return 0;
            case '远': return -2;
            case '极远': return -4;
            default: return 0;
        }
    }

    // 写日志（转调主程序）
    function log(msg, type) { addLog(msg, type || 'info'); }

    // 记录回放事件
    function record(type, text, detail) {
        state.replay.push({ time: clock(), type: type, text: text, detail: detail || '' });
    }

    /* ==================== 战役任务系统 ==================== */

    function updateMission(id, amount) {
        const m = state.missions.find(function (x) { return x.id === id; });
        if (!m || m.done) return;
        m.progress = Math.min(m.target, m.progress + (amount || 1));
        if (m.progress >= m.target) {
            m.done = true;
            log('★ 任务完成：' + m.name + ' —— ' + m.desc, 'success');
            record('任务', '完成任务：' + m.name);
        }
        renderMissions();
    }

    function renderMissions() {
        const box = document.getElementById('bs-missions');
        if (!box) return;
        box.innerHTML = state.missions.map(function (m) {
            const pct = Math.round(m.progress / m.target * 100);
            const cls = m.done ? 'bs-mission-done' : '';
            return '<div class="bs-mission ' + cls + '">' +
                '<div class="bs-mission-head">' +
                    '<span class="bs-mission-name">' + (m.done ? '✔ ' : '▸ ') + m.name + '</span>' +
                    '<span class="bs-mission-prog">' + m.progress + '/' + m.target + '</span>' +
                '</div>' +
                '<div class="bs-mission-desc">' + m.desc + '</div>' +
                '<div class="bs-mission-bar"><div class="bs-mission-fill" style="width:' + pct + '%"></div></div>' +
            '</div>';
        }).join('');
    }

    /* ==================== 战斗统计系统 ==================== */

    function renderStats() {
        const box = document.getElementById('bs-stats-body');
        if (!box) return;
        const s = state.stats;
        const rate = function (hit, fired) { return fired ? Math.round(hit / fired * 100) + '%' : '—'; };
        const rows = [
            ['主炮发射 / 命中', s.mainGunFired + ' / ' + s.mainGunHits + '（命中率 ' + rate(s.mainGunHits, s.mainGunFired) + '）'],
            ['鱼雷发射 / 命中', s.torpedoFired + ' / ' + s.torpedoHits + '（命中率 ' + rate(s.torpedoHits, s.torpedoFired) + '）'],
            ['击穿敌舰装甲', s.damageDealt + ' 次'],
            ['本舰被击穿', s.damageTaken + ' 次'],
            ['击沉敌舰', s.shipsSunk + ' 艘'],
            ['敌舰射击次数', s.enemyShotsFired + ' 次'],
            ['战斗时长', '自 ' + s.startClock + ' 起']
        ];
        box.innerHTML = rows.map(function (r) {
            return '<div class="bs-stat-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
        }).join('');
    }

    function showStats() {
        renderStats();
        document.getElementById('bs-stats-modal').classList.add('show');
    }

    /* ==================== 战斗回放系统 ==================== */

    function renderReplay() {
        const box = document.getElementById('bs-replay-body');
        if (!box) return;
        if (!state.replay.length) {
            box.innerHTML = '<div class="bs-replay-empty">暂无战斗记录</div>';
            return;
        }
        box.innerHTML = state.replay.map(function (e, i) {
            return '<div class="bs-replay-entry bs-replay-' + e.type + '">' +
                '<span class="bs-replay-time">' + String(i + 1).padStart(2, '0') + ' [' + e.time + ']</span>' +
                '<span class="bs-replay-text">' + e.text + '</span>' +
                (e.detail ? '<div class="bs-replay-detail">' + e.detail + '</div>' : '') +
            '</div>';
        }).join('');
    }

    function showReplay() {
        renderReplay();
        document.getElementById('bs-replay-modal').classList.add('show');
    }

    /* ==================== 损伤部位效果系统 ==================== */

    // 对玩家本舰施加损伤
    function applyDamageToPlayer(location, amount, isTorpedo) {
        const ship = gameState.ship;
        if (!ship || state.gameOver) return;

        // 鱼雷绕过装甲，主炮按装甲判定穿透
        let penetrates = true;
        if (!isTorpedo) {
            const penetrateChance = Math.max(0.2, 0.85 - ship.armor / 400);
            penetrates = Math.random() < penetrateChance;
        }

        if (!penetrates) {
            log('装甲成功抵御攻击，' + location + '未受贯穿伤害', 'success');
            record('受击', '装甲抵御攻击（' + location + '）');
            return;
        }

        ship.currentHP = Math.max(0, ship.currentHP - amount);
        state.stats.damageTaken += 1; // 记录击穿次数，不暴露数值
        const effect = DAMAGE_EFFECTS[location];
        const effectText = effect.apply(ship);

        log('本舰' + location + '被击穿！', 'danger');
        log('损伤效果：' + effectText, 'warning');
        record('受击', '本舰' + location + '被击穿', effectText);

        // 灾难性损伤：直接沉没
        if (effect.isFatal(ship)) {
            log(effect.fatalText, 'danger');
            record('沉没', effect.fatalText);
            endGame(false);
            return;
        }

        if (ship.currentHP <= 0) {
            log('本舰沉没！战斗失败', 'danger');
            record('沉没', '本舰被击沉');
            endGame(false);
            return;
        }

        // 同步到主界面：应用航速惩罚后的实际显示
        const actualSpeed = Math.max(0, ship.speed - (ship.speedPenalty || 0));
        ship.displaySpeed = actualSpeed;
        renderShipStatus();
        renderCondition();
    }

    // 对敌舰施加损伤
    function applyDamageToEnemy(enemy, location, amount, isTorpedo) {
        if (enemy.sunk) return;

        let penetrates = true;
        if (!isTorpedo) {
            const penetrateChance = Math.max(0.2, 0.85 - enemy.armor / 400);
            penetrates = Math.random() < penetrateChance;
        }

        if (!penetrates) {
            log(enemy.name + '装甲抵御了攻击（' + location + '）', 'success');
            record('攻击', enemy.name + '装甲抵御攻击');
            return;
        }

        enemy.hp = Math.max(0, enemy.hp - amount);
        state.stats.damageDealt += 1; // 记录击穿次数，不暴露数值
        // 记录被穿透的部位（无血量设定下用部位破损表达损伤）
        enemy.hitParts.push(location);
        log('命中 ' + enemy.name + ' 的' + location + '，装甲击穿！', 'success');
        record('攻击', '命中 ' + enemy.name + ' ' + location + '，装甲击穿');

        if (enemy.hp <= 0) {
            enemy.sunk = true;
            state.stats.shipsSunk += 1;
            log('★ ' + enemy.name + ' 被击沉！', 'success');
            record('击沉', '击沉 ' + enemy.name + '（' + enemy.code + '）');
            updateMission('legend', 1);
            if (enemy.isFlagship) updateMission('flagship', 1);
            if (isTorpedo) updateMission('torpedoKill', 1);
            if (!aliveEnemies().length) endGame(true);
        }
        renderEnemyFleet();
    }

    // 玩家攻击命中后的统一入口
    function onPlayerHit(attackType, degree) {
        const isTorpedo = attackType === 'torpedo';
        const alive = aliveEnemies();
        if (!alive.length) return;

        // 选择目标：优先未沉没舰，鱼雷优先打旗舰
        let target;
        if (isTorpedo) {
            target = alive.find(function (s) { return s.isFlagship; }) || alive[0];
        } else {
            target = alive[Math.floor(Math.random() * alive.length)];
        }

        const location = BODY_PARTS[d6() - 1];
        const baseDamage = isTorpedo ? 40 : 14;
        const bonus = degree >= 2 ? (isTorpedo ? 20 : 12) : 0;
        const damage = baseDamage + bonus + Math.floor(Math.random() * 8);

        log('—— 损伤判定 —— ' + target.name + ' / ' + location, 'info');
        applyDamageToEnemy(target, location, damage, isTorpedo);

        if (isTorpedo) {
            state.stats.torpedoHits += 1;
        } else {
            state.stats.mainGunHits += 1;
            updateMission('firstSalvo', 1);
        }
    }

    // 玩家发起攻击（用于统计发射数）
    function onPlayerAttack(attackType) {
        if (attackType === 'torpedo') state.stats.torpedoFired += 1;
        else state.stats.mainGunFired += 1;
    }

    /* ==================== 完整夜战机制 ==================== */

    // 玩家攻击的夜战修正
    function getPlayerAttackMod(attackType) {
        if (attackType === 'torpedo') {
            // 九三式酸素鱼雷隐蔽性极高，夜色掩护下命中率不受夜战惩罚
            return 0;
        }
        // 主炮：未开探照灯 -4；开灯 +4
        return state.searchLight ? 4 : -4;
    }

    // 切换探照灯
    function toggleSearchLight() {
        if (state.gameOver) return;
        state.searchLight = !state.searchLight;
        if (state.searchLight) {
            state.searchLightTicks = 0;
            log('探照灯开启！照明敌舰，我方主炮命中 +4', 'warning');
            log('警告：本舰暴露位置，敌方命中率 +4 且将优先攻击本舰！', 'danger');
            record('夜战', '开启探照灯（我方+4 / 敌方+4）');
        } else {
            log('探照灯关闭，本舰重新隐入夜色（我方主炮 -4）', 'info');
            record('夜战', '关闭探照灯');
        }
        renderCondition();
    }

    /* ==================== 敌舰AI系统 ==================== */

    // 敌舰反击
    function enemyAttack(enemy) {
        if (enemy.sunk || state.gameOver) return;
        state.stats.enemyShotsFired += 1;

        const roll = roll2d6();
        const distMod = distanceModifier();
        const fcMod = enemy.fireControlMod;
        // 夜战：玩家开灯时敌方 +4，否则敌方 -4（无法有效瞄准）
        const nightMod = state.searchLight ? 4 : -4;
        const total = roll + distMod + fcMod + nightMod;

        log(enemy.name + ' 齐射！掷骰 ' + roll + signed(distMod) + '(距离)' +
            signed(fcMod) + '(火控)' + signed(nightMod) + '(夜战) = ' + total, 'warning');
        record('敌击', enemy.name + ' 开火，判定 ' + total);

        if (total >= 10) {
            log('敌舰大成功！命中本舰！', 'danger');
            applyDamageToPlayer(BODY_PARTS[d6() - 1], 20 + Math.floor(Math.random() * 12), false);
        } else if (total >= 7) {
            log('敌舰命中本舰！', 'danger');
            applyDamageToPlayer(BODY_PARTS[d6() - 1], 10 + Math.floor(Math.random() * 10), false);
        } else {
            log('敌舰射击未命中，炮弹掠过海面', 'info');
        }
    }

    // 每个游戏循环调用：敌舰AI决策
    function onTick() {
        if (state.gameOver || !state.initialized) return;
        state.tickCount += 1;

        // 探照灯持续照射消耗
        if (state.searchLight) {
            state.searchLightTicks += 1;
            if (state.searchLightTicks % 6 === 0) {
                log('探照灯持续照射，燃油消耗增加', 'warning');
            }
        }

        // 首次接触任务
        if (state.tickCount === 1) updateMission('contact', 1);

        // 敌舰反击判定：每 2 个 tick 有机会开火，概率随存活敌舰数上升
        const alive = aliveEnemies();
        if (!alive.length) return;
        if (state.tickCount - state.lastEnemyAttackTick < 2) return;

        const aggression = Math.min(0.85, 0.25 + alive.length * 0.1);
        if (Math.random() < aggression) {
            state.lastEnemyAttackTick = state.tickCount;
            // 随机挑一艘存活敌舰开火
            const attacker = alive[Math.floor(Math.random() * alive.length)];
            enemyAttack(attacker);
        }
    }

    /* ==================== UI 渲染 ==================== */

    // 由内部耐久换算为敌舰状态等级（不暴露任何数值）
    function enemyCondition(e) {
        if (e.sunk) return { text: '已击沉', cls: 'bs-cond-sunk' };
        const ratio = e.hp / e.maxHp;
        if (ratio > 0.75) return { text: '完好', cls: '' };
        if (ratio > 0.5) return { text: '轻度受损', cls: '' };
        if (ratio > 0.25) return { text: '中度受损', cls: 'bs-cond-warn' };
        return { text: '重度受损', cls: 'bs-cond-danger' };
    }

    // 渲染敌舰编队（无血量：状态等级 + 被击穿部位）
    function renderEnemyFleet() {
        const box = document.getElementById('bs-enemy-fleet');
        if (!box) return;
        box.innerHTML = state.enemyShips.map(function (e) {
            const cond = enemyCondition(e);
            const flag = e.isFlagship ? ' <span class="bs-flag">旗舰</span>' : '';
            // 统计重复部位，显示为「部位 ×N」
            const partCount = {};
            e.hitParts.forEach(function (p) { partCount[p] = (partCount[p] || 0) + 1; });
            const parts = Object.keys(partCount).map(function (p) {
                return partCount[p] > 1 ? p + '×' + partCount[p] : p;
            });
            const partText = parts.length ? '破损：' + parts.join('、') : '舰体完好';
            return '<div class="bs-enemy-row ' + (e.sunk ? 'bs-enemy-sunk' : '') + '">' +
                '<div class="bs-enemy-line">' +
                    '<span class="bs-enemy-name">' + e.name + flag + '</span>' +
                    '<span class="bs-enemy-hp ' + cond.cls + '">' + cond.text + '</span>' +
                '</div>' +
                '<div class="bs-enemy-meta">' + e.code + ' · ' + e.type + ' · 装甲 ' + e.armor + 'mm</div>' +
                '<div class="bs-enemy-parts">' + partText + '</div>' +
            '</div>';
        }).join('');
    }

    // 渲染本舰损伤状态与夜战状态
    function renderCondition() {
        const box = document.getElementById('bs-condition');
        if (!box || !gameState.ship) return;
        const ship = gameState.ship;
        const tags = [];
        if (state.searchLight) tags.push('<span class="bs-tag bs-tag-warn">探照灯开启</span>');
        else tags.push('<span class="bs-tag bs-tag-dim">夜色隐蔽</span>');
        if (ship.flooding) tags.push('<span class="bs-tag bs-tag-danger">进水 ×' + ship.flooding + '</span>');
        if (ship.gunPenalty) tags.push('<span class="bs-tag bs-tag-danger">主炮 -' + ship.gunPenalty + '</span>');
        if (ship.fireControlPenalty) tags.push('<span class="bs-tag bs-tag-danger">火控 -' + ship.fireControlPenalty + '</span>');
        if (ship.rudderDamaged) tags.push('<span class="bs-tag bs-tag-danger">舵机卡死</span>');
        if (ship.engineStopped) tags.push('<span class="bs-tag bs-tag-danger">引擎停转</span>');
        else if (ship.engineDamage) tags.push('<span class="bs-tag bs-tag-danger">引擎受损 ×' + ship.engineDamage + '</span>');
        if (ship.ammoExplosion) tags.push('<span class="bs-tag bs-tag-danger">弹药库殉爆</span>');
        box.innerHTML = tags.join('');
    }

    // 结束战斗
    function endGame(victory) {
        if (state.gameOver) return;
        state.gameOver = true;
        const msg = victory ? '战斗胜利！敌军舰队已被摧毁' : '战斗失败！本舰沉没';
        log('=== ' + msg + ' ===', victory ? 'success' : 'danger');
        record('结局', msg);
        showStats();
    }

    /* ==================== 注入样式与面板 ==================== */

    function injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            .bs-panel-title{font-size:13px;font-weight:bold;color:var(--accent-yellow);padding:8px 0;border-bottom:1px solid var(--border-color);letter-spacing:1px;margin-top:8px}
            .bs-enemy-row{padding:8px 0;border-bottom:1px solid rgba(255,71,87,.12)}
            .bs-enemy-sunk{opacity:.35}
            .bs-enemy-line{display:flex;justify-content:space-between;font-size:13px}
            .bs-enemy-name{color:var(--text-primary)}
            .bs-flag{color:var(--accent-yellow);font-size:11px;border:1px solid var(--accent-yellow);padding:0 4px;border-radius:2px}
            .bs-enemy-hp{font-weight:bold;color:var(--text-primary)}
            .bs-enemy-hp.bs-cond-warn{color:var(--accent-yellow)}
            .bs-enemy-hp.bs-cond-danger{color:var(--accent-red)}
            .bs-enemy-hp.bs-cond-sunk{color:var(--text-secondary)}
            .bs-enemy-meta{font-size:11px;color:var(--text-secondary);margin:3px 0}
            .bs-enemy-parts{font-size:11px;color:var(--accent-red);margin-top:2px}
            .bs-mission{padding:6px 0;border-bottom:1px solid rgba(255,165,2,.12)}
            .bs-mission-done{opacity:.6}
            .bs-mission-head{display:flex;justify-content:space-between;font-size:12px}
            .bs-mission-done .bs-mission-name{color:var(--accent-green)}
            .bs-mission-name{color:var(--text-primary)}
            .bs-mission-prog{color:var(--accent-yellow)}
            .bs-mission-desc{font-size:11px;color:var(--text-secondary);margin:2px 0}
            .bs-mission-bar{height:3px;background:rgba(0,0,0,.5);border-radius:2px;overflow:hidden}
            .bs-mission-fill{height:100%;background:var(--accent-yellow);transition:width .4s}
            .bs-mission-done .bs-mission-fill{background:var(--accent-green)}
            .bs-condition{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
            .bs-tag{font-size:11px;padding:2px 6px;border-radius:3px;border:1px solid}
            .bs-tag-dim{color:var(--text-secondary);border-color:rgba(136,136,170,.4)}
            .bs-tag-warn{color:var(--accent-yellow);border-color:var(--accent-yellow)}
            .bs-tag-danger{color:var(--accent-red);border-color:var(--accent-red)}
            .bs-toolbar-btn{padding:8px 14px;font-size:13px;background:rgba(255,165,2,.1);border:1px solid var(--accent-yellow);color:var(--accent-yellow);border-radius:4px;cursor:pointer}
            .bs-toolbar-btn:hover{background:rgba(255,165,2,.2)}
            .bs-modal{position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.85);display:none;justify-content:center;align-items:center;z-index:1100}
            .bs-modal.show{display:flex}
            .bs-modal-box{background:var(--bg-panel);border:1px solid var(--border-color);border-radius:8px;width:min(680px,90vw);max-height:80vh;display:flex;flex-direction:column}
            .bs-modal-head{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid var(--border-color);font-size:16px;font-weight:bold;color:var(--accent-blue)}
            .bs-modal-close{cursor:pointer;color:var(--text-secondary);font-size:22px;line-height:1}
            .bs-modal-close:hover{color:var(--accent-red)}
            .bs-modal-body{padding:16px 20px;overflow-y:auto}
            .bs-stat-row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid rgba(74,158,255,.1);font-size:14px}
            .bs-stat-row b{color:var(--accent-blue)}
            .bs-replay-entry{padding:8px 0;border-bottom:1px solid rgba(74,158,255,.1);font-size:13px}
            .bs-replay-time{color:var(--accent-green);margin-right:10px}
            .bs-replay-detail{font-size:12px;color:var(--text-secondary);margin-top:3px;padding-left:60px}
            .bs-replay-击沉 .bs-replay-text,.bs-replay-沉没 .bs-replay-text{color:var(--accent-yellow)}
            .bs-replay-empty{color:var(--text-secondary);text-align:center;padding:40px 0}
        `;
        document.head.appendChild(style);
    }

    function buildPanels() {
        // 左侧：敌舰编队 + 本舰损伤状态
        const left = document.querySelector('.ship-status');
        if (left) {
            const enemyBlock = document.createElement('div');
            enemyBlock.innerHTML = '<div class="bs-panel-title">敌舰编队（美军）</div><div id="bs-enemy-fleet"></div>';
            left.appendChild(enemyBlock);
            const condBlock = document.createElement('div');
            condBlock.innerHTML = '<div class="bs-panel-title">夜战 / 损伤状态</div><div class="bs-condition" id="bs-condition"></div>';
            left.appendChild(condBlock);
        }

        // 右侧：战役任务
        const right = document.querySelector('.command-panel');
        if (right) {
            const missionBlock = document.createElement('div');
            missionBlock.innerHTML = '<div class="bs-panel-title">战役任务</div><div id="bs-missions"></div>';
            right.insertBefore(missionBlock, right.querySelector('.panel-title[style]') || null);
        }

        // 头部：统计 / 回放按钮
        const headerRight = document.querySelector('.header-right');
        if (headerRight) {
            const toolbar = document.createElement('div');
            toolbar.style.display = 'flex';
            toolbar.style.gap = '8px';
            toolbar.innerHTML =
                '<button class="bs-toolbar-btn" onclick="BattleSystems.showStats()">战斗统计</button>' +
                '<button class="bs-toolbar-btn" onclick="BattleSystems.showReplay()">战斗回放</button>';
            headerRight.insertBefore(toolbar, headerRight.firstChild);
        }

        // 弹窗：统计 / 回放
        const modals = document.createElement('div');
        modals.innerHTML =
            '<div class="bs-modal" id="bs-stats-modal">' +
                '<div class="bs-modal-box">' +
                    '<div class="bs-modal-head"><span>战斗统计</span><span class="bs-modal-close" onclick="this.closest(\'.bs-modal\').classList.remove(\'show\')">×</span></div>' +
                    '<div class="bs-modal-body" id="bs-stats-body"></div>' +
                '</div>' +
            '</div>' +
            '<div class="bs-modal" id="bs-replay-modal">' +
                '<div class="bs-modal-box">' +
                    '<div class="bs-modal-head"><span>战斗回放</span><span class="bs-modal-close" onclick="this.closest(\'.bs-modal\').classList.remove(\'show\')">×</span></div>' +
                    '<div class="bs-modal-body" id="bs-replay-body"></div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modals);
    }

    /* ==================== 初始化 ==================== */

    function init() {
        if (state.initialized) return;
        state.initialized = true;

        // 复制数据，避免污染源定义
        state.enemyShips = ENEMY_SHIPS.map(function (s) {
            const copy = Object.assign({}, s);
            copy.hitParts = []; // 记录被击穿部位（无血量损伤表达）
            return copy;
        });
        state.missions = MISSIONS.map(function (m) { return Object.assign({}, m); });
        state.stats.startClock = clock();

        // 初始化本舰战斗状态字段
        const ship = gameState.ship;
        if (ship) {
            ship.flooding = 0;
            ship.gunPenalty = 0;
            ship.fireControlPenalty = 0;
            ship.engineDamage = 0;
            ship.speedPenalty = 0;
            ship.rudderDamaged = false;
            ship.engineStopped = false;
            ship.ammoExplosion = false;
            ship.canManeuver = true;
        }

        injectStyles();
        buildPanels();
        renderEnemyFleet();
        renderMissions();
        renderCondition();

        log('敌舰编队已确认：美军第6巡洋舰分队，5 艘战舰', 'warning');
        record('开局', '铁底湾夜战开始，遭遇美军舰队');
    }

    /* ==================== 对外接口 ==================== */

    window.BattleSystems = {
        init: init,
        onTick: onTick,
        onPlayerHit: onPlayerHit,
        onPlayerAttack: onPlayerAttack,
        getPlayerAttackMod: getPlayerAttackMod,
        toggleSearchLight: toggleSearchLight,
        showStats: showStats,
        showReplay: showReplay,
        getState: function () { return state; }
    };
})();
