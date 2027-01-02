// Comptabilité : PDF d'une facture, en JavaScript pur (2 janv. 2027) — aucune dépendance. Texte et filets seulement, police standard Helvetica (jamais incorporée),
// encodage WinAnsi (accents français), pages Lettre (612 x 792 pt), plusieurs pages si les lignes l'exigent. Les montants sont déjà formatés par l'appelant.
// Le PDF est fabriqué en mémoire, joint au courriel puis oublié : ni écrit sur disque ni journalisé.

const W = 612, H = 792, MARGIN = 50, RIGHT = W - MARGIN, BOTTOM = 60;

// Largeurs Helvetica (AFM, millièmes d'em) de 32 à 126. Les chiffres, la virgule, l'espace insécable et le « $ » ont la même largeur en gras : l'alignement à droite des montants reste exact.
const WIDTHS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

// Caractère -> octet WinAnsi (cp1252). Latin-1 : identique ; quelques signes usuels de la plage 0x80-0x9F ; le reste devient « ? ».
const SPECIAL = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, 'œ': 0x9c, 'Œ': 0x8c, '−': 0x2d, '\u202f': 0xa0, '\u2009': 0x20 };
function encode(str) {
  let out = '';
  for (const ch of String(str == null ? '' : str).replace(/[\u0000-\u001f\u007f]/g, ' ')) {
    const cp = ch.codePointAt(0);
    if (SPECIAL[ch] !== undefined) out += String.fromCharCode(SPECIAL[ch]);
    else if (cp >= 0x20 && cp <= 0x7e) out += ch;
    else if (cp >= 0xa0 && cp <= 0xff) out += String.fromCharCode(cp);
    else out += '?';
  }
  return out; // une chaîne « binaire » : 1 caractère = 1 octet
}
function charWidth(c) { // c : octet WinAnsi
  if (c >= 32 && c <= 126) return WIDTHS[c - 32];
  if (c === 0xa0) return 278;
  if (c >= 0xc0 && c <= 0xff) { const base = String.fromCharCode(c).normalize('NFD').charCodeAt(0); return base >= 32 && base <= 126 ? WIDTHS[base - 32] : 556; }
  return 556;
}
const textWidth = (enc, size) => { let w = 0; for (let i = 0; i < enc.length; i++) w += charWidth(enc.charCodeAt(i)); return w * size / 1000; };
const esc = (enc) => enc.replace(/[\\()]/g, (m) => '\\' + m);

// Coupe un texte (sauts de ligne admis) en lignes qui tiennent dans `width` points ; un mot trop long est coupé. Retourne du texte brut (l'encodage se fait à l'écriture).
const tw = (raw, size) => textWidth(encode(raw), size);
function wrap(str, size, width) {
  const lines = [];
  for (const para of String(str == null ? '' : str).split(/\r?\n/)) {
    let cur = '';
    for (let word of para.split(/ +/)) {
      if (!word) continue;
      while (tw(word, size) > width && word.length > 1) {
        let n = word.length - 1; while (n > 1 && tw(word.slice(0, n), size) > width) n--;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, n)); word = word.slice(n);
      }
      if (cur && tw(cur + ' ' + word, size) > width) { lines.push(cur); cur = word; } else cur = cur ? cur + ' ' + word : word;
    }
    lines.push(cur);
  }
  return lines;
}

// Le rédacteur de pages : positions en points depuis le HAUT de la page (y croît vers le bas).
function makeDoc() {
  const pages = [[]]; let y = MARGIN;
  const cur = () => pages[pages.length - 1];
  const api = {
    get y() { return y; }, set y(v) { y = v; },
    newPage() { pages.push([]); y = MARGIN; },
    need(h) { if (y + h > H - BOTTOM) { api.newPage(); return true; } return false; },
    text(str, x, size, bold, align) { // align : 'l' (x = bord gauche) ou 'r' (x = bord droit)
      const enc = encode(str);
      const px = align === 'r' ? x - textWidth(enc, size) : x;
      cur().push('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + px.toFixed(2) + ' ' + (H - y - size).toFixed(2) + ' Td (' + esc(enc) + ') Tj ET');
    },
    line(x1, x2, weight) { cur().push((weight || 0.5) + ' w ' + x1.toFixed(2) + ' ' + (H - y).toFixed(2) + ' m ' + x2.toFixed(2) + ' ' + (H - y).toFixed(2) + ' l S'); },
    pages,
  };
  return api;
}

function serialize(pages) {
  const objs = []; // objs[i] = contenu de l'objet numéro i + 1
  const n = pages.length;
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [' + pages.map((_, i) => (5 + i * 2) + ' 0 R').join(' ') + '] /Count ' + n + ' >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((ops, i) => {
    const stream = ops.join('\n');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (6 + i * 2) + ' 0 R >>');
    objs.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  });
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}

