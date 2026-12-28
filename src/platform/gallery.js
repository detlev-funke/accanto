// Empfangene Bilder landen in einem Ordner des Nutzers (z. B. „Bilder/Accanto“).
// Die App merkt sich nur den Dateinamen und – in einer eigenen Mini-Datenbank – den Ordner.

const RW = { mode: 'readwrite' };

async function folderStore(mode, run) {
  const db = await promise(Object.assign(indexedDB.open('accanto-geraet', 1), {
    onupgradeneeded() { this.result.createObjectStore('handles'); },
  }));
  try { return await promise(run(db.transaction('handles', mode).objectStore('handles'))); } finally { db.close(); }
}
const promise = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const folder = () => folderStore('readonly', s => s.get('galerie'));

async function openFolder() {
  const dir = await folder();
  if (await dir?.queryPermission(RW) !== 'granted') throw new Error('Der Galerie-Ordner ist nicht freigegeben.');
  return dir;
}

export const gallery = {
  get supported() { return typeof globalThis.showDirectoryPicker === 'function'; },

  async state() {
    if (!this.supported) return 'unsupported';
    const dir = await folder();
    if (!dir) return 'none';
    return await dir.queryPermission(RW) === 'granted' ? 'ready' : 'locked';
  },

  /** Ordner aussuchen; false, wenn der Nutzer abbricht. */
  async choose() {
    try {
      const dir = await showDirectoryPicker({ id: 'accanto-galerie', startIn: 'pictures', ...RW });
      await folderStore('readwrite', s => s.put(dir, 'galerie'));
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
      throw e;
    }
  },

  /** Freigabe nach einem Neustart erneuern; true, wenn erteilt. */
  async unlock() {
    return await (await folder())?.requestPermission(RW) === 'granted';
  },

  /** Speichert, ohne je etwas zu überschreiben, und liefert den endgültigen Namen. */
  async save(name, bytes, mime) {
    const dir = await openFolder();
    // Die Sperre gilt über alle Tabs: sonst könnten zwei Bilder denselben freien Namen finden.
    return navigator.locks.request('accanto-galerie', async () => {
      try {
        const free = await freeName(dir, safeName(name, mime));
        const file = await dir.getFileHandle(free, { create: true });
        let out;
        try {
          out = await file.createWritable();
          await out.write(bytes);
          await out.close();
        } catch (e) {
          await out?.abort().catch(() => {});
          await dir.removeEntry(free).catch(() => {});
          throw e;
        }
        return free;
      } catch (e) {
        throw new Error({
          NotFoundError: 'Der Galerie-Ordner ist nicht mehr da. Wähle ihn neu aus.',
          QuotaExceededError: 'Auf deinem Gerät ist kein Platz mehr.',
        }[e.name] ?? 'Das Bild konnte nicht in den Galerie-Ordner gespeichert werden.', { cause: e });
      }
    });
  },

  /** null, wenn der Nutzer die Datei gelöscht hat; wirft, solange der Ordner nicht freigegeben ist. */
  async read(name) {
    const dir = await openFolder();
    try {
      return await (await dir.getFileHandle(name)).getFile();
    } catch (e) {
      if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null;
      throw e;
    }
  },
};

async function freeName(dir, name) {
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem} (${n})${ext}`;
    try {
      await dir.getFileHandle(candidate);
    } catch (e) {
      if (e.name === 'NotFoundError') return candidate;
      if (e.name !== 'TypeMismatchError') throw e; // gleichnamiger Unterordner zählt als belegt
    }
  }
}

const EXTENSIONS = {
  'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/gif': ['gif'], 'image/webp': ['webp'], 'image/avif': ['avif'],
  'image/heic': ['heic'], 'image/heif': ['heif', 'heic'], 'audio/mp4': ['m4a', 'mp4'], 'audio/webm': ['webm'], 'audio/ogg': ['ogg', 'opus'], 'audio/mpeg': ['mp3'], 'text/csv': ['csv'],
};

/** Namen kommen von Fremden: keine Pfade, Steuer- oder Sonderzeichen, und die Endung passt zum Typ. */
export function safeName(name, mime) {
  let s = String(name ?? '').split(/[/\\]/).pop()
    .replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/[<>:"|?*]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  const [, stem, ext] = s.match(/^(.+)\.([^.\s]{1,10})$/) ?? [null, s, ''];
  const allowed = EXTENSIONS[mime];
  const keep = !allowed || allowed.includes(ext.toLowerCase());
  const base = [...(keep ? stem : s)].slice(0, 80).join('').trim() || 'Accanto';
  const end = keep ? ext : allowed[0];
  // Unter Windows reservierte Gerätenamen
  return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base.split('.')[0]) ? '_' : '') + base + (end && `.${end}`);
}

/** Einzelne Datei sichern: am Handy übers Teilen-Menü, sonst als Download. → 'download', 'shared' (wohin, sagt das Handy nicht) oder false, wenn abgebrochen */
export async function saveManually(name, bytes, mime) {
  const file = new File([bytes], safeName(name, mime), { type: mime });
  // Nur iOS bietet dort „Bild sichern“; auf Android taucht ein Download von selbst in der Galerie auf.
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return false;
      if (e.name !== 'NotAllowedError') throw e; // Tippen liegt zu lange zurück → Download
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'download';
}
