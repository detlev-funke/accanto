#if DEBUG
import UIKit
import WebKit

/// Selbstauskunft für ios/simulator.sh: Mit `--probe` gestartet, schreibt die App nach dem Laden auf, was die WebView unter unserer Adresse kann.
@MainActor enum Probe {
  static func begin() {
    guard CommandLine.arguments.contains("--probe") else { return }
    let watch = "window.fehler = []; for (const t of ['error', 'unhandledrejection', 'securitypolicyviolation']) addEventListener(t, e => fehler.push(t + ': ' + (e.message ?? e.reason?.message ?? e.blockedURI)), true);"
    Shell.shared.web.configuration.userContentController.addUserScript(WKUserScript(source: watch, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    Shell.shared.web.load(URLRequest(url: WebFiles.start))
    later(2_000) { ask(15) }
  }

  /// Beim ersten, langsamen Start kann die Seite erst nach der Frage da sein; dann bricht WebKit sie ab.
  private static func ask(_ tries: Int) {
    Shell.shared.web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { r in
      var out: [String: Any]
      switch r {
      case .success(let v): out = v as? [String: Any] ?? [:]
      case .failure(let e):
        if tries > 0 { return later(2_000) { ask(tries - 1) } }
        out = ["fehler": ["\(e)"]]
      }
      out["funk"] = Shell.shared.radio.state; out["fassung"] = Shell.version; out["ios"] = UIDevice.current.systemVersion
      let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("probe.json")
      try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]).write(to: file, options: .atomic)
    }
  }

  private static let script = """
    const wait = (p, ms = 6000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Frist')), ms))]).catch(e => 'FEHLT ' + (e.name ?? '') + ' ' + e.message);
    for (let i = 0; i < 60 && !document.body?.innerText.trim(); i++) await new Promise(r => setTimeout(r, 500));
    const store = await wait(new Promise((ok, no) => {
      const open = indexedDB.open('probe', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('s');
      open.onerror = () => no(open.error);
      open.onsuccess = () => {
        const s = open.result.transaction('s', 'readwrite').objectStore('s'), old = s.get('n');
        old.onsuccess = () => { const n = (old.result ?? 0) + 1, put = s.put(n, 'n'); put.transaction.oncomplete = () => ok(n); put.onerror = () => no(put.error); };
      };
    }));
    const record = async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), rec = new MediaRecorder(stream), parts = [];
      rec.ondataavailable = e => parts.push(e.data);
      rec.start();
      await new Promise(r => setTimeout(r, 1000));
      await new Promise(r => { rec.onstop = r; rec.stop(); });
      stream.getTracks().forEach(t => t.stop());
      return rec.mimeType + ' ' + new Blob(parts).size + ' Byte';
    };
    const galerie = async () => { // ein Bild hin und zurück, in mehreren Stücken
      const { nativeGallery } = await import(new URL('src/platform/native.js', location.href)), sent = crypto.getRandomValues(new Uint8Array(65536)), all = new Uint8Array(500_000).map((_, i) => sent[i % 65536]);
      const uri = await nativeGallery.save('probe.bin', all, 'application/octet-stream'), back = new Uint8Array(await (await nativeGallery.read(uri)).arrayBuffer());
      if (back.length !== all.length || back.some((x, i) => x !== all[i])) throw new Error('verändert');
      if (await nativeGallery.read(uri + 'x') !== null) throw new Error('Fehlendes gefunden');
      return back.length + ' Byte';
    };
    const plays = t => document.createElement('audio').canPlayType(t), records = t => MediaRecorder.isTypeSupported(t);
    return {
      adresse: location.href, sicher: isSecureContext, bruecke: !!window.accantoNative && !!window.accantoEvent, starts: store,
      sperre: await wait(navigator.locks.request('probe', () => true)), subtle: (await wait(crypto.subtle.digest('SHA-256', new Uint8Array(1)))).byteLength === 32,
      galerie: await wait(galerie()), mikrofon: !!navigator.mediaDevices?.getUserMedia, aufnahme: await wait(record()),
      nimmtMp4: records('audio/mp4;codecs=mp4a.40.2'), nimmtWebm: records('audio/webm;codecs=opus'), spieltMp4: plays('audio/mp4;codecs=mp4a.40.2'), spieltWebm: plays('audio/webm;codecs=opus'),
      barcode: 'BarcodeDetector' in window, schrift: document.fonts.size, raender: getComputedStyle(document.documentElement).getPropertyValue('--safe-t').trim(),
      text: document.body.innerText.trim().slice(0, 300), fehler: window.fehler ?? [],
    };
    """
}
#endif