// data : { title, stamp?, date, dueDate, biz: { name, address, email, tpsNo, tvqNo }, client: { name, address, email, taxNo },
//   lines: [{ description, qty, unit, total }] (textes déjà formatés), totals: [{ label, amount, bold? }], notes?, labels: { date, due, billedTo } }
function invoicePdf(data) {
  const d = makeDoc(), biz = data.biz || {}, cl = data.client || {};
  // En-tête : titre et dates à gauche, mentions de l'activité à droite.
  const top = d.y;
  d.text(data.title, MARGIN, 18, true); d.y += 28;
  if (data.stamp) { d.text(data.stamp, MARGIN, 11, true); d.y += 16; }
  d.text(data.labels.date + ' : ' + data.date, MARGIN, 10); d.y += 14;
  d.text(data.labels.due + ' : ' + data.dueDate, MARGIN, 10); d.y += 14;
  const leftEnd = d.y; d.y = top;
  const right = [];
  if (biz.name) right.push([biz.name, true]);
  for (const l of wrap(biz.address || '', 10, 220)) if (l) right.push([l, false]);
  if (biz.email) right.push([biz.email, false]);
  if (biz.tpsNo) right.push(['TPS n° ' + biz.tpsNo, false]);
  if (biz.tvqNo) right.push(['TVQ n° ' + biz.tvqNo, false]);
  for (const [t, b] of right) { d.text(t, RIGHT, 10, b, 'r'); d.y += 13; }
  d.y = Math.max(leftEnd, d.y) + 16;
  d.text(data.labels.billedTo, MARGIN, 9); d.y += 13;
  d.text(cl.name || '', MARGIN, 11, true); d.y += 15;
  for (const l of wrap(cl.address || '', 10, 300)) if (l) { d.text(l, MARGIN, 10); d.y += 13; }
  if (cl.email) { d.text(cl.email, MARGIN, 10); d.y += 13; }
  if (cl.taxNo) { d.text('N° de taxes : ' + cl.taxNo, MARGIN, 10); d.y += 13; }
  d.y += 14;

  // Tableau : description | qté | prix unitaire | montant
  const X_QTY = 360, X_UNIT = 450, X_AMT = RIGHT, DESC_W = X_QTY - MARGIN - 50;
  const head = () => {
    d.text('Description', MARGIN, 9, true); d.text('Qté', X_QTY, 9, true, 'r'); d.text('Prix unitaire', X_UNIT + 10, 9, true, 'r'); d.text('Montant', X_AMT, 9, true, 'r');
    d.y += 14; d.line(MARGIN, RIGHT, 0.8); d.y += 6;
  };
  head();
  for (const l of data.lines) {
    const desc = wrap(l.description, 10, DESC_W);
    if (d.need(13 * desc.length + 8)) head();
    const y0 = d.y;
    desc.forEach((t) => { d.text(t, MARGIN, 10); d.y += 13; });
    const yEnd = d.y; d.y = y0;
    d.text(l.qty, X_QTY, 10, false, 'r'); d.text(l.unit, X_UNIT + 10, 10, false, 'r'); d.text(l.total, X_AMT, 10, false, 'r');
    d.y = yEnd + 2; d.line(MARGIN, RIGHT, 0.25); d.y += 6;
  }
  // Totaux à droite
  d.need(20 * data.totals.length + 20); d.y += 6;
  for (const t of data.totals) {
    d.need(18);
    if (t.bold) { d.line(X_UNIT - 60, RIGHT, 0.8); d.y += 4; }
    d.text(t.label, X_UNIT + 10 - 70, t.bold ? 11 : 10, !!t.bold, 'r'); d.text(t.amount, X_AMT, t.bold ? 11 : 10, !!t.bold, 'r'); d.y += t.bold ? 18 : 15;
  }
  if (data.notes) { d.y += 10; for (const l of wrap(data.notes, 10, RIGHT - MARGIN)) { d.need(13); d.text(l, MARGIN, 10); d.y += 13; } }
  // Pied de page : numérotation
  const total = d.pages.length;
  d.pages.forEach((ops, i) => { ops.push('BT /F1 8 Tf ' + (RIGHT - textWidth(encode('Page ' + (i + 1) + ' / ' + total), 8)).toFixed(2) + ' 30 Td (' + esc(encode('Page ' + (i + 1) + ' / ' + total)) + ') Tj ET'); });
  return serialize(d.pages);
}

module.exports = { invoicePdf, encode, textWidth, wrap };
