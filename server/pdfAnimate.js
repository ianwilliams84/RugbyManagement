// Makes the drill diagrams in a training-plan PDF move in Adobe Acrobat and
// Adobe Reader.
//
// How: a second PDF (made by the browser, so it is sharp vector art) holds,
// for each drill, its background (grass, cones, run trails) and then every
// frame of the players and ball on a see-through page. These are laid
// exactly over the still diagram on that drill's card page, each inside its
// own optional content group (a "layer"), and every layer starts switched off. So any
// viewer shows the still diagram. A small document script, which only
// Acrobat and Reader run, then switches the layers on one after another.
// Clicking the diagram pauses or plays it.
//
// Uses pdf-lib, loaded on demand: without it the PDF is simply left still.

const MM = 72 / 25.4;

async function loadPdfLib() {
  try { return await import('pdf-lib'); } catch { return null; }
}

// Named destinations ("drill-3" → page index). The browser writes one for each
// card, because the overview links to it.
function destinations(lib, doc) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString } = lib;
  const pageIndex = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  const out = new Map();
  const text = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : String(o));
  const add = (name, value) => {
    let v = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (v instanceof PDFDict) v = v.lookup(PDFName.of('D'));
    if (!(v instanceof PDFArray)) return;
    const ref = v.get(0);
    const i = ref instanceof PDFRef ? pageIndex.get(ref.toString()) : undefined;
    if (i !== undefined) out.set(name, i);
  };
  const catalog = doc.catalog;
  const dests = catalog.lookup(PDFName.of('Dests'));
  if (dests instanceof PDFDict) for (const [k, v] of dests.entries()) add(text(k), v);
  const walk = (node) => {
    if (!(node instanceof PDFDict)) return;
    const names = node.lookup(PDFName.of('Names'));
    if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) add(text(names.lookup(i)), names.get(i + 1));
    const kids = node.lookup(PDFName.of('Kids'));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i));
  };
  const namesDict = catalog.lookup(PDFName.of('Names'));
  if (namesDict instanceof PDFDict) walk(namesDict.lookup(PDFName.of('Dests')));
  return out;
}

const PLAYER = (anims) => `
var RugbyAnim = {
  doc: this,
  anims: ${JSON.stringify(anims)},
  frames: function (a) {
    if (!a.ocgs) {
      a.ocgs = [];
      var all = this.doc.getOCGs(a.page) || [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].name === 'rugby-a' + a.k + '-bg') a.bg = all[i];
        var m = /^rugby-a(\\d+)-f(\\d+)$/.exec(all[i].name);
        if (m && Number(m[1]) === a.k) a.ocgs[Number(m[2])] = all[i];
      }
    }
    return a.ocgs;
  },
  tick: function () {
    var now = new Date().getTime();
    var page = this.doc.pageNum;
    for (var i = 0; i < this.anims.length; i++) {
      var a = this.anims[i];
      if (a.page !== page || a.paused || now < (a.due || 0)) continue;
      var f = this.frames(a);
      if (!f.length) continue;
      if (a.bg && !a.bg.state) a.bg.state = true;
      var next = (a.cur + 1) % f.length;
      if (f[next]) f[next].state = true;
      if (a.cur >= 0 && a.cur !== next && f[a.cur]) f[a.cur].state = false;
      a.cur = next;
      a.due = now + a.ms - 20;
    }
  },
  toggle: function (k) {
    var a = this.anims[k];
    if (a) a.paused = !a.paused;
  }
};
for (var i = 0; i < RugbyAnim.anims.length; i++) { RugbyAnim.anims[i].k = i; RugbyAnim.anims[i].cur = -1; }
RugbyAnim.timer = app.setInterval("RugbyAnim.tick()", 40);
`;

// mainBytes: the plan PDF. framesBytes: one page per frame, cards in order.
// anims: [{ id: 'drill-1', frames: n, ms }]; each takes 1 + n pages of
// framesBytes (background, then frames). frame: { width, height, margin } in mm.
// Returns the animated PDF, or null when pdf-lib isn't installed.
export async function animatePdf(mainBytes, framesBytes, anims, frame) {
  const lib = await loadPdfLib();
  if (!lib) return null;
  const { PDFDocument, PDFName, PDFString, PDFDict, PDFArray, PDFOperator,
    pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, endMarkedContent } = lib;

  const doc = await PDFDocument.load(mainBytes);
  const framesDoc = await PDFDocument.load(framesBytes);
  const dests = destinations(lib, doc);
  const ctx = doc.context;
  const allOcgs = [];
  const player = [];
  let first = 0;

  for (const a of anims) {
    const indices = Array.from({ length: a.frames + 1 }, (_, i) => first + i);
    first += a.frames + 1;
    const pageNo = dests.get(a.id);
    if (pageNo === undefined || indices[indices.length - 1] >= framesDoc.getPageCount()) continue;
    const page = doc.getPage(pageNo);
    const { height: pageH } = page.getSize();
    const x = frame.margin * MM;
    const w = frame.width * MM;
    const h = frame.height * MM;
    const y = pageH - frame.margin * MM - h;

    const embedded = await doc.embedPdf(framesDoc, indices);
    const resources = page.node.Resources();
    let props = resources.lookup(PDFName.of('Properties'));
    if (!(props instanceof PDFDict)) { props = ctx.obj({}); resources.set(PDFName.of('Properties'), props); }

    const k = player.length;
    const ops = [];
    embedded.forEach((emb, j) => {
      const name = j === 0 ? `rugby-a${k}-bg` : `rugby-a${k}-f${j - 1}`;
      const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(name) }));
      allOcgs.push(ocg);
      const prop = `RugbyA${k}L${j}`;
      props.set(PDFName.of(prop), ocg);
      const xo = page.node.newXObject('RugbyFrame', emb.ref);
      ops.push(
        PDFOperator.of('BDC', [PDFName.of('OC'), PDFName.of(prop)]),
        pushGraphicsState(),
        concatTransformationMatrix(w / emb.width, 0, 0, h / emb.height, x, y),
        drawObject(xo),
        popGraphicsState(),
        endMarkedContent(),
      );
    });
    page.pushOperators(...ops);

    // Click the diagram to pause or play.
    const link = ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [x, y, x + w, y + h], Border: [0, 0, 0],
      A: { S: 'JavaScript', JS: PDFString.of(`RugbyAnim.toggle(${k});`) },
    }));
    let annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) { annots = ctx.obj([]); page.node.set(PDFName.of('Annots'), annots); }
    annots.push(link);

    player.push({ page: pageNo, ms: Math.max(40, a.ms) });
  }
  if (!player.length) return null;

  // Every frame layer starts off and is left out of the Layers panel.
  const ocgArray = ctx.obj(allOcgs);
  doc.catalog.set(PDFName.of('OCProperties'), ctx.obj({
    OCGs: ocgArray,
    D: { Name: PDFString.of('Default'), BaseState: PDFName.of('ON'), OFF: ctx.obj(allOcgs), Order: ctx.obj([]) },
  }));
  doc.addJavaScript('RugbyAnimation', PLAYER(player));
  return doc.save();
}
