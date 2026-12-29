// Barcode encoders for labels: EAN-13 (the format the shop generates) and Code 128 (any other code, such as
// short codes like "0045" or letters and digits). Both produce a module pattern (1 = bar, 0 = space) plus SVG and
// TSPL output. barcodeKind() picks the right one for a product code, so a label never loses its barcode.

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
// The first digit selects which of the left six digits use L (odd) or G (even) encoding.
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function ean13CheckDigit(first12) {
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

// Accepts 12 digits (check digit is added) or 13 digits (check digit must be right). Returns null otherwise.
export function normaliseEan13(code) {
  const s = String(code ?? '').replace(/\s+/g, '');
  if (!/^\d{12,13}$/.test(s)) return null;
  const body = s.slice(0, 12);
  const check = ean13CheckDigit(body);
  if (s.length === 13 && s[12] !== check) return null;
  return body + check;
}

// Start guard 101, left digits, centre guard 01010, right digits, end guard 101.
export function ean13Modules(code) {
  const c = normaliseEan13(code);
  if (!c) return null;
  const pattern = PARITY[Number(c[0])];
  let bits = '101';
  for (let i = 0; i < 6; i++) bits += pattern[i] === 'L' ? L[Number(c[i + 1])] : G[Number(c[i + 1])];
  bits += '01010';
  for (let i = 7; i < 13; i++) bits += R[Number(c[i])];
  bits += '101';
  return { code: c, bits: [...bits].map(Number) };
}

// SVG barcode with the human-readable digits underneath. height: a number of CSS px, or 'fill' to take the
// whole box (the SVG keeps its proportions and is centred). The viewBox is about 1.7:1, as on printed EAN codes.
export function ean13Svg(code, { height = 'fill', color = '#000' } = {}) {
  const m = ean13Modules(code);
  if (!m) return '<div class="small text-danger">Invalid barcode</div>';
  const isGuard = (i) => i < 3 || (i >= 45 && i < 50) || i >= 92;
  const rects = [];
  for (let i = 0; i < 95;) {
    if (!m.bits[i]) { i++; continue; }
    let j = i;
    while (j < 95 && m.bits[j]) j++;
    // Guard bars run lower than the bars, as on printed EAN codes.
    rects.push(`<rect x="${i + 10}" y="0" width="${j - i}" height="${isGuard(i) ? 56 : 50}"/>`);
    i = j;
  }
  const text = (x, t, anchor = 'middle') => `<text x="${x}" y="66" font-size="10" font-family="monospace" text-anchor="${anchor}" fill="${color}">${t}</text>`;
  const digits = text(3, m.code[0], 'start') + text(34, m.code.slice(1, 7)) + text(81, m.code.slice(7));
  const size = height === 'fill' ? 'width:100%;height:100%' : `height:${height}px;width:100%`;
  return `<svg class="ean" viewBox="0 0 115 68" preserveAspectRatio="xMidYMid meet" style="${size}" role="img" aria-label="Barcode ${m.code}"><g fill="${color}">${rects.join('')}</g>${digits}</svg>`;
}

// TSPL BARCODE command (203 dpi label printers, 8 dots per mm). Returns '' for an invalid code.
export function tsplEan13(x, y, code, { height = 60, narrow = 2 } = {}) {
  const c = normaliseEan13(code);
  if (!c) return '';
  return `BARCODE ${x},${y},"EAN13",${height},1,0,${narrow},${narrow * 2},"${c}"`;
}

// ---------- Code 128 ----------
// Bar/space widths of the 107 symbols (0-105 data, 103-105 start A/B/C, 106 stop).
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
  + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
  + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
  + '114131 311141 411131 211412 211214 211232 2331112').split(' ');

const C128_START_B = 104; const C128_START_C = 105; const C128_CODE_C = 99; const C128_CODE_B = 100; const C128_STOP = 106;

// Plain ASCII (space to ~) up to 40 characters.
const isCode128 = (s) => /^[\x20-\x7e]{1,40}$/.test(s);

