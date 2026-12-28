// Alles, was am Gerät hängt. In der nativen Hülle kommen Galerie, Funk und Benachrichtigungen über native.js dazu.
import { QUALITIES, encodeFace, encodeShot, encodeImage, isMoving, openFace, readFile } from './image.js';
import { startRecording } from './recorder.js';
import { gallery, safeName, saveManually } from './gallery.js';
import { native, nativeGallery } from './native.js';
import { place } from './place.js';
import { canScan, qrSvg, scan } from './qr.js';
import * as speech from './speech.js';

/** In der Hülle gibt es keine Downloads: „Sichern“ legt Bilder in die Galerie, alles andere in den Ordner „Downloads“. */
const keep = async (name, bytes, mime) => { await nativeGallery.save(safeName(name, mime), bytes, mime); return /^(image|video)\//.test(mime) ? 'gallery' : native.staysAwake ? 'folder' : 'files'; };
const share = native ? native.share : navigator.share && (text => navigator.share({ title: 'Accanto', text }));
const home = native?.home ?? `${location.origin}${location.pathname}`;

export const platform = { QUALITIES, encodeImage, encodeFace, encodeShot, openFace, isMoving, readFile, startRecording, gallery: native ? nativeGallery : gallery, saveManually: native ? keep : saveManually, native, place, share, speech, home, qrSvg, canScan, scan };
