// Alles, was am Gerät hängt. Native Hüllen tauschen nur diesen Ordner aus.
import { QUALITIES, encodeImage } from './image.js';
import { startRecording } from './recorder.js';
import { gallery, saveManually } from './gallery.js';
import { bluetooth } from './bluetooth.js';
import { canScan, qrSvg, scan } from './qr.js';

export const platform = { QUALITIES, encodeImage, startRecording, gallery, saveManually, bluetooth, qrSvg, canScan, scan };
