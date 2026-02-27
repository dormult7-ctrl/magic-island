// ============================================================
// ARCANE REALM — game.js  (полная переработка v2)
//
// СТРУКТУРА ФАЙЛА:
//  1. Утилиты
//  2. Particle  — частицы эффектов
//  3. FloatingText — урон/опыт над головой
//  4. Projectile — НОВЫЙ КЛАСС снарядов (игрок и мобы)
//  5. Camera
//  6. GameMap
//  7. Player
//  8. Enemy
//  9. EnemySpawner
// 10. Input     — WASD + Стрелки + Джойстик
// 11. UpgradeSystem
// 12. UI
// 13. MenuManager — управление экранами / пауза
// 14. Game       — главный цикл
// 15. Запуск
// ============================================================

'use strict';

// ============================================================
// 1. УТИЛИТЫ
// ============================================================
const lerp    = (a, b, t) => a + (b - a) * t;
const dist    = (x1,y1,x2,y2) => Math.sqrt((x2-x1)**2 + (y2-y1)**2);
const rand    = (min, max) => Math.random() * (max - min) + min;
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const clamp   = (v, mn, mx) => Math.max(mn, Math.min(mx, v));

// ============================================================
// 2. КЛАСС: Particle (частица визуального эффекта)
// ============================================================
class Particle {
  constructor(x, y, opts = {}) {
    this.x = x; this.y = y;
    this.vx    = opts.vx    ?? rand(-3, 3);
    this.vy    = opts.vy    ?? rand(-3, 3);
    this.life  = 1.0;
    this.decay = opts.decay ?? rand(0.025, 0.055);
    this.size  = opts.size  ?? rand(2, 5);
    this.color = opts.color ?? '#c97bff';
    this.gravity = opts.gravity ?? 0;
    this.glow  = opts.glow  ?? true;
  }
  update() {
    this.x  += this.vx;
    this.y  += this.vy;
    this.vy += this.gravity;
    this.vx *= 0.95;
    this.vy *= 0.95;
    this.life -= this.decay;
  }
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.life);
    if (this.glow) { ctx.shadowBlur = 8; ctx.shadowColor = this.color; }
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(0.1, this.size * this.life), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  get dead() { return this.life <= 0; }
}

// ============================================================
// 3. КЛАСС: FloatingText (плавающий текст урона/опыта)
// ============================================================
class FloatingText {
  constructor(x, y, text, color = '#fff') {
    this.x = x; this.y = y;
    this.text  = text;
    this.color = color;
    this.life  = 1.0;
    this.vy    = -1.6;
  }
  update() {
    this.y   += this.vy;
    this.vy  *= 0.96;
    this.life -= 0.017;
  }
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.life);
    ctx.shadowBlur  = 10;
    ctx.shadowColor = this.color;
    ctx.fillStyle   = this.color;
    ctx.font        = 'bold 14px Exo 2, sans-serif';
    ctx.textAlign   = 'center';
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
  get dead() { return this.life <= 0; }
}

// ============================================================
// 4. КЛАСС: Projectile (снаряд игрока или врага)
//    Новый класс — летит к цели, при достижении наносит урон
// ============================================================
class Projectile {
  /**
   * @param {number} x, y   — стартовая позиция
   * @param {object} target  — объект цели (player или enemy) с .x, .y, .radius
   * @param {number} damage  — урон при попадании
   * @param {'player'|'enemy'} owner — кто выпустил снаряд
   * @param {object} opts    — цвет, скорость, размер
   */
  constructor(x, y, target, damage, owner, opts = {}) {
    this.x = x; this.y = y;
    this.target = target;
    this.damage = damage;
    this.owner  = owner;  // 'player' или 'enemy'

    this.speed  = opts.speed ?? (owner === 'player' ? 7 : 4.5);
    this.radius = opts.radius ?? (owner === 'player' ? 5 : 4);
    this.color  = opts.color  ?? (owner === 'player' ? '#c97bff' : '#ff6a40');
    this.trail  = []; // след снаряда

    this.dead   = false;
    this.hit    = false; // флаг — уже попал

    // Начальное направление к цели
    this._updateAngle();
  }

  _updateAngle() {
    const dx = this.target.x - this.x;
    const dy = this.target.y - this.y;
    const d  = Math.sqrt(dx*dx + dy*dy);
    if (d < 0.1) { this.vx = 0; this.vy = 0; return; }
    this.vx = (dx / d) * this.speed;
    this.vy = (dy / d) * this.speed;
  }

  update(particles, floatingTexts) {
    if (this.dead) return;

    // Сохраняем след
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 8) this.trail.shift();

    // Движение
    this.x += this.vx;
    this.y += this.vy;

    // Не летим в мёртвую цель
    if (this.target.dead) { this.dead = true; return; }

    // Проверка попадания
    const d = dist(this.x, this.y, this.target.x, this.target.y);
    if (d < this.radius + this.target.radius) {
      this._onHit(particles, floatingTexts);
    }

