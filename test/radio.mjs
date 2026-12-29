// Simulated radio: devices “in the air”, with the same interface as src/platform/native.js. down disconnects everything, deaf keeps individual pairs apart.
export class Air {
  constructor({ delay = 2, every = 40 } = {}) { this.radios = new Set(); this.delay = delay; this.links = 0; this.rssi = undefined; this.frames = []; this.timer = setInterval(() => this.#beacon(), every); this.timer.unref?.(); }
  close() { clearInterval(this.timer); for (const r of this.radios) r.stop(); }
  #beacon() { for (const a of this.radios) for (const b of this.radios) if (a !== b && a.id && b.id && this.near(a, b)) a.onevent?.({ t: 'seen', id: b.id, rssi: this.rssi }); }
  near() { return !this.down; }
  setDown(down) { this.down = down; if (down) for (const r of this.radios) r.drop(); }
  radio() {
    const air = this, ends = new Map();
    const radio = {
      onevent: null, id: null, dials: 0,
      async start(id) { radio.id = id; air.radios.add(radio); },
      async rotate(id) { radio.id = id; },
      async stop() { radio.drop(true); radio.id = null; air.radios.delete(radio); },
      async connect(id) {
        radio.dials++; await air.wait();
        const peer = [...air.radios].find(r => r.id === id && r !== radio && air.near(radio, r));
        if (!peer) throw new Error('Nicht erreichbar');
        const mine = `v${++air.links}`, theirs = `v${++air.links}`;
        ends.set(mine, { peer, other: theirs }); peer.ends.set(theirs, { peer: radio, other: mine });
        peer.onevent?.({ t: 'link', link: theirs, id: null, out: false });
        return mine;
      },
      async send(link, data) {
        const end = ends.get(link); if (!end) throw new Error('Getrennt');
        if (end.lost) return air.wait();
        const copy = Uint8Array.from(data); air.frames.push(copy); await air.wait();
        if (!end.peer.ends.has(end.other)) throw new Error('Getrennt');
        end.peer.onevent?.({ t: 'data', link: end.other, data: copy });
      },
      async close(link, bye = true) { const end = ends.get(link); if (!end) return; ends.delete(link); if (end.peer.ends.delete(end.other)) end.peer.onevent?.({ t: 'closed', link: end.other, bye }); },
      drop(bye = false) { for (const link of [...ends.keys()]) { radio.close(link, bye); radio.onevent?.({ t: 'closed', link }); } },
      /** The sending direction has gone silent: only this device notices and hangs up, on the other side frames still go nowhere for a while. */
      fade(after = 5000) {
        for (const [link, { peer, other }] of [...ends]) {
          ends.delete(link); peer.ends.get(other).lost = true; radio.onevent?.({ t: 'closed', link, silent: true });
          setTimeout(() => { if (peer.ends.delete(other)) peer.onevent?.({ t: 'closed', link: other }); }, after).unref?.();
        }
      },
      ends,
    };
    return radio;
  }
  wait() { return new Promise(r => setTimeout(r, this.delay)); }
}
