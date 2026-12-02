(() => {
  'use strict';

  const BLUE = '#55e1e8';
  const ORANGE = '#ffb554';
  const seatColor = seat => seat === 'A' ? ORANGE : BLUE;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const hash = n => {
    const value = Math.sin(n * 127.35 + 18.14) * 43758.5453;
    return value - Math.floor(value);
  };

  function outline(ctx, points) {
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) {
      if (i === 0) ctx.moveTo(points[i], points[i + 1]);
      else ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.closePath();
  }

  function polygon(ctx, points, color) {
    outline(ctx, points);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function plate(ctx, x, y, w, h, radius, color) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function disk(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function line(ctx, x1, y1, x2, y2, color, width = 1) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function glow(ctx, x, y, radius, center, clear) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, center);
    gradient.addColorStop(1, clear);
    disk(ctx, x, y, radius, gradient);
  }

  function fit(view) {
    const { canvas } = view;
    const bounds = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width || canvas.width));
    const height = Math.max(1, Math.round(bounds.height || canvas.height));
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const bitmapWidth = Math.round(width * dpr);
    const bitmapHeight = Math.round(height * dpr);
    if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
    if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
    view.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width, height };
  }

  function makeTerrainDetails(level) {
    const details = [];
    const seen = new Set();
    for (const platform of level.platforms) {
      if (platform.kind === 'ledge' || platform.h < 28) continue;
      const count = Math.floor((platform.w - 72) / 112);
      for (let i = 0; i < count; i++) {
        const x = platform.x + 45 + 112 * i + hash(i + platform.x) * 38;
        const key = Math.round(x / 44);
        if (seen.has(key)) continue;
        seen.add(key);
        details.push({ x, y: platform.y, kind: Math.floor(hash(x / 7) * 5), seed: x });
      }
    }
    return details;
  }

  function create(canvas, level) {
    return {
      canvas,
      level,
      ctx: canvas.getContext('2d', { alpha: false }),
      details: makeTerrainDetails(level),
      camera: { x: 0, y: 0 },
      focus: '',
      lastTime: 0
    };
  }

  function horizon(ctx, w, h, cameraX, c, t) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#101424');
    sky.addColorStop(.53, '#2f345b');
    sky.addColorStop(1, '#45365a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const x0 = w * (.74 - .25 * c);
    const y0 = h * .28;
    const radius = Math.min(w, h) * .137;
    glow(ctx, x0, y0, radius * 3, 'rgba(154,140,194,.42)', 'rgba(154,140,194,0)');
    for (let i = 1; i <= 94; i++) {
      const x = ((hash(i * 7) * (w + 40) - cameraX * .036) % (w + 40) + w + 40) % (w + 40) - 20;
      const y = hash(i * 11) * h * .69;
      const light = .30 + hash(i * 1.28) * .39 + Math.sin(t * .85 + i) * .12;
      ctx.fillStyle = `rgba(221,227,254,${light})`;
      const size = i % 16 === 0 ? 2 : 1;
      ctx.fillRect(x, y, size, size);
      if (i % 21 === 0) line(ctx, x - 2, y + .5, x + 3, y + .5, 'rgba(219,230,255,.32)');
    }

    const moon = ctx.createLinearGradient(x0, y0 - radius, x0, y0 + radius);
    moon.addColorStop(0, '#e6d6e8');
    moon.addColorStop(.64, '#a4a6cf');
    moon.addColorStop(1, '#686eab');
    disk(ctx, x0, y0, radius, moon);
    ctx.save();
    ctx.clip();
    for (let i = 0; i < 10; i++) {
      const y = y0 - radius * .8 + i * radius * .211;
      const x = x0 - radius + hash(i + 98) * radius * .8;
      line(ctx, x, y, x0 + radius * .86, y, 'rgba(94,98,158,.25)', 1 + (i % 3));
    }
    disk(ctx, x0 - radius * .41, y0 - radius * .22, radius * .24, 'rgba(110,112,163,.19)');
    disk(ctx, x0 + radius * .17, y0 + radius * .38, radius * .15, 'rgba(207,204,230,.19)');
    ctx.restore();

    ridgeline(ctx, w, h, cameraX * .095, .58, .20, '#3d4068', 6, 145);
    ridgeline(ctx, w, h, cameraX * .19, .70, .24, '#302f52', 17, 126);
    drawSpurs(ctx, w, h, cameraX * .33);
    ridgeline(ctx, w, h, cameraX * .41, .83, .26, '#21233e', 23, 116);
    const fog = ctx.createLinearGradient(0, h * .59, 0, h);
    fog.addColorStop(0, 'rgba(149,111,171,0)');
    fog.addColorStop(.5, 'rgba(125,95,157,.13)');
    fog.addColorStop(1, 'rgba(19,20,37,.48)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, h * .59, w, h * .41);
  }

  function ridgeline(ctx, w, h, offset, baseline, variance, color, seed, segment) {
    const first = Math.floor(offset / segment) - 1;
    const last = Math.ceil((offset + w) / segment) + 1;
    ctx.beginPath();
    ctx.moveTo(-segment, h);
    for (let i = first; i <= last; i++) {
      const x = i * segment - offset;
      const y = h * (baseline - hash(i + seed) * variance);
      ctx.lineTo(x, y);
      if (i % 2 === 1) ctx.lineTo(x + segment * .26, y - h * .028);
    }
    ctx.lineTo(w + segment, h);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawSpurs(ctx, w, h, offset) {
    const step = 233;
    const first = Math.floor(offset / step) - 1;
    const last = Math.ceil((offset + w) / step) + 1;
    for (let i = first; i <= last; i++) {
      const x = i * step - offset + 40 * hash(i);
      const top = h * (.44 + .23 * hash(i + 42));
      const bottom = h * .9;
      polygon(ctx, [x - 35, bottom, x - 14, top + 32, x + 8, top, x + 18, top + 26, x + 48, bottom], '#262945');
      polygon(ctx, [x + 3, top + 9, x + 8, top, x + 18, top + 26, x + 48, bottom, x + 21, bottom], '#363454');
      if (i % 2 === 0) {
        line(ctx, x + 6, top + 15, x + 6, top - 10, '#5b587c');
        disk(ctx, x + 6, top - 10, 1.8, '#bda2cb');
      }
    }
  }

  function tile(ctx, item, left, right) {
    const { x, y, w, h } = item;
    const thin = item.kind === 'ledge' || h < 28;
    const band = thin ? Math.min(13, h) : 16;
    const min = Math.max(x, left);
    const max = Math.min(x + w, right);
    const color = thin ? '#272942' : '#24263e';
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = thin ? '#68658b' : '#545778';
    ctx.fillRect(x, y, w, band);
    ctx.fillStyle = thin ? '#8e89ab' : '#a29eb8';
    ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = thin ? '#555671' : '#474967';
    ctx.fillRect(x, y + 4, w, 6);
    ctx.fillStyle = '#171b2c';
    ctx.fillRect(x, y + band + 1, w, 4);
    ctx.fillRect(x, y + band, 3, Math.max(0, h - band));
    ctx.fillRect(x + w - 4, y + band, 4, Math.max(0, h - band));

    const first = x + Math.floor((min - x) / 56) * 56;
    for (let mark = first; mark < max; mark += 56) {
      if (mark + 15 > x + w) break;
      ctx.fillStyle = 'rgba(170,175,209,.25)';
      ctx.fillRect(mark + 7, y + 7, 10, 2);
      ctx.fillStyle = 'rgba(19,23,43,.6)';
      ctx.fillRect(mark + 6, y + band + 7, 2, Math.max(0, h - band - 8));
      if (!thin && h >= 35) {
        polygon(ctx, [mark + 12, y + 28, mark + 49, y + 28, mark + 42, y + 40, mark + 12, y + 40], '#2e304a');
        ctx.fillStyle = '#373957';
        ctx.fillRect(mark + 12, y + 27, 34, 2);
      }
    }
    if (thin) {
      ctx.fillStyle = '#25263f';
      ctx.fillRect(x + 7, y + h, 11, 10);
      ctx.fillRect(x + w - 18, y + h, 11, 10);
      ctx.fillStyle = '#72cbd0';
      ctx.fillRect(x + 8, y + 7, 4, 2);
      ctx.fillRect(x + w - 12, y + 7, 4, 2);
    } else {
      for (const edge of [x + 4, x + w - 12]) {
        ctx.fillStyle = '#c78a51';
        ctx.fillRect(edge, y + 4, 8, 4);
        ctx.fillStyle = '#ffe09b';
        ctx.fillRect(edge, y + 4, 8, 1);
      }
    }
  }

  function crystal(ctx, x, y, height, width, color, dark, tilt = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    polygon(ctx, [-width / 2, -4, -width / 3, -height * .71, 0, -height, width / 3, -height * .73, width / 2, -6, 0, 0], dark);
    polygon(ctx, [0, -height, width / 3, -height * .73, width / 2, -6, 0, 0, -width * .08, -height * .6], color);
    line(ctx, 0, -height + 3, -width * .08, -height * .63, '#c9f4f3');
    ctx.restore();
  }

  function groundDetail(ctx, detail, rightSide, t) {
    const { x, y, kind, seed } = detail;
    const accent = rightSide ? '#6dd6db' : '#c49cce';
    const muted = rightSide ? '#355d79' : '#5d4b7d';
    if (kind === 0 || kind === 2) {
      const height = 19 + hash(seed + 22) * 25;
      crystal(ctx, x - 8, y - 1, height * .7, 12, accent, muted, -.22);
      crystal(ctx, x + 2, y, height, 16, accent, muted, .15);
      crystal(ctx, x + 10, y, height * .55, 10, accent, muted, .32);
      if (kind === 2) disk(ctx, x + 2, y - height - 6 + Math.sin(t * 2 + x) * 3, 1.4, '#bce4ea');
      return;
    }
    if (kind === 1) {
      polygon(ctx, [x - 20, y, x - 17, y - 22, x - 8, y - 31, x + 18, y - 31, x + 24, y - 22, x + 24, y], '#333753');
      line(ctx, x - 12, y - 19, x + 19, y - 19, '#5b6282', 2);
      line(ctx, x - 11, y - 24, x + 14, y - 24, '#767e9c');
      disk(ctx, x + 13, y - 11, 2, accent);
      return;
    }
    if (kind === 3) {
      line(ctx, x, y, x, y - 44, '#333751', 7);
      line(ctx, x - 1, y - 42, x + 11, y - 42, '#6b708d', 2);
      disk(ctx, x + 12, y - 42, 2.4, accent);
      return;
    }
    polygon(ctx, [x - 17, y, x - 13, y - 17, x - 2, y - 22, x + 11, y - 15, x + 20, y], '#393952');
    polygon(ctx, [x - 13, y - 16, x - 2, y - 22, x + 11, y - 15, x + 5, y - 9], '#575475');
  }

  function gate(ctx, level, boss, active, t) {
    const { x, w } = level.arena;
    const foot = boss.y;
    const focus = x + w / 2;
    const bars = active ? '#d69ce7' : '#777cbd';
    ctx.save();
    ctx.globalAlpha = .64;
    glow(ctx, focus, foot - 112, 245, active ? 'rgba(164,93,184,.34)' : 'rgba(121,108,193,.26)', 'rgba(121,108,193,0)');
    for (const sign of [-1, 1]) {
      const offset = focus + sign * 212;
      polygon(ctx, [offset - 32, foot, offset - 25, foot - 137, offset - 17, foot - 166, offset + 14, foot - 173, offset + 24, foot - 145, offset + 32, foot], '#36354e');
      polygon(ctx, [offset - 17, foot - 166, offset + 14, foot - 173, offset + 24, foot - 145, offset + 17, foot - 146], '#676284');
      line(ctx, offset, foot - 143, offset, foot - 55, bars, 2);
      line(ctx, offset + 7 * sign, foot - 127, offset + 7 * sign, foot - 80, '#a1a7c8');
      const threshold = sign < 0 ? x : x + w;
      line(ctx, threshold, foot - 2, threshold, foot - 61, '#8d89bb', 2);
      disk(ctx, threshold, foot - 63, 3, bars);
    }
    ctx.strokeStyle = bars;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(focus, foot - 127, 177, 93, 0, Math.PI, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = -t * 10;
    ctx.beginPath();
    ctx.ellipse(focus, foot - 124, 141, 72, 0, Math.PI, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  function checkpoint(ctx, point, active, t) {
    const { x, y } = point;
    ctx.fillStyle = '#394760';
    ctx.fillRect(x - 10, y - 6, 20, 6);
    ctx.fillRect(x - 3, y - 36, 6, 32);
    line(ctx, x, y - 34, x, y - 6, active ? BLUE : '#9096bc');
    if (active) glow(ctx, x, y - 34, 26 + 2 * Math.sin(t * 3), 'rgba(91,228,221,.38)', 'rgba(91,228,221,0)');
    polygon(ctx, [x, y - 48, x + 9, y - 38, x, y - 30, x - 9, y - 38], active ? '#8cf5e8' : '#a7a8cd');
    polygon(ctx, [x, y - 46, x + 5, y - 38, x, y - 34, x - 5, y - 38], active ? '#d9fff6' : '#c8c6e3');
  }

  function pickup(ctx, item, t) {
    if (item.taken) return;
    const { x } = item;
    const y = item.y + Math.sin(t * 4 + x * .09) * 4;
    const weapon = item.type === 'upgrade';
    const color = weapon ? '#fbc878' : '#7cebe8';
    const halo = weapon ? 'rgba(251,200,120,.36)' : 'rgba(121,235,232,.36)';
    glow(ctx, x, y, 27, halo, 'rgba(255,255,255,0)');
    polygon(ctx, [x - 8, y - 13, x + 8, y - 13, x + 14, y - 7, x + 14, y + 7, x + 8, y + 13, x - 8, y + 13, x - 14, y + 7, x - 14, y - 7], '#25344c');
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    if (weapon) {
      polygon(ctx, [x + 2, y - 9, x - 6, y + 1, x - 1, y + 1, x - 3, y + 8, x + 7, y - 3, x + 2, y - 3], color);
    } else {
      line(ctx, x - 6, y + 1, x + 6, y + 1, color, 3);
      line(ctx, x, y - 5, x, y + 7, color, 3);
      line(ctx, x - 4, y - 7, x, y - 10, '#defafa', 1.6);
      line(ctx, x, y - 10, x + 4, y - 7, '#defafa', 1.6);
    }
  }

  function lifeBar(ctx, x, y, width, fraction, color) {
    plate(ctx, x - width / 2 - 1, y - 1, width + 2, 6, 2, '#161a2b');
    plate(ctx, x - width / 2, y, width, 4, 1.5, '#5e4155');
    if (fraction > 0) plate(ctx, x - width / 2, y, width * clamp(fraction, 0, 1), 4, 1.5, color);
  }

  function drone(ctx, enemy, t) {
    if (enemy.hp <= 0) return;
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    const phase = Math.sin(t * 11 + enemy.x * .06);
    ctx.fillStyle = '#151c30';
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    line(ctx, -9, -12, -15 + phase * 3, -1, '#474868', 5);
    line(ctx, 9, -12, 15 - phase * 3, -1, '#474868', 5);
    polygon(ctx, [-18, -10, -17, -25, -10, -34, 10, -34, 17, -25, 18, -10, 10, -6, -11, -6], enemy.hitFlash > 0 ? '#e5a7b2' : '#7f567a');
    polygon(ctx, [-17, -25, -10, -34, 10, -34, 17, -25, 9, -22, -10, -22], '#ba80a1');
    plate(ctx, -12, -24, 24, 13, 4, '#33263c');
    disk(ctx, (enemy.face || 1) * 4, -18, 3.5, '#f5b376');
    line(ctx, -16, -11, 15, -11, '#a56892', 2);
    lifeBar(ctx, 0, -43, 27, enemy.hp / enemy.maxHp, '#eea078');
    ctx.restore();
  }

  function guardian(ctx, boss, t, won) {
    if (won || boss.hp <= 0) {
      glow(ctx, boss.x, boss.y - 35, 75, 'rgba(114,233,217,.36)', 'rgba(114,233,217,0)');
      crystal(ctx, boss.x - 12, boss.y, 46, 25, '#b3f7e6', '#48688c', -.2);
      crystal(ctx, boss.x + 12, boss.y, 65, 34, '#85e7dc', '#6472a3', .25);
      return;
    }
    const bob = boss.active ? Math.sin(t * 5) * 3 : Math.sin(t * 1.9) * 4;
    ctx.save();
    ctx.translate(boss.x, boss.y + bob);
    const charging = boss.windup > 0;
    const eyes = charging ? '#ffe2ae' : boss.active ? '#ffb5df' : '#c6b1f1';
    glow(ctx, 0, -69, 101, 'rgba(186,110,223,.24)', 'rgba(186,110,223,0)');
    if (charging) {
      const direction = boss.face < 0 ? -1 : 1;
      const chargeSize = 10 + boss.windup * 42;
      glow(ctx, direction * 47, -37, chargeSize * 2.8, 'rgba(249,181,152,.61)', 'rgba(249,181,152,0)');
      disk(ctx, direction * 47, -37, chargeSize * .43, '#ffe0b3');
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      polygon(ctx, [24, -62, 36, -81, 51, -77, 63, -58, 59, -32, 45, -25, 32, -37], '#524363');
      polygon(ctx, [32, -74, 39, -86, 51, -81, 63, -58, 56, -54, 46, -68], '#9a78a4');
      line(ctx, 49, -69, 56, -51, eyes, 2);
      polygon(ctx, [29, -103, 38, -133, 51, -134, 44, -100, 32, -91], '#75658c');
      line(ctx, 38, -129, 46, -132, '#d5aed5', 2);
      ctx.restore();
    }
    polygon(ctx, [-33, -113, 31, -113, 45, -92, 38, -42, 24, -16, 0, -9, -24, -16, -38, -42, -45, -92], boss.hitFlash > 0 ? '#bc859e' : '#796287');
    polygon(ctx, [-33, -113, 31, -113, 45, -92, 30, -86, -28, -86, -45, -92], '#ae87ac');
    polygon(ctx, [-31, -86, 31, -86, 26, -53, 0, -38, -26, -53], '#383048');
    polygon(ctx, [-22, -73, -5, -71, -4, -64, -20, -66], eyes);
    polygon(ctx, [22, -73, 5, -71, 4, -64, 20, -66], eyes);
    glow(ctx, 0, -38, 27, 'rgba(242,154,221,.26)', 'rgba(242,154,221,0)');
    polygon(ctx, [0, -49, 10, -38, 0, -26, -10, -38], eyes);
    line(ctx, -17, -22, 0, -17, '#b39ac0', 2);
    line(ctx, 17, -22, 0, -17, '#b39ac0', 2);
    if (boss.active) lifeBar(ctx, 0, -149, 88, boss.hp / boss.maxHp, '#ed9bcf');
    ctx.restore();
  }

  function scout(ctx, player, seat, t, local) {
    const color = seatColor(seat);
    const size = player.growth > 0 ? 1.32 : 1;
    ctx.save();
    ctx.translate(player.x, player.y);
    if (player.dead) {
      polygon(ctx, [0, -22, 10, -11, 0, 0, -10, -11], color);
      glow(ctx, 0, -11, 25, seat === 'A' ? 'rgba(255,191,114,.35)' : 'rgba(93,222,231,.35)', 'rgba(255,255,255,0)');
      ctx.restore();
      return;
    }
    if (player.online === false) ctx.globalAlpha = .53;
    else if (player.invincible > 0 && Math.sin(t * 34) < -.1) ctx.globalAlpha = .68;
    ctx.scale(size, size);
    const walking = Math.abs(player.vx || 0) > 12;
    const stride = walking ? Math.sin(t * 16) * 2.6 : 0;
    const f = player.face < 0 ? -1 : 1;
    ctx.fillStyle = 'rgba(17,19,33,.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.scale(f, 1);
    plate(ctx, -13, -13, 10, 12 - stride, 2, '#3b4863');
    plate(ctx, 2, -13, 10, 12 + stride, 2, '#3b4863');
    plate(ctx, -14, -4 - stride, 11, 4, 1, '#9ba3b9');
    plate(ctx, 2, -4 + stride, 11, 4, 1, '#9ba3b9');
    plate(ctx, -13, -29, 26, 20, 6, '#d6d5e0');
    plate(ctx, -17, -29, 9, 16, 3, '#506078');
    plate(ctx, -14, -27, 3, 9, 1, color);
    plate(ctx, -13, -22, 25, 9, 3, color);
    plate(ctx, -16, -47, 31, 24, 9, player.hitFlash > 0 ? '#f3a4b4' : '#ebedf1');
    plate(ctx, -9, -43, 23, 14, 4, '#24324b');
    plate(ctx, 3, -40, 7, 3, 1.5, color);
    line(ctx, -7, -41, -2, -41, '#788eac');
    line(ctx, -11, -46, -11, -53, '#a48da9', 2.5);
    disk(ctx, -11, -54, 2, color);
    plate(ctx, 4, -24, 18, 6, 2, player.upgraded ? '#f2d49d' : '#7b7d98');
    ctx.fillStyle = player.upgraded ? '#f8bd5b' : color;
    ctx.fillRect(20, -23, 4, 4);
    if (player.attackFlash > 0) {
      glow(ctx, 24, -21, 13, 'rgba(255,227,171,.7)', 'rgba(255,227,171,0)');
      polygon(ctx, [22, -24, 28, -24, 33, -21, 28, -18, 22, -18], '#ffe3a9');
    }
    ctx.restore();
    const tagWidth = local ? 24 : 20;
    plate(ctx, -tagWidth / 2, -75, tagWidth, 16, 4, local ? color : '#28334c');
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = local ? '#202333' : color;
    ctx.fillText(seat, 0, -64);
    ctx.restore();
  }

  function projectile(ctx, shot) {
    const color = shot.source === 'boss' ? '#f1a0de' : seatColor(shot.source);
    const radius = shot.r || 3;
    const direction = Math.sign(shot.vx || shot.dx || 0);
    if (direction) line(ctx, shot.x - direction * (radius + 8), shot.y, shot.x, shot.y, color, radius);
    disk(ctx, shot.x, shot.y, radius, color);
    disk(ctx, shot.x, shot.y, Math.max(1, radius * .45), '#fcf4f8');
  }

  function guide(ctx, width, height, seat, state, camera, scale) {
    const local = state.players[seat];
    const otherName = seat === 'A' ? 'B' : 'A';
    const other = state.players[otherName];
    if (!local || !other || state.status === 'waiting') return;
    const location = (other.x - camera.x) * scale;
    if (location >= 28 && location <= width - 28) return;
    const side = location < 28 ? -1 : 1;
    const accent = seatColor(otherName);
    const x = side < 0 ? 19 : width - 95;
    const y = Math.max(78, height * .44);
    plate(ctx, x, y, 76, 28, 8, 'rgba(24,30,50,.91)');
    const arrowX = side < 0 ? x + 11 : x + 65;
    polygon(ctx, [arrowX + 3 * side, y + 14, arrowX - 3 * side, y + 9, arrowX - 3 * side, y + 19], accent);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = other.online === false ? '#b6bed4' : accent;
    const range = Math.max(1, Math.round(Math.abs(other.x - local.x) / 36));
    ctx.fillText(other.online === false ? otherName + ' 离线' : otherName + '  ' + range + 'm', x + 38, y + 14);
    ctx.textBaseline = 'alphabetic';
  }

  function draw(view, state, seat, time = performance.now()) {
    if (!view?.ctx || !state) return;
    const { ctx, level, camera } = view;
    const { width, height } = fit(view);
    const scale = Math.max(.48, Math.min(width / 785, height / 420));
    const visibleWidth = width / scale;
    const visibleHeight = height / scale;
    const local = state.players[seat];
    const center = local || { x: level.arena.x + level.arena.w / 2, y: state.boss.y };
    const aimX = clamp(center.x - visibleWidth * .5, 0, Math.max(0, level.width - visibleWidth));
    const aimY = clamp(center.y - visibleHeight * .69, 0, Math.max(0, level.height - visibleHeight));
    const delta = Math.min(80, Math.max(0, time - view.lastTime));
    if (!view.lastTime || view.focus !== seat || Math.abs(camera.x - aimX) > visibleWidth * .93) {
      camera.x = aimX;
      camera.y = aimY;
      view.focus = seat;
    } else {
      const follow = 1 - Math.exp(-delta / 105);
      camera.x += (aimX - camera.x) * follow;
      camera.y += (aimY - camera.y) * follow;
    }
    view.lastTime = time;
    const t = time / 1000;
    const left = camera.x - 145;
    const right = camera.x + visibleWidth + 145;
    horizon(ctx, width, height, camera.x, camera.x / level.width, t);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-camera.x, -camera.y);
    if (level.arena.x + level.arena.w >= left && level.arena.x <= right) gate(ctx, level, state.boss, state.boss.active, t);
    for (const detail of view.details) {
      if (detail.x >= left && detail.x <= right) groundDetail(ctx, detail, detail.x > level.width / 2, t);
    }
    for (const platform of level.platforms) {
      if (platform.x + platform.w >= left && platform.x <= right) tile(ctx, platform, left, right);
    }
    level.checkpoints.forEach((point, index) => {
      if (point.x >= left && point.x <= right) checkpoint(ctx, point, local?.checkpoint === index, t);
    });
    for (const item of state.items) {
      if (item.x >= left && item.x <= right) pickup(ctx, item, t);
    }
    for (const enemy of state.enemies) {
      if (enemy.x >= left && enemy.x <= right) drone(ctx, enemy, t);
    }
    if (state.boss.x >= left && state.boss.x <= right) guardian(ctx, state.boss, t, state.status === 'won');
    for (const shot of state.projectiles) {
      if (shot.x >= left && shot.x <= right) projectile(ctx, shot);
    }
    for (const name of ['A', 'B']) {
      const player = state.players[name];
      if (player && player.x >= left && player.x <= right) scout(ctx, player, name, t, name === seat);
    }
    ctx.restore();
    if (local) guide(ctx, width, height, seat, state, camera, scale);
  }

  globalThis.PlatformerScene = { create, draw };
})();
