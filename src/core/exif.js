// What the camera wrote into a photo (EXIF): from JPEG, PNG, WebP, HEIC and AVIF. Comes from strangers, so every length is checked and everything is limited.
const MAX_TAGS = 200, MAX_TEXT = 300, MAX_LIST = 16, HEAD = 4 * 1024 * 1024;
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const IMAGE = { 0x010d: 'DocumentName', 0x010e: 'ImageDescription', 0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x0128: 'ResolutionUnit', 0x0131: 'Software', 0x0132: 'DateTime', 0x013b: 'Artist', 0x013c: 'HostComputer', 0x0213: 'YCbCrPositioning', 0x4746: 'Rating', 0x8298: 'Copyright', 0x0100: 'ImageWidth', 0x0101: 'ImageLength' };
const PHOTO = {
  0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8822: 'ExposureProgram', 0x8827: 'ISOSpeedRatings', 0x8830: 'SensitivityType', 0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x9010: 'OffsetTime', 0x9011: 'OffsetTimeOriginal', 0x9012: 'OffsetTimeDigitized',
  0x9101: 'ComponentsConfiguration', 0x9102: 'CompressedBitsPerPixel', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9203: 'BrightnessValue', 0x9204: 'ExposureBiasValue', 0x9205: 'MaxApertureValue', 0x9206: 'SubjectDistance', 0x9207: 'MeteringMode', 0x9208: 'LightSource', 0x9209: 'Flash', 0x920a: 'FocalLength', 0x9214: 'SubjectArea',
  0x9286: 'UserComment', 0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal', 0x9292: 'SubSecTimeDigitized', 0xa000: 'FlashpixVersion', 0xa001: 'ColorSpace', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa20e: 'FocalPlaneXResolution', 0xa20f: 'FocalPlaneYResolution', 0xa210: 'FocalPlaneResolutionUnit', 0xa217: 'SensingMethod', 0xa300: 'FileSource', 0xa301: 'SceneType',
  0xa401: 'CustomRendered', 0xa402: 'ExposureMode', 0xa403: 'WhiteBalance', 0xa404: 'DigitalZoomRatio', 0xa405: 'FocalLengthIn35mmFilm', 0xa406: 'SceneCaptureType', 0xa407: 'GainControl', 0xa408: 'Contrast', 0xa409: 'Saturation', 0xa40a: 'Sharpness', 0xa40c: 'SubjectDistanceRange', 0xa420: 'ImageUniqueID', 0xa430: 'CameraOwnerName', 0xa431: 'BodySerialNumber',
  0xa432: 'LensSpecification', 0xa433: 'LensMake', 0xa434: 'LensModel', 0xa435: 'LensSerialNumber', 0xa460: 'CompositeImage',
};
const GPS = { 0: 'GPSVersionID', 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude', 7: 'GPSTimeStamp', 8: 'GPSSatellites', 9: 'GPSStatus', 10: 'GPSMeasureMode', 11: 'GPSDOP', 12: 'GPSSpeedRef', 13: 'GPSSpeed', 14: 'GPSTrackRef', 15: 'GPSTrack', 16: 'GPSImgDirectionRef', 17: 'GPSImgDirection', 18: 'GPSMapDatum', 19: 'GPSDestLatitudeRef', 20: 'GPSDestLatitude', 21: 'GPSDestLongitudeRef', 22: 'GPSDestLongitude', 23: 'GPSDestBearingRef', 24: 'GPSDestBearing', 27: 'GPSProcessingMethod', 29: 'GPSDateStamp', 31: 'GPSHPositioningError' };
const SKIP = new Set([0x8769, 0x8825, 0xa005, 0x927c, 0x0201, 0x0202]); // links to other lists, the maker's secret notes, the thumbnail

const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const clean = s => s.replace(/\0[\s\S]*$/, '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim().slice(0, MAX_TEXT); // no direction marks or line breaks either
const text = bytes => clean(new TextDecoder().decode(bytes));

/** → the part that starts with the TIFF header, or null */
function find(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), tiff = at => at >= 0 && at + 8 <= b.length && ['II*\0', 'MM\0*'].includes(ascii(b, at, 4)) ? b.subarray(at) : null;
  const inner = (at, n) => tiff(ascii(b, at, 6) === 'Exif\0\0' ? at + 6 : at)?.subarray(0, n) ?? null;
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
      const mark = b[at + 1], n = view.getUint16(at + 2); if (mark === 0xda || n < 2) return null;
      if (mark === 0xe1 && ascii(b, at + 4, 6) === 'Exif\0\0') return inner(at + 4, n);
      at += 2 + n;
    }
    return null;
  }
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') { for (let at = 8; at + 12 <= b.length;) { const n = view.getUint32(at); if (ascii(b, at + 4, 4) === 'eXIf') return inner(at + 8, n); at += 12 + n; } return null; }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') { for (let at = 12; at + 8 <= b.length;) { const n = view.getUint32(at + 4, true); if (ascii(b, at, 4) === 'EXIF') return inner(at + 8, n); at += 8 + n + n % 2; } return null; }
  if (ascii(b, 4, 4) === 'ftyp') for (let at = 16, end = Math.min(b.length, HEAD) - 14; at < end; at++) if (b[at] === 69 && ascii(b, at, 6) === 'Exif\0\0' && tiff(at + 6)) return tiff(at + 6);
  return tiff(0);
}

