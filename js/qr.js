import qrcode from './vendor/qrcode.js';
/** Returns an SVG string with a QR code for `text`. */
export function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}
