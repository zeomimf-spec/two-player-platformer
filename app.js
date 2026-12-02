(() => {
  'use strict';

  const gameEngine = PlatformerGame;
  const roomEngine = PlatformerRoom;
  const byId = id => document.getElementById(id);
  const buttons = [...document.querySelectorAll('[data-control]')];
  const keyActions = new Map([
    ['ArrowLeft', 'left'], ['KeyA', 'left'], ['ArrowRight', 'right'], ['KeyD', 'right'],
    ['ArrowUp', 'jump'], ['KeyW', 'jump'], ['Space', 'jump'], ['KeyJ', 'attack'], ['KeyX', 'attack'],
  ]);
  const pressed = new Map();
  const input = {left: false, right: false, jump: false, attack: false};
  let room = null;
  let practice = null;
  let stage = 'home';
  let view = null;
  let time = performance.now();
  let statusUntil = 0;
  let renderedRoom = null;
  let frameForUi = null;
  let seatForUi = null;
  let actualLink = '';
  let acknowledgedBoss = false;

  const setText = (element, message) => {
    if (element.textContent !== message) element.textContent = message;
  };

  function notice(message, duration = 3500) {
    setText(byId('status'), message);
    statusUntil = performance.now() + duration;
  }

  function show(name) {
    if (stage !== name) {
      stage = name;
      if (name === 'play') {
        view = null;
        frameForUi = null;
        acknowledgedBoss = false;
      }
    }
    for (const page of ['home', 'waiting', 'play']) byId(page).hidden = page !== name;
    byId('leave').hidden = name === 'home';
    document.body.dataset.view = name;
  }

  function updateInput() {
    const held = new Set(pressed.values());
    for (const name of Object.keys(input)) input[name] = held.has(name);
    for (const button of buttons) button.setAttribute('aria-pressed', String(input[button.dataset.control]));
    room?.setInput(input);
  }

  function releaseInput() {
    pressed.clear();
    updateInput();
  }

  function returnHome(message = '') {
    releaseInput();
    room?.close();
    room = null;
    practice = null;
    view = null;
    renderedRoom = null;
    actualLink = '';
    setText(byId('connection'), '');
    byId('result').hidden = true;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    show('home');
    if (message) notice(message, 14000);
    else notice('');
  }

  function openRoom(code = null) {
    returnHome();
    room = new roomEngine.Room(code);
    if (location.protocol === 'file:') {
      room.link = 'https://zeomimf-spec.github.io/two-player-platformer/#room=' + room.code;
    }
    actualLink = room.link;
    history.replaceState(null, '', '#room=' + room.code);
    show('waiting');
    setText(byId('waiting-title'), code === null ? '邀请好友加入' : '正在加入好友的房间');
    byId('invite-url').value = '';
    byId('copy').disabled = true;
    byId('share').disabled = true;
    setText(byId('room-id'), '正在连接联机服务…');
    void room.start();
  }

  function startPractice() {
    returnHome();
    practice = gameEngine.createState();
    practice.status = 'playing';
    practice.players.A.online = true;
    practice.players.B.online = true;
    show('play');
    setText(byId('play-title'), '星岩峡谷 · 单人练习');
    setText(byId('connection'), '单人练习');
  }

  function practicePartner(player) {
    const edge = gameEngine.level.platforms.find(part => part.kind === 'ground' && part.y === player.y && player.x >= part.x && player.x <= part.x + part.w);
    return {left: player.x > 2590, jump: Boolean(edge && player.grounded && player.x - edge.x < 42), attack: true};
  }

  async function copyInvitation() {
    if (!actualLink || !room?.game) return;
    try {
      await navigator.clipboard.writeText(actualLink);
      notice('邀请链接已复制，发给好友即可加入。');
    } catch {
      const field = byId('invite-url');
      field.focus();
      field.select();
      field.setSelectionRange(0, field.value.length);
      notice(document.execCommand('copy') ? '邀请链接已复制。' : '长按选中的链接即可复制。');
    }
  }

  async function shareInvitation() {
    if (!room?.game) return;
    if (!navigator.share) return copyInvitation();
    try { await navigator.share({title: '星岩会师', text: '来和我一起闯关。', url: actualLink}); }
    catch (error) { if (error.name !== 'AbortError') await copyInvitation(); }
  }

  function progressMessage(game, seat) {
    if (game.status === 'won') return '';
    const player = game.players[seat];
    const peer = game.players[seat === 'A' ? 'B' : 'A'];
    if (room && !room.connected) return '连接中断，正在尝试恢复对局…';
    if (player.dead) return '复活倒计时 ' + Math.ceil(player.respawn) + ' 秒';
    if (!peer.online) return '队友暂时离线，你可以继续前进';
    if (game.boss.active) return '';
    const area = gameEngine.level.arena;
    if (player.x >= area.x && player.x <= area.x + area.w) return '你已到达会合区，等待队友';
    return '';
  }

  function renderPlay(game, seat, now) {
    if (!game || !seat) return;
    if (!view || renderedRoom !== room) {
      view = PlatformerScene.create(byId('canvas'), gameEngine.level);
      renderedRoom = room;
    }
    PlatformerScene.draw(view, game, seat, now);
    const player = game.players[seat];
    const percent = value => Math.round(Math.min(100, Math.max(0, value)));
    const center = gameEngine.level.width / 2;
    const progressA = percent(100 * (game.players.A.x - game.players.A.startX) / (center - game.players.A.startX));
    const progressB = percent(100 * (game.players.B.startX - game.players.B.x) / (game.players.B.startX - center));
    setText(byId('progress'), '会合进度 A ' + progressA + '% · B ' + progressB + '%');
    for (const tag of ['A', 'B']) {
      const member = game.players[tag];
      const el = byId(tag === 'A' ? 'hud-a' : 'hud-b');
      const label = practice && tag === 'B' ? '练习搭档' : '玩家 ' + tag;
      const status = member.dead ? '复活 ' + Math.ceil(member.respawn) + 's' : !member.online ? '离线' : '♥ ' + member.hp + '/' + member.maxHp;
      const boost = member.upgraded ? ' · 武器升级' : '';
      const growth = member.growth > 0 ? ' · 巨化 ' + Math.ceil(member.growth) + 's' : '';
      setText(el, label + (tag === seat ? '（你）' : '') + ' · ' + status + boost + growth);
    }
    byId('boss-hud').hidden = !game.boss.active || game.status === 'won';
    if (game.boss.active && !acknowledgedBoss) {
      acknowledgedBoss = true;
      notice('守关战开始，两人的命中都会扣减守关者生命值。');
    }
    setText(byId('boss-hud'), '守关者 · ' + game.boss.hp + ' / ' + game.boss.maxHp);
    const message = progressMessage(game, seat);
    setText(byId('game-message'), message);
    byId('game-message').hidden = !message;
    if (game.status === 'won') {
      setText(byId('result-title'), '会师成功');
      setText(byId('result-body'), practice ? '你和练习搭档击败了星岩守关者。' : '你和好友击败了星岩守关者，双人关卡通关。');
      byId('result').hidden = false;
    } else byId('result').hidden = true;
    const sim = document.querySelector('[data-sim=offline]');
    if (sim) {
      sim.disabled = !room;
      setText(sim, room?.simulationOffline ? '恢复连接' : '模拟断线');
    }
    const down = document.querySelector('[data-sim=down]');
    if (down) down.disabled = player.dead || game.status !== 'playing' || Boolean(room && !room.connected);
    frameForUi = game;
    seatForUi = seat;
  }

  function tick(now) {
    const dt = Math.min(0.07, (now - time) / 1000);
    time = now;
    if (statusUntil && statusUntil <= now) { setText(byId('status'), ''); statusUntil = 0; }
    if (room) {
      room.tick(dt);
      if (room.error) returnHome(room.error);
      else {
        const message = !room.connected ? (room.game ? '重连中' : '连接中') : '房间 ' + room.label;
        setText(byId('connection'), message);
        if (room.game?.status && room.game.status !== 'waiting' && room.seat) {
          show('play');
          setText(byId('play-title'), '星岩峡谷 · 玩家 ' + room.seat);
          renderPlay(room.game, room.seat, now);
        } else {
          const ready = Boolean(room.game && room.connected && room.seat === 'A');
          byId('copy').disabled = !ready;
          byId('share').disabled = !ready;
          if (ready && !byId('invite-url').value) byId('invite-url').value = actualLink;
          setText(byId('room-id'), ready ? '房间 ' + room.label + ' · 等待好友' : '正在连接联机房间…');
        }
      }
    } else if (practice) {
      gameEngine.step(practice, {A: input, B: practicePartner(practice.players.B)}, dt);
      renderPlay(practice, 'A', now);
    }
    requestAnimationFrame(tick);
  }

  byId('create').addEventListener('click', () => openRoom());
  byId('practice').addEventListener('click', startPractice);
  byId('copy').addEventListener('click', copyInvitation);
  byId('share').addEventListener('click', shareInvitation);
  for (const button of document.querySelectorAll('[data-leave]')) button.addEventListener('click', () => returnHome());
  document.querySelector('[data-sim=offline]')?.addEventListener('click', () => room?.toggleOffline());
  document.querySelector('[data-sim=down]')?.addEventListener('click', () => {
    if (room) room.simulateDown();
    else if (frameForUi && seatForUi) gameEngine.knockout(frameForUi, seatForUi);
  });
  for (const button of buttons) {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pressed.set(event.pointerId, button.dataset.control);
      updateInput();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, event => {
      pressed.delete(event.pointerId);
      updateInput();
    });
    button.addEventListener('contextmenu', event => event.preventDefault());
  }
  window.addEventListener('keydown', event => {
    if (stage !== 'play' || !keyActions.has(event.code) || /^(INPUT|TEXTAREA|BUTTON)$/.test(event.target.tagName)) return;
    event.preventDefault();
    pressed.set(event.code, keyActions.get(event.code));
    updateInput();
  });
  window.addEventListener('keyup', event => {
    if (pressed.delete(event.code)) updateInput();
  });
  window.addEventListener('blur', releaseInput);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseInput();
    room?.setVisible(!document.hidden);
  });
  window.addEventListener('offline', () => { releaseInput(); room?.setVisible(false); });
  window.addEventListener('online', () => room?.setVisible(!document.hidden));
  window.addEventListener('hashchange', () => {
    const code = roomEngine.codeFromLocation();
    if (code && room?.code !== code) openRoom(code);
    else if (!code && room) returnHome();
  });

  const code = roomEngine.codeFromLocation();
  if (code) openRoom(code);
  else show('home');
  requestAnimationFrame(tick);
})();
