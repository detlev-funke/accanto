// Received pictures end up in a folder of the user's (e.g. “Bilder/Accanto”).
// The app only remembers the file name and, in a mini database of its own, the folder.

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
  if (await dir?.queryPermission(RW) !== 'granted') throw new Error('Accanto doesn’t have access to the gallery folder.');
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

  /** Choose a folder; false if the user cancels. */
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

  /** Renew the permission after a restart; true if granted. */
  async unlock() {
    return await (await folder())?.requestPermission(RW) === 'granted';
  },

  /** Saves without ever overwriting anything and returns the final name. */
  async save(name, bytes, mime) {
    const dir = await openFolder();
    // The lock applies across all tabs: otherwise two pictures could find the same free name.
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
          NotFoundError: 'The gallery folder is gone. Please choose it again.',
          QuotaExceededError: 'Your device is out of space.',
        }[e.name] ?? 'Couldn’t save the photo to the gallery folder.', { cause: e });
      }
    });
  },

  /** null if the user has deleted the file; throws as long as access to the folder is not granted. */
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
      if (e.name !== 'TypeMismatchError') throw e; // a subfolder of the same name counts as taken
    }
  }
}

const EXTENSIONS = {
  'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/gif': ['gif'], 'image/webp': ['webp'], 'image/avif': ['avif'],
  'image/heic': ['heic'], 'image/heif': ['heif', 'heic'], 'audio/mp4': ['m4a', 'mp4'], 'audio/webm': ['webm'], 'audio/ogg': ['ogg', 'opus'], 'audio/mpeg': ['mp3'], 'text/csv': ['csv'],
};

/** Names come from strangers: no paths, control or special characters, and the extension matches the type. */
export function safeName(name, mime) {
  let s = String(name ?? '').split(/[/\\]/).pop()
    .replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/[<>:"|?*]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  const [, stem, ext] = s.match(/^(.+)\.([^.\s]{1,10})$/) ?? [null, s, ''];
  const allowed = EXTENSIONS[mime];
  const keep = !allowed || allowed.includes(ext.toLowerCase());
  const base = [...(keep ? stem : s)].slice(0, 80).join('').trim() || 'Accanto';
  const end = keep ? ext : allowed[0];
  // Device names reserved on Windows
  return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base.split('.')[0]) ? '_' : '') + base + (end && `.${end}`);
}

/** Save a single file: on the phone through the share menu, otherwise as a download. → 'download', 'shared' (the phone does not say where to) or false if cancelled */
export async function saveManually(name, bytes, mime) {
  const file = new File([bytes], safeName(name, mime), { type: mime });
  // Only iOS offers “Save Image” there; on Android a download shows up in the gallery by itself.
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return false;
      if (e.name !== 'NotAllowedError') throw e; // the tap was too long ago → download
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
