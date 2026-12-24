// Kontaktaustausch per Web Bluetooth. Browser können sich nur verbinden (Central), nicht selbst gefunden werden:
// Die Gegenstelle muss den Dienst aus core/ble-profile.js anbieten, also eine native Hülle sein.
import { CARD_UUID, SERVICE_UUID, decodeCard, encodeCard } from '../core/ble-profile.js';

const TIMEOUT = 15_000;

export const bluetooth = {
  async available() {
    return await navigator.bluetooth?.getAvailability?.().catch(() => false) ?? false;
  },

  /** Braucht eine Nutzer-Geste. Liefert die Karte des Gegenübers oder null, wenn der Nutzer abbricht. */
  async exchange(me) {
    if (!navigator.bluetooth) throw new Error('Dein Browser unterstützt kein Bluetooth.');
    const mine = encodeCard(me);
    let device;
    try {
      device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }] });
    } catch (e) {
      if (e.name !== 'NotFoundError') throw new Error('Accanto darf Bluetooth nicht benutzen. Erlaube es in den Einstellungen deines Browsers.', { cause: e });
      // Denselben Fehler gibt es für „abgebrochen“ und „kein Adapter“.
      if (await this.available()) return null;
      throw new Error('Bluetooth ist ausgeschaltet oder nicht vorhanden.', { cause: e });
    }

    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Das andere Gerät antwortet nicht. Geht näher zusammen und versucht es noch einmal.')), TIMEOUT);
    });
    try {
      return await Promise.race([swapCards(device, mine), timeout]);
    } finally {
      clearTimeout(timer);
      device.gatt.disconnect(); // bricht auch einen noch laufenden Verbindungsaufbau ab
    }
  },
};

async function swapCards(device, mine) {
  let view;
  try {
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const card = await service.getCharacteristic(CARD_UUID);
    view = await card.readValue();
    await card.writeValueWithResponse(mine);
  } catch (e) {
    throw new Error('Die Bluetooth-Verbindung ist abgebrochen. Versucht es noch einmal.', { cause: e });
  }
  return decodeCard(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}
