// Everything that depends on the device. In the native shell, gallery, Bluetooth and notifications are added through native.js.
import { QUALITIES, copyImage, encodeFace, encodeShot, encodeImage, isMoving, openFace, readFile } from './image.js';
import { startRecording } from './recorder.js';
import { gallery, safeName, saveManually } from './gallery.js';
import { native, nativeGallery } from './native.js';
import { desk } from './desk.js';
import { openFile, opens } from './open.js';
import { place } from './place.js';
import { canScan, qrSvg, scan } from './qr.js';
import * as speech from './speech.js';
import * as translate from './translate.js';

/** There are no downloads in the shell: “Save” puts pictures in the gallery, everything else in the “Downloads” folder. */
const keep = async (name, bytes, mime) => { await nativeGallery.save(safeName(name, mime), bytes, mime); return /^(image|video)\//.test(mime) ? 'gallery' : native.staysAwake ? 'folder' : 'files'; };
const share = native ? native.share : navigator.share && (text => navigator.share({ title: 'Accanto', text }));
/** Files (File[]) and text to another app */
const shareFiles = native ? native.shareFiles : navigator.share && (async (files, text) => navigator.share({ ...(files.length && { files }), ...(text && { text }) }));
const home = native?.home ?? `${location.origin}${location.pathname}`;

export const platform = { QUALITIES, encodeImage, encodeFace, encodeShot, openFace, isMoving, readFile, copyImage: native ? async blob => native.copyImage(await blob) : copyImage, startRecording, gallery: native ? nativeGallery : gallery, saveManually: native ? keep : saveManually, opens, openFile, native, desk, place, share, shareFiles, speech, translate, home, qrSvg, canScan, scan };