// Symbol values for a text. Digit pairs use the compact subset C; everything else uses subset B, switching
// between them where a run of 4 or more digits makes it shorter.
function code128Values(text) {
  const v = [];
  let i = 0; let set = null;
  const digitRun = (at) => { let n = 0; while (/\d/.test(text[at + n] || '')) n++; return n; };
  while (i < text.length) {
    const run = digitRun(i);
    const useC = run >= 4 || (run >= 2 && run === text.length - i && i === 0);
    if (useC) {
      if (set !== 'C') { v.push(set === null ? C128_START_C : C128_CODE_C); set = 'C'; }
      const n = run - (run % 2);
      for (let k = 0; k < n; k += 2) v.push(Number(text.slice(i + k, i + k + 2)));
      i += n;
    } else {
      if (set !== 'B') { v.push(set === null ? C128_START_B : C128_CODE_B); set = 'B'; }
      v.push(text.charCodeAt(i) - 32); i++;
    }
  }
  return v;
}

// 11-module symbols with the check character and stop, as a 0/1 array. null when the text can't be encoded.
export function code128Modules(code) {
  const text = String(code ?? '').trim();
  if (!isCode128(text)) return null;
  const v = code128Values(text);
  const sum = v.reduce((acc, val, idx) => acc + (idx === 0 ? val : val * idx), 0);
  v.push(sum % 103, C128_STOP);
  const bits = [];
  for (const val of v) {
    [...C128[val]].forEach((w, k) => { for (let n = 0; n < Number(w); n++) bits.push(k % 2 === 0 ? 1 : 0); });
  }
  return { code: text, bits };
}

export function code128Svg(code, { color = '#000' } = {}) {
  const m = code128Modules(code);
  if (!m) return '<div class="small text-danger">Invalid barcode</div>';
  const quiet = 10;
  // Short codes get wider bars so they scan as easily as an EAN-13.
  const k = m.bits.length + 2 * quiet < 70 ? 2 : 1;
  const W = (m.bits.length + 2 * quiet) * k;
  const rects = [];
  for (let i = 0; i < m.bits.length;) {
    if (!m.bits[i]) { i++; continue; }
    let j = i;
    while (j < m.bits.length && m.bits[j]) j++;
    rects.push(`<rect x="${(i + quiet) * k}" y="0" width="${(j - i) * k}" height="52"/>`);
    i = j;
  }
  const fs = Math.min(11, Math.max(8, W / Math.max(m.code.length, 6) * 1.6));
  const text = `<text x="${W / 2}" y="64" font-size="${fs.toFixed(1)}" font-family="monospace" text-anchor="middle" fill="${color}">${m.code.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
  return `<svg class="ean" viewBox="0 0 ${W} 68" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%" role="img" aria-label="Barcode ${m.code.replace(/"/g, '')}"><g fill="${color}">${rects.join('')}</g>${text}</svg>`;
}

// What to print for a product's barcode: EAN-13 when it is one, otherwise Code 128, otherwise nothing.
export function barcodeKind(code) {
  if (normaliseEan13(code)) return 'ean13';
  return code128Modules(code) ? 'code128' : null;
}

export function barcodeSvg(code, opts) {
  return barcodeKind(code) === 'ean13' ? ean13Svg(code, opts) : code128Svg(code, opts);
}

// TSPL BARCODE for either kind; returns { cmd(x), width, narrow } with width in dots, so the caller can centre it.
// narrow = dots per thinnest bar; 0 picks the widest that fits maxWidth (about 25 mm of bars on a 50 mm label is
// too small to scan reliably, so the default aims to fill the label).
export function tsplBarcode(y, code, { height = 60, narrow = 0, maxWidth = 400 } = {}) {
  const kind = barcodeKind(code);
  if (!kind) return null;
  // Modules across, including the quiet zone each side (EAN-13 also prints its first digit to the left).
  const modules = kind === 'ean13' ? 95 : code128Modules(code).bits.length;
  const quiet = kind === 'ean13' ? 14 : 20;
  // Never wider than the label, even when a thicker bar was chosen by hand.
  const fit = Math.max(1, Math.floor(maxWidth / (modules + quiet)));
  const n = narrow ? Math.min(narrow, fit) : Math.min(5, fit);
  if (kind === 'ean13') {
    const c = normaliseEan13(code);
    return { narrow: n, width: 95 * n, cmd: (x) => `BARCODE ${x},${y},"EAN13",${height},1,0,${n},${n * 2},"${c}"` };
  }
  const text = String(code).trim().replace(/"/g, "'");
  return { narrow: n, width: modules * n, cmd: (x) => `BARCODE ${x},${y},"128",${height},1,0,${n},${n * 2},"${text}"` };
}