/** bytes of a picture → { all: [[name, text]], make, model, lens, software, by, about, taken: { day: [y, m, d], time: [h, m], zone }, exposure, aperture, iso, focal, focal35, flash, lat, lon, altitude } or null */
export function readExif(bytes) {
  try { const part = find(bytes); return part && parse(part); } catch { return null; } // broken: as if there were none
}
function parse(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), little = b[0] === 0x49, u16 = at => view.getUint16(at, little), u32 = at => view.getUint32(at, little), got = new Map(), seen = new Set();
  function value(type, n, at) {
    if (type === 2) return text(b.subarray(at, at + Math.min(n, 4 * MAX_TEXT)));
    if (type === 7) return b.subarray(at, at + Math.min(n, 4 * MAX_TEXT));
    const one = { 1: i => b[i], 6: i => view.getInt8(i), 3: u16, 8: i => view.getInt16(i, little), 4: u32, 9: i => view.getInt32(i, little), 5: i => u32(i) / u32(i + 4), 10: i => view.getInt32(i, little) / view.getInt32(i + 4, little), 11: i => view.getFloat32(i, little), 12: i => view.getFloat64(i, little) }[type];
    return Array.from({ length: Math.min(n, MAX_LIST) }, (_, i) => one(at + i * SIZE[type]));
  }
  function list(at, names) {
    if (!at || seen.has(at) || at + 2 > b.length) return; seen.add(at);
    for (let i = 0, n = u16(at); i < n && got.size < MAX_TAGS; i++) {
      const row = at + 2 + i * 12; if (row + 12 > b.length) return;
      const tag = u16(row), type = u16(row + 2), count = u32(row + 4), long = (SIZE[type] ?? 0) * count, from = long > 4 ? u32(row + 8) : row + 8;
      if (names === IMAGE && tag === 0x8769) { list(u32(row + 8), PHOTO); continue; }
      if (names === IMAGE && tag === 0x8825) { list(u32(row + 8), GPS); continue; }
      if (!long || SKIP.has(tag) || from + long > b.length) continue;
      const name = names[tag] ?? `0x${tag.toString(16).padStart(4, '0')}`; if (!got.has(name)) got.set(name, value(type, count, from));
    }
  }
  list(u32(4), IMAGE);
  const words = name => typeof got.get(name) === 'string' ? got.get(name) : '', number = name => { const x = got.get(name); return Array.isArray(x) && Number.isFinite(x[0]) ? x[0] : null; }, above = name => { const x = number(name); return x > 0 ? x : null; };
  const all = [...got].map(([name, x]) => [name, shown(name, x)]).filter(x => x[1]); if (!all.length) return null;
  const make = words('Make'), model = words('Model'), angle = (name, ref, max) => {
    const x = got.get(name); if (!Array.isArray(x) || x.length < 3) return null;
    const d = (x[0] + (x[1] || 0) / 60 + (x[2] || 0) / 3600) * (/^[SW]/i.test(words(ref)) ? -1 : 1); return Number.isFinite(d) && Math.abs(d) <= max ? d : null;
  };
  let lat = angle('GPSLatitude', 'GPSLatitudeRef', 90), lon = angle('GPSLongitude', 'GPSLongitudeRef', 180); if (lat === null || lon === null || (!lat && !lon)) lat = lon = null; // 0/0 means: did not know
  const high = number('GPSAltitude');
  return {
    all, make, model: model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim(), lens: words('LensModel'), software: words('Software'), by: words('Artist') || words('Copyright'), about: words('ImageDescription'),
    taken: when(words('DateTimeOriginal') || words('DateTimeDigitized') || words('DateTime'), words('OffsetTimeOriginal') || words('OffsetTime')),
    exposure: above('ExposureTime'), aperture: above('FNumber'), iso: above('ISOSpeedRatings'), focal: above('FocalLength'), focal35: above('FocalLengthIn35mmFilm'), flash: number('Flash') === null ? null : !!(number('Flash') & 1),
    lat, lon, altitude: lat === null || high === null ? null : number('GPSAltitudeRef') === 1 ? -high : high,
  };
}
function when(s, zone) {
  const x = s.match(/^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d)/)?.slice(1).map(Number); if (!x) return null;
  const [y, mo, d, h, mi] = x; return y > 1800 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 24 && mi < 60 ? { day: [y, mo, d], time: [h, mi], zone: /^[+-]\d\d:\d\d$/.test(zone) ? zone : '' } : null;
}
function shown(name, x) {
  if (typeof x === 'string') return x;
  if (!Array.isArray(x)) { const s = name === 'UserComment' && /^(ASCII|UNICODE)/.test(ascii(x, 0, 8)) ? text(x.subarray(8)) : text(x); return /^[\x20-\x7e]+$/.test(s) ? s : [...x.subarray(0, MAX_LIST)].map(v => v.toString(16).padStart(2, '0')).join(' '); }
  return x.map(v => Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6) : '–').join(', ');
}