    // Максимальная дальность (не лететь вечно)
    if (this.trail.length > 0) {
      const start = this.trail[0];
      const travelDist = dist(this.x, this.y, start.x, start.y);
      if (travelDist > 800) this.dead = true;
    }
  }

  _onHit(particles, floatingTexts) {
    if (this.hit) return;
    this.hit  = true;
    this.dead = true;

    // Наносим урон цели
    if (this.owner === 'player') {
      // Попали во врага
      this.target.takeDamage(this.damage, particles, floatingTexts);
    } else {
      // Попали в игрока
      const dealt = this.target.takeDamage(this.damage);
      if (dealt > 0) {
        floatingTexts.push(new FloatingText(
          this.target.x, this.target.y - this.target.radius - 10,
          `-${dealt}`, '#ff4d6d'
        ));
        // Частицы удара по игроку
        for (let i = 0; i < 6; i++) {
          particles.push(new Particle(this.target.x, this.target.y, {
            vx: rand(-3, 3), vy: rand(-4, -1),
            size: rand(2, 4), decay: 0.07, color: '#ff4d6d'
          }));
        }
      }
    }

    // Взрыв при попадании
    const hitColor = this.owner === 'player' ? '#ff88ff' : '#ffaa60';
    for (let i = 0; i < 10; i++) {
      particles.push(new Particle(this.x, this.y, {
        vx: rand(-4, 4), vy: rand(-4, 4),
        size: rand(2, 5), decay: rand(0.05, 0.09),
        color: i % 2 === 0 ? hitColor : '#ffffff'
      }));
    }
  }

  draw(ctx, camera) {
    if (this.dead) return;
    const sx = this.x - camera.x;
    const sy = this.y - camera.y;

    // Рисуем след
    this.trail.forEach((t, i) => {
      const alpha = (i / this.trail.length) * 0.5;
      const size  = this.radius * (i / this.trail.length) * 0.8;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle   = this.color;
      ctx.beginPath();
      ctx.arc(t.x - camera.x, t.y - camera.y, Math.max(0.5, size), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Рисуем снаряд
    ctx.save();
    ctx.shadowBlur  = 14;
    ctx.shadowColor = this.color;
    const grad = ctx.createRadialGradient(sx - 1, sy - 1, 0.5, sx, sy, this.radius);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.5, this.color);
    grad.addColorStop(1, this.color + '88');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ============================================================
// 5. КЛАСС: Camera
// ============================================================
class Camera {
  constructor() {
    this.x = 0; this.y = 0;
    this.targetX = 0; this.targetY = 0;
    this.shake = 0;
  }
  follow(player, canvas) {
    this.targetX = player.x - canvas.width  / 2;
    this.targetY = player.y - canvas.height / 2;
    this.x = lerp(this.x, this.targetX, 0.1);
    this.y = lerp(this.y, this.targetY, 0.1);
    if (this.shake > 0) {
      this.x += rand(-this.shake, this.shake);
      this.y += rand(-this.shake, this.shake);
      this.shake -= 0.5;
    }
  }
  doShake(amount = 8) { this.shake = amount; }
}

// ============================================================
// 6. КЛАСС: GameMap (остров)
// ============================================================
class GameMap {
  constructor() {
    this.tileSize    = 64;
    this.islandRadius = 1400;
    this.centerX     = 2000;
    this.centerY     = 2000;
    this.zones = [
      { r: 400,  color: '#1a3a2a', name: 'Начальная поляна' },
      { r: 800,  color: '#152e20', name: 'Тёмный лес' },
      { r: 1200, color: '#0e1f18', name: 'Ледяные руины' },
      { r: 1400, color: '#0a1510', name: 'Бездна' },
    ];
    this.decorations = [];
    this._generateDecorations();
  }

  _generateDecorations() {
    for (let i = 0; i < 280; i++) {
      const angle = rand(0, Math.PI * 2);
      const r = rand(80, this.islandRadius - 60);
      const x = this.centerX + Math.cos(angle) * r;
      const y = this.centerY + Math.sin(angle) * r;
      this.decorations.push({
        x, y,
        type: Math.random() < 0.6 ? 'tree' : 'stone',
        size: rand(0.7, 1.4)
      });
    }
  }

  isOnIsland(x, y) {
    return dist(x, y, this.centerX, this.centerY) < this.islandRadius;
  }

  draw(ctx, camera) {
    // Фон — вода
    ctx.fillStyle = '#04101e';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Рябь воды
    ctx.save();
    ctx.globalAlpha = 0.06;
    for (let i = 0; i < 8; i++) {
      const r  = this.islandRadius * 1.1 + i * 80;
      const cx = this.centerX - camera.x;
      const cy = this.centerY - camera.y;
      ctx.strokeStyle = '#6ec6ff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();

    // Зоны острова
    for (let zi = this.zones.length - 1; zi >= 0; zi--) {
      const zone = this.zones[zi];
      ctx.save();
      ctx.shadowBlur = 30; ctx.shadowColor = '#1a4a2a';
      ctx.fillStyle  = zone.color;
      ctx.beginPath();
      ctx.arc(this.centerX - camera.x, this.centerY - camera.y, zone.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Береговое свечение
    ctx.save();
    const glowGrad = ctx.createRadialGradient(
      this.centerX - camera.x, this.centerY - camera.y, this.islandRadius - 60,
      this.centerX - camera.x, this.centerY - camera.y, this.islandRadius + 40
    );
    glowGrad.addColorStop(0, 'rgba(110,198,255,0.15)');
    glowGrad.addColorStop(0.5, 'rgba(110,198,255,0.05)');
    glowGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(this.centerX - camera.x, this.centerY - camera.y, this.islandRadius + 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Декорации
    this.decorations.forEach(d => {
      const sx = d.x - camera.x, sy = d.y - camera.y;
      if (sx < -80 || sx > ctx.canvas.width + 80 || sy < -80 || sy > ctx.canvas.height + 80) return;
      ctx.save();
      if (d.type === 'tree') {
        ctx.fillStyle = '#2a1a0a';
        ctx.fillRect(sx - 3 * d.size, sy - 6 * d.size, 6 * d.size, 14 * d.size);
        ctx.shadowBlur = 10; ctx.shadowColor = '#1a5a2a';
        ctx.fillStyle = '#1a4520';
        ctx.beginPath(); ctx.arc(sx, sy - 8 * d.size, 16 * d.size, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2a6030';
        ctx.beginPath(); ctx.arc(sx - 3 * d.size, sy - 11 * d.size, 6 * d.size, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#1a2030'; ctx.shadowBlur = 5; ctx.shadowColor = '#6ec6ff33';
        ctx.beginPath(); ctx.ellipse(sx, sy, 14 * d.size, 9 * d.size, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#252c3a';
        ctx.beginPath(); ctx.ellipse(sx - 3*d.size, sy - 2*d.size, 6*d.size, 4*d.size, 0.1, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    });

    // Лёгкая сетка
    ctx.save();
    ctx.globalAlpha = 0.022; ctx.strokeStyle = '#6ec6ff'; ctx.lineWidth = 1;
    const ts = this.tileSize;
    const startX = Math.floor(camera.x / ts) * ts;
    const startY = Math.floor(camera.y / ts) * ts;
    for (let gx = startX; gx < camera.x + ctx.canvas.width + ts; gx += ts) {
      ctx.beginPath(); ctx.moveTo(gx - camera.x, 0); ctx.lineTo(gx - camera.x, ctx.canvas.height); ctx.stroke();
    }
    for (let gy = startY; gy < camera.y + ctx.canvas.height + ts; gy += ts) {
      ctx.beginPath(); ctx.moveTo(0, gy - camera.y); ctx.lineTo(ctx.canvas.width, gy - camera.y); ctx.stroke();
    }
    ctx.restore();
  }
}

// ============================================================
// 7. КЛАСС: Player
// ============================================================
class Player {
  constructor(map) {
    this.map = map;
    this.x = map.centerX;
    this.y = map.centerY;
    this.radius = 14;

    // --- Базовые характеристики (СБАЛАНСИРОВАНЫ) ---
    this.maxHp       = 100;
    this.hp          = 100;
    this.speed       = 2.8;
    this.attackPower = 12;
    this.attackRange = 120;

    // Кулдаун атаки в фреймах (60fps → ~1 сек между выстрелами)
    this.attackCooldown = 65;
    this.attackTimer    = 0;

    // Прогрессия
    this.level    = 1;
    this.exp      = 0;
    this.expToNext = 100;
    this.mana     = 0;
    this.kills    = 0;

    // Визуал
    this.glowPhase = 0;
    this.invincible = 0;
    this.trail = [];
    this.dead  = false;

    // Апгрейды — уровни покупок
    this.upgrades = { attack: 0, health: 0, speed: 0, range: 0, regen: 0 };

    // Реген HP — таймер (раз в 3 сек)
    this.regenTimer = 0;

    // Никнейм (устанавливается извне)
    this.nickname = 'Маг';
  }

  // Ограничения апгрейдов (балансировка)
  static UPGRADE_LIMITS = { attack: 8, health: 6, speed: 5, range: 5, regen: 6 };
  static MAX_ATTACK_RANGE = 260; // px — максимальный радиус атаки

  takeDamage(amount) {
    if (this.invincible > 0 || this.dead) return 0;
    this.hp -= amount;
    this.invincible = 45;
    if (this.hp <= 0) { this.hp = 0; this.dead = true; }
    return amount;
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  gainExp(amount) {
    this.exp += amount;
    while (this.exp >= this.expToNext) {
      this.exp -= this.expToNext;
      this._levelUp();
    }
  }

  _levelUp() {
    this.level++;
    this.expToNext = Math.floor(this.expToNext * 1.38);
    // Авто-бонус: скромный
    this.maxHp += 10;
    this.hp = Math.min(this.maxHp, this.hp + 10);
    showNotification(`🎉 Уровень ${this.level}! +10 HP`, '#ffd060');
  }

  // Покупка апгрейда — возвращает true если успешно
  applyUpgrade(key) {
    const limit = Player.UPGRADE_LIMITS[key];
    if (this.upgrades[key] >= limit) return 'maxed';
    const cost = this._upgradeCost(key);
    if (this.mana < cost) return 'nomana';
    this.mana -= cost;
    this.upgrades[key]++;
    // Применяем эффект
    switch (key) {
      case 'attack': this.attackPower += 5; break;            // было +8, теперь +5
      case 'health': this.maxHp += 25; this.hp += 15; break; // было +30, теперь +25
      case 'speed':  this.speed = Math.min(this.speed + 0.25, 5.5); break;
      case 'range':
        this.attackRange = Math.min(
          this.attackRange + 18,
          Player.MAX_ATTACK_RANGE
        );
        break;
      case 'regen': break; // реген считается через getter
    }
    return 'ok';
  }

  _upgradeCost(key) {
    // Стоимость растёт нелинейно — купить 5-й уровень дорого
    const base = { attack: 35, health: 30, speed: 25, range: 28, regen: 22 };
    return Math.floor(base[key] * Math.pow(1.5, this.upgrades[key]));
  }

  // Реген в HP за тик (каждые 3 секунды при 60fps)
  get regenAmount() {
    return this.upgrades.regen * 0.5; // было 0.8, теперь 0.5
  }

  update(input, enemies, particles, floatingTexts, projectiles) {
    if (this.dead) return;

    this.glowPhase += 0.06;
    if (this.invincible > 0) this.invincible--;

    // Регенерация HP (каждые 3 секунды при 60fps → 180 тиков)
    if (this.regenAmount > 0) {
      this.regenTimer++;
      if (this.regenTimer >= 180) {
        this.regenTimer = 0;
        this.heal(this.regenAmount);
      }
    }

    // Движение (нормализованное)
    let dx = input.dx, dy = input.dy;
    const len = Math.sqrt(dx*dx + dy*dy);
    if (len > 1) { dx /= len; dy /= len; }

    const newX = this.x + dx * this.speed;
    const newY = this.y + dy * this.speed;
    if (this.map.isOnIsland(newX, this.y)) this.x = newX;
    if (this.map.isOnIsland(this.x, newY)) this.y = newY;

    // Не выходить за берег
    const dEdge = dist(this.x, this.y, this.map.centerX, this.map.centerY);
    if (dEdge > this.map.islandRadius - 30) {
      const ang = Math.atan2(this.y - this.map.centerY, this.x - this.map.centerX);
      this.x = this.map.centerX + Math.cos(ang) * (this.map.islandRadius - 32);
      this.y = this.map.centerY + Math.sin(ang) * (this.map.islandRadius - 32);
    }

    // След движения + частицы
    if (len > 0.1) {
      this.trail.push({ x: this.x, y: this.y, life: 0.6 });
      if (Math.random() < 0.2) {
        particles.push(new Particle(this.x, this.y, {
          vx: rand(-0.8, 0.8), vy: rand(-0.8, 0.8),
          size: rand(1.5, 3), decay: 0.06,
          color: Math.random() < 0.5 ? '#6ec6ff' : '#c97bff'
        }));
      }
    }
    this.trail = this.trail.filter(t => { t.life -= 0.04; return t.life > 0; });

    // Авто-атака — выпускаем снаряд
    if (this.attackTimer > 0) this.attackTimer--;
    if (this.attackTimer <= 0) {
      let nearest = null, nearestDist = this.attackRange;
      enemies.forEach(e => {
        if (e.dead) return;
        const d = dist(this.x, this.y, e.x, e.y);
        if (d < nearestDist) { nearestDist = d; nearest = e; }
      });
      if (nearest) {
        this.attackTimer = this.attackCooldown;
        // Создаём снаряд игрока
        projectiles.push(new Projectile(
          this.x, this.y, nearest, this.attackPower, 'player',
          { speed: 7.5, radius: 5, color: '#c97bff' }
        ));
      }
    }
  }

  draw(ctx, camera) {
    const sx = this.x - camera.x;
    const sy = this.y - camera.y;

    // Тень под персонажем
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(sx, sy + this.radius + 4, this.radius * 0.8, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Хвост движения
    this.trail.forEach(t => {
      ctx.save();
      ctx.globalAlpha = t.life * 0.3;
      ctx.shadowBlur = 6; ctx.shadowColor = '#c97bff';
      ctx.fillStyle = '#c97bff';
      ctx.beginPath();
      ctx.arc(t.x - camera.x, t.y - camera.y, this.radius * 0.45 * t.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Мерцание при неуязвимости
    if (this.invincible > 0 && Math.floor(this.invincible / 4) % 2 === 0) return;

    // Свечение вокруг
    const glowSize = 28 + Math.sin(this.glowPhase) * 4;
    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowSize);
    grad.addColorStop(0, 'rgba(201,123,255,0.55)');
    grad.addColorStop(0.4, 'rgba(110,198,255,0.25)');
    grad.addColorStop(1, 'transparent');
    ctx.save(); ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, glowSize, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    // Тело
    ctx.save();
    ctx.shadowBlur = 20; ctx.shadowColor = '#c97bff';
    const bodyGrad = ctx.createRadialGradient(sx - 4, sy - 4, 1, sx, sy, this.radius);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.4, '#c97bff');
    bodyGrad.addColorStop(1, '#6040a0');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath(); ctx.arc(sx, sy, this.radius, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Вращающееся кольцо
    ctx.save();
    ctx.strokeStyle = '#6ec6ff'; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.55;
    ctx.shadowBlur = 8; ctx.shadowColor = '#6ec6ff';
    ctx.setLineDash([4, 4]); ctx.lineDashOffset = this.glowPhase * 5;
    ctx.beginPath(); ctx.arc(sx, sy, this.radius + 7, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // Радиус атаки — тонкий круг
    ctx.save();
    ctx.strokeStyle = '#c97bff'; ctx.lineWidth = 0.5; ctx.globalAlpha = 0.1;
    ctx.beginPath(); ctx.arc(sx, sy, this.attackRange, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // HP bar
    const bw = 36, bh = 4;
    const bx = sx - bw/2, by = sy - this.radius - 12;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 2); ctx.fill();
    ctx.save(); ctx.shadowBlur = 6; ctx.shadowColor = '#ff4d6d';
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath(); ctx.roundRect(bx, by, bw * (this.hp/this.maxHp), bh, 2); ctx.fill();
    ctx.restore();

    // Имя игрока
    ctx.save();
    ctx.font = '600 11px Exo 2, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c97bff';
    ctx.globalAlpha = 0.85;
    ctx.fillText(this.nickname, sx, by - 4);
    ctx.restore();
  }
}

// ============================================================
// 8. КЛАСС: Enemy (монстр)
// ============================================================
class Enemy {
  constructor(x, y, tier = 1, playerLevel = 1) {
    this.x = x; this.y = y;
    this.tier = tier;
    this.spawnX = x; this.spawnY = y;

    // Масштабирование по уровню игрока (постепенное, не резкое)
    const scale = 1 + (playerLevel - 1) * 0.08;

    const tierData = [
      null,
      { hp: 40,  atk: 7,  speed: 0.95, radius: 13, color: '#40b050', reward: { exp: 18, mana: 4 } },
      { hp: 85,  atk: 14, speed: 1.25, radius: 17, color: '#e0a030', reward: { exp: 45, mana: 10 } },
      { hp: 180, atk: 24, speed: 0.85, radius: 22, color: '#c03060', reward: { exp: 110, mana: 26 } },
    ];
    const d = tierData[tier];

    this.maxHp       = Math.floor(d.hp  * scale);
    this.hp          = this.maxHp;
    this.attackPower = Math.floor(d.atk * scale);
    this.speed       = d.speed;
    this.radius      = d.radius;
    this.color       = d.color;
    this.reward      = { ...d.reward };

    // ИИ
    this.state        = 'patrol';
    this.patrolTarget = { x, y };
    this.patrolTimer  = 0;

    // Атака снарядами (у всех тиров)
    this.attackCooldown = tier === 1 ? 110 : tier === 2 ? 85 : 70;
    this.attackTimer    = randInt(0, this.attackCooldown); // рандомный старт
    this.aggroRange     = 180 + tier * 50;

    // Визуал
    this.glowPhase  = rand(0, Math.PI * 2);
    this.dead       = false;
    this.deathTimer = 0;
    this.respawnTimer = 0;
    this.hitFlash   = 0;
    this.deathRewardGiven = false;
  }

  takeDamage(amount, particles, floatingTexts) {
    if (this.dead) return;
    this.hp -= amount;
    this.hitFlash = 8;
    floatingTexts.push(new FloatingText(this.x, this.y - this.radius - 8, `-${amount}`, '#ff88ff'));

    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.deathTimer = 35;
      // Взрыв смерти
      for (let i = 0; i < 18; i++) {
        particles.push(new Particle(this.x, this.y, {
          vx: rand(-5, 5), vy: rand(-5, 5),
          size: rand(3, 7), decay: rand(0.02, 0.04), color: this.color
        }));
      }
    }
  }

  respawn(playerLevel) {
    const scale = 1 + (playerLevel - 1) * 0.08;
    const tierData = [null,
      { hp: 40, atk: 7 },
      { hp: 85, atk: 14 },
      { hp: 180, atk: 24 },
    ];
    const d = tierData[this.tier];
    this.maxHp       = Math.floor(d.hp  * scale);
    this.attackPower = Math.floor(d.atk * scale);
    this.hp          = this.maxHp;
    this.dead        = false;
    this.deathTimer  = 0;
    this.hitFlash    = 0;
    this.deathRewardGiven = false;
    this.state       = 'patrol';
    const angle = rand(0, Math.PI * 2);
    const r = rand(50, 160);
    this.x = this.spawnX + Math.cos(angle) * r;
    this.y = this.spawnY + Math.sin(angle) * r;
  }

  update(player, particles, floatingTexts, projectiles) {
    if (this.dead) return;
    this.glowPhase += 0.05;
    if (this.hitFlash > 0) this.hitFlash--;
    if (this.attackTimer > 0) this.attackTimer--;

    const d = dist(this.x, this.y, player.x, player.y);
    this.state = d < this.aggroRange ? 'chase' : 'patrol';

    if (this.state === 'chase') {
      // Движение к игроку
      const angle = Math.atan2(player.y - this.y, player.x - this.x);
      // Немного замедляемся перед атакой, чтобы не таранить
      const moveDist = Math.max(0, d - this.radius - player.radius - 30);
      if (moveDist > 2) {
        this.x += Math.cos(angle) * this.speed;
        this.y += Math.sin(angle) * this.speed;
      }

      // Выпускаем снаряд в игрока
      if (this.attackTimer <= 0 && d < this.aggroRange * 1.1) {
        this.attackTimer = this.attackCooldown;
        projectiles.push(new Projectile(
          this.x, this.y, player, this.attackPower, 'enemy',
          { speed: 4.2, radius: 4, color: this.color }
        ));
        // Эффект выстрела
        for (let i = 0; i < 4; i++) {
          particles.push(new Particle(this.x, this.y, {
            vx: rand(-2, 2), vy: rand(-2, 2),
            size: rand(1.5, 3), decay: 0.1, color: this.color
          }));
        }
      }
    } else {
      // Патруль
      this.patrolTimer--;
      if (this.patrolTimer <= 0) {
        this.patrolTimer = randInt(120, 250);
        const ang = rand(0, Math.PI * 2), r = rand(40, 120);
        this.patrolTarget = { x: this.spawnX + Math.cos(ang) * r, y: this.spawnY + Math.sin(ang) * r };
      }
      const px = this.patrolTarget.x - this.x;
      const py = this.patrolTarget.y - this.y;
      const pd = Math.sqrt(px*px + py*py);
      if (pd > 4) { this.x += (px/pd)*this.speed*0.5; this.y += (py/pd)*this.speed*0.5; }
    }
  }

  draw(ctx, camera) {
    if (this.dead) return;
    const sx = this.x - camera.x, sy = this.y - camera.y;

    const glowColor = this.hitFlash > 0 ? '#ffffff' : this.color;
    ctx.save();
    ctx.shadowBlur  = 16 + Math.sin(this.glowPhase) * 4;
    ctx.shadowColor = glowColor;

    const bodyGrad = ctx.createRadialGradient(sx - 3, sy - 3, 1, sx, sy, this.radius);
    bodyGrad.addColorStop(0, this.hitFlash > 0 ? '#ffffff' : '#ffffff55');
    bodyGrad.addColorStop(0.5, this.color);
    bodyGrad.addColorStop(1, '#000000aa');
    ctx.fillStyle = bodyGrad;

    ctx.beginPath();
    if (this.tier === 1) {
      ctx.arc(sx, sy, this.radius, 0, Math.PI * 2);
    } else if (this.tier === 2) {
      ctx.moveTo(sx, sy - this.radius);
      ctx.lineTo(sx + this.radius, sy);
      ctx.lineTo(sx, sy + this.radius);
      ctx.lineTo(sx - this.radius, sy);
      ctx.closePath();
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i/6)*Math.PI*2 + this.glowPhase * 0.5;
        const px = sx + Math.cos(a)*this.radius;
        const py = sy + Math.sin(a)*this.radius;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();

    // Глаза
    ctx.save();
    ctx.fillStyle = '#fff'; ctx.shadowBlur = 6;
    ctx.shadowColor = this.state === 'chase' ? '#ff4444' : '#ffffff';
    const eyeR = this.radius * 0.22;
    ctx.beginPath(); ctx.arc(sx - this.radius*0.3, sy - this.radius*0.2, eyeR, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(sx + this.radius*0.3, sy - this.radius*0.2, eyeR, 0, Math.PI*2); ctx.fill();
    if (this.state === 'chase') {
      ctx.fillStyle = '#ff2020';
      ctx.beginPath(); ctx.arc(sx - this.radius*0.3, sy - this.radius*0.2, eyeR*0.55, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + this.radius*0.3, sy - this.radius*0.2, eyeR*0.55, 0, Math.PI*2); ctx.fill();
    }
    ctx.restore();

    // HP bar
    const bw = this.radius * 2.5, bh = 4;
    const bx = sx - bw/2, by = sy - this.radius - 10;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 2); ctx.fill();
    const hpColor = this.tier === 1 ? '#60d060' : this.tier === 2 ? '#e0a030' : '#ff4d6d';
    ctx.save(); ctx.shadowBlur = 5; ctx.shadowColor = hpColor; ctx.fillStyle = hpColor;
    ctx.beginPath(); ctx.roundRect(bx, by, bw * (this.hp/this.maxHp), bh, 2); ctx.fill();
    ctx.restore();
  }
}

// ============================================================
// 9. КЛАСС: EnemySpawner
// ============================================================
class EnemySpawner {
  constructor(map) {
    this.map = map;
    this.enemies = [];
    this.spawnTimer = 0;
    this.spawnInterval = 220;
    this._initialSpawn();
  }

  _initialSpawn() {
    for (let i = 0; i < 14; i++) this._spawnRandom(1, 1);
    for (let i = 0; i < 7;  i++) this._spawnRandom(2, 1);
    for (let i = 0; i < 3;  i++) this._spawnRandom(3, 1);
  }

  _spawnRandom(tier, playerLevel) {
    const minR = tier === 1 ? 120 : tier === 2 ? 450 : 850;
    const maxR = tier === 1 ? 520 : tier === 2 ? 950 : 1320;
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = rand(0, Math.PI * 2);
      const r = rand(minR, Math.min(maxR, this.map.islandRadius - 80));
      const x = this.map.centerX + Math.cos(angle) * r;
      const y = this.map.centerY + Math.sin(angle) * r;
      if (this.map.isOnIsland(x, y)) {
        this.enemies.push(new Enemy(x, y, tier, playerLevel));
        return;
      }
    }
  }

  update(player, particles, floatingTexts, projectiles) {
    // Респавн мёртвых
    this.enemies.forEach(e => {
      if (!e.dead) return;
      if (e.deathTimer > 0) { e.deathTimer--; return; }
      e.respawnTimer++;
      if (e.respawnTimer >= 450) { // 7.5 сек
        e.respawnTimer = 0;
        e.respawn(player.level);
      }
    });

    // Обновление живых
    this.enemies.forEach(e => {
      if (!e.dead) e.update(player, particles, floatingTexts, projectiles);
    });

    // Периодический спавн
    this.spawnTimer++;
    if (this.spawnTimer >= this.spawnInterval) {
      this.spawnTimer = 0;
      const alive = this.enemies.filter(e => !e.dead).length;
      if (alive < 28) {
        const tier = Math.random() < 0.5 ? 1 : Math.random() < 0.65 ? 2 : 3;
        this._spawnRandom(tier, player.level);
      }
    }
  }

  // Раздача наград за убийства (вызывается 1 раз за смерть)
  checkKills(player) {
    this.enemies.forEach(e => {
      if (e.dead && !e.deathRewardGiven && e.deathTimer > 0) {
        e.deathRewardGiven = true;
        const expGain  = Math.floor(e.reward.exp * (1 + (player.level - 1) * 0.06));
        const manaGain = e.reward.mana;
        player.gainExp(expGain);
        player.mana += manaGain;
        player.kills++;
        showNotification(`+${expGain} XP  ⚡+${manaGain}`, '#60e0a0');
      }
    });
  }

  draw(ctx, camera) {
    this.enemies.forEach(e => { if (!e.dead) e.draw(ctx, camera); });
  }
}

// ============================================================
// 10. КЛАСС: Input
//     WASD + Стрелки работают одновременно + Джойстик
// ============================================================
class Input {
  constructor() {
    this.keys = {};
    this.joystick = { active: false, dx: 0, dy: 0 };
    this.dx = 0;
    this.dy = 0;
    this._initKeyboard();
    this._initJoystick();
  }

  _initKeyboard() {
    // Запоминаем нажатые клавиши
    window.addEventListener('keydown', e => {
      this.keys[e.key.toLowerCase()] = true;
      // Отключаем скролл стрелками/пробелом
      if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(e.key.toLowerCase())) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', e => {
      this.keys[e.key.toLowerCase()] = false;
    });
  }

  _initJoystick() {
    const base = document.getElementById('joystick-base');
    const knob = document.getElementById('joystick-knob');
    let startX = 0, startY = 0;
    const maxDist = 38;

    const onStart = (x, y) => {
      this.joystick.active = true;
      startX = x; startY = y;
    };
    const onMove = (x, y) => {
      if (!this.joystick.active) return;
      let dx = x - startX, dy = y - startY;
      const d = Math.sqrt(dx*dx + dy*dy);
      if (d > maxDist) { dx = dx/d*maxDist; dy = dy/d*maxDist; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joystick.dx = dx / maxDist;
      this.joystick.dy = dy / maxDist;
    };
    const onEnd = () => {
      this.joystick.active = false;
      this.joystick.dx = 0; this.joystick.dy = 0;
      knob.style.transform = 'translate(0,0)';
    };

    base.addEventListener('touchstart', e => {
      e.preventDefault(); const t = e.touches[0]; onStart(t.clientX, t.clientY);
    }, { passive: false });
    base.addEventListener('touchmove', e => {
      e.preventDefault(); const t = e.touches[0]; onMove(t.clientX, t.clientY);
    }, { passive: false });
    base.addEventListener('touchend', onEnd);
    base.addEventListener('mousedown', e => onStart(e.clientX, e.clientY));
    window.addEventListener('mousemove', e => { if (this.joystick.active) onMove(e.clientX, e.clientY); });
    window.addEventListener('mouseup',   () => { if (this.joystick.active) onEnd(); });
  }

  update() {
    // WASD
    let dx = 0, dy = 0;
    if (this.keys['w'] || this.keys['arrowup'])    dy -= 1;
    if (this.keys['s'] || this.keys['arrowdown'])  dy += 1;
    if (this.keys['a'] || this.keys['arrowleft'])  dx -= 1;
    if (this.keys['d'] || this.keys['arrowright']) dx += 1;

    // Джойстик (только если клавиатура не используется)
    if (dx === 0 && dy === 0 && this.joystick.active) {
      dx = this.joystick.dx;
      dy = this.joystick.dy;
    }

    this.dx = dx;
    this.dy = dy;
  }
}

// ============================================================
// 11. КЛАСС: UpgradeSystem
// ============================================================
class UpgradeSystem {
  constructor(player) {
    this.player = player;
    this.items = [
      { key: 'attack', name: '⚔️ Сила атаки',    desc: '+5 урона за уровень (макс. 8 ур.)' },
      { key: 'health', name: '❤️ Здоровье',       desc: '+25 макс. HP за уровень (макс. 6 ур.)' },
      { key: 'speed',  name: '💨 Скорость',        desc: '+0.25 скорости за уровень (макс. 5 ур.)' },
      { key: 'range',  name: '🎯 Радиус атаки',    desc: `+18 радиуса (макс. ${Player.MAX_ATTACK_RANGE}px)` },
      { key: 'regen',  name: '✨ Регенерация',     desc: '+0.5 HP каждые 3 сек (макс. 6 ур.)' },
    ];
  }

  render() {
    const p = this.player;
    document.getElementById('upg-mana').textContent = Math.floor(p.mana);

    // Левая колонка: кнопки апгрейдов
    const list = document.getElementById('upgrades-list');
    list.innerHTML = '';
    this.items.forEach(item => {
      const lvl  = p.upgrades[item.key];
      const limit = Player.UPGRADE_LIMITS[item.key];
      const isMax = lvl >= limit;
      const cost  = isMax ? '—' : p._upgradeCost(item.key);
      const canAfford = !isMax && p.mana >= p._upgradeCost(item.key);

      const div = document.createElement('div');
      div.className = 'upgrade-item';
      div.innerHTML = `
        <div class="upg-info">
          <div class="upg-name">${item.name}</div>
          <div class="upg-desc">${item.desc}</div>
          <div class="upg-level">Уровень: ${lvl} / ${limit}</div>
        </div>
        <button
          class="upg-buy${isMax ? ' maxed' : ''}"
          ${(!isMax && canAfford) ? '' : 'disabled'}
          data-key="${item.key}"
        >${isMax ? '✅ МАКС' : `⚡ ${cost}`}</button>
      `;
      list.appendChild(div);
    });

    list.querySelectorAll('.upg-buy:not(.maxed)').forEach(btn => {
      btn.addEventListener('click', () => {
        const result = p.applyUpgrade(btn.dataset.key);
        if (result === 'ok') {
          showNotification('✅ Улучшение применено!', '#60e070');
          this.render(); // перерисовываем сразу
        } else if (result === 'nomana') {
          showNotification('❌ Недостаточно энергии!', '#ff4d6d');
        }
      });
    });

    // Правая колонка: профиль
    this._renderProfile();
  }

  _renderProfile() {
    const p = this.player;
    document.getElementById('profile-nick').textContent  = p.nickname;
    document.getElementById('profile-lvl').textContent   = p.level;
    document.getElementById('pstat-hp').textContent    = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    document.getElementById('pstat-atk').textContent   = p.attackPower;
    document.getElementById('pstat-range').textContent = `${Math.round(p.attackRange)} px`;
    document.getElementById('pstat-speed').textContent = p.speed.toFixed(2);
    document.getElementById('pstat-regen').textContent =
      p.regenAmount > 0 ? `+${p.regenAmount.toFixed(1)} / 3с` : 'нет';
    document.getElementById('pstat-kills').textContent = p.kills;
  }
}

// ============================================================
// 12. КЛАСС: UI
// ============================================================
class UI {
  constructor(player) {
    this.player = player;
    this.isMobile = /Mobi|Android/i.test(navigator.userAgent) || window.innerWidth < 700;
  }

  setupMobile() {
    if (this.isMobile || window.innerWidth < 700) {
      document.getElementById('joystick-area').style.display = 'block';
    }
  }

  update() {
    const p = this.player;

    // HP bar
    document.getElementById('hp-bar').style.width = `${(p.hp / p.maxHp) * 100}%`;
    document.getElementById('hp-text').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    // EXP bar
    document.getElementById('exp-bar').style.width = `${(p.exp / p.expToNext) * 100}%`;
    document.getElementById('exp-text').textContent = `${Math.floor(p.exp)} / ${p.expToNext} XP`;

    // Уровень
    document.getElementById('player-level').textContent = p.level;

    // Мана
    document.getElementById('mana-val').textContent = Math.floor(p.mana);

    // Подсветка кнопки апгрейда
    const btn = document.getElementById('btn-upgrade');
    const canBuySomething = Object.keys(p.upgrades).some(key => {
      return p.upgrades[key] < Player.UPGRADE_LIMITS[key] && p.mana >= p._upgradeCost(key);
    });
    btn.classList.toggle('glow', canBuySomething);
  }
}

// ============================================================
// 13. КЛАСС: MenuManager (управление экранами и паузой)
// ============================================================
class MenuManager {
  constructor() {
    this.playerNickname = '';
    this._initNickScreen();
    this._initInstructionScreen();
  }

  _initNickScreen() {
    const input  = document.getElementById('nick-input');
    const button = document.getElementById('btn-nick-confirm');

    const confirm = () => {
      const val = input.value.trim();
      if (val.length < 2) {
        input.style.borderColor = '#ff4d6d';
        input.style.boxShadow = '0 0 12px #ff4d6d55';
        setTimeout(() => {
          input.style.borderColor = '';
          input.style.boxShadow = '';
        }, 1000);
        return;
      }
      this.playerNickname = val.slice(0, 18);
      document.getElementById('instr-nick-name').textContent = this.playerNickname;
      this._showScreen('instruction-screen');
      this._hideScreen('nick-screen');
    };

    button.addEventListener('click', confirm);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') confirm(); });
  }

  _initInstructionScreen() {
    document.getElementById('btn-start-game').addEventListener('click', () => {
      this._hideScreen('instruction-screen');
      this._showScreen('game-screen');
      // Создаём и стартуем игру
      startGame(this.playerNickname);
    });
  }

  _showScreen(id) {
    document.getElementById(id).classList.remove('hidden');
  }
  _hideScreen(id) {
    document.getElementById(id).classList.add('hidden');
  }

  // Показать экран ника после загрузки
  showNickScreen() {
    this._showScreen('nick-screen');
    spawnMenuParticles('nick-particles');
    spawnMenuParticles('instr-particles');
  }
}

// Утилита: частицы в меню
function spawnMenuParticles(containerId) {
  const container = document.getElementById(containerId);
  if (!container || container.children.length > 0) return;
  for (let i = 0; i < 40; i++) {
    const dot = document.createElement('div');
    const size = rand(2, 6);
    Object.assign(dot.style, {
      position: 'absolute',
      width: size + 'px', height: size + 'px',
      borderRadius: '50%',
      left: rand(0, 100) + '%',
      top:  rand(0, 100) + '%',
      background: Math.random() < 0.5 ? '#6ec6ff' : '#c97bff',
      opacity: rand(0.15, 0.6),
      boxShadow: `0 0 ${size * 2}px currentColor`,
      animation: `float ${rand(6, 18)}s ${rand(0, 10)}s ease-in-out infinite alternate`,
      pointerEvents: 'none',
    });
    container.appendChild(dot);
  }
}

// ============================================================
// 14. КЛАСС: Game (главный игровой цикл)
// ============================================================
class Game {
  constructor(nickname) {
    this.canvas = document.getElementById('game-canvas');
    this.ctx    = this.canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Инициализация всех систем
    this.map      = new GameMap();
    this.player   = new Player(this.map);
    this.camera   = new Camera();
    this.input    = new Input();
    this.spawner  = new EnemySpawner(this.map);
    this.ui       = new UI(this.player);
    this.upgrades = new UpgradeSystem(this.player);

    // Никнейм
    this.player.nickname = nickname;
    document.getElementById('hud-nick-name').textContent = nickname;

    // Списки объектов
    this.particles    = [];
    this.floatingTexts = [];
    this.projectiles  = []; // ← НОВЫЙ массив снарядов

    // Состояние
    this.running      = false;
    this.paused       = false; // пауза при открытии апгрейдов
    this.showingDeath = false;

    // Привязка кнопок
    document.getElementById('btn-upgrade').addEventListener('click',    () => this.openUpgrades());
    document.getElementById('btn-close-upg').addEventListener('click',  () => this.closeUpgrades());
    document.getElementById('btn-respawn').addEventListener('click',    () => this.respawn());
  }

  resize() {
    this.canvas.width  = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  start() {
    this.running = true;
    this.ui.setupMobile();
    this.loop();
  }

  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());
    // Всегда рисуем (чтобы экран не замерзал)
    this.draw();
    // Обновляем только если не пауза
    if (!this.paused) this.update();
  }

  // ---- ОБНОВЛЕНИЕ (только когда не пауза) ----
  update() {
    this.input.update();

    if (!this.player.dead) {
      this.player.update(
        this.input,
        this.spawner.enemies,
        this.particles,
        this.floatingTexts,
        this.projectiles
      );
      this.spawner.update(
        this.player,
        this.particles,
        this.floatingTexts,
        this.projectiles
      );
      this.spawner.checkKills(this.player);
      this.camera.follow(this.player, this.canvas);
      this.ui.update();

      // Тряска камеры при попадании
      if (this.player.invincible === 44) this.camera.doShake(6);

    } else if (!this.showingDeath) {
      this.showingDeath = true;
      this.camera.doShake(14);
      setTimeout(() => this._showDeathScreen(), 900);
    }

    // Обновление снарядов
    this.projectiles = this.projectiles.filter(p => {
      p.update(this.particles, this.floatingTexts);
      return !p.dead;
    });

    // Обновление частиц
    this.particles = this.particles.filter(p => { p.update(); return !p.dead; });
    this.floatingTexts = this.floatingTexts.filter(t => { t.update(); return !t.dead; });

    // Лимит частиц
    if (this.particles.length > 600) this.particles.splice(0, 150);
  }

  // ---- ОТРИСОВКА (работает и на паузе) ----
  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    this.map.draw(ctx, this.camera);
    this.spawner.draw(ctx, this.camera);

    // Снаряды рисуем ДО игрока (чтобы игрок был поверх)
    this.projectiles.forEach(p => p.draw(ctx, this.camera));

    this.player.draw(ctx, this.camera);

    // Эффекты поверх
    this.particles.forEach(p => p.draw(ctx));
    this.floatingTexts.forEach(t => t.draw(ctx));

    this._drawVignette(ctx);
  }

  _drawVignette(ctx) {
    const grad = ctx.createRadialGradient(
      this.canvas.width/2, this.canvas.height/2, this.canvas.height * 0.35,
      this.canvas.width/2, this.canvas.height/2, this.canvas.height * 0.85
    );
    grad.addColorStop(0, 'transparent');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // ---- ПАУЗА: открытие/закрытие апгрейдов ----
  openUpgrades() {
    this.paused = true;
    document.getElementById('pause-badge').classList.remove('hidden');
    this.upgrades.render();
    document.getElementById('upgrade-screen').classList.remove('hidden');
  }

  closeUpgrades() {
    this.paused = false;
    document.getElementById('pause-badge').classList.add('hidden');
    document.getElementById('upgrade-screen').classList.add('hidden');
  }

  // ---- ЭКРАН СМЕРТИ ----
  _showDeathScreen() {
    const p = this.player;
    document.getElementById('death-title').textContent = `${p.nickname} пал...`;
    document.getElementById('death-stats').textContent =
      `Убито монстров: ${p.kills}\nУровень: ${p.level}  ·  ⚡ Энергия: ${Math.floor(p.mana)}`;
    document.getElementById('death-screen').classList.remove('hidden');
  }

  // ---- РЕСПАВН ----
  respawn() {
    const p = this.player;
    p.x = this.map.centerX;
    p.y = this.map.centerY;
    p.hp = p.maxHp;
    p.dead = false;
    p.invincible = 120;
    this.showingDeath = false;
    document.getElementById('death-screen').classList.add('hidden');

    // Эффект возрождения
    for (let i = 0; i < 32; i++) {
      this.particles.push(new Particle(p.x, p.y, {
        vx: rand(-5, 5), vy: rand(-6, 6),
        size: rand(3, 8), decay: 0.03,
        color: Math.random() < 0.5 ? '#c97bff' : '#6ec6ff'
      }));
    }
    showNotification('✨ Ты возродился!', '#c97bff');
  }
}

// ============================================================
// 15. ЗАПУСК
// ============================================================

// Глобальная функция уведомлений
function showNotification(text, color = '#c97bff') {
  const container = document.getElementById('notifications');
  const div = document.createElement('div');
  div.className = 'notif';
  div.style.borderLeftColor = color;
  div.textContent = text;
  container.appendChild(div);
  setTimeout(() => div.remove(), 3000);
}

let game;

// Запуск игры с ником
function startGame(nickname) {
  if (!game) {
    game = new Game(nickname);
    game.start();
  }
}

// Старт при загрузке страницы
window.addEventListener('DOMContentLoaded', () => {
  const bar = document.getElementById('loading-bar');
  let progress = 0;

  const interval = setInterval(() => {
    progress += rand(6, 16);
    if (progress >= 100) {
      progress = 100;
      clearInterval(interval);
      // После загрузки — экран ника
      setTimeout(() => {
        const ls = document.getElementById('loading-screen');
        ls.style.opacity = '0';
        ls.style.transition = 'opacity 0.8s';
        setTimeout(() => {
          ls.style.display = 'none';
          const menu = new MenuManager();
          menu.showNickScreen();
        }, 800);
      }, 300);
    }
    bar.style.width = progress + '%';
  }, 80);
});
