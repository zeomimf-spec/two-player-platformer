(() => {
  'use strict';

  const relay = 'wss://broker.hivemq.com:8884/mqtt';
  const roomLife = 60 * 60 * 1000;
  const resultLife = 10 * 60 * 1000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const seats = ['A', 'B'];
  const idle = Object.freeze({left: false, right: false, jump: false, attack: false});
  const signatureOptions = {name: 'ECDSA', hash: 'SHA-256'};
  const identityOptions = {name: 'ECDSA', namedCurve: 'P-256'};
  const validCode = /^[0-9a-f]{64}$/;
  let identityPromise;

  const random = length => crypto.getRandomValues(new Uint8Array(length));
  const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  const unhex = value => Uint8Array.from(value.match(/../g), byte => parseInt(byte, 16));
  const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const unbase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const digest = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  const fingerprint = jwk => digest(encoder.encode(jwk.x + ':' + jwk.y));

  async function deviceIdentity() {
    if (!identityPromise) identityPromise = (async () => {
      const storageKey = 'xingyan-device-v1';
      let jwk;
      let privateKey;
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (saved) {
          jwk = saved.public;
          privateKey = await crypto.subtle.importKey('jwk', saved.private, identityOptions, false, ['sign']);
        }
      } catch { /* The current browser may restrict local storage. */ }
      if (!privateKey) {
        const keys = await crypto.subtle.generateKey(identityOptions, true, ['sign', 'verify']);
        jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
        privateKey = keys.privateKey;
        try {
          localStorage.setItem(storageKey, JSON.stringify({public: jwk, private: await crypto.subtle.exportKey('jwk', privateKey)}));
        } catch { /* The room remains usable until the tab closes. */ }
      }
      return {id: await fingerprint(jwk), jwk, privateKey};
    })();
    return identityPromise;
  }

  function codeFromLocation() {
    return new URLSearchParams(location.hash.slice(1)).get('room');
  }

  function makeLink(code) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = 'room=' + code;
    return url.href;
  }

  class Room {
    constructor(code = null) {
      this.creating = code === null;
      this.code = code ?? hex(random(32));
      this.link = makeLink(this.code);
      this.label = this.code.slice(0, 6).toUpperCase();
      this.seat = this.creating ? 'A' : null;
      this.frame = null;
      this.client = null;
      this.status = 'connecting';
      this.error = '';
      this.visible = !document.hidden;
      this.simulationOffline = false;
      this.readyAt = 0;
      this.lastFrameAt = 0;
      this.localInput = {...idle};
      this.jumpSerial = 0;
      this.jumpUntil = 0;
      this.jumpFrame = null;
      this.frameHistory = [];
      this.presence = {A: null, B: null};
      this.keys = new Map();
      this.lastPresenceAt = 0;
      this.lastSnapshotAt = 0;
      this.lastRetainedAt = 0;
      this.closed = false;
      this.serial = 0;
      this.incoming = Promise.resolve();
    }

    get game() { return this.frame?.game; }
    get connected() { return this.status === 'online' && !this.simulationOffline; }
    get leading() { return this.frame?.leader === this.seat; }

    async start() {
      if (!validCode.test(this.code)) return this.fail('邀请已失效，请让好友重新发送链接。');
      if (!globalThis.mqtt || !crypto.subtle) return this.fail('当前浏览器无法连接联机房间，请用系统浏览器打开。');
      try {
        [this.device, this.secret, this.topic] = await Promise.all([
          deviceIdentity(),
          crypto.subtle.importKey('raw', unhex(this.code), 'AES-GCM', false, ['encrypt', 'decrypt']),
          digest(unhex(this.code)).then(value => 'xingyan-platformer/1/' + value),
        ]);
      } catch {
        return this.fail('无法准备联机房间，请重新打开页面。');
      }
      if (this.closed) return;
      this.client = mqtt.connect(relay, {
        clientId: 'xy_' + hex(random(10)), protocolVersion: 5, clean: true,
        connectTimeout: 7000, keepalive: 10, reconnectPeriod: 1600,
        resubscribe: false, queueQoSZero: false,
      });
      this.client.on('connect', () => this.subscribe());
      this.client.on('message', (topic, bytes) => {
        if (this.simulationOffline || this.closed || bytes.length < 29 || bytes.length > 60000) return;
        this.incoming = this.incoming.then(() => this.receive(bytes)).catch(() => {});
      });
      this.client.on('close', () => {
        if (!this.closed) this.status = this.frame ? 'reconnecting' : 'connecting';
      });
      this.client.on('error', () => {});
      this.initialTimer = setTimeout(() => {
        if (this.frame && this.seat) return;
        if (!this.client.connected) this.fail('联机服务连接失败，请重试或先试单人练习。');
        else this.fail(this.frame ? '房主暂时离线，请稍后重试。' : '邀请已失效，请让好友重新发送链接。');
      }, 11500);
    }

    subscribe() {
      this.client.subscribe([this.topic + '/state', this.topic + '/action'], {qos: 0}, error => {
        if (this.closed) return;
        if (error) { this.status = 'reconnecting'; return; }
        this.status = 'online';
        this.readyAt = performance.now();
        if (this.creating && !this.frame) {
          this.frame = {
            term: 1, revision: 0, leader: 'A', expires: Date.now() + roomLife,
            members: {A: {id: this.device.id, jwk: this.device.jwk}, B: null},
            game: PlatformerGame.createState(),
          };
          this.frame.game.players.A.online = true;
          this.lastFrameAt = performance.now();
          this.publishState(true);
        }
      });
    }

    fail(message) {
      this.error = message;
      this.status = 'error';
      this.close(false);
    }

    async send(packet, channel = 'action', retain = false) {
      if (!this.client?.connected || this.closed || this.simulationOffline) return;
      packet.id = this.device.id;
      packet.serial = this.serial = Math.max(this.serial + 1, Date.now() * 100);
      const content = JSON.stringify(packet);
      try {
        const signature = base64(await crypto.subtle.sign(signatureOptions, this.device.privateKey, encoder.encode(content)));
        const iv = random(12);
        const body = new Uint8Array(await crypto.subtle.encrypt(
          {name: 'AES-GCM', iv}, this.secret, encoder.encode(JSON.stringify({content, signature})),
        ));
        if (!this.client.connected) return;
        const bytes = new Uint8Array(12 + body.length);
        bytes.set(iv);
        bytes.set(body, 12);
        const options = retain
          ? {qos: 0, retain: true, properties: {messageExpiryInterval: Math.max(1, Math.ceil((this.frame.expires - Date.now()) / 1000))}}
          : {qos: 0};
        this.client.publish(this.topic + '/' + channel, bytes, options);
      } catch { /* The next refresh or state broadcast can recover a missed packet. */ }
    }

    async verified(jwk, id, content, signature) {
      if (!jwk || typeof id !== 'string' || id.length !== 64) return false;
      let known = this.keys.get(id);
      if (!known) {
        if (id !== await fingerprint(jwk)) return false;
        known = await crypto.subtle.importKey('jwk', jwk, identityOptions, false, ['verify']);
      }
      const ok = await crypto.subtle.verify(signatureOptions, known, unbase64(signature), encoder.encode(content));
      if (ok && (this.keys.has(id) || this.keys.size < 16)) this.keys.set(id, known);
      return ok;
    }

    async receive(bytes) {
      if (this.closed || this.simulationOffline) return;
      const plaintext = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.subarray(0, 12)}, this.secret, bytes.subarray(12));
      const {content, signature} = JSON.parse(decoder.decode(plaintext));
      const packet = JSON.parse(content);
      if (!packet.id || packet.id === this.device.id) return;
      if (packet.type === 'state') {
        const next = packet.frame;
        const member = next?.members?.[next.leader];
        if (!member || member.id !== packet.id || !seats.includes(next.leader) || !next.game?.players?.A || !next.game?.players?.B) return;
        if (!Number.isSafeInteger(next.term) || !Number.isSafeInteger(next.revision) || next.expires <= Date.now()) return;
        const current = this.frame;
        if (current) {
          if (seats.some(seat => current.members[seat] && current.members[seat].id !== next.members[seat]?.id)) return;
          if (next.term < current.term || (next.term === current.term && next.revision <= current.revision)) return;
        }
        if (!await this.verified(member.jwk, packet.id, content, signature) || this.closed) return;
        const seat = seats.find(value => next.members[value]?.id === this.device.id);
        if (!seat && next.members.B) { this.fail('房间已满，两个席位已由原玩家保留。'); return; }
        this.seat = seat ?? null;
        this.frame = next;
        this.lastFrameAt = performance.now();
        if (this.seat) clearTimeout(this.initialTimer);
        return;
      }
      if (!this.frame || !this.leading || !this.visible || !Number.isSafeInteger(packet.serial)) return;
      const seat = seats.find(value => this.frame.members[value]?.id === packet.id);
      if (packet.type === 'join' && !seat && !this.frame.members.B && this.frame.game.status === 'waiting') {
        if (!await this.verified(packet.jwk, packet.id, content, signature) || this.closed) return;
        this.frame.members.B = {id: packet.id, jwk: packet.jwk};
        this.frame.game.status = 'playing';
        this.frame.game.players.B.online = true;
        this.presence.B = {at: performance.now(), active: true, controls: idle, serial: packet.serial};
        this.publishState(true);
      } else if ((packet.type === 'input' || packet.type === 'down') && seat) {
        if (packet.serial <= (this.presence[seat]?.serial ?? 0)) return;
        if (!await this.verified(this.frame.members[seat].jwk, packet.id, content, signature) || this.closed) return;
        if (packet.type === 'down') {
          PlatformerGame.knockout(this.game, seat);
          if (this.presence[seat]) this.presence[seat].serial = packet.serial;
          this.publishState(true);
          return;
        }
        const controls = Object.fromEntries(Object.keys(idle).map(key => [key, packet.controls?.[key] === true]));
        const previous = this.presence[seat];
        const jumpSerial = Number.isSafeInteger(packet.jumpSerial) ? packet.jumpSerial : 0;
        const now = performance.now();
        const newJump = jumpSerial > (previous?.jumpSerial ?? 0);
        const caughtUp = newJump && this.correctLateJump(seat, packet.jumpFrame, controls, now);
        const jumpUntil = caughtUp ? 0 : newJump ? now + 230 : previous?.jumpUntil ?? 0;
        this.presence[seat] = {at: now, active: packet.active === true, controls, serial: packet.serial, jumpSerial, jumpUntil};
      }
    }

    publishState(force = false) {
      if (!this.connected || this.closed || !this.frame) return;
      const now = performance.now();
      this.frame.revision += 1;
      const retain = force || now - this.lastRetainedAt >= 900;
      if (retain) this.lastRetainedAt = now;
      this.lastSnapshotAt = now;
      this.lastFrameAt = now;
      if (this.game.status === 'playing') {
        const {revision, term} = this.frame;
        const players = Object.fromEntries(seats.map(seat => [seat, {...this.game.players[seat]}]));
        this.frameHistory.push({revision, term, at: now, players});
        if (this.frameHistory.length > 32) this.frameHistory.shift();
      }
      void this.send({type: 'state', frame: this.frame}, 'state', retain);
    }

    publishPresence(force = false) {
      if (!this.connected || !this.frame || this.closed) return;
      const now = performance.now();
      if (!force && now - this.lastPresenceAt < (this.seat ? 180 : 650)) return;
      this.lastPresenceAt = now;
      if (this.seat) {
        void this.send({type: 'input', active: this.visible, controls: this.visible ? this.localInput : idle,
          jumpSerial: this.jumpSerial, jumpFrame: this.jumpFrame});
      } else {
        void this.send({type: 'join', jwk: this.device.jwk});
      }
    }

    setInput(input) {
      if (Object.keys(idle).every(key => this.localInput[key] === input[key])) return;
      if (input.jump && !this.localInput.jump) {
        this.jumpSerial = Math.max(Date.now(), this.jumpSerial + 1);
        this.jumpUntil = performance.now() + 230;
        this.jumpFrame = this.frame ? {term: this.frame.term, revision: this.frame.revision} : null;
      }
      this.localInput = {...input};
      this.publishPresence(true);
    }

    simulateDown() {
      if (!this.connected || !this.seat) return;
      if (this.leading) {
        PlatformerGame.knockout(this.game, this.seat);
        this.publishState(true);
      } else void this.send({type: 'down'});
    }

    correctLateJump(seat, from, controls, now) {
      if (!from || from.term !== this.frame.term || this.game.status !== 'playing') return false;
      // A hop can arrive after the player has already walked off the platform on the authority's clock.
      const snapshot = this.frameHistory.find(frame => frame.term === from.term && frame.revision === from.revision);
      if (!snapshot || now - snapshot.at > 1600) return false;
      const player = this.game.players[seat];
      const earlier = snapshot.players[seat];
      if (player.grounded || player.y < earlier.y || Math.abs(player.x - earlier.x) < 52) return false;
      return PlatformerGame.replayJump(player, earlier, controls, (now - snapshot.at) / 1000);
    }

    setVisible(visible) {
      if (this.visible === visible) return;
      this.visible = visible;
      if (!visible) this.localInput = {...idle};
      if (!visible) this.jumpUntil = 0;
      this.publishPresence(true);
      if (!visible && this.leading && this.seat && this.connected) {
        this.game.players[this.seat].online = false;
        this.publishState(true);
      }
      if (visible) this.readyAt = performance.now();
    }

    toggleOffline() {
      if (!this.simulationOffline) {
        this.setVisible(false);
        this.simulationOffline = true;
        this.status = 'reconnecting';
        setTimeout(() => this.client?.stream?.destroy(), 200);
      } else {
        this.simulationOffline = false;
        this.setVisible(!document.hidden);
        if (this.client?.connected) this.subscribe();
      }
    }

    tick(dt) {
      if (!this.connected || this.closed || !this.frame) return;
      if (this.frame.expires <= Date.now()) { this.fail('邀请已失效，请创建新的房间。'); return; }
      this.publishPresence();
      if (!this.seat || !this.visible) return;
      const now = performance.now();
      if (now - this.readyAt < 450) return;
      if (!this.leading) {
        const lostLeader = now - this.lastFrameAt > 2550;
        const leftLeader = !this.game.players[this.frame.leader].online && now - this.lastFrameAt > 500;
        if (!lostLeader && !leftLeader) return;
        this.frame.leader = this.seat;
        this.frame.term += 1;
        this.frame.revision = 0;
        this.publishState(true);
      }
      const inputs = {};
      for (const seat of seats) {
        const peer = this.presence[seat];
        const online = seat === this.seat || Boolean(peer?.active && now - peer.at < 2100);
        this.game.players[seat].online = online;
        if (!online) inputs[seat] = idle;
        else {
          const controls = seat === this.seat ? this.localInput : peer.controls;
          const jumpUntil = seat === this.seat ? this.jumpUntil : peer.jumpUntil;
          inputs[seat] = jumpUntil > now && !controls.jump ? {...controls, jump: true} : controls;
        }
      }
      const before = this.game.status;
      PlatformerGame.step(this.game, inputs, dt);
      if (this.game.status === 'won' && before !== 'won') this.frame.expires = Date.now() + resultLife;
      const period = this.game.status === 'playing' ? 85 : 800;
      if (before !== this.game.status || now - this.lastSnapshotAt >= period) this.publishState(before !== this.game.status);
    }

    close(notify = true) {
      if (this.closed) return;
      clearTimeout(this.initialTimer);
      if (notify && this.connected) this.setVisible(false);
      const client = this.client;
      setTimeout(() => client?.end(true), 300);
      this.closed = true;
    }
  }

  globalThis.PlatformerRoom = {Room, codeFromLocation, validCode};
})();
