(() => {
  'use strict';

  const ground = (x, y, w) => ({ x, y, w, h: 720 - y, kind: 'ground' });
  const ledge = (x, y, w) => ({ x, y, w, h: 18, kind: 'ledge' });
  const level = {
    width: 4640,
    height: 720,
    arena: { x: 1970, w: 700 },
    platforms: [
      ground(0, 565, 520), ground(630, 548, 462), ground(1210, 573, 520),
      ground(1845, 555, 950), ground(2915, 568, 502), ground(3540, 548, 468),
      ground(4122, 565, 518),
      ledge(287, 470, 133), ledge(686, 453, 108), ledge(833, 427, 122),
      ledge(1242, 478, 123), ledge(1490, 462, 123), ledge(1862, 470, 93),
      ledge(2122, 457, 117), ledge(2403, 457, 117), ledge(2685, 470, 93),
      ledge(3057, 478, 119), ledge(3250, 454, 105), ledge(3685, 442, 121),
      ledge(3855, 461, 94), ledge(4232, 470, 132)
    ],
    checkpoints: [
      { x: 681, y: 548 }, { x: 1398, y: 573 }, { x: 1889, y: 555 },
      { x: 2751, y: 555 }, { x: 3295, y: 568 }, { x: 3960, y: 548 }
    ]
  };

  const seats = ['A', 'B'];
  const walkSpeed = 294;
  const gravity = 1580;
  const jumpSpeed = 675;
  const reviveDelay = 5;
  const enemyBody = { w: 36, h: 36 };
  const bossBody = { w: 104, h: 120 };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function makePlayer(x, face) {
    return {
      x, y: 565, startX: x, startY: 565, vx: 0, vy: 0, face,
      hp: 5, maxHp: 5, dead: false, respawn: 0, online: false,
      growth: 0, upgraded: false, checkpoint: -1, grounded: true,
      coyote: 0, cooldown: 0, invincible: 0, hitFlash: 0, attackFlash: 0
    };
  }

  function makeEnemy(x, y, minX, maxX, face, speed) {
    return { x, y, minX, maxX, face, speed, hp: 4, maxHp: 4, hitFlash: 0 };
  }

  function createState() {
    return {
      time: 0,
      status: 'waiting',
      players: { A: makePlayer(132, 1), B: makePlayer(4508, -1) },
      boss: {
        x: 2320, y: 555, hp: 36, maxHp: 36, face: -1, active: false,
        attackClock: 1.2, windup: 0, hitFlash: 0
      },
      enemies: [
        makeEnemy(430, 565, 337, 473, -1, 52), makeEnemy(944, 548, 851, 1031, 1, 62),
        makeEnemy(1548, 573, 1490, 1680, 1, 74), makeEnemy(3110, 568, 2950, 3215, -1, 74),
        makeEnemy(3692, 548, 3595, 3810, -1, 62), makeEnemy(4297, 565, 4182, 4355, 1, 52)
      ],
      items: [
        { x: 806, y: 521, type: 'upgrade', taken: false },
        { x: 1451, y: 547, type: 'growth', taken: false },
        { x: 3251, y: 542, type: 'growth', taken: false },
        { x: 3835, y: 521, type: 'upgrade', taken: false }
      ],
      projectiles: []
    };
  }

  const playerBody = (player) => player.growth > 0 ? { w: 44, h: 64 } : { w: 32, h: 48 };
  const canAct = (player) => player.online && !player.dead;

  function revive(player) {
    const checkpoint = level.checkpoints[player.checkpoint];
    player.x = checkpoint ? checkpoint.x : player.startX;
    player.y = checkpoint ? checkpoint.y : player.startY;
    player.vx = 0;
    player.vy = 0;
    player.hp = player.maxHp;
    player.dead = false;
    player.grounded = true;
    player.invincible = 1.6;
    player.coyote = 0;
    player.cooldown = 0;
  }

  function defeat(player) {
    player.hp = 0;
    player.dead = true;
    player.respawn = reviveDelay;
    player.grounded = false;
    player.vx = 0;
    player.vy = 0;
  }

  function hitPlayer(player, sourceX) {
    if (!canAct(player) || player.invincible > 0) return;
    player.hp -= 1;
    player.hitFlash = 0.24;
    if (player.hp === 0) {
      defeat(player);
      return;
    }
    player.invincible = 1.05;
    player.vx = player.x >= sourceX ? 210 : -210;
    player.vy = -238;
    player.grounded = false;
    player.coyote = 0;
  }

  function movePlayer(player, input, dt) {
    const direction = Number(!!input.right) - Number(!!input.left);
    if (direction) player.face = direction;
    const targetSpeed = direction * walkSpeed;
    const rate = direction ? 1850 : 2400;
    player.vx += clamp(targetSpeed - player.vx, -rate * dt, rate * dt);
    const { w } = playerBody(player);
    player.x = clamp(player.x + player.vx * dt, w / 2, level.width - w / 2);

    if (input.jump && (player.grounded || player.coyote > 0)) {
      player.vy = -jumpSpeed;
      player.grounded = false;
      player.coyote = 0;
    }
    const oldY = player.y;
    const wasGrounded = player.grounded;
    player.vy = Math.min(player.vy + gravity * dt, 980);
    player.y += player.vy * dt;
    player.grounded = false;

    if (player.vy >= 0) {
      let landingY = Infinity;
      for (const platform of level.platforms) {
        const overlapsX = player.x + w * 0.3 > platform.x && player.x - w * 0.3 < platform.x + platform.w;
        if (overlapsX && oldY <= platform.y && player.y >= platform.y) {
          landingY = Math.min(landingY, platform.y);
        }
      }
      if (Number.isFinite(landingY)) {
        player.y = landingY;
        player.vy = 0;
        player.grounded = true;
      }
    }

    if (player.grounded) player.coyote = 0;
    else if (wasGrounded) player.coyote = 0.21;
    else player.coyote = Math.max(0, player.coyote - dt);
    if (player.y > level.height + 45) defeat(player);
  }

  function checkPickups(state, player) {
    for (const [index, checkpoint] of level.checkpoints.entries()) {
      if (Math.abs(player.x - checkpoint.x) < 38 && Math.abs(player.y - checkpoint.y) < 31) {
        player.checkpoint = index;
      }
    }

    for (const item of state.items) {
      const { w, h } = playerBody(player);
      if (item.taken || Math.abs(player.x - item.x) > w / 2 + 17 || item.y > player.y + 12 || item.y < player.y - h - 12) continue;
      item.taken = true;
      if (item.type === 'upgrade') player.upgraded = true;
      else player.growth = 10;
    }
  }

  function shoot(state, seat, player) {
    if (player.cooldown > 0) return;
    const { w, h } = playerBody(player);
    player.cooldown = player.upgraded ? 0.32 : 0.39;
    player.attackFlash = 0.13;
    state.projectiles.push({
      source: seat, x: player.x + player.face * (w / 2 + 5), y: player.y - h * 0.52,
      vx: player.face * 690, vy: 0, r: player.upgraded ? 6 : 4,
      damage: player.upgraded ? 2 : 1, ttl: 0.78
    });
  }

  function updatePlayer(state, seat, input, dt) {
    const player = state.players[seat];
    player.growth = Math.max(0, player.growth - dt);
    player.cooldown = Math.max(0, player.cooldown - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt);
    player.attackFlash = Math.max(0, player.attackFlash - dt);
    player.invincible = Math.max(0, player.invincible - dt);

    if (player.dead) {
      player.respawn = Math.max(0, player.respawn - dt);
      if (player.respawn <= 1e-6) revive(player);
      return;
    }
    if (!player.online) {
      player.vx = 0;
      player.vy = 0;
      player.coyote = 0;
      return;
    }
    movePlayer(player, input, dt);
    if (player.dead) return;
    checkPickups(state, player);
    if (input.attack) shoot(state, seat, player);
  }

  function overlapsBody(one, oneBody, other, otherBody) {
    return Math.abs(one.x - other.x) < (oneBody.w + otherBody.w) / 2
      && one.y > other.y - otherBody.h && other.y > one.y - oneBody.h;
  }

  function checkContact(state, enemy, body) {
    for (const player of Object.values(state.players)) {
      if (canAct(player) && overlapsBody(player, playerBody(player), enemy, body)) hitPlayer(player, enemy.x);
    }
  }

  function updateEnemies(state, dt) {
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      enemy.x += enemy.face * enemy.speed * dt;
      if (enemy.x <= enemy.minX || enemy.x >= enemy.maxX) enemy.face *= -1;
      enemy.x = clamp(enemy.x, enemy.minX, enemy.maxX);
      checkContact(state, enemy, enemyBody);
    }
  }

  function arenaContains(player) {
    return canAct(player) && player.x >= level.arena.x && player.x <= level.arena.x + level.arena.w;
  }

  function updateBoss(state, dt) {
    const boss = state.boss;
    const players = seats.map((seat) => state.players[seat]);
    if (!boss.active && players.every(arenaContains)) boss.active = true;
    if (!boss.active || boss.hp <= 0) return;

    boss.hitFlash = Math.max(0, boss.hitFlash - dt);
    checkContact(state, boss, bossBody);
    const targets = players.filter((player) => canAct(player) && Math.abs(player.x - boss.x) < 740);
    boss.attackClock = Math.max(0, boss.attackClock - dt);
    boss.windup = targets.length && boss.attackClock < 0.35 ? 0.35 - boss.attackClock : 0;
    if (!targets.length || boss.attackClock > 0) return;

    const target = targets.reduce((first, next) => Math.abs(first.x - boss.x) < Math.abs(next.x - boss.x) ? first : next);
    boss.face = target.x < boss.x ? -1 : 1;
    const x = boss.x + boss.face * 48;
    const y = boss.y - 37;
    const dx = target.x - x;
    const dy = target.y - 20 - y;
    const power = boss.hp <= boss.maxHp / 2 ? 375 : 295;
    const distance = Math.hypot(dx, dy) || 1;
    state.projectiles.push({ source: 'boss', x, y, vx: dx * power / distance, vy: dy * power / distance, r: 11, damage: 1, ttl: 2.1 });
    boss.attackClock = boss.hp <= boss.maxHp / 2 ? 0.95 : 1.45;
    boss.windup = 0;
  }

  function projectileTouches(projectile, body, dimensions) {
    return Math.abs(projectile.x - body.x) <= dimensions.w / 2 + projectile.r
      && projectile.y + projectile.r >= body.y - dimensions.h && projectile.y - projectile.r <= body.y;
  }

  function updateProjectiles(state, dt) {
    state.projectiles = state.projectiles.filter((shot) => {
      shot.x += shot.vx * dt;
      shot.y += shot.vy * dt;
      shot.ttl -= dt;
      if (shot.ttl <= 0 || shot.x < 0 || shot.x > level.width) return false;
      if (level.platforms.some((part) => shot.x > part.x && shot.x < part.x + part.w && shot.y > part.y + 2 && shot.y < part.y + part.h)) return false;

      if (shot.source === 'boss') {
        for (const player of Object.values(state.players)) {
          if (canAct(player) && projectileTouches(shot, player, playerBody(player))) {
            hitPlayer(player, shot.x - shot.vx * dt);
            return false;
          }
        }
        return true;
      }

      for (const enemy of state.enemies) {
        if (enemy.hp > 0 && projectileTouches(shot, enemy, enemyBody)) {
          enemy.hp = Math.max(0, enemy.hp - shot.damage);
          enemy.hitFlash = 0.15;
          return false;
        }
      }
      const boss = state.boss;
      if (projectileTouches(shot, boss, bossBody)) {
        if (boss.active && boss.hp > 0) {
          boss.hp = Math.max(0, boss.hp - shot.damage);
          boss.hitFlash = 0.15;
          if (boss.hp === 0) state.status = 'won';
        }
        return false;
      }
      return true;
    });
    if (state.status === 'won') state.projectiles = [];
  }

  function step(state, inputs = {}, dt = 1 / 60) {
    if (state.status !== 'playing' || !Number.isFinite(dt) || dt <= 0) return state;
    let remaining = Math.min(dt, 0.1);
    while (remaining > 1e-8 && state.status === 'playing') {
      const frame = Math.min(remaining, 1 / 60);
      remaining -= frame;
      state.time += frame;
      for (const seat of seats) updatePlayer(state, seat, inputs[seat] || {}, frame);
      updateEnemies(state, frame);
      updateBoss(state, frame);
      updateProjectiles(state, frame);
    }
    return state;
  }

  function knockout(state, seat) {
    const player = state.players[seat];
    if (state.status === 'playing' && player && canAct(player)) defeat(player);
  }

  function replayJump(player, previous, input, delay) {
    if (!previous.grounded || previous.dead || !player.online || Math.abs(player.x - previous.x) > 410) return false;
    const fell = player.dead && player.y > level.height;
    if (player.dead && !fell) return false;
    const motion = {...player, x: previous.x, y: previous.y, vx: previous.vx, vy: 0, grounded: true, coyote: 0, dead: false};
    const direction = {left: input.left, right: input.right};
    movePlayer(motion, {...direction, jump: true}, 1 / 60);
    for (let time = Math.min(delay, 0.51) - 1 / 60; time > 1e-6; time -= 1 / 60) {
      movePlayer(motion, direction, Math.min(time, 1 / 60));
    }
    if (motion.dead) return false;
    for (const key of ['x', 'y', 'vx', 'vy', 'face', 'grounded', 'coyote']) player[key] = motion[key];
    if (fell) Object.assign(player, {dead: false, hp: previous.hp, respawn: 0});
    return true;
  }

  globalThis.PlatformerGame = { level, createState, step, knockout, replayJump };
})();
