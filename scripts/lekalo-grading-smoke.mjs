// node scripts/lekalo-grading-smoke.mjs — exercise the real canvas with the bundled shirt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

const smallPhone = process.argv.includes('--small-phone');
const phonePortrait = smallPhone ? { width: 375, height: 667 } : { width: 390, height: 844 };
const phoneLandscape = { width: phonePortrait.height, height: phonePortrait.width };
const tabletPortrait = process.argv.includes('--split-tablet')
  ? { width: 640, height: 1024 }
  : { width: 820, height: 1180 };
const distProfile = process.argv.includes('--dist-profile');
if (distProfile) {
  assert(process.argv.includes('--frame-history') && process.argv.includes('--profile-grading'));
}
const devOptions = {
  cacheDir: join(tmpdir(), 'lekalo-grading-vite'),
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false },
  plugins: [
    {
      name: 'grading-smoke',
      enforce: 'pre',
      transform(code, id) {
        if (process.argv.includes('--pair-contact') && id.endsWith('/lekalo/workbench.tsx')) {
          const anchor = 'const canvasFasteners = useMemo(';
          assert(code.includes(anchor));
          // Set up the pair with the ordinary pattern command before opening a seam.
          return code.replace(
            anchor,
            `
            window.linkFronts=()=>symmetryAction('FP_R',false,'FP_L');
            window.frontPair=()=>workspacePattern.symmetryLinks;
          ` + anchor,
          );
        }
        if (
          process.argv.includes('--resume-contour') &&
          id.endsWith('/lekalo/contour-session.ts')
        ) {
          const anchor =
            'const data = [plan.geometry, plan.edits, plan.candidate.authoredPatternMarks];';
          assert(code.includes(anchor));
          return code.replace(
            anchor,
            anchor + '\n window.replayResult = JSON.parse(JSON.stringify(data));',
          );
        }
        if (
          (process.argv.includes('--pocket-offset') || process.argv.includes('--planned-ease')) &&
          id.endsWith('/lekalo/workbench.tsx')
        ) {
          const anchor = 'const canvasFasteners = useMemo(';
          assert(code.includes(anchor));
          return code.replace(
            anchor,
            'window.openPocketSize = size => loadGradeSize(size);window.addPocket = marks => writePatternMarks([...patternMarks,...marks]);window.readPocket=()=>({patternMarks,fixture});\n' +
              anchor,
          );
        }
        if (process.argv.includes('--linked-notch') && id.endsWith('/lekalo/workbench.tsx')) {
          const anchor = 'const canvasFasteners = useMemo(';
          assert(code.includes(anchor));
          return code.replace(
            anchor,
            `
            window.linkedDrawing = {
              fixture, baseFixture, workspacePattern, patternMarks,
              prepare: (state,mark) => commitWorkspacePattern(
                prepareWorkspaceGeometry(state, customSeams, fasteners, pieceEdits, true),
                [...patternMarks,mark]
              )
            };
          ` + anchor,
          );
        }
        if (process.argv.includes('--frame-history') && id.endsWith('/lekalo/workbench.tsx')) {
          // Only expose the ordinary authoring commands and resolved drawing for this test.
          // Rebase, editing, history, export and reopen use the normal UI.
          const anchor = 'const canvasFasteners = useMemo(';
          assert(code.includes(anchor));
          return code.replace(
            anchor,
            `
            window.gradeFrame = {
              profileCounts:()=>({
                pieces:baseFixture.pieces.length,
                vertices:baseFixture.pieces.reduce((total,p)=>total+p.contours.reduce((n,c)=>n+c.vertices.length,0),0),
                sizes:baseFixture.sizeOptions.length,
              }),
              sleeveCut: (piece='SL_R') => {
                const model=readPieceGrading(baseFixture,workspacePattern,piece);
                return [...model.rings].map(([size,ring])=>({
                  size, outline:ring.outline, ids:[...ring.bindings].map(([id,vertex])=>[id,ring.vertices.indexOf(vertex)])
                }));
              },
              facing: async (target,id) => {
                const {facingSourceEdges,planFacingPath,facingPatternPiece}=await import('./facing-geometry');
                const {boundaryReferencePath}=await import('./point-line-binding');
                const edge=facingSourceEdges(target,'FP_R').find(e=>e.curved && /neck/i.test(e.seamName));
                if (!edge) throw Error('Expected neckline on the right front');
                const geometry=planFacingPath(boundaryReferencePath(target,'FP_R',edge.reference),{
                  widthMm:30,allowanceMm:8,trimStartMm:5,trimEndMm:3,side:'inside'
                });
                return facingPatternPiece(target,'FP_R',geometry,id,'Neck facing');
              },
              manual: async () => addCanvasPiece(await window.gradeFrame.facing(baseFixture,'neck-manual')),
              peer: async (prepare) => {
                if (!sourceFiles?.rul) throw Error('Missing RUL in the open project.');
                const raw = (await readShirtPatternSource(sourceFiles, 'L')).fixture;
                const small = (await readShirtPatternSource(sourceFiles, 'S')).fixture;
                const id = shirtWorkspaceIdentity(raw);
                const skip = raw.seams.find(s => s.name === 'Right side').id;
                if (prepare) {
                  if (wsLocal.getItem(workspacePatternKey(raw)) !== null)
                    throw Error('Expected L without a width edit');
                  wsLocal.setItem(shirtDartsKey(id), JSON.stringify([{
                    id:'waist-L', pieceId:'BP_1', kind:'fish-eye', widthMm:8,
                    top:{x:0.4,y:0.35}, bottom:{x:0.4,y:0.65}, widest:0.5
                  }]));
                  wsLocal.setItem(skippedSeamIdsKey(raw), JSON.stringify([skip]));
                  wsLocal.setItem(fastenersKey(small), '[]');
                }
                const doc = readShirtSizeState(raw);
                const xs = (await readShirtPatternSource(sourceFiles, 'XS')).fixture;
                const {waistAnchor, resolveLandmark} = await import('./desk-landmarks');
                const back = xs.pieces.find(p=>p.pieceId==='BP_1');
                const ys=back.contours[0].vertices.map(v=>v.pointMm.y);
                const level=(Math.max(...ys)+Math.min(...ys))/2;
                const anchor=waistAnchor(xs,'BP_1',level);
                const facing=await window.gradeFrame.facing(xs,'xs-facing');
                if (prepare) {
                  if (wsLocal.getItem(workspacePatternKey(xs)) !== null) throw Error('Expected a clean XS');
                  wsLocal.setItem(workspacePatternKey(xs), JSON.stringify({
                    pieces:[facing],removed:[],fitLandmarks:[anchor]
                  }));
                }
                const restored=readShirtSizeState(xs);
                const saved=restored.geometry.fitLandmarks?.[0];
                const owner=restored.geometry.pieces.find(p=>p.id===facing.id);
                return {
                  level, measured:saved && resolveLandmark(restored.fixture,saved)?.level,
                  facingOf:owner?.facingOf, automatic:!!owner?.facing,
                  sameOutline:JSON.stringify(owner?.outline)===JSON.stringify(facing.outline),
                  dart: doc.fixture.authoredDarts?.[0]?.dart.id,
                  skipped: wsLocal.getItem(skippedSeamIdsKey(raw)) === JSON.stringify([skip]),
                  removed: wsLocal.getItem(fastenersKey(small)),
                  archiveId: raw.archiveId,
                };
              },
              linked: (id,point) => {
                const size=baseFixture.projection.sizeToken;
                const model=readPieceGrading(baseFixture,workspacePattern,id);
                const vertex=model.rings.get(size).bindings.get(point);
                const live=fixture.pieces.find(p=>p.pieceId===id).contours[0].vertices;
                return {
                  active:live.find(v=>v.vertexId===vertex)?.pointMm,
                  rule:model.rings.get(size).anchors.get(point),
                  stale:[...model.stale],
                  exception:model.sheet.anchors.find(a=>a.id===point)?.links.find(l=>l.size===size)?.exception,
                  edits:wsLocal.getItem(shirtPieceStorageKey(baseFixture)),
                };
              },
              draft: () => wsLocal.getItem('lekalo:contour-draft:1:'+shirtWorkspaceIdentity(fixture)+':'+fixture.projection.sizeToken),
              vertex: (id,point) => readPieceGrading(baseFixture,workspacePattern,id)
                .rings.get(baseFixture.projection.sizeToken).bindings.get(point),
              draw: (mark) => writePatternMarks([...patternMarks,mark]),
              anchor: async (id,point)=>{
                const {boundaryReferenceOptions,boundaryReferencePath}=await import('./point-line-binding');
                const vertex=window.gradeFrame.vertex(id,point);
                const options=boundaryReferenceOptions(fixture,id).filter(o=>o.reference.role==='cut-boundary'&&(o.reference.from===vertex || o.reference.to===vertex));
                const option=options.sort((a,b)=>a.lengthMm-b.lengthMm).find(o=>o.lengthMm>60);
                if(!option)throw Error('Missing sleeve edge at '+vertex);
                const reference = option.reference;
                const sign=boundaryReferencePath(fixture,id,reference).insideSign;
                const marker={id:'history-attachment',mode:'drill',placementKind:'landmark',pieceId:id,points:[{x:0.5,y:0.5}],
                  pointBindings:[{index:0,reference,fromEnd:reference.to===vertex || undefined,station:{unit:'mm',value:30},offsetMm:sign*12}]};
                const pos=patternMarkControls(fixture,marker).results[0].geometry.target;
                marker.points=[toPieceFraction(fixture.pieces.find(p=>p.pieceId===id),pos)];
                writePatternMarks([...patternMarks,marker]);
                return {pos,reference};
              },
              dart: (dart) => writeDarts([...darts,dart]),
              arrangement: () => ({
                stored:wsLocal.getItem(storageKey(baseFixture)),
                layout:tablePieces.map(p=>[p.identity.key,p.offsetMm,p.rotationDegrees]),
              }),
              rotateSleeve: degrees => table.update(session => ({
                ...session,
                layout:{...session.layout,pieces:session.layout.pieces.map(p =>
                  p.identity.pieceId==='SL_R' ? {...p,rotationDegrees:degrees}:p
                )}
              })),
              importDrawing: async (bytes) => {
                const {readLekaloShirtCatalog}=await import('./fixture');
                const file=await readLekaloShirtCatalog(new Uint8Array(bytes).buffer,'current.dxf');
                return [...file.gradeArtwork.values()].flatMap(rows=>[...rows.values()].map(row=>row.features)).filter(Boolean);
              },
              read: (id) => {
                const piece=baseFixture.pieces.find(p=>p.pieceId===id);
                if (!piece) return;
                const line=patternMarks.find(m=>m.id==='history-line');
                const attachment=patternMarks.find(m=>m.id==='history-attachment');
                const dart=darts.find(d=>d.id==='history-dart');
                return {
                  frame:piece.cameraMm,
                  attached:attachment && patternMarkControls(fixture,attachment).results[0]?.geometry?.target,
                  line, dart, curve:line && markPath(fixture,line),
                  projected:fixture.authoredDarts?.find(p=>p.dart.id==='history-dart'),
                  saved:[patternMarksKey(baseFixture),shirtDartsKey(shirtWorkspaceIdentity(sourceFixture)),workspacePatternKey(sourceFixture)].map(k=>wsLocal.getItem(k))
                }
              }
            };
          ` + anchor,
          );
        }
        if (process.argv.includes('--range-conflict') && id.endsWith('/grading/range-storage.ts')) {
          const marker = 'const key = pending(owner.identity);';
          assert(code.includes(marker));
          return code.replace(marker, marker + ' window.rangeFixture = {owner,members};');
        }
        if (
          process.argv.includes('--material-location') &&
          id.endsWith('/lekalo/size-range-compare.tsx')
        ) {
          // Discover an overlap on the actual final garment, then use real
          // mouse / touch events at the discovered screen coordinates.
          const marker = 'let highlighted =';
          assert(code.includes(marker));
          const selection = 'const nearby = useMemo(';
          assert(code.includes(selection));
          return code
            .replace(marker, 'element.fabricHits = pick.current; ' + marker)
            .replace(
              selection,
              'window.probeStitches = (i,h) => h.pointMm ? nearbyStitching(notices[i] ?? [],h.id,h.pointMm).map(n=>({mm:n.mm, op:n.row.seam.operationNumber})) : []; ' +
                selection,
            );
        }
        if (
          (process.argv.includes('--fit-versions') || process.argv.includes('--draft-fit')) &&
          id.endsWith('/lekalo/size-range-fitting.ts')
        ) {
          const marker = 'const { flagged, prepared } = comparisonSeams(fixture);';
          assert(code.includes(marker));
          return code.replace(
            marker,
            '(window.fitInvocations ??= []).push(fixture.projection.sizeToken);' + marker,
          );
        }
        if (
          !process.argv.includes('--simulate-match') ||
          !id.endsWith('/lekalo/fashioncraft-fitting.ts')
        )
          return;
        // Observe the actual cloth scene after placement and any remeshing. No solver substitutions.
        const marker = 'let pairs = orderedSeamPairs(request);';
        assert(code.includes(marker));
        const withReader =
          "import { confirmedPleat as smokePleat } from './fashioncraft-pattern-seams';\n" + code;
        return withReader.replace(
          marker,
          marker +
            `
          for (const seam of request.seams) {
            if (seam.operation === 50) {
              const original = patternVersion.seams.find(s=>s.id===seam.id);
              const fold = original && smokePleat(patternVersion,original);
              console.info('FIT_PLEAT '+JSON.stringify({
                size: fixture.projection.sizeToken,
                lengths: seam.chainMetrics?.lengthsM, weights: seam.chainMetrics?.weightsM,
                nodes: seam.pairs,
                flat: seam.pairs.map(row=>row.map(id=>request.vertices[id].flat.map(m=>m*1000))),
                side: fold?.side, intake:fold?.intakeMm, flatLength:fold?.flatMm,
                runs: fold?.spans.map(span=>['a','b'].map(axis=>{
                  const {from,to} = span[axis];
                  const start=fold.input[axis].at(from), end=fold.input[axis].at(to);
                  return {length:to-from,start:[start.x,start.y],end:[end.x,end.y]};
                }))
              }));
            }
            if (seam.operation === 110) console.info('FIT_STATIONS ' + JSON.stringify({
              size: fixture.projection.sizeToken, count: seam.pairs.length,
              lengths: seam.chainMetrics?.lengthsM, firstWeight: seam.chainMetrics?.weightsM[0],
              first: seam.pairs[0], next: seam.pairs[1]
            }));
          }
        `,
        );
      },
      transformIndexHtml: {
        order: 'pre',
        handler:
          () => `<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div><script type="module">
        import {createElement as h,useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
        import {BrowserRouter} from 'react-router-dom';
        import '/src/global.css';
        import {LekaloWorkbench} from '/src/components/managers/lekalo/workbench.tsx';
        ${process.argv.includes('--replace-source') ? "import {FileDropLayer} from '/src/components/managers/files/components/drop-overlay.tsx';" : ''}
        if(location.search==='?prepare')window.gradeComponentTest=(component)=>{
          const mount=createRoot(document.getElementById('root'));
          mount.render(h(QueryClientProvider,{client:new QueryClient()},h(BrowserRouter,null,h(component(h,useState)))));
        };
        else createRoot(document.getElementById('root')).render(
          h(QueryClientProvider,{client:new QueryClient()},h(BrowserRouter,null,h(LekaloWorkbench)${process.argv.includes('--replace-source') ? ',h(FileDropLayer)' : ''})));
      </script></body></html>`,
      },
    },
  ],
};
let browser;
const server = distProfile ? null : await createServer(devOptions);
try {
  await server?.listen();
  const url = server
    ? new URL('?project=sample', server.resolvedUrls.local[0])
    : new URL('https://workspace.test/lekalo?project=sample');
  const phone = process.argv.includes('--phone') || smallPhone;
  const useWebKit = process.argv.includes('--webkit');
  browser = await (useWebKit ? webkit : chromium).launch();
  const errors = [];
  let current;
  try {
    async function editor(touch = false, archive) {
      const options = touch
        ? {
            viewport: phone ? phonePortrait : { width: 1180, height: 820 },
            hasTouch: true,
            isMobile: true,
          }
        : { viewport: { width: 1440, height: 900 } };
      const page =
        process.argv.includes('--range-conflict') ||
        process.argv.includes('--backup-grade') ||
        process.argv.includes('--rescue-grade') ||
        process.argv.includes('--stale-grade') ||
        process.argv.includes('--notch-conflict') ||
        process.argv.includes('--guide-conflict')
          ? await (await browser.newContext(options)).newPage()
          : await browser.newPage(options);
      current = page;
      if (phone || process.argv.includes('--touch-mix')) {
        console.log('Testing viewport', page.viewportSize(), browser.browserType().name());
        page.on('pageerror', (err) => console.error('Page error', err.message.slice(0, 200)));
        page.on('domcontentloaded', () => console.log('Page loaded'));
      }
      page.on('pageerror', (e) => errors.push(e.message));
      if (process.argv.includes('--trace-reload')) {
        const build = (address) => new URL(address).pathname.endsWith('/build.json');
        page.on('request', (r) => {
          if (build(r.url())) console.log('Build request', r.url());
        });
        page.on('response', (r) => {
          if (build(r.url())) console.log('Build response', r.status(), r.url());
        });
        page.on('requestfailed', (r) => {
          if (build(r.url())) console.log('Build failure', r.failure());
        });
        page.on('pageerror', (e) =>
          console.log('Reload exception', e.message, e.stack?.slice(0, 360)),
        );
      }
      if (process.argv.includes('--contours')) {
        page.on('requestfailed', (request) => {
          if (request.url().includes('/cloth/'))
            console.log(
              'Cloth asset failure',
              new URL(request.url()).pathname,
              request.failure()?.errorText,
            );
        });
      }
      page.setDefaultTimeout(
        phone || process.argv.includes('--touch-mix') || process.argv.includes('--touch-rules')
          ? 12000
          : 30000,
      );
      if (distProfile) {
        const { localBundle } = await import('./lekalo-grading-profile.mjs');
        await localBundle(page, url.origin);
      } else {
        await page.route('**/*', (route) => {
          const target = new URL(route.request().url());
          return target.origin === url.origin && !target.pathname.startsWith('/api/')
            ? route.continue()
            : route.abort();
        });
      }
      const pairedDraft = process.argv.includes('--paired-draft');
      if (process.argv.includes('--comparison')) {
        await page.goto(new URL('?prepare', url).href, {
          waitUntil: 'domcontentloaded',
          timeout: 180000,
        });
        // The bundled DXF contains M only. The other two entries deliberately
        // lack an assembly. Never inject a body or a calculated cloth frame.
        const piece = await page.evaluate(async () => {
          const root = '/src/components/managers/lekalo/';
          const { SizeRangeCompare } = await import(root + 'size-range-compare.tsx');
          const { localFitProfile } = await import(root + 'fit-profile.ts');
          // Deliberately incomplete profile, never eligible for a body or a calculation.
          const incomplete = {
            ...localFitProfile,
            id: 1,
            model: {
              ...localFitProfile.model,
              name: 'Missing hip',
              measurements: localFitProfile.model.measurements.filter(
                (m) => m.name !== 'BODY_MEASUREMENT_NAME_HIP',
              ),
            },
          };
          const catalog = { models: [localFitProfile, incomplete] };
          const { readShirtDraftProject } = await import(root + 'draft-project.ts');
          const { readShirtPatternSource } = await import(root + 'pattern-source.ts');
          const { shirtChestPom } = await import(root + 'points-of-measure.ts');
          const name = 'allsizes-l-m-s-xl-xs.dxf';
          const file = new File([await (await fetch('/lekalo/sample/' + name)).blob()], name);
          const { fixture } = await readShirtPatternSource({ file }, 'M');
          const pom = shirtChestPom(fixture, []);
          if (!pom) throw Error('Missing shirt chest');
          const sizes = [{ size: 'M', fixture }];
          for (const size of ['L', 'XL']) {
            const draft = await readShirtDraftProject({
              kind: 'draft',
              id: crypto.randomUUID(),
              name: 'Empty assembly',
              size,
            });
            sizes.push({
              size,
              fixture: draft.fixture,
              issue: 'Missing assembly for ' + size + '.',
            });
          }
          window.gradeComponentTest(
            (h, useState) =>
              function ComparisonCase() {
                const [stale, change] = useState(false);
                window.invalidateComparison = () => change(true);
                return h(SizeRangeCompare, {
                  sizes,
                  body: null,
                  poms: [pom],
                  stale,
                  mannequinName: 'Not loaded',
                  catalog,
                  options: {
                    cotton: 'cotton',
                    materialId: 'cotton',
                    buttoned: false,
                    useDefaultTorso: false,
                  },
                  onClose: () => {},
                });
              },
          );
          return pom.parts[0].a.pieceId;
        });
        const modal = page.getByRole('dialog', { name: 'Compare size fittings' });
        const press = async (name) => {
          const b = modal.getByRole('button', { name, exact: true });
          if (touch) await b.tap();
          else await b.click();
        };
        const views = modal.locator('section[aria-label^="Size "]');
        await modal.waitFor();
        assert.equal(await views.count(), touch ? 1 : 2);
        assert(await modal.getByRole('button', { name: 'Run fittings' }).isDisabled());
        await modal.getByLabel('Inspect pattern piece').selectOption(piece);
        assert.match(await modal.innerText(), /2D · [0-9.]+ mm/);
        await press('View options');
        await press('Side');
        await press('Zoom in');
        await modal.getByLabel('Second size', { exact: true }).selectOption('L');
        const viewSize = async (name) => {
          const radio = modal
            .getByRole('radiogroup', { name: 'Compare view' })
            .getByRole('radio', { name, exact: true });
          if (touch) await radio.tap();
          else await radio.click();
        };
        const switchMode = async (label) => {
          const radio = modal
            .getByRole('radiogroup', { name: 'Mannequins' })
            .getByRole('radio', { name: label, exact: true });
          if (touch) await radio.tap();
          else await radio.click();
        };
        await switchMode('By size');
        const avatar = (size) => modal.getByLabel('Mannequin for ' + size, { exact: true });
        assert.equal(await avatar('M').inputValue(), '920050');
        assert.equal(await avatar('L').inputValue(), '');
        assert(
          await avatar('L')
            .locator('option[value="920050"]')
            .evaluate((option) => option.disabled),
        );
        await avatar('L').selectOption('1');
        assert.match(await modal.innerText(), /L · Check hip circumference/);
        assert(await modal.getByRole('button', { name: 'Run fittings' }).isDisabled());
        if (process.argv.includes('--mannequins')) {
          await page.waitForFunction(
            () => {
              const message = document.querySelector(
                '[data-grade-review=compare] p[role=status]',
              )?.innerText;
              return message && !message.includes('M ·') && message.includes('L · Check hip');
            },
            undefined,
            { timeout: 90000 },
          );
          console.log(
            'Prepared the independent M profile from its displayed mesh. Incomplete L refused.',
          );
        }
        await modal.getByLabel('Second size', { exact: true }).selectOption('XL');
        assert.equal(await avatar('XL').inputValue(), '');
        await modal.getByLabel('Second size', { exact: true }).selectOption('L');
        assert.equal(await avatar('L').inputValue(), '1');
        await press('View options');
        await press('View options');
        if (touch) await page.setViewportSize(phone ? phoneLandscape : tabletPortrait);
        assert.equal(await avatar('L').inputValue(), '1');
        assert.equal(await avatar('M').inputValue(), '920050');
        await switchMode('One mannequin');
        assert.equal(await avatar('L').count(), 0);
        await viewSize('L');
        assert.match(await modal.innerText(), /Missing assembly for L/);
        assert.match(await modal.innerText(), /Not prepared/i);
        assert.equal(await modal.locator('canvas').count(), 0);
        if (touch) await page.setViewportSize(phone ? phonePortrait : { width: 820, height: 1180 });
        await viewSize(await modal.getByLabel('First size', { exact: true }).inputValue());
        assert.equal(await modal.getByLabel('Inspect pattern piece').inputValue(), piece);
        assert.equal(
          await modal.getByRole('button', { name: 'Side' }).getAttribute('aria-pressed'),
          'true',
        );
        assert.equal(await modal.getByLabel('Reset camera').innerText(), '120%');
        await viewSize('Both');
        assert.equal(await views.count(), 2);
        await page.evaluate(() => window.invalidateComparison());
        await modal.getByText(/Out of date. Reopen/).waitFor();
        assert.equal(await modal.locator('svg[role=img]').count(), 0);
        assert.deepEqual(errors, []);
        console.log(
          'Comparison controls, A/B, size choice, shared angle, linked 2D measurement, missing assembly and stale protection (no simulation)',
          phone ? 'phone' : touch ? 'ipad' : 'desktop',
        );
        await page.close();
        return;
      }
      if (process.argv.includes('--draw')) {
        await page.goto(new URL('?', url).href, { waitUntil: 'commit' });
        await checkDraw(page);
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      await page.goto(pairedDraft ? new URL('?prepare', url).href : url.href, {
        waitUntil: 'commit',
      });
      const material = page
        .locator('[data-cad-zero-connect-piece="BP_1"] [data-cad-zero-connect-material]')
        .first();
      if (pairedDraft) {
        await page.waitForLoadState('domcontentloaded', { timeout: 180000 });
        // A separate local draft in this disposable browser context. Build the
        // geometry with the same project and seam APIs as the 2D desk.
        const rotated = process.argv.includes('--rotated');
        const mirrored = process.argv.includes('--mirror');
        await page.evaluate(
          async ({
            rotated,
            mirrored,
            groups,
            across,
            lining,
            facing,
            notchReview,
            remap,
            pocket,
            dart,
            pleat,
            triple,
            vNotch,
            turn,
            hardware,
            graphic,
            fixedMouth,
          }) => {
            const root = '/src/components/managers/lekalo/';
            const { readShirtDraftProject } = await import(root + 'draft-project.ts');
            const { writeActivePatternSource } = await import(root + 'source-storage.ts');
            const { applyWorkspacePattern, workspacePatternKey } = await import(
              root + 'workspace-pieces.ts'
            );
            const { wsLocal } = await import('/src/lib/workspace/storage.ts');
            const { shirtSeamStorageKey } = await import(root + 'sewing.ts');
            const { readPieceGrading, addGradeCopies, bindGradePoint } = await import(
              root + 'grading/operations.ts'
            );
            const { saveGradeSheet } = await import(root + 'grading/document.ts');
            const project = {
              kind: 'draft',
              id: crypto.randomUUID(),
              name: 'Pair review',
              size: 'M',
            };
            const { fixture } = await readShirtDraftProject(project);
            const order = ['M', ...Array.from({ length: 12 }, (_, i) => 'L' + (i + 1))];
            let state = {
              removed: [],
              pieces: ['Left', 'Right'].map((id, i) => {
                const x = notchReview ? 120 : 120 + 4 * i;
                return {
                  id,
                  name: id,
                  outline: [
                    { x: 0, y: 0 },
                    { x, y: 0 },
                    { x, y: 100 },
                    { x: 0, y: 100 },
                  ],
                };
              }),
            };
            if (fixedMouth) state.pieces[0].outline.splice(1, 0, { x: 50, y: 0 }, { x: 70, y: 0 });
            const read = (id) => readPieceGrading(applyWorkspacePattern(fixture, state), state, id);
            if (mirrored) {
              const { copyWorkspacePatternPiece, syncSymmetryContours } = await import(
                root + 'workspace-pieces.ts'
              );
              state.pieces.pop();
              state.pieces[0].outline[2].x = 110;
              const copy = copyWorkspacePatternPiece(
                applyWorkspacePattern(fixture, state),
                'Left',
                'Right',
                'x',
              );
              state.pieces.push({ ...copy, id: 'Right' });
              state.symmetryLinks = [{ a: 'Left', b: 'Right', sewing: false }];
              const proposed = addGradeCopies(state, read('Left'), ['XS', 'S', 'M', 'L', 'XL']);
              state = syncSymmetryContours(
                applyWorkspacePattern(fixture, state),
                applyWorkspacePattern(fixture, proposed),
                proposed,
                state.symmetryLinks,
                state,
              );
            } else
              for (const id of ['Left', 'Right']) state = addGradeCopies(state, read(id), order);
            for (const index of [0, 1, 2])
              state = saveGradeSheet(state, bindGradePoint(read('Left'), 'M', index, 'P' + index));
            if (across)
              for (const index of [0, 1, 2])
                state = saveGradeSheet(
                  state,
                  bindGradePoint(read('Right'), 'M', index, 'Q' + index),
                );
            if (groups)
              state = {
                ...state,
                pieces: [
                  ...state.pieces,
                  {
                    id: 'Pocket',
                    name: 'Pocket',
                    outline: [
                      { x: 0, y: 0 },
                      { x: 52, y: 0 },
                      { x: 52, y: 40 },
                      { x: 0, y: 40 },
                    ],
                  },
                ],
              };
            if (pleat)
              state.pieces[0].features = {
                pieceLabel: 'Left',
                materialLabel: null,
                quantity: 1,
                grain: null,
                fold: null,
                drills: [],
                notches: [],
                internal: [40, 50, 60].map((x) => ({
                  kind: 'internal',
                  label: 'pleat:knife-right',
                  closed: false,
                  pts: [
                    { x, y: 90 },
                    { x, y: 10 },
                  ],
                  origin: 'operator',
                  ranges: [],
                  confidence: 1,
                })),
              };
            if (triple)
              state.pieces[0].features = {
                pieceLabel: 'Left',
                materialLabel: null,
                quantity: 1,
                grain: null,
                fold: null,
                drills: [],
                internal: [],
                notches: (vNotch ? [18, 22] : [17, 20, 23]).map((x, index) => ({
                  kind: 'notch',
                  at: { x, y: 0 },
                  seg: [
                    { x, y: 0 },
                    { x: vNotch ? 20 : x, y: 4 },
                  ],
                  depthMm: vNotch ? Math.hypot(2, 4) : 4,
                  origin: 'operator',
                  ranges: [],
                  confidence: 1,
                  authoredGroup: { shape: vNotch ? 'v' : 'triple', groupId: 'group', index },
                })),
              };
            if (pocket && remap) {
              state.pieces[0].features = {
                pieceLabel: 'Left',
                materialLabel: null,
                quantity: 1,
                grain: null,
                fold: null,
                internal: [],
                notches: [],
                drills: [
                  {
                    kind: 'drill',
                    origin: 'operator',
                    confidence: 1,
                    ranges: [],
                    form: 'circle',
                    sizeMm: 2,
                    at: { x: 30, y: 20 },
                  },
                ],
              };
            }
            if (triple && remap) {
              const left = state.pieces[0];
              left.sewing = [
                { x: 10, y: 10 },
                { x: 110, y: 10 },
                { x: 110, y: 90 },
                { x: 10, y: 90 },
              ];
              for (const n of left.features.notches) n.seamSourceAt = { x: n.at.x, y: 10 };
            }
            if (turn || notchReview) {
              // Component test. Use verified, independent cut and sewing paths.
              // No native project is read or written in this case.
              const { GradeStudio } = await import(root + 'grading/studio.tsx');
              const { GradeOverlay, GradeDestination } = await import(root + 'grading/drawing.tsx');
              const { line } = await import(root + 'grading/artwork.tsx');
              let owner;
              if (notchReview) {
                const { applyShirtCustomSeams } = await import(root + 'sewing.ts');
                const { gradeArtwork } = await import(root + 'grading/layers.ts');
                const { gradeScene } = await import(root + 'grading/view.ts');
                const { markPreview } = await import(root + 'grading/marks.ts');
                const { patternImportDxfPhaseECadTablePieceKeyV1: key } = await import(
                  root +
                    'vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1.ts'
                );
                const raw = applyWorkspacePattern(fixture, state);
                const [a, b] = raw.pieces.map((p) => ({
                  pieceId: p.pieceId,
                  from: p.contours[0].vertices[0].vertexId,
                  to: p.contours[0].vertices[1].vertexId,
                }));
                const joined = applyShirtCustomSeams(raw, [
                  {
                    id: 'join',
                    name: 'Waist join',
                    a,
                    b,
                    direction: 'same',
                    equalLength: true,
                    stitchOn: 'cut',
                  },
                ]);
                const original = joined.seams[0];
                const seam = {
                  ...original,
                  stitchOn: 'sewing',
                  notchSections: true,
                  sideA: { ...original.sideA, fitSewingSamples: original.sideA.samples },
                  sideB: { ...original.sideB, fitSewingSamples: original.sideB.samples },
                };
                const saved = {
                  ...joined,
                  seams: [seam],
                  projection: { ...joined.projection, sizeToken: 'L1' },
                };
                const features = new Map(joined.pieceFeatures);
                owner = {
                  ...joined,
                  pieceFeatures: features,
                  seams: [seam],
                  chestGradeFixtures: new Map([['L1', saved]]),
                };
                for (const piece of joined.pieces) {
                  const id = piece.pieceId;
                  features.set(key(id, piece.pieceLineKey), {
                    pieceLabel: id,
                    materialLabel: null,
                    quantity: 1,
                    grain: null,
                    fold: null,
                    internal: [],
                    drills: [],
                    notches: [
                      {
                        origin: 'operator',
                        confidence: 1,
                        ranges: [],
                        kind: 'notch',
                        at: { x: 60, y: 0 },
                        seg: [
                          { x: 60, y: 0 },
                          { x: 60, y: 4 },
                        ],
                        depthMm: 4,
                      },
                    ],
                  });
                  const prefix = id === 'Left' ? 'P' : 'Q';
                  const m = readPieceGrading(owner, state, id);
                  state = markPreview(
                    m,
                    gradeScene(m),
                    gradeArtwork(owner, id, 'M'),
                    { size: 'L1', kind: 'notches', index: 0 },
                    {
                      mode: 'path',
                      measure: 'start',
                      value: id === 'Left' ? 60 : 64,
                      clockwise: false,
                      start: prefix + '0',
                      end: prefix + '1',
                    },
                  ).state;
                }
              } else {
                const sewing = [
                  { x: 10, y: 10 },
                  { x: 110, y: 10 },
                  { x: 110, y: 90 },
                  { x: 10, y: 90 },
                ];
                const cut = state.pieces[0].outline;
                state.pieces[0].features = {
                  pieceLabel: 'Left',
                  materialLabel: null,
                  quantity: 1,
                  grain: null,
                  fold: null,
                  drills: [],
                  notches: [],
                  seamAllowance: { cut, sewing, cutPathId: 1, sewingPathId: 14 },
                  internal: [
                    {
                      kind: 'internal',
                      label: 'draft-cad:pattern-line',
                      closed: false,
                      pts: sewing.slice(0, 2),
                      authoredTurnAllowance: {
                        variant: 'single-turn-hem',
                        cut: cut.slice(0, 2),
                        sewing: sewing.slice(0, 2),
                      },
                      origin: 'operator',
                      ranges: [],
                      confidence: 1,
                    },
                  ],
                };
                const target = {
                  sewing: [
                    { x: 8, y: 15 },
                    { x: 112, y: 15 },
                    { x: 112, y: 90 },
                    { x: 8, y: 90 },
                  ],
                };
                owner = {
                  ...applyWorkspacePattern(fixture, state),
                  gradeArtwork: new Map([['Left', new Map([['L1', target]])]]),
                };
              }
              window.gradeComponentTest(
                (h, useState) =>
                  function TurnCase() {
                    const [workspace, onChange] = useState(state);
                    const [shown, setShown] = useState(['M', 'L1']);
                    const [styles, setStyles] = useState(new Map());
                    return h(
                      'div',
                      { style: { display: 'flex', height: '100dvh' } },
                      h(
                        GradeStudio,
                        {
                          fixture: owner,
                          artworkFixture: owner,
                          pieceId: 'Left',
                          workspace,
                          onChange,
                          shown,
                          setShown,
                          styles,
                          setStyles,
                          initialSize: 'L1',
                          inProgress: { current: false },
                          color: (s) => (s === 'L1' ? 'blue' : 'black'),
                          onPiece: () => {},
                          onClose: () => {},
                          onFit: () => {},
                        },
                        h(
                          'svg',
                          {
                            viewBox: notchReview ? '-14 -110 288 126' : '-14 -110 148 126',
                            className: 'size-full',
                          },
                          h(GradeOverlay, { unit: notchReview ? 0.34 : 0.2 }),
                          notchReview &&
                            h(
                              'g',
                              { transform: 'translate(140 0)' },
                              h('polygon', {
                                points: line(owner.gradeContours.get('Right').get('L1')),
                                fill: 'none',
                                stroke: 'currentColor',
                                vectorEffect: 'non-scaling-stroke',
                              }),
                              h(GradeDestination, { pieceId: 'Right', unit: 0.34 }),
                            ),
                        ),
                      ),
                    );
                  },
              );
              return;
            }
            if (facing) {
              const { facingSourceEdges, planFacingGeometry, facingPatternPiece } = await import(
                root + 'facing-geometry.ts'
              );
              const template = applyWorkspacePattern(fixture, state);
              const reference = facingSourceEdges(template, 'Left').find(
                (e) => e.reference.from === 'Left:cut:0' && e.reference.to === 'Left:cut:1',
              ).reference;
              const geometry = planFacingGeometry(template, {
                pieceId: 'Left',
                reference,
                widthMm: 30,
                allowanceMm: 8,
                trimStartMm: 10,
                trimEndMm: 20,
                side: 'inside',
              });
              state.pieces.push(facingPatternPiece(template, 'Left', geometry, 'Facing', 'Facing'));
            }
            if (lining) {
              const { copyWorkspacePatternLayer } = await import(root + 'workspace-pieces.ts');
              const layer = copyWorkspacePatternLayer(
                applyWorkspacePattern(fixture, state),
                'Left',
                'Lining',
                'under',
              );
              state.pieces.push({ ...layer, id: 'Lining' });
            }
            const current = applyWorkspacePattern(fixture, state);
            if (lining) {
              const { shirtPieceStorageKey } = await import(root + 'piece-edits.ts');
              const { defaultPieceEdit } = await import(root + 'piece-editor.tsx');
              const target = current.pieces.find((p) => p.pieceId === 'Left');
              wsLocal.setItem(
                shirtPieceStorageKey(current),
                JSON.stringify({
                  Left: {
                    ...defaultPieceEdit(target, 'Left'),
                    interfacing: { article: 'K12', insetMm: 4 },
                  },
                }),
              );
            }
            if (graphic) {
              const { restoreShirtArtwork } = await import(root + 'artwork-storage.ts');
              const canvas = document.createElement('canvas');
              canvas.width = 160;
              canvas.height = 80;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#311eee';
              ctx.fillRect(0, 0, 160, 80);
              ctx.fillStyle = '#fff';
              ctx.font = 'bold 31px sans-serif';
              ctx.fillText('LEKALO', 15, 51);
              const blob = await new Promise((resolve) => canvas.toBlob(resolve));
              await restoreShirtArtwork(current, [
                {
                  pieceId: 'Left',
                  fileName: 'Test print.png',
                  blob,
                  placement: {
                    name: 'Label',
                    widthMm: 32,
                    heightMm: 16,
                    xMm: 0,
                    yMm: 0,
                    rotationDeg: 0,
                    flipX: false,
                    flipY: false,
                    repeat: false,
                  },
                },
              ]);
            }
            if (hardware) {
              const { fastenersKey, applyShirtFasteners } = await import(root + 'fasteners.ts');
              const pairs = [
                {
                  id: 'p1',
                  name: 'Front',
                  diameterMm: 10,
                  holeAngle: 0,
                  a: { pieceId: 'Left', point: { x: 0.5, y: 0.5 } },
                  b: { pieceId: 'Right', point: { x: 0.5, y: 0.5 } },
                },
              ];
              applyShirtFasteners(current, pairs);
              wsLocal.setItem(fastenersKey(fixture), JSON.stringify(pairs));
            }
            if (dart) {
              const { shirtDartsKey } = await import(root + 'darts.ts');
              const { shirtWorkspaceIdentity } = await import(root + 'fixture.ts');
              const { toPieceFraction } = await import(root + 'pattern-marks.ts');
              const front = current.pieces.find((p) => p.pieceId === 'Left');
              const [a, b] = front.contours[0].vertices.slice(fixedMouth ? 1 : 0);
              wsLocal.setItem(
                shirtDartsKey(shirtWorkspaceIdentity(current)),
                JSON.stringify([
                  {
                    id: 'edge-dart',
                    fixedMouth: fixedMouth || undefined,
                    pieceId: 'Left',
                    kind: 'edge',
                    style: 'take-in',
                    mouth: 0.5,
                    startId: a.vertexId,
                    endId: b.vertexId,
                    tip: toPieceFraction(front, { x: 60, y: 55 }),
                    widthMm: 16,
                  },
                ]),
              );
            }
            if (pocket) {
              const { patternMarksKey, toPieceFraction } = await import(root + 'pattern-marks.ts');
              const front = current.pieces.find((p) => p.pieceId === 'Left');
              const points = [
                [30, 20],
                [70, 20],
                [70, 50],
                [30, 50],
              ].map(([x, y]) => toPieceFraction(front, { x, y }));
              wsLocal.setItem(
                patternMarksKey(current),
                JSON.stringify([{ id: 'pocket', pieceId: 'Left', mode: 'polygon', points }]),
              );
            }
            if (rotated) {
              const { tableLayoutStorageKey } = await import(root + 'table-layout-storage.ts');
              const { patternImportDxfPhaseECadTablePieceKeyV1: key } = await import(
                root +
                  'vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1.ts'
              );
              wsLocal.setItem(
                tableLayoutStorageKey(current),
                JSON.stringify(
                  current.pieces.map(({ pieceId, pieceLineKey }, i) => ({
                    key: key(pieceId, pieceLineKey),
                    x: i * 210,
                    y: 0,
                    degrees: i === 0 ? 27.5 : 0,
                  })),
                ),
              );
            }
            const [a, b] = current.pieces.map((p) => ({
              pieceId: p.pieceId,
              from: p.contours[0].vertices[0].vertexId,
              to: p.contours[0].vertices[1].vertexId,
            }));
            wsLocal.setItem(workspacePatternKey(fixture), JSON.stringify(state));
            if (!mirrored)
              wsLocal.setItem(
                shirtSeamStorageKey(current),
                JSON.stringify([
                  {
                    id: 'join',
                    name: 'Waist join',
                    a,
                    b,
                    direction: 'same',
                    equalLength: true,
                    stitchOn: 'cut',
                  },
                ]),
              );
            const lekaloSourceId = await writeActivePatternSource(project);
            history.replaceState({ ...history.state, lekaloSourceId }, '', location.pathname);
          },
          {
            rotated,
            mirrored,
            groups: process.argv.includes('--groups'),
            across:
              process.argv.includes('--across') ||
              process.argv.includes('--links') ||
              process.argv.includes('--notch-review'),
            notchReview: process.argv.includes('--notch-review'),
            remap: process.argv.includes('--remap'),
            lining: process.argv.includes('--lining'),
            facing: process.argv.includes('--facing'),
            pocket: process.argv.includes('--pocket'),
            dart: process.argv.includes('--dart'),
            pleat: process.argv.includes('--pleat'),
            triple: process.argv.includes('--triple') || process.argv.includes('--v-notch'),
            vNotch: process.argv.includes('--v-notch'),
            turn: process.argv.includes('--turn'),
            hardware: process.argv.includes('--hardware'),
            graphic: process.argv.includes('--graphic'),
            fixedMouth: process.argv.includes('--fixed-mouth'),
          },
        );
        if (process.argv.includes('--notch-review')) {
          const root = page.locator('#lekalo-grade-studio');
          await root.waitFor({ timeout: 120000 });
          const press = (el) => (touch ? el.tap() : el.click());
          const action = (name) => gradeCommand(root, press, name);
          await action('RULES');
          await editGrade(root, press);
          await action('LENGTHS');
          await action('SEAM PAIRS');
          await root.getByLabel('Seam tolerance', { exact: true }).fill('2');
          const row = root.locator('[data-grade-pair="L1"]');
          await row.getByText('CHECK NOTCHES', { exact: true }).waitFor();
          await action('Check size L1');
          await action('WALK');
          const section = root.getByLabel('Walk section');
          await section.waitFor();
          assert.equal(await section.locator('option').count(), 2);
          assert.match(
            await root.locator('[data-grade-section="0"]').innerText(),
            /\+4(?:\.0+)? mm · OUTSIDE/,
          );
          await action('Next stop');
          assert.equal(await section.inputValue(), '0');
          const second = root.locator('[data-grade-section-reading="1"]');
          assert.match(await second.innerText(), /OUTSIDE/);
          const visible = await second.evaluate((node) => {
            const r = node.getBoundingClientRect();
            const panel = node.closest('[data-grade-walk-panel]').getBoundingClientRect();
            return r.bottom <= panel.bottom && r.right <= panel.right;
          });
          assert(visible, 'Both error intervals are visible without scrolling');
          await root
            .locator('[data-grade-destination="Right"] [data-grade-contact]')
            .waitFor({ state: 'attached' });
          await press(second);
          assert.equal(await section.inputValue(), '1');
          assert.match(
            await root.locator('[data-grade-section="1"]').innerText(),
            /[-−]4(?:\.0+)? mm · OUTSIDE/,
          );
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-notch-review-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('‹ SEAM PAIRS');
          await root.getByLabel('Seam tolerance', { exact: true }).fill('5');
          await row.getByText('WITHIN', { exact: true }).waitFor();
          assert.deepEqual(errors, []);
          console.log(
            'GradeStudio component – graded notch intervals +4/-4, walk and changed tolerance passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--turn')) {
          const root = page.locator('#lekalo-grade-studio');
          await root.waitFor({ timeout: 120000 });
          const press = (el) => (touch ? el.tap() : el.click());
          const action = (name) => gradeCommand(root, press, name);
          await action('RULES');
          await editGrade(root, press);
          await press(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('MARKS');
          assert.equal(await root.getByLabel('Mark start').inputValue(), 'P0');
          assert.equal(await root.getByLabel('Mark end').inputValue(), 'P1');
          assert.match(await root.locator('[data-grade-turn-depth]').innerText(), /15\.00/);
          await action('Reverse cut path');
          assert(await root.getByRole('button', { name: 'SET MARK' }).isDisabled());
          await action('Reverse cut path');
          const line = root.locator(
            '[data-grade-overlay="sheet"] [data-grade-layer="internal"][data-grade-art-size="L1"] > polyline',
          );
          const coords = () => line.evaluate((node) => Array.from(node.points, (p) => [p.x, -p.y]));
          assert.deepEqual(await coords(), [
            [8, 15],
            [112, 15],
          ]);
          await action('SET MARK');
          assert.deepEqual(await coords(), [
            [8, 15],
            [112, 15],
          ]);
          await action('ONLY L1 · XY');
          await action('MARKS');
          await action('REMOVE RULE');
          assert.equal(await line.count(), 0);
          assert.deepEqual(errors, []);
          console.log(
            'GradeStudio component – turn depth 10 to 15 mm, reversed edge guard, apply and release passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        await page.reload({ waitUntil: 'commit' });
        await page
          .locator('[data-cad-zero-connect-piece="Left"]')
          .first()
          .waitFor({ timeout: 120000 });
        const click = (el) => (touch ? el.tap() : el.click());
        await click(page.getByRole('button', { name: 'Grading', exact: true }));
        const root = page.locator('#lekalo-grade-studio');
        const action = (name) => gradeCommand(root, click, name);
        await action('RULES');
        if (mirrored) {
          await checkMirror({ page, root, action, touch, click });
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        await root.getByLabel('Graded piece').selectOption('Left');
        await editGrade(root, click);
        const checkPreview = async (closed) => {
          await page.waitForFunction(
            () => {
              const node = document.querySelector(
                '[data-grade-overlay="sheet"] [data-grade-dart-closed],[data-grade-overlay="sheet"] [data-grade-pleat-closed]',
              );
              const canvas = node?.closest('svg[data-sheet-viewport]')?.getBoundingClientRect();
              const b = node?.getBoundingClientRect();
              return (
                b?.width > 0 &&
                canvas &&
                b.left >= canvas.left &&
                b.top >= canvas.top &&
                b.right <= canvas.right &&
                b.bottom <= canvas.bottom
              );
            },
            undefined,
            { timeout: 3500 },
          );
          assert(await closed.isVisible());
        };
        if (process.argv.includes('--allowance')) {
          const remap = process.argv.includes('--remap');
          if (!remap) await root.getByLabel('Graded piece').selectOption('Right');
          await editGrade(root, click);
          const capture = async (tag) => {
            const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
            if (dir)
              await page.screenshot({
                path: join(dir, 'grading-' + tag + '-' + (touch ? 'ipad' : 'desktop') + '.png'),
              });
          };
          const open = async () => {
            await action('LAYERS');
            await action('ALLOWANCE');
            await root.getByLabel('Allowance size').selectOption('L1');
          };
          const driver = (name) => click(root.getByRole('radio', { name, exact: true }));
          const note = root.locator('[data-grade-allowance-note]');
          const width = root.getByLabel('Allowance width (mm)', { exact: true });
          const seam = root.locator(
            '[data-grade-overlay="sheet"] [data-grade-layer="sewing"][data-grade-art-size="L1"]',
          );
          const sewingLayer = root.getByRole('button', { name: 'SEWING', exact: true });
          const snapshot = () =>
            page.evaluate(() =>
              Object.fromEntries(
                Object.entries(localStorage).filter(([k]) => k.includes('shirt-workspace-pieces')),
              ),
            );
          if (remap && process.argv.includes('--pocket')) {
            const along = process.argv.includes('--along-cut');
            await click(
              root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first(),
            );
            for (const kind of ['internal', 'drills']) {
              await action('ONLY L1 · XY');
              await action('MARKS');
              await root.getByLabel('Source mark').selectOption(kind + ':0');
              if (along) {
                if (kind === 'internal') {
                  await action('Line dimensions');
                  await root.getByLabel('Line pivot').selectOption('first');
                  await action('Line dimensions');
                }
                await root
                  .getByLabel('Mark position', { exact: true })
                  .selectOption(kind === 'internal' ? 'start' : 'end');
                await root.getByLabel('Mark start').selectOption('P0');
                await root.getByLabel('Mark end').selectOption('P2');
                await root.getByLabel('Mark distance').fill('30');
              } else {
                if (kind === 'drills') {
                  await root.getByLabel('Mark position', { exact: true }).selectOption('point');
                  await root.getByLabel('Mark start').selectOption('P0');
                }
                await root
                  .getByLabel('Mark X', { exact: true })
                  .fill(kind === 'internal' ? '12,5' : '20');
                await root
                  .getByLabel('Mark Y', { exact: true })
                  .fill(kind === 'internal' ? '10' : '25');
              }
              await action('SET MARK');
            }
            const verify = async (changed = false) => {
              const mark = (kind, tag) =>
                root
                  .locator(
                    '[data-grade-overlay="sheet"] [data-grade-layer="' +
                      kind +
                      '"][data-grade-art-size="L1"] > ' +
                      tag,
                  )
                  .first();
              const bounds = await mark('internal', 'polyline').evaluate((el) => {
                const b = el.getBBox();
                return [b.x, -b.y - b.height, b.width, b.height];
              });
              assert.deepEqual(
                bounds,
                along ? (changed ? [25, -5, 40, 30] : [30, 0, 40, 30]) : [42.5, 30, 40, 30],
              );
              assert.deepEqual(
                await mark('drills', 'circle').evaluate((el) => [
                  el.cx.baseVal.value,
                  -el.cy.baseVal.value,
                ]),
                along ? (changed ? [125, 75] : [120, 70]) : [20, 25],
              );
            };
            await verify();
            const preview = async (mm) => {
              await open();
              if (mm !== 10) await driver('SEWING');
              await width.fill(String(mm));
              await action('PREVIEW ALLOWANCE');
              await note.waitFor({ timeout: 5000 });
              const changed = along && mm !== 10;
              assert.match(await note.innerText(), changed ? /1 drill moved/ : /1 drill kept/);
              assert.match(
                await note.innerText(),
                changed ? /1 internal line moved/ : /1 internal line kept/,
              );
              await verify(changed);
              if (changed) {
                const prior = root.locator(
                  '[data-grade-overlay="sheet"] [data-allowance-prior-mark]',
                );
                assert.equal(await prior.count(), 2);
                const toggle = note.getByRole('button', { name: 'Show previous contour' });
                await click(toggle);
                assert.equal(await prior.count(), 0);
                await verify(true);
                await click(toggle);
                assert.equal(await prior.count(), 2);
                const focus = root.locator(
                  '[data-grade-overlay="sheet"] [data-grade-mark-preview="L1"]',
                );
                const lens = root.locator(
                  '[data-grade-overlay="lens"] [data-grade-mark-preview="L1"]',
                );
                const point = async (el, expected) => {
                  await el.waitFor({ timeout: 4000 });
                  assert.deepEqual(
                    await el.evaluate((node) => [
                      Math.round(node.cx.baseVal.value),
                      -Math.round(node.cy.baseVal.value),
                    ]),
                    expected,
                  );
                };
                const drill = note.getByRole('button', { name: 'Locate moved drill' });
                const line = note.getByRole('button', { name: 'Locate moved internal line' });
                if (!touch) {
                  await line.hover();
                  await point(focus, [25, -5]);
                  await toggle.hover();
                  assert.equal(await focus.count(), 0);
                }
                const measure = async (label) => {
                  const path = root.locator(
                    '[data-grade-overlay="sheet"] [data-grade-mark-path="L1"]',
                  );
                  assert(Math.abs((await path.evaluate((el) => el.getTotalLength())) - 30) < 0.001);
                  const text = await root.locator('[data-allowance-measure]').innerText();
                  assert(text.includes(label) && text.includes('30 mm'), text);
                };
                await click(line);
                await point(focus, [25, -5]);
                await point(lens, [25, -5]);
                await measure('From start');
                await click(drill);
                await point(focus, [125, 75]);
                await point(lens, [125, 75]);
                await measure('From end');
                await capture('allowance-path-focus');
                if (touch) {
                  const landscape = page.viewportSize();
                  await page.setViewportSize({ width: 820, height: 1180 });
                  await point(focus, [125, 75]);
                  await point(lens, [125, 75]);
                  await measure('From end');
                  await capture('allowance-path-portrait');
                  assert(await note.evaluate((n) => n.scrollWidth <= n.clientWidth));
                  await page.setViewportSize(landscape);
                  await point(lens, [125, 75]);
                }
                await click(drill);
                assert.equal(await focus.count(), 0);
                assert.deepEqual(await snapshot(), initial);
              }
            };
            await preview(10);
            await action('APPLY');
            const initial = await snapshot();
            assert.equal(Object.keys(initial).length, 1);
            await preview(15);
            await capture(along ? 'allowance-path' : 'allowance-interior');
            await action('CANCEL');
            assert.deepEqual(await snapshot(), initial);
            await preview(15);
            await action('APPLY');
            const saved = await snapshot();
            assert.notDeepEqual(saved, initial);
            await verify(along);
            await page.keyboard.press('Control+z');
            assert.deepEqual(await snapshot(), initial);
            await verify();
            await page.keyboard.press('Control+Shift+z');
            assert.deepEqual(await snapshot(), saved);
            await verify(along);
            assert.deepEqual(errors, []);
            console.log(
              along
                ? 'Pocket and drill measured 30 mm from opposite ends of cut, previous and current marks, cancel, apply, undo and redo'
                : 'Pocket and point-bound drill kept through both allowance modes, cancel, apply, undo and redo',
              touch ? 'touch' : 'desktop',
            );
            await page.close();
            return;
          }
          await open();
          if (remap) {
            await width.fill('10');
            await action('PREVIEW ALLOWANCE');
            await action('APPLY');
            const vNotch = process.argv.includes('--v-notch');
            const grouped = process.argv.includes('--triple') || vNotch;
            const count = vNotch ? 2 : 3;
            const strokes = root.locator(
              '[data-grade-overlay="sheet"] [data-grade-layer="notches"][data-grade-art-size="L1"] > polyline',
            );
            const check = async (x) => {
              if (!grouped) return;
              const points = await strokes.evaluateAll((list) =>
                list.map((node) =>
                  Array.from(node.points, (p) => [Math.round(p.x), Math.round(-p.y)]),
                ),
              );
              assert.deepEqual(
                points,
                (vNotch ? [68, 72] : [67, 70, 73]).map((y) => [
                  [x, y],
                  [x - 4, vNotch ? 70 : y],
                ]),
              );
            };
            if (grouped) {
              await click(
                root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first(),
              );
              await action('ONLY L1 · XY');
              await action('MARKS');
              await root.getByLabel('Mark position', { exact: true }).selectOption('end');
              await root.getByLabel('Mark start').selectOption('P0');
              await root.getByLabel('Mark end').selectOption('P2');
              await root.getByLabel('Mark distance').fill('30');
              await action('SET MARK');
              await check(120);
            }
            await open();
            await driver('SEWING');
            await width.fill('15');
            await root.getByLabel('Allowance edge', { exact: true }).selectOption('1');
            const corner = root.getByLabel('Allowance corner');
            await corner.selectOption('clip');
            await action('PREVIEW ALLOWANCE');
            const review = root.getByRole('region', { name: 'Match grading points' });
            await review.waitFor({ timeout: 5000 });
            const confirm = review.getByRole('button', { name: 'Preview allowance', exact: true });
            assert(await confirm.isDisabled());
            if (grouped)
              assert.equal(await review.locator('[data-cad-pattern-notch]').count(), count);
            assert.equal(await note.count(), 0);
            const ends = review.locator('button[aria-pressed]');
            assert.equal(await ends.count(), 2);
            const initial = await snapshot();
            assert.equal(Object.keys(initial).length, 1);
            await click(ends.first());
            assert.equal(await ends.first().getAttribute('aria-pressed'), 'true');
            await click(ends.last());
            assert.equal(await ends.first().getAttribute('aria-pressed'), 'false');
            assert.equal(await ends.last().getAttribute('aria-pressed'), 'true');
            const firstEnd = process.argv.includes('--first-end');
            const keyboard = !touch && firstEnd;
            const chosen = firstEnd ? ends.first() : ends.last();
            if (firstEnd) {
              if (keyboard) await chosen.press('Space');
              else await click(chosen);
              assert.equal(await chosen.getAttribute('aria-pressed'), 'true');
            }
            const bounds = await review.evaluate((node) => {
              const menu = node.closest('[data-grade-menu]').getBoundingClientRect();
              const canvas = document
                .querySelector('[data-grade-overlay="sheet"]')
                .closest('svg[data-sheet-viewport]')
                .getBoundingClientRect();
              return [menu.left, canvas.right, menu.height, node.scrollWidth - node.clientWidth];
            });
            console.log('Menu left, sheet right, height, overflow', bounds);
            if (!touch) assert(bounds[0] >= bounds[1] - 1);
            else assert(bounds[2] <= page.viewportSize().height * 0.55 + 1);
            assert.equal(bounds[3], 0);
            const selected = await chosen.locator('circle').evaluate((point) => ({
              x: Number(point.getAttribute('cx')),
              y: -Number(point.getAttribute('cy')),
            }));
            const anchor = (await chosen.getAttribute('aria-label')).split(' · ')[0];
            console.log('Cut corner review', anchor, selected);
            await capture('allowance-choice');
            assert.deepEqual(await snapshot(), initial);
            if (process.argv.includes('--pick-corner')) {
              const field = (id) => root.getByLabel(id + ' L1 X base mm', { exact: true });
              if (touch) {
                const landscape = page.viewportSize();
                await page.setViewportSize({ width: 820, height: 1180 });
                await confirm.waitFor();
                assert.equal(await chosen.getAttribute('aria-pressed'), 'true');
                assert(await review.evaluate((el) => el.scrollWidth <= el.clientWidth));
                await capture('allowance-portrait');
                await page.setViewportSize(landscape);
              }
              await click(confirm);
              await note.waitFor({ timeout: 5000 });
              assert.match(await note.innerText(), /3 points matched/);
              await field(anchor).waitFor({ timeout: 4000 });
              assert.equal(Number(await field(anchor).inputValue()), firstEnd ? -10 : 5);
              await check(125);
              await action('CANCEL');
              await field('P0').waitFor({ timeout: 4000 });
              assert.deepEqual(await snapshot(), initial);
              await open();
              await driver('SEWING');
              await width.fill('15');
              await root.getByLabel('Allowance edge', { exact: true }).selectOption('1');
              await corner.selectOption('clip');
              await action('PREVIEW ALLOWANCE');
              assert(await confirm.isDisabled());
              if (keyboard) await chosen.press('Enter');
              else await click(chosen);
              await click(confirm);
              await note.waitFor({ timeout: 5000 });
              assert.deepEqual(await snapshot(), initial);
              await capture('allowance-chosen');
              await action('APPLY');
              await field(anchor).waitFor({ timeout: 4000 });
              const saved = await snapshot();
              const geometry = JSON.parse(Object.values(saved)[0]);
              const sheet = geometry.grading.sheets.find((s) => s.pieceId === 'Left');
              const link = sheet.anchors
                .find((a) => a.id === anchor)
                .links.find((l) => l.size === 'L1');
              assert.equal(link.source, 'confirmed');
              assert.deepEqual(link.at, selected);
              assert.deepEqual(
                geometry.pieces.find((p) => p.id === 'Left').grades.L1[link.index],
                selected,
              );
              await page.keyboard.press('Control+z');
              assert.deepEqual(await snapshot(), initial);
              await page.keyboard.press('Control+Shift+z');
              assert.deepEqual(await snapshot(), saved);
              await check(125);
              assert.deepEqual(errors, []);
              console.log(
                'Explicit cut corner, preview, confirm, undo and redo passed',
                touch ? 'touch' : 'desktop',
              );
              await page.close();
              return;
            }
            await action('Edit allowance');
            assert.deepEqual(await snapshot(), initial);
            assert.equal(await corner.inputValue(), 'clip');
            await corner.selectOption('mitre');
            await action('PREVIEW ALLOWANCE');
            assert.match(await note.innerText(), /3 points matched/);
            if (grouped) {
              const locate = note.getByRole('button', { name: 'Locate moved notch' });
              assert.match(await locate.innerText(), /1 notch moved/i);
              const old = root.locator(
                '[data-grade-overlay="sheet"] [data-allowance-prior-mark="notches"]',
              );
              const path = root.locator('[data-grade-overlay="sheet"] [data-grade-mark-path="L1"]');
              const toggle = note.getByRole('button', { name: 'Show previous contour' });
              assert.equal(await old.count(), count);
              await click(toggle);
              assert.equal(await old.count(), 0);
              await check(125);
              await click(toggle);
              assert.equal(await old.count(), count);
              const verify = async () => {
                const lens = root.locator('.grade-lens');
                assert(
                  (await lens.locator('.grade-lens-title').innerText()).includes(
                    vNotch ? 'V-NOTCH' : 'TRIPLE NOTCH',
                  ),
                );
                const displayed = await lens
                  .locator('[data-grade-layer="notches"][data-grade-art-size="L1"] > polyline')
                  .evaluateAll((nodes) =>
                    nodes.map((el) => {
                      const [a, b] = Array.from(el.points, (p) =>
                        new DOMPoint(p.x, p.y).matrixTransform(el.getScreenCTM()),
                      );
                      return [a.x, a.y, b.x, b.y];
                    }),
                  );
                assert.equal(displayed.length, count);
                const inside = await lens
                  .locator('[data-allowance-prior-mark="notches"]')
                  .evaluateAll((nodes) =>
                    nodes.map((el) => {
                      const b = el.getBoundingClientRect();
                      const frame = el
                        .closest('[aria-label="Grading lens"]')
                        .getBoundingClientRect();
                      return (
                        b.left >= frame.left + 8 &&
                        b.right <= frame.right - 8 &&
                        b.top >= frame.top + 8 &&
                        b.bottom <= frame.bottom - 8
                      );
                    }),
                  );
                assert.deepEqual(inside, Array(count).fill(true));
                assert(displayed.every(([x, , tipX]) => x - tipX > 15));
                if (vNotch)
                  assert(
                    Math.hypot(
                      displayed[0][2] - displayed[1][2],
                      displayed[0][3] - displayed[1][3],
                    ) < 0.01,
                  );
                // A horizontal SVG stroke has a zero-height geometry box.
                await path.waitFor({ state: 'attached', timeout: 3000 });
                assert(
                  await path.evaluate((el) => {
                    const b = el.getBoundingClientRect(),
                      canvas = el.closest('svg').getBoundingClientRect();
                    return (
                      b.width > 0 &&
                      b.left >= canvas.left &&
                      b.right <= canvas.right &&
                      b.top >= canvas.top &&
                      b.bottom <= canvas.bottom &&
                      getComputedStyle(el).visibility === 'visible'
                    );
                  }),
                );
                assert.deepEqual(
                  await path.evaluate((el) =>
                    Array.from(el.points, (p) => [Math.round(p.x), Math.round(-p.y)]),
                  ),
                  [
                    [120, 70],
                    [125, 70],
                  ],
                );
                assert.match(
                  await root.locator('[data-allowance-measure]').innerText(),
                  /Notch shift[\s\S]*5\.00 mm/i,
                );
              };
              if (!touch) {
                await locate.hover();
                await verify();
                await toggle.hover();
                assert.equal(await path.count(), 0);
              }
              await click(locate);
              await verify();
              if (touch) {
                const landscape = page.viewportSize();
                await page.setViewportSize({ width: 820, height: 1180 });
                await verify();
                await capture('allowance-group-portrait');
                await page.setViewportSize(landscape);
              }
              await capture('allowance-group');
              // Read the real stroke length, including after magnification. CDP can
              // hold a finger down while checking the live touch readout.
              if (!touch || !process.argv.includes('--webkit')) {
                const cdp = touch ? await page.context().newCDPSession(page) : undefined;
                const tip = page.locator('[data-line-hint] [role=tooltip]');
                for (const surface of ['sheet', 'lens']) {
                  const stroke = root
                    .locator(
                      '[data-grade-overlay="' +
                        surface +
                        '"] [data-grade-layer="notches"][data-grade-art-size="L1"] > polyline',
                    )
                    .last();
                  const point = await stroke.evaluate((el) => {
                    const { x, y } = el
                      .getPointAtLength(el.getTotalLength() * 0.7)
                      .matrixTransform(el.getScreenCTM());
                    return { x, y };
                  });
                  if (cdp)
                    await cdp.send('Input.dispatchTouchEvent', {
                      type: 'touchStart',
                      touchPoints: [point],
                    });
                  else await page.mouse.move(point.x, point.y);
                  await tip.waitFor({ timeout: 3000 });
                  const text = await tip.innerText();
                  console.log('Group length', surface, touch ? 'hold' : 'hover', text);
                  assert.match(text, vNotch ? /V-notch\s+4\.47 mm/ : /Triple notch\s+4 mm/);
                  if (cdp)
                    await cdp.send('Input.dispatchTouchEvent', {
                      type: 'touchEnd',
                      touchPoints: [],
                    });
                  else await page.mouse.move(1, 1);
                  await tip.waitFor({ state: 'hidden', timeout: 3000 });
                }
                await cdp?.detach();
              }
              await click(locate);
              assert.equal(await path.count(), 0);
              assert.deepEqual(await snapshot(), initial);
            }
            await check(125);
            await capture(grouped ? 'allowance-notch' : 'allowance-matched');
            await action('APPLY');
            const field = root.getByLabel('P0 L1 X base mm', { exact: true });
            assert.equal(Number(await field.inputValue()), -5);
            await check(125);
            await page.keyboard.press('Control+z');
            assert.equal(Number(await field.inputValue()), 0);
            await check(120);
            await page.keyboard.press('Control+Shift+z');
            assert.equal(Number(await field.inputValue()), -5);
            await check(125);
            if (grouped)
              console.log(
                count +
                  ' notch strokes stay on their original sewing stations after allowance, undo and redo',
              );
            assert.deepEqual(errors, []);
            console.log(
              'Allowance – cancelled corner choice, retained three mitres, Rules, undo and redo passed',
              touch ? 'touch' : 'desktop',
            );
            await page.close();
            return;
          }
          await width.fill('70');
          await action('PREVIEW ALLOWANCE');
          assert.match(await root.getByRole('alert').first().innerText(), /inset|collapsed/);
          await width.fill('10');
          await action('PREVIEW ALLOWANCE');
          assert.match(await note.innerText(), /Stitching[\s\S]*New\s*368\.00 mm/);
          assert.equal(
            await root.getByLabel('L1 cut perimeter', { exact: true }).innerText(),
            '448.00',
          );
          assert.equal(
            await root.getByLabel('L1 sewing perimeter', { exact: true }).innerText(),
            '368.00',
          );
          await seam.first().waitFor({ state: 'attached' });
          await action('CANCEL');
          assert.equal(await seam.count(), 0);
          await open();
          await width.fill('10');
          await action('PREVIEW ALLOWANCE');
          await action('APPLY');
          await action('LAYERS');
          const band = root.locator('[data-grade-overlay="sheet"] [data-grade-allowance="L1"]');
          // The first generated sewing line appears in the default background layer.
          assert.equal(await sewingLayer.getAttribute('aria-pressed'), 'mixed');
          assert.equal(await seam.count(), 1);
          for (const mode of ['false', 'true', 'mixed', 'false']) {
            await action('SEWING');
            assert.equal(await sewingLayer.getAttribute('aria-pressed'), mode);
            assert.equal(await seam.count(), mode === 'false' ? 0 : 1);
            assert.equal(await band.count(), mode === 'false' ? 0 : 1);
          }
          await action('LAYERS');
          await open();
          await driver('SEWING');
          await root.getByLabel('Allowance edge', { exact: true }).selectOption('1');
          await root.getByLabel('Edge width (mm)').fill('18');
          await root.getByLabel('Allowance corner').selectOption('clip');
          const interval = root
            .getByRole('img', { name: 'Source edge with start point' })
            .locator('[data-pattern-preview]');
          assert.equal(await interval.count(), 1);
          assert.equal(await interval.locator('[data-cad-zero-connect-seam-allowance]').count(), 1);
          await capture('allowance-editor');
          if (touch) {
            const top = async (name) =>
              (await root.getByLabel(name, { exact: true }).boundingBox()).y;
            assert(Math.abs((await top('L1 cut perimeter')) - (await top('L2 cut perimeter'))) < 1);
          }
          await action('PREVIEW ALLOWANCE');
          assert.match(await note.innerText(), /Cut[\s\S]*Before\s*448\.00 mm/);
          await seam.first().waitFor({ state: 'attached' });
          const oldCut = root.locator('[data-grade-overlay="sheet"] [data-allowance-before="cut"]');
          assert.equal(await oldCut.count(), 1);
          await capture('allowance-preview');
          await action('APPLY');
          assert.equal(await seam.count(), 0);
          await click(root.getByLabel('L1 cut perimeter', { exact: true }));
          assert.equal(await root.getByLabel('Allowance size').inputValue(), 'L1');
          await root.getByLabel('Allowance edge', { exact: true }).selectOption('1');
          assert.equal(await root.getByLabel('Edge width (mm)').inputValue(), '18');
          assert.equal(await root.getByLabel('Allowance corner').inputValue(), 'clip');
          await driver('INDEPENDENT');
          await action('PREVIEW ALLOWANCE');
          assert.match(await note.innerText(), /Keep both contours/);
          await action('APPLY');
          await page.keyboard.press('Control+z');
          await open();
          assert.equal(
            await root
              .getByRole('radio', { name: 'SEWING', exact: true })
              .getAttribute('aria-checked'),
            'true',
          );
          assert.deepEqual(errors, []);
          console.log(
            'Allowance – cut inset, invalid inset, sewing driver, edge, clip, cancel, independent and undo passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--facing')) {
          const capture = async (tag) => {
            const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
            if (dir)
              await page.screenshot({
                path: join(dir, 'grading-' + tag + '-' + (touch ? 'ipad' : 'desktop') + '.png'),
              });
          };
          const open = async () => {
            await action('LAYERS');
            await action('PIECES');
          };
          const select = async (id) => {
            await root.getByLabel('Graded piece').selectOption(id);
            await editGrade(root, click);
          };
          const note = root.locator('[data-grade-facing-note]');
          await select('Facing');
          await open();
          await action('ISOLATE PAIR');
          await root.getByLabel('Facing width (mm)', { exact: true }).fill('240');
          await action('PREVIEW FACING');
          assert.match(await root.getByRole('alert').first().innerText(), /Width/);
          await root.getByLabel('Facing width (mm)', { exact: true }).fill('30');
          await root.getByLabel('Facing source size').selectOption('L2');
          await action('REVERSE');
          assert.equal(await root.getByText('ALL BOUND · 12').count(), 0);
          await action('PREVIEW FACING');
          assert.match(await note.innerText(), /L1 · JOIN 90\.00 mm/);
          await action('CANCEL');
          await open();
          await action('ALL BOUND · 12');
          assert.equal(
            await root
              .getByRole('img', { name: 'Source edge with start point' })
              .locator('[data-pattern-preview]')
              .count(),
            1,
          );
          await capture('facing-editor');
          await action('PREVIEW FACING');
          assert.match(await note.innerText(), /12 SIZES · JOIN 90\.00 mm/);
          assert.equal(await root.getByLabel('L12 facing length').innerText(), '90.00');
          assert.equal(await root.getByLabel('L1 facing length').innerText(), '90.00');
          assert.equal(await root.getByLabel('L1 facing width (mm)').innerText(), '30.00');
          await capture('facing-rules');
          const seam = root.locator(
            '[data-grade-overlay="sheet"] [data-grade-layer="sewing"][data-grade-art-size="L1"]',
          );
          await seam.first().waitFor({ state: 'attached' });
          await action('CANCEL');
          assert.equal(await seam.count(), 0);
          await open();
          await action('ALL BOUND · 12');
          await action('PREVIEW FACING');
          await action('APPLY');
          await click(root.getByLabel('L2 facing width (mm)'));
          assert.equal(await root.getByLabel('Facing size', { exact: true }).inputValue(), 'L2');
          await root.getByLabel('Facing width (mm)', { exact: true }).fill('32');
          await action('PREVIEW FACING');
          assert.equal(await root.getByLabel('L2 facing width (mm)').innerText(), '32.00');
          await action('CANCEL');
          assert.equal(await root.getByLabel('L2 facing width (mm)').innerText(), '30.00');
          await action('LAYERS');
          await action('SEWING');
          await seam.first().waitFor({ state: 'attached' });
          await action('LAYERS');
          await select('Left');
          await click(
            root
              .locator('.grade-matrix')
              .getByRole('button', { name: /\bL1\b/ })
              .first(),
          );
          await action('Next point');
          const field = root.getByLabel('P1 L1 X base mm', { exact: true });
          if (touch) {
            await field.tap();
            await action('8');
            await action('PREVIEW');
          } else {
            await field.fill('8');
            await field.press('Enter');
          }
          await action('FIT SELECTION');
          assert.match(
            await root.locator('[data-grade-review="Facing"]').innerText(),
            /L1 98.00 mm/,
          );
          await root.locator('[data-facing-sewing="L1"]').first().waitFor({ state: 'attached' });
          assert.equal(
            await root
              .locator('[data-grade-destination="Facing"] [data-cad-zero-connect-seam-allowance]')
              .count(),
            1,
          );
          await capture('facing-follow');
          await action('APPLY');
          await select('Facing');
          await open();
          assert.match(await root.innerText(), /FOLLOW · 98.00 mm/);
          await action('FREEZE');
          await action('APPLY');
          await open();
          assert.match(await root.innerText(), /FROZEN · 98.00 mm/);
          await action('RESUME');
          await action('APPLY');
          await open();
          await action('UNLINK');
          await action('APPLY');
          await page.keyboard.press('Control+z');
          await open();
          assert.match(await root.innerText(), /FOLLOW · 98.00 mm/);
          console.log(
            'Facing edge, trim, cancel, 12 grades, propagation, sewing, freeze/resume and unlink undo passed',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        if (process.argv.includes('--links')) {
          const matrix = root.locator('.grade-matrix');
          const piece = root.getByLabel('Graded piece');
          const select = async (id) => {
            await piece.selectOption(id);
            await editGrade(root, click);
            await click(matrix.getByRole('button', { name: /\bL1\b/ }).first());
          };
          const open = async () => {
            await action('LAYERS');
            await action('PIECES');
          };
          const field = (id) => root.getByLabel(id + ' L1 X base mm', { exact: true });
          const enter = async (id, n) => {
            if (touch) {
              await field(id).tap();
              await action(n);
              await action('PREVIEW');
            } else {
              await field(id).fill(n);
              await field(id).press('Enter');
            }
          };
          const capture = async (tag) => {
            const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
            if (dir)
              await page.screenshot({
                path: join(dir, 'grading-' + tag + '-' + (touch ? 'ipad' : 'desktop') + '.png'),
              });
          };
          await select('Left');
          await open();
          await root.getByLabel('Leading piece').selectOption('Right');
          await root.getByLabel('Leading point').selectOption('Q0');
          await root.getByLabel('Leading size').selectOption('L2');
          await action('PREVIEW LINK');
          await root
            .getByText(/Right \/ Q0 \/ L2 → Left \/ P0 \/ L1/)
            .first()
            .waitFor();
          await action('CANCEL');
          await open();
          await root.getByLabel('Leading piece').selectOption('Right');
          await root.getByLabel('Leading point').selectOption('Q0');
          await action('ISOLATE PAIR');
          await root
            .locator('[data-cad-zero-connect-piece="Right"] [data-grade-context="pair"]')
            .first()
            .waitFor({ state: 'attached' });
          await capture('link-menu');
          await action('PREVIEW LINK');
          await action('APPLY');
          assert.match(await matrix.innerText(), /Q0 \/ L1/);
          await select('Right');
          await open();
          await root.getByLabel('Leading piece').selectOption('Left');
          await action('PREVIEW LINK');
          await root.getByRole('alert').filter({ hasText: /cycle/i }).waitFor();
          await action('LAYERS');
          await enter('Q0', '4');
          await action('FIT SELECTION');
          await root
            .locator('[data-grade-destination="Left"] [data-grade-proposed="L1"]')
            .first()
            .waitFor({ state: 'attached' });
          assert.match(await root.locator('[data-grade-review="Left"]').innerText(), /P0 Δ \+4/);
          await capture('links');
          await action('APPLY');
          await select('Left');
          assert.equal(Number(await field('P0').inputValue()), 4);
          await page.keyboard.press('Control+z');
          assert.equal(Number(await field('P0').inputValue()), 0);
          await page.keyboard.press('Control+Shift+z');
          assert.equal(Number(await field('P0').inputValue()), 4);
          await enter('P0', '7');
          await root
            .getByText(/LOCAL EXCEPTION/)
            .first()
            .waitFor();
          await action('APPLY');
          assert.equal(Number(await field('P0').inputValue()), 7);
          await open();
          await action('RESUME');
          assert.equal(Number(await field('P0').inputValue()), 4);
          await action('CANCEL');
          assert.equal(Number(await field('P0').inputValue()), 7);
          await open();
          await action('RESUME');
          await action('APPLY');
          assert.equal(Number(await field('P0').inputValue()), 4);
          console.log(
            'Piece links, isolate, cycle, inherited preview, history and local exception resume passed',
            touch ? 'touch' : 'desktop',
          );
          if (process.argv.includes('--lining')) {
            await piece.selectOption('Lining');
            await editGrade(root, click);
            await open();
            await action('PREVIEW LAYER GRADES');
            await capture('lining-preview');
            assert.match(
              (await root.innerText()).replace(/\s+/g, ' '),
              /3 LINKED POINTS · 12 SIZES/,
              JSON.stringify({
                error: errors.map(String),
                screen: (await root.innerText()).slice(-900),
              }),
            );
            assert.equal(Number(await field('P0').inputValue()), 4);
            await action('CANCEL');
            assert.equal(await field('P0').count(), 0);
            await open();
            await action('PREVIEW LAYER GRADES');
            await action('APPLY');
            await select('Right');
            await enter('Q0', '8');
            await action('FIT SELECTION');
            for (const id of ['Left', 'Lining'])
              assert.match(
                await root.locator('[data-grade-review="' + id + '"]').innerText(),
                /P0 Δ \+4/,
              );
            await capture('lining');
            await action('APPLY');
            await select('Lining');
            assert.equal(Number(await field('P0').inputValue()), 8);
            await page.keyboard.press('Control+z');
            assert.equal(Number(await field('P0').inputValue()), 4);
            await page.keyboard.press('Control+Shift+z');
            assert.equal(Number(await field('P0').inputValue()), 8);
            await open();
            await capture('lining-tree');
            await root
              .getByText(/36 LINKED/)
              .first()
              .waitFor();
            await action('UNLINK FROM SOURCE · 36');
            await root
              .getByText(/36 LINKS/)
              .first()
              .waitFor();
            await action('CANCEL');
            await open();
            await action('LAYERS');
            await select('Left');
            await action('LAYERS');
            await action('FUSING');
            const summary = root.locator('[data-grade-fusing-summary]');
            assert.match(await summary.innerText(), /K12.*cm²/);
            await action('LAYERS');
            await root
              .locator(
                '[data-grade-overlay="sheet"] [data-grade-layer="fusing"][data-grade-art-size="L1"]',
              )
              .first()
              .waitFor({ state: 'attached' });
            await root
              .locator('.grade-lens [data-grade-layer="fusing"][data-grade-art-size="L1"]')
              .first()
              .waitFor({ state: 'attached' });
            await capture('fusing');
            await action('LAYERS');
            const startFusing = async () => {
              await action('FUSING RULES');
              await root.getByLabel('Fusing size').selectOption('L1');
            };
            const inset = root.getByLabel('Fusing inset (mm)');
            const fusingNote = root.locator('[data-grade-fusing-note]');
            await startFusing();
            await inset.fill('150');
            await action('PREVIEW FUSING');
            assert.match(await root.getByRole('alert').first().innerText(), /Inset/);
            await inset.fill('8');
            await action('PREVIEW FUSING');
            assert.match(await fusingNote.innerText(), /LOCAL · L1 .*cm² → .*cm²/);
            await capture('fusing-rule');
            await action('CANCEL');
            await action('LAYERS');
            assert.doesNotMatch(await summary.innerText(), /L1 LOCAL/);
            await startFusing();
            assert.equal(await inset.inputValue(), '4');
            await inset.fill('8');
            await action('PREVIEW FUSING');
            await action('APPLY');
            await action('LAYERS');
            assert.match(await summary.innerText(), /L1 LOCAL/);
            assert.doesNotMatch(await summary.innerText(), /L2 LOCAL/);
            await startFusing();
            assert.equal(await inset.inputValue(), '8');
            await action('INHERIT');
            assert.match(await fusingNote.innerText(), /INHERIT · L1/);
            await action('APPLY');
            await action('LAYERS');
            assert.doesNotMatch(await summary.innerText(), /L1 LOCAL/);
            await action('LAYERS');
            await page.keyboard.press('Control+z');
            await action('LAYERS');
            assert.match(await summary.innerText(), /L1 LOCAL/);
            console.log(
              'Fusing local inset, cancellation, inheritance and undo passed',
              touch ? 'touch' : 'desktop',
            );
            console.log(
              'Layer copy, initial cancel and 3-piece propagation passed',
              touch ? 'touch' : 'desktop',
            );
          }
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        if (process.argv.includes('--graphic')) {
          const sheet = root.locator('[data-grade-overlay="sheet"]');
          await sheet.locator('[data-grade-print="M"]').waitFor();
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          const open = async () => {
            await action('ONLY L1 · XY');
            await action('GRAPHIC');
          };
          await open();
          const apply = root.getByRole('button', { name: 'SET GRAPHIC', exact: true });
          const input = (k) => root.getByLabel('Graphic ' + k, { exact: true });
          await input('widthMm').fill('40');
          assert.equal(await input('heightMm').inputValue(), '20');
          await input('rotationDeg').fill('15');
          await page.keyboard.press('Escape');
          assert.equal(await apply.count(), 0);
          await open();
          assert.equal(await input('widthMm').inputValue(), '32');
          await input('widthMm').fill('40');
          await input('rotationDeg').fill('15');
          await input('xMm').fill('500');
          assert(await apply.isDisabled());
          await input('xMm').fill('50');
          assert.match(await root.locator('[data-grade-print-center]').innerText(), /CLIPPED/);
          await input('xMm').fill('12,5');
          await input('yMm').fill('21');
          await input('origin').selectOption('P0');
          await action('REPEAT');
          const print = sheet.locator('[data-grade-print="L1"]');
          assert.match(await root.locator('[data-grade-graphic-review]').innerText(), /72\.50/);
          assert.equal(await print.locator('pattern').count(), 1);
          await action('REPEAT');
          assert.equal(
            await root.locator('[data-grade-overlay="lens"] [data-grade-print="L1"] image').count(),
            1,
          );
          assert.match(
            await root.locator('[data-grade-print-center]').innerText(),
            /72.5 \/ 71.0 mm/,
          );
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-graphic-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await click(apply);
          assert.equal(await print.count(), 1);
          await page.keyboard.press('Control+z');
          assert.equal(await print.count(), 0);
          await page.keyboard.press('Control+Shift+z');
          assert.equal(await print.count(), 1);
          await open();
          assert.equal(await input('origin').inputValue(), 'P0');
          await action('REMOVE RULE');
          assert.equal(await print.count(), 0);
          assert.equal(await sheet.locator('[data-grade-print="M"]').count(), 1);
          assert.deepEqual(errors, []);
          console.log(
            'PNG storage, anchor, linked dimensions, clipping, outside rejection, repeat, Lens and undo/redo passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--hardware')) {
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          const edit = async () => {
            await action('ONLY L1 · XY');
            await action('FASTENERS');
          };
          const side = async (name) => click(root.getByRole('radio', { name, exact: true }));
          await edit();
          const apply = root.getByRole('button', { name: 'SET PAIR', exact: true });
          const glyph = (where, s) =>
            root.locator(
              where +
                ' [data-grade-hardware="p1"][data-grade-side="' +
                s +
                '"][data-grade-hardware-size="L1"]',
            );
          const button = glyph('[data-grade-overlay="sheet"]', 'a');
          const hole = glyph('[data-grade-destination="Right"]', 'b');
          await root.getByLabel('BUTTON X', { exact: true }).fill('12,5');
          await side('HOLE');
          assert.equal(await root.getByLabel('HOLE X', { exact: true }).inputValue(), '12,5');
          await action('LINK XY');
          await root.getByLabel('HOLE X', { exact: true }).fill('61');
          assert(await apply.isDisabled());
          await root.getByLabel('HOLE X', { exact: true }).fill('-5');
          await root.getByLabel('Fastener angle').fill('90');
          await root.getByLabel('Fastener length').fill('7');
          assert(await apply.isDisabled());
          await root.getByLabel('Fastener length').fill('15');
          await action('FIT PAIR');
          assert.equal(await button.locator('circle').first().getAttribute('cx'), '72.5');
          const coords = (el) =>
            el.locator('polyline').evaluate((n) => Array.from(n.points, (p) => [p.x, -p.y]));
          assert.deepEqual(await coords(hole), [
            [57, 42.5],
            [57, 57.5],
          ]);
          assert.deepEqual(await coords(glyph('[data-grade-overlay="lens"]', 'b')), [
            [57, 42.5],
            [57, 57.5],
          ]);
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-hardware-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await click(apply);
          assert.equal(await button.count(), 1);
          await page.keyboard.press('Control+z');
          assert.equal(await button.count(), 0);
          await page.keyboard.press('Control+Shift+z');
          assert.equal(await button.count(), 1);
          await root.getByLabel('Graded piece').selectOption('Right');
          await editGrade(root, click);
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await edit();
          assert.equal(await root.getByLabel('HOLE X', { exact: true }).inputValue(), '-5');
          await action('REMOVE RULE');
          assert.equal(await glyph('[data-grade-overlay="sheet"]', 'b').count(), 0);
          assert.deepEqual(errors, []);
          console.log(
            'Fastener pair – linked and split shifts, two cuts, hole, Lens, rejection, undo, redo and removal from the opposite piece passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--triple')) {
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('MARKS');
          assert.equal(await root.getByLabel('Source mark').locator('option').count(), 1);
          await root.getByLabel('Mark position', { exact: true }).selectOption('end');
          await root.getByLabel('Mark start').selectOption('P0');
          await root.getByLabel('Mark end').selectOption('P2');
          await root.getByLabel('Mark distance').fill('30');
          const strokes = root.locator(
            '[data-grade-overlay="sheet"] [data-grade-layer="notches"][data-grade-art-size="L1"] > polyline',
          );
          const coords = () =>
            strokes.evaluateAll((list) =>
              list.map((node) =>
                Array.from(node.points, (p) => [Math.round(p.x), Math.round(-p.y) || 0]),
              ),
            );
          const expected = [67, 70, 73].map((y) => [
            [120, y],
            [116, y],
          ]);
          assert.deepEqual(await coords(), expected);
          await root.getByLabel('Mark distance').fill('99');
          assert(await root.getByRole('button', { name: 'SET MARK' }).isDisabled());
          await root.getByLabel('Mark distance').fill('30');
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-triple-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('SET MARK');
          assert.deepEqual(await coords(), expected);
          await page.keyboard.press('Control+z');
          assert.equal(await strokes.count(), 0);
          assert.deepEqual(errors, []);
          console.log(
            'Triple notch transfer, corner guard, commit and undo passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--pleat')) {
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('MARKS');
          assert.equal(await root.getByLabel('Source mark').locator('option').count(), 1);
          await root.getByLabel('Mark X', { exact: true }).fill('10');
          await root.getByLabel('Pleat span').fill('30');
          await action('TO CUT');
          const sheet = root.locator('[data-grade-overlay="sheet"]');
          const lines = sheet.locator(
            '[data-grade-layer="internal"][data-grade-art-size="L1"] > polyline',
          );
          const coords = () =>
            lines.evaluateAll((list) =>
              list.map((node) =>
                Array.from(node.points, (p) => [Math.round(p.x), Math.round(-p.y) || 0]),
              ),
            );
          const expected = [45, 60, 75].map((x) => [
            [x, 100],
            [x, 0],
          ]);
          assert.deepEqual(await coords(), expected);
          await action('FOLDED VIEW');
          await checkPreview(sheet.locator('[data-grade-pleat-closed="L1"]'));
          assert.equal(await sheet.locator('[data-grade-crease]').count(), 2);
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-pleat-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('FOLDED VIEW');
          await action('SET MARK');
          assert.deepEqual(await coords(), expected);
          await page.keyboard.press('Control+z');
          assert.equal(await lines.count(), 0);
          assert.deepEqual(errors, []);
          console.log(
            'Pleat bundle, span, cut extension, fold, commit and undo passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--dart')) {
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('MARKS');
          assert.equal(
            await root.getByLabel('Source mark').locator('option[value^="drills:"]').count(),
            0,
          );
          await root.getByLabel('Source mark').selectOption('internal:0');
          const fixed = process.argv.includes('--fixed-mouth');
          if (fixed) {
            assert.equal(await root.getByLabel('Mark start').inputValue(), 'P1');
            assert.equal(await root.getByLabel('Mark end').inputValue(), 'P2');
            assert.match(await root.locator('[data-grade-fixed-intake]').innerText(), /20\.00/);
          } else await root.getByLabel('Dart intake').fill('20');
          await root.getByLabel('Dart length').fill('60');
          const sheet = root.locator('[data-grade-overlay="sheet"]');
          const cut = sheet.locator('[data-grade-size="L1"]');
          const original = await cut.getAttribute('points');
          const line = sheet
            .locator('[data-grade-layer="internal"][data-grade-art-size="L1"] > polyline')
            .first();
          const coords = () =>
            line.evaluate((node) =>
              Array.from(node.points, (p) => [Math.round(p.x), Math.round(-p.y) || 0]),
            );
          assert.deepEqual(await coords(), [
            [50, 0],
            [60, 60],
            [70, 0],
          ]);
          const closed = sheet.locator('[data-grade-dart-closed="L1"]');
          await action('CLOSED VIEW');
          const a = await closed.getAttribute('points');
          assert.notEqual(a, original);
          await action('Fold toward');
          assert.notEqual(await closed.getAttribute('points'), a);
          await checkPreview(closed);
          assert.equal(await sheet.locator('[data-grade-crease]').count(), 1);
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(
                dir,
                (fixed ? 'grading-fixed-dart-' : 'grading-dart-') +
                  (touch ? 'ipad' : 'desktop') +
                  '.png',
              ),
            });
          await action('CLOSED VIEW');
          await action('SET MARK');
          assert.deepEqual(await coords(), [
            [50, 0],
            [60, 60],
            [70, 0],
          ]);
          assert.equal(await cut.getAttribute('points'), original);
          await action('ONLY L1 · XY');
          await action('MARKS');
          if (fixed) {
            assert.match(await root.locator('[data-grade-fixed-intake]').innerText(), /20\.00/);
            await root.getByLabel('Mark start').selectOption('P0');
          } else {
            assert.equal(await root.getByLabel('Dart intake').inputValue(), '20');
            await root.getByLabel('Mark distance').fill('1');
          }
          assert(await root.getByRole('button', { name: 'SET MARK' }).isDisabled());
          await action('CANCEL');
          await page.keyboard.press('Control+z');
          assert.equal(await line.count(), 0);
          assert.deepEqual(errors, []);
          console.log(
            (fixed ? 'Fixed mouth' : 'Edge dart') +
              ' 20 × 60 mm, both closure directions, unchanged cut, invalid opening rejection, reopen, cancel and undo passed',
            touch ? 'touch' : 'desktop',
          );
          await page.close();
          return;
        }
        if (process.argv.includes('--pocket')) {
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('MARKS');
          const internal = (s) =>
            root
              .locator(
                '[data-grade-overlay="sheet"] [data-grade-layer="internal"][data-grade-art-size="' +
                  s +
                  '"] > polyline',
              )
              .first();
          const bounds = async (s) =>
            internal(s).evaluate((line) => {
              const box = line.getBBox();
              return [box.x, -(box.y + box.height), box.width, box.height].map(
                (n) => Math.round(n * 100) / 100,
              );
            });
          await root.getByLabel('Source mark').selectOption('internal:0');
          assert.deepEqual(await bounds('M'), [30, 20, 40, 30]);
          await root.getByLabel('Mark X', { exact: true }).fill('12,5');
          await root.getByLabel('Mark Y', { exact: true }).fill('10');
          assert.deepEqual(await bounds('L1'), [42.5, 30, 40, 30]);
          await action('Line dimensions');
          await root.getByLabel('Line width').fill('50');
          await root.getByLabel('Line angle').fill('90');
          assert.deepEqual(await bounds('L1'), [47.5, 20, 30, 50]);
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-pocket-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('ORIGINAL SIZE');
          assert.deepEqual(await bounds('L1'), [42.5, 30, 40, 30]);
          await action('SET MARK');
          assert.deepEqual(await bounds('L1'), [42.5, 30, 40, 30]);
          await action('ONLY L1 · XY');
          await action('MARKS');
          await root.getByLabel('Mark X', { exact: true }).fill('60');
          assert(await root.getByRole('button', { name: 'SET MARK' }).isDisabled());
          await action('CANCEL');
          assert.deepEqual(await bounds('L1'), [42.5, 30, 40, 30]);
          await page.keyboard.press('Control+z');
          assert.equal(await internal('L1').count(), 0);
          assert.deepEqual(await bounds('M'), [30, 20, 40, 30]);
          console.log(
            'Pocket translated as one rigid 40 × 30 mm path, rotated resize, restored original size, rejected outside, cancel and undo passed',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        if (process.argv.includes('--direction')) {
          await action('Next point');
          await click(root.locator('.grade-matrix').getByRole('button', { name: /\bL1$/ }).first());
          await action('ONLY L1 · XY');
          await action('DIRECTION');
          await root.getByLabel('Direction tool').selectOption('parallel');
          const field = (id, axis) =>
            root.getByLabel(id + ' L1 ' + axis + ' base mm', { exact: true });
          await root.getByLabel('Directed amount').fill('2,5');
          await root.locator('[data-grade-direction="L1"]').first().waitFor();
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-direction-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('PREVIEW');
          assert.equal(Number(await field('P1', 'X').inputValue()), 2.5);
          await action('BACK');
          await action('PREVIEW');
          await action('APPLY');
          await action('Next point');
          assert.equal(Number(await field('P2', 'X').inputValue()), 2.5);
          await page.keyboard.press('Control+z');
          assert.equal(Number(await field('P2', 'X').inputValue()), 0);
          await action('Previous point');
          await action('ONLY L1 · XY');
          await action('DIRECTION');
          await root.getByLabel('Direction tool').selectOption('rotate');
          await root.getByLabel('Reference point').selectOption('P0');
          await root.getByLabel('Directed amount').fill('5');
          await action('PREVIEW');
          assert.equal(Number(await field('P1', 'Y').inputValue()), 10.46);
          await action('CANCEL');
          assert.equal(Number(await field('P1', 'Y').inputValue()), 0);
          console.log(
            'Parallel shift, guide, pivot angle, preview, undo and cancel passed',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        if (process.argv.includes('--across')) {
          const field = (point) => root.getByLabel(point + ' L1 X base mm', { exact: true });
          await action('Next point');
          await action('SELECT');
          await action('Select L1 X');
          await action('POINTS · 1');
          await root.getByLabel('Target piece').selectOption('Right');
          await action('Q1');
          await root.getByLabel('Batch operation').selectOption('add');
          await root.getByLabel('Batch value').fill('2,5');
          await action('PREVIEW');
          assert.equal(Number(await field('P1').inputValue()), 2.5);
          await action('FIT SELECTION');
          const info = root.locator('[data-grade-review="Right"]');
          assert.match(await info.innerText(), /Q1 · RIGHT 2\.5 mm/);
          await root
            .locator('[data-grade-destination="Right"] [data-grade-proposed="L1"]')
            .first()
            .waitFor({ state: 'attached' });
          await root
            .locator('[data-grade-destination="Right"] [data-grade-proposed="L1"]')
            .first()
            .evaluate(async (el) => {
              const foreground = el.closest('[data-cad-zero-connect-piece-foreground]');
              if (!foreground || getComputedStyle(foreground).opacity !== '1')
                throw new Error('Second grade preview is dimmed');
              for (let i = 0; i < 120; i++) {
                const rect = el.getBoundingClientRect();
                if (
                  rect.left >= 0 &&
                  rect.right <= window.innerWidth &&
                  rect.top >= 0 &&
                  rect.bottom <= window.innerHeight
                )
                  return;
                await new Promise((resolve) => requestAnimationFrame(resolve));
              }
              throw new Error('Second grade outside viewport');
            });
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-across-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('BACK');
          await action('PREVIEW');
          await action('APPLY');
          assert.equal(Number(await field('P1').inputValue()), 2.5);
          await root.getByLabel('Graded piece').selectOption('Right');
          await action('Next point');
          assert.equal(Number(await field('Q1').inputValue()), 2.5);
          await page.keyboard.press('Control+z');
          assert.equal(Number(await field('Q1').inputValue()), 0);
          await root.getByLabel('Graded piece').selectOption('Left');
          await action('Next point');
          assert.equal(Number(await field('P1').inputValue()), 0);
          await page.keyboard.press('Control+Shift+z');
          assert.equal(Number(await field('P1').inputValue()), 2.5);
          await root.getByLabel('Graded piece').selectOption('Right');
          await action('Next point');
          assert.equal(Number(await field('Q1').inputValue()), 2.5);
          console.log(
            'Independent P1 and Q1 edits, secondary contour preview and one undo/redo passed',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        if (process.argv.includes('--groups')) {
          const sizes = () => click(root.getByRole('button', { name: /^SIZES ·/ }));
          const target = (id) => root.getByLabel('Graded piece').selectOption(id);
          await sizes();
          await root.getByLabel('Series action').selectOption('group');
          await root.getByLabel('Size group name').fill('Shell');
          await root.getByLabel('Group member Right').selectOption('graded');
          await root.getByLabel('Group member Pocket').selectOption('fixed');
          assert.equal(await root.getByRole('button', { name: 'SOLO', exact: true }).count(), 0);
          const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
          if (dir)
            await page.screenshot({
              path: join(dir, 'grading-group-' + (touch ? 'ipad' : 'desktop') + '.png'),
            });
          await action('CREATE GROUP');
          await sizes();
          await root.getByLabel('Series action').selectOption('rename');
          await root.getByLabel('Size to change').selectOption('L2');
          await root.getByLabel('New size name').fill('MID');
          await action('RENAME');
          const mid = root.locator('.grade-matrix').getByRole('button', { name: /MID/ });
          await mid.waitFor();
          await target('Right');
          await mid.waitFor();
          await target('Pocket');
          await root.getByText(/ONE CUT FOR ALL SIZES/).waitFor();
          await mid.waitFor();
          await page.keyboard.press('Control+z');
          assert.equal(await mid.count(), 0);
          await target('Left');
          assert.equal(await mid.count(), 0);
          await target('Pocket');
          await editGrade(root, click);
          await sizes();
          await action('DETACH');
          await action('CONFIRM DETACH');
          assert.equal(await root.locator('.grade-matrix .grade-cells').count(), 2);
          await page.keyboard.press('Control+z');
          await root.getByText(/ONE CUT FOR ALL SIZES/).waitFor();
          assert.equal(await root.locator('.grade-matrix .grade-cells').count(), 14);
          console.log(
            'Assigned graded and fixed group members, renamed across pieces, detached and undid',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        await action('Next point');
        await action('STACK');
        await action('CENTER');
        await action('LENGTHS');
        await action('SEAM PAIRS');
        await action('ISSUES');
        const row = root.locator('[data-grade-pair="L12"]');
        await action('Check size L12');
        const before = await row.innerText();
        assert.match(before, /OUTSIDE/);
        assert.match(before, /Δ \+4 mm/);
        const offset = () =>
          root.locator('.grade-pair-rows').evaluate((el) => el.scrollTop + el.scrollLeft);
        const y = await offset();
        assert(y > 10);
        await action('TO LENS');
        const cell = root.getByLabel('P1 L12 X base mm', { exact: true });
        const back = root.getByRole('button', { name: 'Return to seam pair' });
        if (touch) {
          await cell.tap();
          await action('2');
          await action('APPLY');
        } else {
          await cell.fill('2');
          await back.filter({ hasText: /WITHIN.*Δ \+2 mm/ }).waitFor();
          await cell.press('Enter');
        }
        await back.filter({ hasText: /WITHIN.*Δ \+2 mm/ }).waitFor();
        await action('Return to seam pair');
        await row.waitFor();
        assert.match(await row.innerText(), /WITHIN/);
        assert.match(await row.innerText(), /A 122 · B 124 mm/);
        assert(Math.abs((await offset()) - y) < 2, 'restore review scroll');
        assert(
          await row.evaluate((el) => {
            const box = el.getBoundingClientRect(),
              parent = el.parentElement.getBoundingClientRect();
            return (
              box.top >= parent.top - 1 &&
              box.bottom <= parent.bottom + 1 &&
              box.left >= parent.left - 1 &&
              box.right <= parent.right + 1
            );
          }),
          'active size must remain visible after return',
        );
        await root
          .locator('[data-grade-overlay="lens"] [data-grade-seam="L12"]')
          .waitFor({ state: 'attached' });
        const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
        if (dir)
          await page.screenshot({
            path: join(dir, 'grading-checked-' + (touch ? 'ipad' : 'desktop') + '.png'),
          });
        await action('‹ LENGTHS');
        await action('VALUES');
        assert.equal(await cell.inputValue(), '+2');
        if (!touch)
          await page.waitForFunction(
            () => document.activeElement?.getAttribute('aria-label') === 'P1 L12 X base mm',
          );
        assert.deepEqual(errors, []);
        console.log(
          'Graded draft, 13 sizes, 4 → 2 mm, restored scroll and rule',
          touch ? 'touch' : 'desktop',
        );
        if (rotated) await checkRotation({ page, root, action, touch, useWebKit });
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      if (phone) await openPhoneTable(page);
      await material.waitFor({ timeout: phone ? 45000 : 180000 });
      if (phone || process.argv.includes('--touch-mix')) {
        console.log('Pattern loaded');
        if (process.env.LEKALO_GRADING_SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.LEKALO_GRADING_SCREENSHOTS, 'grading-entry.png'),
            timeout: 15000,
          });
      }
      const press = async (el) => (touch ? el.tap() : el.click());
      const button = (name) => page.getByRole('button', { name, exact: true });
      if (process.argv.includes('--internal-archive')) {
        const saved = await checkInternalArchive(page, press, touch, archive);
        assert.deepEqual(errors, []);
        await page.close();
        if (saved) await editor(touch, saved);
        return;
      }
      if (
        process.argv.includes('--archive-roundtrip') ||
        process.argv.includes('--frame-history')
      ) {
        const saved = await checkProjectArchive(page, press, touch, archive);
        assert.deepEqual(errors, []);
        await page.close();
        if (saved) await editor(touch, saved);
        return;
      }
      if (process.argv.includes('--source-fit')) {
        await checkSourceFit(page, press, touch);
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      if (process.argv.includes('--history')) {
        await checkHistory(page, press, touch);
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      if (process.argv.includes('--pom-csv')) {
        await press(button('Techpack'));
        await press(page.getByRole('radio', { name: 'Measurements', exact: true }));
        const table = page.getByRole('region', { name: 'Points of measure' });
        const review = table.getByRole('region', { name: 'Review measurement import' });
        const read = async (text) => {
          await press(button('Measurement table actions'));
          const chooser = page.waitForEvent('filechooser');
          await press(button('Import CSV'));
          await (
            await chooser
          ).setFiles({ name: 'sleeve.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
          await review.waitFor();
        };
        const csv = 'Code,Measurement,Unit,M,L,Notes\nQA01,Sleeve test,cm,27.845,,check';
        await read(csv);
        const apply = button('Apply import');
        const mapColumns = async () => {
          await review.getByLabel('Map L', { exact: true }).selectOption('L');
          await review.getByLabel('Map Notes').selectOption('');
        };
        assert(await apply.isDisabled());
        await mapColumns();
        await page.getByText('1 new · 0 matched · 1 blank').waitFor();
        assert.match(await review.innerText(), /278\.45/);
        const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
        if (dir)
          await page.screenshot({
            path: dir + '/grading-pom-import-' + (touch ? 'ipad' : 'desktop') + '.png',
          });
        await press(button('Cancel import'));
        assert.doesNotMatch(await table.innerText(), /Sleeve test/);
        await read('Code,Measurement,M,M (cm)\nQA01,Sleeve test,10,20');
        assert.match(await review.innerText(), /listed twice/);
        assert(await apply.isDisabled());
        await press(button('Cancel import'));
        await read(csv);
        await mapColumns();
        await press(apply);
        await table.getByText('1 added · 0 updated').waitFor();
        assert.equal(await review.count(), 0);
        const zip = await page.evaluate(async () => {
          const root = '/src/components/managers/lekalo/';
          const { makeShirtProjectDownload } = await import(root + 'export-project.ts');
          const { readShirtDraftProject } = await import(root + 'draft-project.ts');
          const { applyWorkspacePattern } = await import(root + 'workspace-pieces.ts');
          const draft = await readShirtDraftProject({
            kind: 'draft',
            id: crypto.randomUUID(),
            name: 'Archived shirt',
            size: 'M',
          });
          const geometry = {
            removed: [],
            pieces: [
              {
                id: 'p',
                name: 'Sleeve',
                outline: [
                  { x: 0, y: 0 },
                  { x: 120, y: 0 },
                  { x: 120, y: 100 },
                  { x: 0, y: 100 },
                ],
              },
            ],
          };
          const fixture = applyWorkspacePattern(draft.fixture, geometry);
          const { blob } = await makeShirtProjectDownload(fixture, draft.source, {
            placements: fixture.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
              pieceId,
              sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
              translationM: positionM,
              rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
            })),
            editable: { draftName: 'Archived shirt', geometry, edits: {}, seams: [] },
            pointsOfMeasure: [
              {
                id: 'qa-1',
                code: 'QA01',
                name: 'Sleeve test',
                manual: true,
                grade: { type: 'manual' },
                parts: [],
                specMm: { M: 270.45 },
              },
            ],
          });
          return Array.from(new Uint8Array(await blob.arrayBuffer()));
        });
        await press(button('Measurement table actions'));
        const chooseOld = page.waitForEvent('filechooser');
        await press(button('Compare project ZIP'));
        await (
          await chooseOld
        ).setFiles({ name: 'before.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
        const comparison = table.getByRole('region', { name: 'Compare project measurements' });
        await comparison.waitFor({ timeout: 5000 });
        await press(comparison.locator('summary').filter({ hasText: 'QA01' }));
        assert.match(await comparison.textContent(), /270\.45 → 278\.45 \(\+8 mm\)/);
        await press(button('Close comparison'));
        console.log('Read-only ZIP review compared previous and current targets, +8 mm');
        await read(csv);
        await mapColumns();
        assert.match(await review.innerText(), /278\.45 → 278\.45/);
        await press(button('Cancel import'));
        await page.keyboard.press('Control+z');
        await read(csv);
        await mapColumns();
        assert.match(await review.innerText(), /1 new · 0 matched/);
        await press(button('Cancel import'));
        assert.deepEqual(errors, []);
        console.log(
          'Measurements CSV units, skip, cancel, duplicate, apply, undo',
          touch ? 'ipad' : 'desktop',
        );
        await page.close();
        return;
      }
      if (process.argv.includes('--rul')) {
        await page.waitForLoadState('networkidle', { timeout: 120000 });
        await checkRuleTable(page, press, touch);
        await page.waitForLoadState('networkidle', { timeout: 120000 });
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      const box = await material.boundingBox();
      if (touch) await page.touchscreen.tap(box.x + box.width / 4, box.y + box.height / 2);
      else await page.mouse.click(box.x + box.width / 4, box.y + box.height / 2);
      if (process.argv.includes('--properties') && !touch) {
        await press(button('GRADING'));
      } else await press(button('Grading'));
      const studio = page.locator('#lekalo-grade-studio');
      await studio.waitFor();
      if (phone || process.argv.includes('--touch-mix')) console.log('Studio open');
      await studio.locator('select[aria-label="Graded piece"]').selectOption('BP_1');
      const sheet = page.locator('[data-grade-overlay="sheet"]');
      await sheet.waitFor();
      const matrix = studio.locator('.grade-matrix');
      const lens = studio.locator('.grade-lens');
      const capture = async (label) => {
        const directory = process.env.LEKALO_GRADING_SCREENSHOTS;
        if (directory) {
          await page.screenshot({ path: join(directory, label + '.png'), animations: 'disabled' });
        }
      };
      const toggle = (name) => gradeCommand(studio, press, name);
      const library = process.argv.includes('--library');
      const heights = process.argv.includes('--heights');
      const measures = process.argv.includes('--measures');
      const adjust = measures || heights || library || process.argv.includes('--adjust');
      assert.equal(await studio.locator('[data-grade-axis]').count(), 0);
      if (!adjust) await toggle('RULES');
      const check = async function (label) {
        const areas = await studio.evaluate((el) =>
          [
            el.firstElementChild,
            el.querySelector('.grade-lens'),
            el.querySelector('.grade-matrix'),
            el.querySelector('.grade-footer'),
          ].map((node) => {
            if (!node) return null;
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height].map(Math.round);
          }),
        );
        console.log(label, JSON.stringify(areas));
        const [canvas, zoom, grid, actions] = areas;
        assert(canvas[2] > 100 && canvas[3] > 80 && actions[3] > 0);
        if (zoom) assert(zoom[2] > 100 && zoom[3] > 50);
        if (grid) assert(grid[2] > 100 && grid[3] > 50);
        if (grid && touch) assert(grid[1] >= canvas[1] + canvas[3] - 1);
        if (grid && !touch) assert(grid[0] >= canvas[0] + canvas[2] - 1);
        if (zoom && grid) assert(zoom[1] + zoom[3] <= grid[1] + 1);
      };
      if (process.argv.includes('--touch-mix')) {
        const yoke = process.argv.includes('--touch-yoke');
        const interior = process.argv.includes('--inside-match');
        const mixCapture = (name) =>
          capture(name + (phone ? '-phone' : touch ? '-ipad' : '-desktop'));
        await studio
          .getByLabel('Graded piece')
          .selectOption(yoke ? 'BP_1' : interior ? 'CLR_3' : 'SL_R');
        await toggle('FIT');
        if (!(await lens.isVisible())) await toggle('LENS');
        await toggle('8×');
        await capture('grading-mix-start');
        assert(
          await studio.locator('.grade-top').evaluate((el) => el.clientWidth >= el.scrollWidth - 1),
        );
        await check('First view');
        await page.setViewportSize(phone ? phoneLandscape : tabletPortrait);
        await page.waitForTimeout(300);
        await capture('grading-mix-turn');
        await check('Turned');
        await toggle('STACK');
        await toggle('CENTER');
        await toggle('LAYERS');
        await toggle('CUT');
        await toggle('CHECK');
        await toggle('RESTORE');
        assert.equal(await sheet.locator('[data-grade-size="M"]').getAttribute('opacity'), '0.38');
        await capture('grading-mix-stack');
        await toggle('CUT');
        await toggle('CUT');
        assert.equal(await sheet.locator('[data-grade-size="M"]').count(), 1);
        await toggle('LAYERS');
        await press(studio.locator('.grade-check button'));
        const pair = studio.getByLabel('Seam pair', { exact: true });
        await pair.waitFor();
        const count = await pair.locator('option').count();
        assert(count > 1);
        const index =
          interior || yoke
            ? (await pair.locator('option').allTextContents()).findIndex((label) =>
                label.includes(yoke ? 'Back yoke' : 'Neckline 2'),
              )
            : count - 1;
        assert(index >= 0);
        const [seam] = await pair.selectOption({ index });
        const board = studio.locator('[data-seam-desk]');
        await board.locator('[data-grade-pair]').waitFor();
        await board.locator('[data-seam-piece]').first().waitFor();
        await toggle('COMPARE SIZES');
        await board.getByLabel('Seam tolerance unit').selectOption('%');
        await board.getByLabel('Seam tolerance', { exact: true }).fill('2.5');
        await toggle('ISSUES');
        await page.setViewportSize(phone ? phonePortrait : { width: 1180, height: 820 });
        await pair.waitFor();
        await capture('grading-mix-seams');
        const available = await pair.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [
            r.width,
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
          ];
        });
        console.log('Seam selector', available);
        assert(available[0] >= 100 && available[1], 'Seam selector must be readable and reachable');
        await toggle('Check size M');
        await board.locator('[data-grade-pair="M"]').waitFor();
        assert.equal(await board.locator('[data-seam-piece]').count(), 2);
        const sameScale = async (target) => {
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          assert.equal(await target.locator('svg[data-seam-paper]').count(), 1);
          const scales = await target
            .locator('svg[data-seam-paper] g[data-seam-frame]')
            .evaluateAll((nodes) =>
              nodes.map((el) => {
                const m = el.getScreenCTM();
                return Math.hypot(m.a, m.b);
              }),
            );
          assert.equal(scales.length, 2);
          assert(
            scales[0] > 0 && Math.abs(scales[0] - scales[1]) < 0.001,
            'Both seams must use the same scale: ' + scales,
          );
        };
        await sameScale(board);
        const inspectLine = async (target, line, expected, tag) => {
          const point = await line.evaluate((el) => {
            const p = el
              .getPointAtLength(el.getTotalLength() * 0.32)
              .matrixTransform(el.getScreenCTM());
            return { x: p.x, y: p.y };
          });
          const cdp = touch && !useWebKit ? await page.context().newCDPSession(page) : undefined;
          if (cdp)
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [point],
            });
          else await page.mouse.move(point.x, point.y);
          const tip = target.locator('[data-line-hint] [role=tooltip]');
          await tip.waitFor();
          console.log(tag, cdp ? 'Hold' : 'Hover', await tip.innerText());
          assert.match(await tip.innerText(), expected);
          await mixCapture(tag);
          if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
          } else await page.mouse.move(2, 2);
          await tip.waitFor({ state: 'hidden' });
          return point;
        };
        if (yoke) {
          const back = board.locator('[data-seam-piece="BP_1"]');
          const backInfo = board.locator('[data-seam-reading="BP_1"]');
          const actions = board.locator('[data-grade-pair="M"]');
          console.log('Folded seam', await actions.innerText(), await backInfo.innerText());
          assert.match(await actions.innerText(), /Back · 524.9 mm flat · 50.21 mm in pleat/);
          assert.match(await backInfo.innerText(), /474.69 mm/);
          assert.equal(await board.getByRole('button', { name: 'Review seam marks' }).count(), 0);
          await mixCapture('grading-yoke-check');
          await press(board.getByText('Flat', { exact: true }));
          await sameScale(board);
          assert.match(await backInfo.innerText(), /524.9 mm/);
          assert.match(await actions.innerText(), /474.69 mm folded/);
          assert.match(await board.locator('thead').innerText(), /Back folded/i);
          await inspectLine(
            page,
            back.locator('[data-pleat-intake]'),
            /50\.21 mm/,
            'grading-fold-hint',
          );
          await mixCapture('grading-yoke-flat');
          await press(board.getByText('Pleat folded', { exact: true }));
          assert.match(await backInfo.innerText(), /474.69 mm/);
          await toggle('WALK');
          const section = studio.getByLabel('Walk section');
          assert.deepEqual(await section.locator('option').allTextContents(), [
            'Start → Pleat 1',
            'Pleat 1 → End',
          ]);
          const walk = board.locator('[data-grade-walk-panel]');
          const point = () =>
            back.locator('[data-seam-pin]').evaluate((el) => {
              const { e, f } = el.transform.baseVal.consolidate().matrix;
              return [e, f];
            });
          await toggle('Next stop');
          const atPleat = await point();
          await inspectLine(
            page,
            back.locator('[data-seam-drag]').last(),
            /Pleat 1 → End/i,
            'grading-wing-hint',
          );
          assert.deepEqual(await point(), atPleat, 'Reading a length must not advance the walk');
          const readableWalk = async () => {
            await sameScale(walk);
            const cropped = await walk.evaluate((el) =>
              [...el.querySelectorAll('[data-seam-pin], figcaption, [data-grade-section]')]
                .filter((node) => {
                  const label = node.getBoundingClientRect();
                  const bounds = (node.closest('svg') ?? el).getBoundingClientRect();
                  return (
                    label.left < bounds.left - 1 ||
                    label.top < bounds.top - 1 ||
                    label.right > bounds.right + 1 ||
                    label.bottom > bounds.bottom + 1 ||
                    !label.width ||
                    !label.height
                  );
                })
                .map((el) => el.textContent),
            );
            assert.deepEqual(cropped, [], 'Contact and measurements must remain visible');
            assert.equal(await walk.locator('[data-seam-pin]').count(), 2);
            assert(await board.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          };
          await readableWalk();
          await mixCapture('grading-yoke-turn');
          await section.selectOption('1');
          await walk.locator('[data-grade-section="1"]').waitFor();
          const p = await point();
          assert(Math.hypot(p[0] - atPleat[0], p[1] - atPleat[1]) > 50);
          await page.setViewportSize(phone ? phoneLandscape : tabletPortrait);
          assert.equal(await section.inputValue(), '1');
          await readableWalk();
          await mixCapture('grading-yoke-walk');
          await toggle('‹ SEAM PAIRS');
          await page.setViewportSize(phone ? phonePortrait : { width: 1180, height: 820 });
          await pair.waitFor();
          console.log(
            'Yoke walk skips the 50.21 mm intake and retains the second section on rotation',
          );
        }
        if (process.argv.includes('--touch-match')) {
          const form = page.getByRole('dialog', { name: 'Match seam marks' });
          const choose = (name) => press(form.getByRole('button', { name, exact: true }));
          await toggle('Review seam marks');
          await form.waitFor();
          await sameScale(form);
          await mixCapture('grading-match-touch');
          const input = form.getByLabel(/^Distance .+ in mm$/);
          const ends = form.getByRole('button', { name: 'CONFIRM ENDS' });
          const hasEnd = await ends.isVisible();
          if (interior) {
            console.log('Selected seam', await form.innerText());
            assert(!hasEnd);
            assert.equal(await form.locator('[data-seam-piece]').count(), 2);
            assert.equal(await form.locator('[data-seam-pin]').count(), 1);
            assert.match(
              await form.locator('.seam-bar').innerText(),
              /Select the matching point on Back yoke/,
            );
            assert.equal(await form.locator('[data-seam-reading="BP"] input').count(), 1);
            assert.equal(await form.locator('[data-seam-reading="CLR_3"] select').count(), 1);
            const p = await inspectLine(
              form,
              form.locator('[data-sewn-run]').last(),
              /206\.69 mm/,
              'grading-match-hint',
            );
            assert.equal(
              await input.inputValue(),
              '',
              'Inspecting the seam must not place a notch',
            );
            if (touch) await page.touchscreen.tap(p.x, p.y);
            else await page.mouse.click(p.x, p.y);
            assert(Math.abs(Number(await input.inputValue()) - 206.69 * 0.32) < 2);
          }
          if (!hasEnd) {
            const save = form.getByRole('button', { name: /APPLY MATCHES|SET PAIR/ });
            await input.fill('5000');
            assert(await save.isDisabled());
            const origin = form.getByLabel(/^Measure .+ from$/);
            await origin.selectOption('end');
            await input.fill('5000');
            assert(await save.isDisabled());
            assert.match(await form.getByRole('alert').innerText(), /Keep at least 1 mm/);
            await input.fill('15,5');
            assert(await save.isEnabled());
            assert.equal(await form.locator('[data-seam-pin]').count(), 2);
            const pin = form.locator('[data-seam-pin]').last();
            const at = () =>
              pin.evaluate((el) => {
                const { e, f } = el.transform.baseVal.consolidate().matrix;
                return [e, f];
              });
            const [x, y] = await at();
            await origin.selectOption('start');
            const [u, v] = await at();
            assert(Math.hypot(x - u, y - v) < 1e-8, 'Reversing the ruler should retain the point');
            await origin.selectOption('end');
            assert.equal(await input.inputValue(), '15,5');
            await mixCapture('grading-match-number');
            console.log('Invalid 5000 blocked, 15,5 accepted from end');
          }
          await page.setViewportSize(phone ? phoneLandscape : tabletPortrait);
          if (!hasEnd) assert.equal(await input.inputValue(), '15,5');
          await sameScale(form);
          await mixCapture('grading-match-turned');
          assert(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          await choose('CANCEL');
          await page.setViewportSize(phone ? phonePortrait : { width: 1180, height: 820 });
          assert.equal(await pair.inputValue(), seam);
          await toggle('Review seam marks');
          if (!hasEnd) {
            assert.equal(await input.inputValue(), '');
            for (let i = 1; i <= 5; i++) {
              await input.fill(String(i * 40));
              const next = form.getByRole('button', { name: 'SET PAIR' });
              if (!(await next.isVisible())) break;
              await press(next);
            }
          }
          await choose(hasEnd ? 'CONFIRM ENDS' : 'APPLY MATCHES');
          const result = board.locator('[data-grade-pair="M"]');
          const checked = result.getByText('Notches checked for M', { exact: true });
          const unpaired = result.getByText(
            interior
              ? /Collar · 3 notches.*Back yoke · no matching notch/
              : /Right sleeve · 1 notch.*Back · no matching notch/,
          );
          await checked.waitFor();
          await toggle('WALK');
          await board.locator('[data-grade-walk-panel]').waitFor();
          await mixCapture('grading-walk-touch');
          await toggle('‹ SEAM PAIRS');
          await toggle('Undo grading');
          await unpaired.waitFor();
          await toggle('Redo grading');
          await checked.waitFor();
          await toggle('Review seam marks');
          await choose('RESET TO SOURCE');
          await unpaired.waitFor();
          console.log('Seam match, rotation, cancel, walk, undo, redo and reset passed');
        }
        await toggle('TO LENS');
        await lens.waitFor();
        await toggle('Return to seam pair');
        assert.equal(await pair.inputValue(), seam);
        assert.equal(await board.getByLabel('Seam size', { exact: true }).inputValue(), 'M');
        assert.equal(await board.getByLabel('Seam tolerance', { exact: true }).inputValue(), '2.5');
        assert.equal(await board.getByLabel('Seam tolerance unit').inputValue(), '%');
        assert.equal(
          await board.getByRole('button', { name: 'ISSUES' }).getAttribute('aria-pressed'),
          'true',
        );
        await toggle('‹ LENGTHS');
        assert.equal(await studio.getByLabel('Lens magnification').inputValue(), '8');
        assert.equal(await studio.getByRole('button', { name: /^STACK CENTER/ }).count(), 1);
        console.log('Combined tools and seam tolerance after return');
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      if (adjust || process.argv.includes('--resize') || process.argv.includes('--workbench')) {
        const device = touch ? 'ipad' : 'desktop';
        const snapshot = async (suffix) => {
          await page.evaluate(() => document.fonts.ready);
          await page.mouse.move(0, 0);
          await page.waitForTimeout(250);
          await capture('grading-workbench' + suffix + '-' + device);
        };
        await page.setViewportSize(
          touch ? { width: 1026, height: 713 } : { width: 1424, height: 665 },
        );
        await studio.getByLabel('Graded piece').selectOption('SL_R');
        await toggle('FIT');
        await snapshot('-start');
        if (process.argv.includes('--resize')) {
          const width = studio.getByRole('separator', { name: 'Resize grading sidebar' });
          const height = studio.getByRole('separator', { name: 'Resize Rules height' });
          const measure = async (el, axis) => Math.round((await el.boundingBox())[axis]);
          const frame = () =>
            page.evaluate(
              () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
            );
          const session = touch && !useWebKit ? await page.context().newCDPSession(page) : null;
          const grab = async (el, dx, dy) => {
            const box = await el.boundingBox();
            const x = box.x + box.width / 2,
              y = box.y + box.height / 2;
            if (session) {
              const send = (type, touchPoints) =>
                session.send('Input.dispatchTouchEvent', { type, touchPoints });
              await send('touchStart', [{ x, y, id: 1 }]);
              for (let i = 1; i <= 6; i++)
                await send('touchMove', [{ x: x + (dx * i) / 6, y: y + (dy * i) / 6, id: 1 }]);
              // Lift a stationary finger rather than flinging across the screen.
              await page.waitForTimeout(120);
              await send('touchEnd', []);
            } else {
              await page.mouse.move(x, y);
              await page.mouse.down();
              await page.mouse.move(x + dx, y + dy, { steps: 5 });
              await page.mouse.up();
            }
            await frame();
          };
          const first = await measure(lens, 'width');
          await grab(width, -96, 0);
          const changed = await measure(lens, 'width');
          console.log(device, 'width', first, changed);
          assert.equal(changed, first + 96);
          if (!touch) assert.equal(await measure(matrix, 'width'), changed);
          else assert.equal(await measure(matrix, 'width'), 1026);
          if (!touch) {
            const box = await width.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x - 64, box.y + box.height / 2);
            await frame();
            assert((await measure(lens, 'width')) > changed);
            await page.keyboard.press('Escape');
            await page.mouse.up();
            await frame();
            assert.equal(await measure(lens, 'width'), changed);
          }
          for (const [name, visible] of [
            ['LENS', false],
            ['RULES', false],
            ['RULES', true],
            ['LENS', true],
          ]) {
            await toggle(name);
            await (name === 'LENS' ? lens : matrix).waitFor({
              state: visible ? 'visible' : 'hidden',
              timeout: 5000,
            });
            await frame();
            if (!visible && name === 'RULES') assert(!(await width.isVisible()));
            if (!touch && !visible && name === 'LENS') {
              assert.equal(await measure(matrix, 'width'), changed);
              await width.press('Shift+ArrowLeft');
              assert.equal(await measure(matrix, 'width'), changed + 1);
              await width.press('Shift+ArrowRight');
              assert.equal(await measure(matrix, 'width'), changed);
            }
            console.log(device, name, visible);
          }
          await frame();
          assert.equal(await measure(lens, 'width'), changed);
          await width.press('ArrowRight');
          await frame();
          assert.equal(await measure(lens, 'width'), changed - 16);
          if (touch) {
            const h = await measure(matrix, 'height');
            await grab(height, 0, -52);
            assert.equal(await measure(matrix, 'height'), h + 52);
            await page.setViewportSize({ width: 662, height: 861 });
            await frame();
            assert(!(await width.isVisible()));
            assert(await height.isVisible());
            assert.equal(await measure(matrix, 'height'), h);
            await grab(height, 0, -36);
            assert.equal(await measure(matrix, 'height'), h + 36);
            await height.press('Enter');
            await frame();
            assert.equal(await measure(matrix, 'height'), h);
            await page.setViewportSize({ width: 1026, height: 713 });
            await frame();
            assert.equal(await measure(matrix, 'height'), h + 52);
            await height.press('Enter');
            await frame();
          }
          await width.press('End');
          await frame();
          assert((await studio.locator('.grade-corners').boundingBox()).width >= 319);
          await width.press('Home');
          await frame();
          assert((await measure(lens, 'width')) >= 200);
          await width.dblclick();
          await frame();
          await session?.detach();
          assert.equal(await measure(lens, 'width'), first);
          console.log(device, 'resize, bounds, keys, rotation and reset passed');
          if (!process.argv.includes('--workbench')) {
            assert.deepEqual(errors, []);
            await page.close();
            return;
          }
        }
        await toggle('Grading mode');
        if (!adjust) await editGrade(studio, press);
        const pointButton = studio.locator('.grade-focus');
        for (let k = 0; k < 5; k++) {
          await press(pointButton);
          await toggle('+ POINT');
          const vertex = await sheet.locator('[data-grade-vertex]').evaluateAll((nodes, k) => {
            const pts = nodes.map((node, index) => {
              const r = node.getBoundingClientRect();
              return { x: r.x + r.width / 2, y: r.y + r.height / 2, index };
            });
            return pts.sort((a, b) => {
              const score = (p) => [-p.x, -p.y, p.x, p.x + 2 * p.y, 2 * p.y - p.x][k];
              return score(b) - score(a);
            })[0];
          }, k);
          if (touch) await page.touchscreen.tap(vertex.x, vertex.y);
          else await page.mouse.click(vertex.x, vertex.y);
          const which = studio.getByRole('button', {
            name: new RegExp('^V' + (vertex.index + 1) + ' ·'),
          });
          if (await which.count()) await press(which);
          await sheet.locator('[data-grade-point="P' + (k + 1) + '"]').waitFor();
        }
        await press(studio.getByRole('button', { name: /^SIZES ·/ }));
        await studio.getByLabel('Size order including base').fill('XS S M L XL');
        await toggle('SET SERIES');
        await snapshot('-base');
        if (heights) {
          const sizesButton = studio.getByRole('button', { name: /^SIZES ·/ });
          const menu = studio.locator('[data-grade-menu="sizes"]');
          await press(pointButton);
          await toggle('P2');
          await press(studio.locator('.grade-sizebar').getByRole('button', { name: /^M\b/ }));
          await press(sizesButton);
          await studio.getByLabel('Series action').selectOption('heights');
          await studio.getByLabel('Original height in cm').fill('170');
          await studio.getByLabel('Heights including original').fill('170 176 182 188');
          await toggle('SET HEIGHTS');
          const row = menu.locator('[data-height-cells]');
          await row.waitFor();
          await row.scrollIntoViewIfNeeded();
          if (!touch) await press(row.getByRole('button', { name: 'GRID', exact: true }));
          await snapshot('-height-grid');
          const add = async (h) => {
            await press(row.getByRole('button', { name: 'Create M/' + h, exact: true }));
            if (h === 176) await snapshot('-height-new');
            await toggle('ADD CUT');
            await studio.getByRole('button', { name: 'SIZES · M/' + h, exact: true }).waitFor();
          };
          await add(176);
          const lower = async (mm) => {
            await studio.getByLabel('Adjust pattern').selectOption('down');
            const input = studio.getByLabel('Directed amount');
            if (touch) {
              await input.tap();
              await toggle(String(mm));
              await toggle('DONE');
            } else await input.fill(String(mm));
            const label = await lens.locator('.grade-readout').innerText();
            assert.equal(label.replace(/\s+/g, ''), 'DOWN' + mm + 'mm');
          };
          await lower(6);
          await toggle('APPLY');
          await lower(2);
          await snapshot('-height-move');
          await toggle('CANCEL');
          await toggle('RULES');
          const editY = (s) => matrix.getByLabel('P2 ' + s + ' Y step mm', { exact: true });
          const axis = async (name) => press(matrix.getByRole('radio', { name, exact: true }));
          await axis('STEP');
          const y = editY('MH176');
          assert.equal(Number(await y.inputValue()), -6);
          if (touch) {
            await y.tap();
            await toggle('8');
            await toggle('±');
            await toggle('APPLY');
          } else {
            await y.fill('-8');
            await y.press('Enter');
          }
          assert.equal(Number(await y.inputValue()), -8);
          assert.equal(await matrix.locator('[data-grade-gap="182"]').count(), 1);
          await snapshot('-height-step');
          await toggle('Undo grading');
          assert.equal(Number(await y.inputValue()), -6);
          await toggle('Redo grading');
          assert.equal(Number(await y.inputValue()), -8);
          await axis('SIZE');
          assert.equal(await matrix.getByLabel('Fixed height').inputValue(), '176');
          await matrix.getByLabel('Fixed height').selectOption('170');
          assert.equal(Number(await editY('M').inputValue()), 0);
          assert.equal(Number(await editY('S').inputValue()), 0);
          await axis('HEIGHT');
          await press(sizesButton);
          await add(188);
          assert(await editY('MH188').isDisabled());
          assert.equal(Number(await y.inputValue()), -8);
          assert.equal(await matrix.locator('[data-grade-gap="182"]').count(), 1);
          if (touch) await page.setViewportSize({ width: 662, height: 861 });
          await snapshot('-height-gap');
          await toggle('Undo grading');
          assert.equal(await editY('MH188').count(), 0);
          assert.equal(Number(await y.inputValue()), -8);
          assert.deepEqual(errors, []);
          console.log(
            'SL_R M/176 lower 6 mm, preview 2 mm, cancel, step -8 mm, sparse 182, disabled 188 step, fixed-axis switch, undo and redo passed',
            device,
          );
          await page.close();
          return;
        }
        if (adjust) {
          const action = studio.getByLabel('Adjust pattern');
          await press(
            studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }),
          );
          await toggle('FIT');
          const shape = () =>
            sheet
              .locator('[data-grade-size="L"]')
              .evaluate((p) => Array.from(p.points, (q) => [q.x, q.y]));
          const raw = await shape();
          const choose = async (id) => {
            await press(pointButton);
            await toggle(id);
          };
          const amount = async (mm, locate = false) => {
            const field = studio.getByLabel(locate ? 'Distance along cut' : 'Directed amount');
            if (touch) {
              await field.tap();
              for (const key of String(mm)) await toggle(key);
              await toggle('DONE');
            } else await field.fill(String(mm));
          };
          await choose('P2');
          if (process.argv.includes('--nearby')) {
            await choose('P1');
            await action.selectOption('along');
            await amount(8, true);
            await toggle('ADD POINT');
            const anchor = (id) => sheet.locator('[data-grade-point="' + id + '"]');
            await anchor('P6').waitFor();
            await toggle('LENS');
            const prior = await shape();
            const openPicker = async () => {
              const center = async (id) =>
                anchor(id).evaluate((el) => {
                  const r = el.getBoundingClientRect();
                  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
                });
              const a = await center('P1'),
                b = await center('P6');
              const x = (a.x + b.x) / 2,
                y = (a.y + b.y) / 2;
              if (touch) await page.touchscreen.tap(x, y);
              else await page.mouse.click(x, y);
              await studio.getByText('Choose point', { exact: true }).waitFor({ timeout: 5000 });
              await lens.locator('[data-lens-choice] circle').waitFor();
            };
            await openPicker();
            await toggle('CANCEL');
            assert.equal(await lens.count(), 0);
            await openPicker();
            const candidate = studio
              .locator('.grade-footer')
              .getByRole('button', { name: 'P1', exact: true });
            await candidate.focus();
            await lens.locator('[data-lens-choice="P1"] circle').waitFor();
            await lens.locator('[data-grade-selected="P1"]').waitFor();
            assert.equal(await lens.locator('[data-grade-selected="P6"]').count(), 0);
            await snapshot('-pick-point');
            await press(candidate);
            assert.equal(await lens.count(), 0);
            assert.deepEqual(await shape(), prior);
            await sheet.locator('[data-grade-selected="P1"]').waitFor();
            await toggle('Undo grading');
            assert.deepEqual(await shape(), raw);
            console.log(
              'Temporary lens at two grade points 8 mm apart, cancel, choose and undo',
              device,
            );
            assert.deepEqual(errors, []);
            await page.close();
            return;
          }
          if (measures) {
            await studio.getByLabel('Adjust pattern').selectOption('length');
            const review = studio.locator('[data-measure-review]');
            const readMm = async (attr) =>
              Number(await review.locator('[' + attr + ']').getAttribute(attr));
            const length = await readMm('data-measured-mm');
            assert(length > 0);
            assert.equal(await sheet.locator('[data-grade-measure="L"]').count(), 1);
            const action = review.getByLabel('Measurement action');
            const by = review.getByLabel('Length change in mm');
            await by.fill('8');
            assert(Math.abs((await readMm('data-measure-target')) - length - 8) < 0.001);
            await toggle('SIZES & FIT');
            const range = review.getByRole('region', { name: 'Measurements and fit' });
            const sizes = range.getByRole('group', { name: 'Check by size' }).getByRole('button');
            assert.equal(await sizes.count(), 5);
            assert.match(await range.innerText(), /DXF \+ RUL/);
            assert.doesNotMatch(await range.innerText(), /WITHIN|OUTSIDE/);
            assert.equal(await sizes.nth(3).getAttribute('aria-pressed'), 'true');
            assert.match(await range.innerText(), /FROM M/);
            await toggle('‹ MEASURE');
            assert.equal(await by.inputValue(), '8');
            await snapshot('-measure');
            const result = studio.locator('[data-measure-result-mm]');
            const goal = length + 8;
            const fit = async () => {
              await toggle('PREVIEW');
              await result.waitFor({ timeout: 5000 });
              assert(
                Math.abs(Number(await result.getAttribute('data-measure-result-mm')) - goal) <
                  0.001,
              );
              assert.notDeepEqual(await shape(), raw);
            };
            const openMeasure = async () => {
              await toggle('More tools');
              await toggle('MEASUREMENTS');
            };
            const settings = review.getByRole('button', { name: 'Point and direction' });
            assert.equal(await review.getByLabel('Move point 1').count(), 0);
            await press(settings);
            assert.equal(await review.getByLabel('Move point 1').inputValue(), 'P2');
            await review.getByLabel('Move direction 1').selectOption('vertical');
            await press(settings);
            assert.match(await settings.innerText(), /↕/);
            await toggle('SIZES & FIT');
            await toggle('‹ MEASURE');
            assert.match(await settings.innerText(), /↕/);
            await press(settings);
            await review.getByLabel('Move direction 1').selectOption('chord');
            await press(settings);
            await fit();
            await snapshot('-measure-fit');
            await press(result.getByRole('button', { name: /IMPACT/ }));
            assert.match(await result.innerText(), /MEASURED/);
            assert.match(await result.innerText(), /SEAM Δ/);
            await snapshot('-measure-impact');
            await toggle('BACK');
            assert.equal(await by.inputValue(), '8');
            assert.deepEqual(await shape(), raw);
            await fit();
            await toggle('CANCEL');
            assert.deepEqual(await shape(), raw);
            const lengths = studio.locator('button[title="Change length"]:visible');
            await snapshot('-direct');
            assert.equal(await lengths.count(), 2);
            if (touch) {
              for (const width of [820, 662, 650, 510]) {
                await page.setViewportSize({ width, height: 861 });
                const overflow = await studio
                  .locator('.grade-quick')
                  .evaluate((el) => el.scrollWidth - el.clientWidth);
                assert(
                  overflow <= 1,
                  'Adjacent length bar at ' + width + 'px has overflow ' + overflow,
                );
                if (width === 662) await snapshot('-direct-portrait');
              }
              await page.setViewportSize({ width: 1026, height: 713 });
              console.log('Both lengths, Adjust, Lens and Rules fit at 820 / 662 / 650 / 510');
            }
            await press(lengths.nth(1));
            assert.notEqual(await readMm('data-measured-mm'), length);
            assert.equal(await studio.locator('[data-grade-axis]').count(), 0);
            await toggle('Close grading menu');
            await press(lengths.first());
            assert.equal(await readMm('data-measured-mm'), length);
            console.log('Both adjacent lengths open the selected arc without axes', device);
            await by.fill('8');
            await fit();
            await toggle('APPLY');
            const edited = await shape();
            assert.notDeepEqual(edited, raw);
            await openMeasure();
            assert(Math.abs((await readMm('data-measured-mm')) - goal) < 0.001);
            await toggle('SIZES & FIT');
            assert.match(await sizes.nth(3).innerText(), /\+8/);
            assert.match(await sizes.nth(4).innerText(), /-8/);
            await snapshot('-measure-range');
            await toggle('Close grading menu');
            await toggle('Undo grading');
            assert.deepEqual(await shape(), raw);
            await toggle('Redo grading');
            assert.deepEqual(await shape(), edited);
            await toggle('Undo grading');
            await openMeasure();
            await by.fill('8');
            await action.selectOption('reduce');
            assert(Math.abs((await readMm('data-measure-target')) - length + 8) < 0.001);
            await action.selectOption('target');
            const target = review.getByLabel('Target length in mm');
            await target.fill(String(Number((length + 8).toFixed(2))).replace('.', ','));
            assert(Math.abs((await readMm('data-measure-change')) - 8) <= 0.005);
            await snapshot('-measure-target');
            await toggle('RESET');
            assert.equal(await by.inputValue(), '');
            await action.selectOption('target');
            await target.fill(String(length - 5));
            assert(Math.abs((await readMm('data-measure-change')) + 5) < 0.001);
            await review.getByLabel('Measured size').selectOption('M');
            assert.equal(await by.inputValue(), '');
            assert.equal(await sheet.locator('[data-grade-measure="M"]').count(), 1);
            assert.match(await review.innerText(), /PROTECTED/);
            await review.getByLabel('Measured size').selectOption('L');
            await toggle('Close grading menu');
            assert.deepEqual(await shape(), raw);
            assert.equal(await sheet.locator('[data-grade-measure]').count(), 0);
            await press(studio.locator('.grade-check').getByRole('button', { name: /SEAM PAIRS/ }));
            const seam = studio.getByLabel('Seam pair', { exact: true });
            const beforeCheck = await seam.inputValue();
            await toggle('ISSUES');
            await toggle('MEASURES & FIT');
            await range.waitFor();
            await press(sizes.nth(2));
            assert.equal(await review.getByLabel('Measured size').inputValue(), 'M');
            assert.match(await review.innerText(), /PROTECTED/);
            await toggle('Close grading menu');
            assert.equal(await seam.inputValue(), beforeCheck);
            assert.equal(
              await studio
                .getByRole('button', { name: 'ISSUES', exact: true })
                .getAttribute('aria-pressed'),
              'true',
            );
            console.log(
              'Same measured ends across sizes, no false fit status, retained trial and seam context',
              device,
            );
            assert.deepEqual(errors, []);
            console.log(
              'SL_R +8 mm measured arc, back, cancel, apply, remeasure, undo, redo, -5 mm trial, protected base',
              device,
            );
            await page.close();
            return;
          }
          await snapshot('-adjust');
          await action.selectOption('down');
          if (!library) {
            const knob = (touch ? lens : sheet).locator('[data-grade-point="P2"]');
            const { x, y, scale } = await knob.evaluate((el) => {
              const rect = el.getBoundingClientRect(),
                m = el.getScreenCTM();
              return {
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
                scale: Math.hypot(m.a, m.b),
              };
            });
            const dy = 6.5 * scale;
            if (touch && !useWebKit) {
              const session = await page.context().newCDPSession(page);
              const send = (type, touchPoints) =>
                session.send('Input.dispatchTouchEvent', { type, touchPoints });
              await send('touchStart', [{ x, y, id: 1 }]);
              for (let i = 1; i <= 5; i++)
                await send('touchMove', [{ x: x + i * 2, y: y + (dy * i) / 5, id: 1 }]);
              await page.waitForTimeout(120);
              await send('touchEnd', []);
              await session.detach();
            } else {
              await page.mouse.move(x, y);
              await page.mouse.down();
              await page.mouse.move(x + 10, y + dy, { steps: 5 });
              await page.mouse.up();
            }
            const measured = Number(await studio.getByLabel('Directed amount').inputValue());
            assert(Math.abs(measured - 6.5) < 1, 'Expected projected 6.5 mm, got ' + measured);
            assert.notDeepEqual(await shape(), raw);
            console.log('Projected gesture before precise adjustment', device, measured);
          }
          await amount(8);
          await snapshot('-down');
          const lowered = await shape();
          const shifts = lowered.map(([x, y], i) => [x - raw[i][0], y - raw[i][1]]);
          assert(shifts.some(([x, y]) => Math.abs(x) < 0.001 && Math.abs(y - 8) < 0.001));
          await toggle('APPLY');
          if (library) {
            const open = () => toggle('Rule library');
            const panel = studio.locator('[data-grade-library]');
            const cell = (id) => matrix.getByLabel(id + ' L Y base mm', { exact: true });
            await toggle('RULES');
            assert.equal(Number(await cell('P2').inputValue()), -8);
            await open();
            await toggle('NEW RULE');
            await panel.getByLabel('Rule name').fill('Cap drop');
            await panel.getByLabel('Garment type').fill('Shirt');
            await toggle('SAVE & LINK');
            await choose('P3');
            await open();
            const rule = panel.getByRole('button', { name: /Shirt.*Cap drop/ });
            await press(rule);
            await snapshot('-library');
            await toggle('LINK P3');
            await snapshot('-library-review');
            await toggle('CANCEL');
            assert.equal(Number(await cell('P3').inputValue()), 0);
            await open();
            await press(rule);
            await toggle('LINK P3');
            await toggle('APPLY RULE');
            assert.equal(Number(await cell('P3').inputValue()), -8);
            await toggle('Undo grading');
            assert.equal(Number(await cell('P3').inputValue()), 0);
            await toggle('Redo grading');
            assert.equal(Number(await cell('P3').inputValue()), -8);
            await toggle('RULES');
            await action.selectOption('down');
            await amount(2);
            await toggle('APPLY');
            await toggle('RULES');
            await open();
            await toggle('VERSION FROM P3');
            await toggle('SAVE VERSION');
            await choose('P2');
            assert.equal(Number(await cell('P2').inputValue()), -8);
            await open();
            await panel.getByLabel('Rule version').selectOption('2');
            await toggle('REVIEW ALL · 2');
            await snapshot('-library-update');
            await toggle('APPLY RULE');
            assert.equal(Number(await cell('P2').inputValue()), -10);
            await toggle('Undo grading');
            assert.equal(Number(await cell('P2').inputValue()), -8);
            await choose('P3');
            assert.equal(Number(await cell('P3').inputValue()), -10);
            await open();
            await toggle('BACK');
            await toggle('RULE SETS');
            const [file] = await Promise.all([page.waitForEvent('download'), toggle('EXPORT SET')]);
            const buffer = readFileSync(await file.path());
            const set = JSON.parse(buffer.toString('utf8'));
            assert.equal(set.rules[0].versions.length, 2);
            assert.equal(set.assignments, undefined);
            await toggle('CLOSE');
            await toggle('Undo grading');
            await open();
            assert.equal(await panel.getByLabel('Rule version').locator('option').count(), 1);
            await toggle('BACK');
            await toggle('RULE SETS');
            await panel.getByLabel('Grading rule set').setInputFiles({
              name: file.suggestedFilename(),
              mimeType: 'application/json',
              buffer,
            });
            await panel.getByText('ADD TO LIBRARY', { exact: true }).waitFor();
            await snapshot('-library-set');
            await toggle('ADD TO LIBRARY');
            await open();
            assert.equal(await panel.getByLabel('Rule version').inputValue(), '1');
            assert.equal(await panel.getByLabel('Rule version').locator('option').count(), 2);
            await toggle('CLOSE');
            assert.equal(Number(await cell('P3').inputValue()), -10);
            console.log(
              'Downloaded garment set, restored v2 after undo, kept assignment pinned and local value untouched',
              device,
            );
            assert.deepEqual(errors, []);
            console.log(
              'Library on SL_R, link, cancel, undo, redo, v2 compare, update and undo passed',
              device,
            );
            await page.close();
            return;
          }
          await toggle('Undo grading');
          assert.deepEqual(await shape(), raw);
          console.log('Lower selected point 8 mm and undo', device);
          await choose('P4');
          await action.selectOption('parallel');
          await amount(5);
          const side = studio.getByRole('radio', { name: /P5/ });
          if ((await side.getAttribute('aria-checked')) !== 'true') await press(side);
          await snapshot('-edge');
          const offset = (await shape()).filter(
            ([x, y], i) => Math.abs(Math.hypot(x - raw[i][0], y - raw[i][1]) - 5) < 0.001,
          );
          assert(offset.length >= 2, 'The two endpoints move together');
          const outward = await shape();
          const inward = studio.getByRole('radio', { name: 'IN', exact: true });
          await press(inward);
          await amount(5);
          assert.equal(await studio.getByLabel('Directed amount').inputValue(), '5');
          const inside = await shape();
          assert(
            inside.every(
              ([x, y], i) =>
                Math.hypot(x + outward[i][0] - 2 * raw[i][0], y + outward[i][1] - 2 * raw[i][1]) <
                0.01,
            ),
            'The same distance moves the edge inward',
          );
          await press(studio.getByRole('radio', { name: 'OUT', exact: true }));
          assert.deepEqual(await shape(), outward);
          await toggle('CANCEL');
          assert.deepEqual(await shape(), raw);
          console.log('Move straight cut 5 mm out, in, out and cancel', device);
          await choose('P2');
          await action.selectOption('parallel');
          const cap = studio.getByRole('radio', { name: /P3/ });
          if ((await cap.getAttribute('aria-checked')) !== 'true') await press(cap);
          await amount(5);
          const capShape = await shape();
          const capShifts = capShape
            .map(([x, y], i) => [x - raw[i][0], y - raw[i][1]])
            .filter(([x, y]) => Math.abs(Math.hypot(x, y) - 5) < 0.001);
          assert(capShifts.length > 20, 'The sampled curve translates with both endpoints');
          assert(
            capShifts.every(
              ([x, y]) => Math.hypot(x - capShifts[0][0], y - capShifts[0][1]) < 0.002,
            ),
          );
          await snapshot('-edge-curve');
          await toggle('APPLY');
          assert.deepEqual(await shape(), capShape);
          await toggle('Undo grading');
          assert.deepEqual(await shape(), raw);
          console.log('Move curved cut 5 mm without reshaping, apply and undo', device);
          await choose('P1');
          await action.selectOption('along');
          await amount(60, true);
          const walk = sheet.locator('[data-grade-mark-path="L"]');
          const length = await walk.evaluate((el) => el.getTotalLength());
          assert(Math.abs(length - 60) < 0.01, 'Cut distance ' + length);
          await snapshot('-along');
          if (touch) {
            await page.setViewportSize({ width: 662, height: 861 });
            await snapshot('-along-portrait');
            await page.setViewportSize({ width: 1026, height: 713 });
          }
          await toggle('ADD POINT');
          await sheet.locator('[data-grade-point="P6"]').waitFor();
          await toggle('Undo grading');
          assert.deepEqual(await shape(), raw);
          console.log('Measure 60 mm on cut, add point and undo', device);
          await choose('P2');
          await action.selectOption('quick');
          assert.equal(await studio.locator('[data-grade-axis]').count(), 2);
          await action.selectOption('quick');
          assert.equal(await studio.locator('[data-grade-axis]').count(), 0);
          await toggle('RULES');
          await matrix.getByLabel('P2 L X base mm', { exact: true }).waitFor();
          await toggle('RULES');
          assert.equal(await studio.locator('[data-grade-axis]').count(), 0);
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        for (const [id, dx, dy] of [
          [5, -8, -10],
          [4, 8, -10],
          [1, -18, 0],
          [2, 0, 9],
          [3, 18, 0],
        ]) {
          await press(pointButton);
          await toggle('P' + id);
          for (const [size, scale] of [
            ['XS', -4 / 3],
            ['S', -2 / 3],
            ['XL', 4 / 3],
            ['L', 1],
          ]) {
            for (const [axis, distance] of [
              ['X', dx],
              ['Y', dy],
            ]) {
              if (!distance) continue;
              const field = matrix.getByLabel('P' + id + ' ' + size + ' ' + axis + ' base mm', {
                exact: true,
              });
              const expected = Math.round(distance * scale);
              if (touch && !process.argv.includes('--keyboard')) {
                await field.tap();
                const pad = studio.getByLabel('Grade value in millimetres');
                await pad.waitFor();
                for (const digit of String(Math.abs(expected))) await toggle(digit);
                if (expected < 0) await toggle('±');
                assert.equal(
                  Number(await pad.inputValue()),
                  expected,
                  [id, size, axis, 'keypad'].join(' '),
                );
              } else {
                await field.focus();
                await field.press('ControlOrMeta+a');
                await field.pressSequentially(String(expected));
                assert.equal(
                  Number(await field.inputValue()),
                  expected,
                  [id, size, axis, 'draft'].join(' '),
                );
                await field.press('Enter');
              }
              const apply = studio.getByRole('button', { name: 'APPLY', exact: true });
              if (await apply.count()) await press(apply);
              assert.equal(
                Number(await field.inputValue()),
                expected,
                [id, size, axis, 'commit'].join(' '),
              );
            }
            const read = async (axis) =>
              Number(
                await matrix
                  .getByLabel('P' + id + ' ' + size + ' ' + axis + ' base mm', { exact: true })
                  .inputValue(),
              );
            const pair = [await read('X'), await read('Y')];
            console.log(device, 'P' + id, size, pair);
            assert.deepEqual(pair, [Math.round(dx * scale) || 0, Math.round(dy * scale) || 0]);
          }
        }
        await press(matrix.locator('[data-grade-current="L"] .grade-row-label'));
        await toggle('FIT');
        await check(device);
        await snapshot('');
        const sidebar = studio.getByRole('separator', { name: 'Resize grading sidebar' });
        const original = (await lens.boundingBox()).width;
        for (let i = 0; i < 4; i++) await sidebar.press('ArrowLeft');
        assert.equal((await lens.boundingBox()).width, original + 64);
        await verifyWorkbench();
        await snapshot('-resized');
        await sidebar.press('Enter');
        assert.equal((await lens.boundingBox()).width, original);
        async function verifyWorkbench() {
          const result = await studio.evaluate((root) => {
            const box = root.getBoundingClientRect();
            const grid = root.querySelector('.grade-scroll').getBoundingClientRect();
            const clipped = [...root.querySelectorAll('.grade-scroll input[data-grade-axis]')]
              .filter((el) => {
                const b = el.getBoundingClientRect();
                return (
                  b.left < grid.left - 1 ||
                  b.right > grid.right + 1 ||
                  b.top < grid.top - 1 ||
                  b.bottom > grid.bottom + 1
                );
              })
              .map((el) => el.getAttribute('aria-label'));
            return {
              full: box.width === innerWidth && box.height === innerHeight,
              clipped,
              header: root.querySelector('.grade-top').scrollWidth - innerWidth,
              footer: root.querySelector('.grade-quick').scrollWidth - innerWidth,
            };
          });
          console.log('Workbench', result);
          assert(result.full && result.header <= 1 && result.footer <= 1);
          assert.deepEqual(result.clipped, []);
          assert.equal(
            await matrix.getByLabel('P3 L X base mm', { exact: true }).inputValue(),
            '+18',
          );
        }
        await verifyWorkbench();
        for (const [button, suffix] of [
          ['STACK', 'stack'],
          ['LAYERS', 'layers'],
          ['More tools', 'tools'],
          ['Point P3', 'point'],
          ['SIZES · L', 'sizes'],
          ['ONLY L · XY', 'scope'],
        ]) {
          await toggle(button);
          await snapshot('-' + suffix);
          await toggle('Close grading menu');
        }
        await toggle('LENS');
        await check('rules only');
        await toggle('RULES');
        await check('canvas');
        await toggle('LENS');
        await check('lens only');
        await toggle('RULES');
        await check('both');
        await toggle('STACK');
        await toggle('XY');
        await toggle('RESET');
        await toggle('ONLY L · XY');
        await toggle('Move right');
        await toggle('Close grading menu');
        const x = matrix.getByLabel('P3 L X base mm', { exact: true });
        assert.equal(await x.inputValue(), '+19');
        await toggle('Undo grading');
        assert.equal(await x.inputValue(), '+18');
        await toggle('Redo grading');
        assert.equal(await x.inputValue(), '+19');
        await toggle('Undo grading');
        await verifyWorkbench();
        if (touch) {
          await page.setViewportSize({ width: 662, height: 861 });
          await toggle('FIT');
          await snapshot('-portrait');
          await verifyWorkbench();
        }
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      await toggle('LENS'); // Existing scenarios start in the Rules-only view.
      if (process.argv.includes('--walk')) {
        await studio.getByLabel('Graded piece').selectOption('SL_R');
        await editGrade(studio, press);
        await toggle('LENGTHS');
        await toggle('SEAM PAIRS');
        const pair = studio.getByLabel('Seam pair', { exact: true });
        const id = await pair
          .locator('option')
          .filter({ hasText: 'Right armhole 1' })
          .first()
          .getAttribute('value');
        assert(id);
        await pair.selectOption(id);
        await toggle('WALK');
        const section = studio.getByLabel('Walk section');
        await section.waitFor();
        assert.equal(await section.locator('option').count(), 2);
        const contact = studio.locator('[data-grade-walk-panel] [data-seam-pin]');
        assert.equal(await contact.count(), 2);
        const start = await contact.first().getAttribute('transform');
        await toggle('Next stop');
        assert.notEqual(await contact.first().getAttribute('transform'), start);
        await section.selectOption('1');
        assert.equal(await section.inputValue(), '1');
        await capture(touch ? 'grading-walk-ipad' : 'grading-walk-desktop');
        await toggle('TO LENS');
        await lens.locator('[data-grade-contact]').first().waitFor();
        await toggle('FIT PAIR');
        assert.equal(
          await studio.locator('[data-grade-destination="FP_R"] [data-grade-contact]').count(),
          1,
        );
        await toggle('Return to seam pair');
        await section.waitFor();
        assert.equal(await section.inputValue(), '1');
        await toggle('‹ SEAM PAIRS');
        assert.equal(await pair.inputValue(), id);
        assert.deepEqual(errors, []);
        console.log(
          'Bundled M right sleeve to front, sector navigation, both contact points, Lens and section restoration passed',
          touch ? 'touch' : 'desktop',
        );
        await page.close();
        return;
      }
      if (process.argv.includes('--placket')) {
        for (const piece of ['FP_L', 'FP_R']) {
          await studio.getByLabel('Graded piece').selectOption(piece);
          await editGrade(studio, press);
          await press(studio.getByRole('button', { name: /^SIZES/ }));
          const field = studio.getByLabel('Size order including base');
          await field.fill((await field.inputValue()) + ' L1');
          await toggle('SET SERIES');
        }
        await press(matrix.getByRole('button', { name: /\bL1$/ }).first());
        await toggle('ONLY L1 · XY');
        await toggle('FASTENERS');
        const ids = await studio
          .getByLabel('Fastener pair')
          .locator('option')
          .evaluateAll((nodes) => nodes.map((n) => n.value));
        assert.equal(ids.length, 6);
        await studio.getByLabel('Fastener pair').selectOption(ids[2]);
        await toggle('ROW · 6');
        const step = studio.getByLabel('Row pitch');
        await step.fill('2');
        assert(await studio.getByRole('button', { name: 'SET ROW' }).isDisabled());
        await step.fill('');
        await studio.locator('[data-grade-rail-pair]').first().waitFor();
        const count = () => sheet.locator('[data-grade-hardware-size="L1"]').count();
        assert.equal(await count(), 6);
        const previous = await studio
          .locator('[data-grade-rail-pair]')
          .nth(1)
          .locator('span')
          .nth(1)
          .innerText();
        await step.fill((Number(previous) * 0.98).toFixed(1));
        await toggle('FIT PAIR');
        await toggle('LENS');
        assert.equal(await studio.locator('[data-grade-rail-pair]').count(), 6);
        const railBounds = await studio.locator('[data-grade-fastener-review]').evaluate((el) => {
          const box = el.getBoundingClientRect();
          return Array.from(el.querySelectorAll('[data-grade-rail-pair] span')).every((cell) => {
            const r = cell.getBoundingClientRect();
            return (
              r.top >= box.top &&
              r.bottom <= box.bottom &&
              r.left >= box.left &&
              r.right <= box.right
            );
          });
        });
        assert(railBounds, 'All six pitch readings must fit with Lens open');
        assert.equal(
          await studio.locator('[data-grade-destination] [data-grade-hardware-size="L1"]').count(),
          6,
        );
        await capture('grading-placket-' + (touch ? 'ipad' : 'desktop'));
        await toggle('SET ROW');
        assert.equal(await count(), 6);
        await page.keyboard.press('Control+z');
        assert.equal(await count(), 0);
        await page.keyboard.press('Control+Shift+z');
        assert.equal(await count(), 6);
        await studio.getByLabel('Graded piece').selectOption('FP_L');
        await sheet.locator('[data-grade-hardware-size="L1"]').first().waitFor();
        assert.equal(await count(), 6);
        assert.deepEqual(errors, []);
        console.log(
          'Bundled M shirt, two newly created L1 fronts, six pairs, pitch ' +
            previous +
            ' reduced by 2%, reject collisions, commit and undo/redo passed',
          touch ? 'touch' : 'desktop',
        );
        await page.close();
        return;
      }
      if (process.argv.includes('--dense')) {
        await studio.locator('select[aria-label="Graded piece"]').selectOption('SL_R');
        await toggle('FIT');
        await toggle('Grading mode');
        await editGrade(studio, press);
        await toggle('+ POINT');
        const vertices = sheet.locator('[data-grade-vertex]');
        const n = await vertices.count();
        console.log('SL_R vertices', n);
        const assembly = JSON.parse(
          readFileSync(
            new URL('../src/components/managers/lekalo/assembly.json', import.meta.url),
            'utf8',
          ),
        );
        const block = 'SL_R_M';
        const raw = assembly.pieces.find((p) => p.block === block).cutVertexCount;
        const split = assembly.preservedCutStations.filter(
          ([b, i]) => b === block && !Number.isInteger(i),
        );
        assert.equal(raw, 482);
        assert.equal(n, raw + split.length);
        if (process.argv.includes('--curve')) {
          // Locate a sampled arc at the top of the actual sleeve. Only
          // inspect coordinates. All bindings and changes go through the UI.
          const cap = await vertices.evaluateAll((nodes) => {
            const pts = nodes.map((node, index) => {
              const rect = node.getBoundingClientRect();
              const x = rect.x + rect.width / 2,
                y = rect.y + rect.height / 2;
              return {
                index,
                x,
                y,
                hit: !!document.elementFromPoint(x, y)?.closest('[data-grade-overlay]'),
              };
            });
            return [...pts]
              .sort((a, b) => a.y - b.y)
              .find(({ index }) =>
                [-24, 0, 24].every((d) => pts[(index + d + pts.length) % pts.length].hit),
              );
          });
          assert(cap);
          const ix = (d) => (cap.index + d + n) % n;
          for (const [k, d] of [
            [1, -24],
            [2, 24],
            [3, 0],
          ]) {
            if (k > 1) await toggle('+ POINT');
            const v = vertices.nth(ix(d));
            const box = await v.boundingBox();
            const x = box.x + box.width / 2,
              y = box.y + box.height / 2;
            if (touch) await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
            const choose = studio.getByRole('button', {
              name: new RegExp('^V' + (ix(d) + 1) + ' ·'),
            });
            if (await choose.count()) await press(choose);
            await sheet.locator('[data-grade-point="P' + k + '"]').waitFor();
          }
          await press(studio.getByRole('button', { name: /^SIZES/ }));
          await studio.getByLabel('Size order including base').fill('S M L');
          await toggle('SET SERIES');
          await press(matrix.getByRole('button', { name: /\bL$/ }).first());
          await toggle('LAYERS');
          await toggle('LENGTHS');
          await toggle('LAYERS');
          if (process.argv.includes('--reach')) {
            await toggle('LENS');
            await toggle('2×');
            await toggle('ONLY L · XY');
            await toggle('CURVE');
            const a = studio.getByLabel('Reach A mm');
            const b = studio.getByLabel('Reach B mm');
            const pair = async () => [Number(await a.inputValue()), Number(await b.inputValue())];
            const initial = await pair();
            const device = touch ? 'ipad' : 'desktop';
            const write = async (field, value) => {
              if (!touch) {
                await field.fill(value);
                await field.press('Enter');
              } else {
                await field.tap();
                for (const key of value) {
                  await toggle(key);
                  console.log(
                    'Reach key',
                    key,
                    await studio.getByLabel('Grade value in millimetres').inputValue(),
                  );
                }
                await toggle('APPLY');
              }
            };
            const drag = async (host, side) => {
              const center = async (selector) => {
                const r = await host.locator(selector).boundingBox();
                return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
              };
              const origin = await center('[data-grade-selected="P3"]');
              const grip = await center('[data-grade-grip="' + side + '"]');
              const label = await center('[data-grade-grab="' + side + '"]');
              const dx = (origin.x - grip.x) / 2;
              const dy = (origin.y - grip.y) / 2;
              if (touch && !useWebKit) {
                const session = await page.context().newCDPSession(page);
                const send = (type, touchPoints) =>
                  session.send('Input.dispatchTouchEvent', { type, touchPoints });
                await send('touchStart', [{ ...label, id: 1 }]);
                for (let i = 1; i <= 6; i++)
                  await send('touchMove', [
                    { x: label.x + (dx * i) / 6, y: label.y + (dy * i) / 6, id: 1 },
                  ]);
                await page.waitForTimeout(120);
                await send('touchEnd', []);
                await session.detach();
              } else {
                await page.mouse.move(label.x, label.y);
                await page.mouse.down();
                await page.mouse.move(label.x + dx, label.y + dy, { steps: 5 });
                await page.mouse.up();
              }
              console.log('Reach drag', device, side, await pair());
            };
            await drag(sheet, 'before');
            assert(Math.abs((await pair())[0] - initial[0] / 2) < 1);
            await drag(lens, 'after');
            assert(Math.abs((await pair())[1] - initial[1] / 2) < 1);
            await toggle('A = B');
            await write(a, '12.5');
            assert.deepEqual(await pair(), [12.5, 12.5]);
            await toggle('A = B');
            await write(b, '18');
            assert.deepEqual(await pair(), [12.5, 18]);
            await capture('grading-reach-' + device);
            if (touch) {
              await page.setViewportSize({ width: 662, height: 861 });
              await capture('grading-reach-portrait-ipad');
              await a.tap();
              await toggle('+0.1');
              await toggle('Next reach B');
              await toggle('−0.1');
              await toggle('APPLY');
              assert.deepEqual(await pair(), [12.6, 17.9]);
              await write(a, '12.5');
              await write(b, '18');
              await a.tap();
              await toggle('9');
              await toggle('9');
              assert(await button('APPLY').isDisabled());
              await capture('grading-reach-keypad-ipad');
              await toggle('CANCEL');
              await page.setViewportSize({ width: 1180, height: 820 });
            } else {
              await a.fill('99');
              assert(await button('SET CURVE').isDisabled());
              await write(a, '12,5');
            }
            assert.deepEqual(await pair(), [12.5, 18]);
            await toggle('Curve settings');
            await toggle('POINT ONLY');
            assert.deepEqual(await pair(), [0, 0]);
            await toggle('Pin tangents before');
            assert(await button('SET CURVE').isDisabled());
            await sheet.locator('[data-grade-reach="before"]').waitFor();
            await toggle('RESET');
            assert.deepEqual(await pair(), initial);
            await toggle('CANCEL');
            await toggle('LENS');
            console.log('A/B reach, linked mm, invalid input, point only and reset passed', device);
          }
          await toggle('ONLY L · XY');
          await toggle('CURVE');
          await toggle('Curve settings');
          await studio.getByLabel('Curve falloff').selectOption('soft');
          await studio.getByLabel('Influence before').fill('70');
          await toggle('Pin tangents before');
          await toggle('Pin tangents after');
          await sheet.locator('[data-grade-influence="before"]').waitFor();
          const labels = await sheet
            .locator('[data-grade-measure]')
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getBoundingClientRect().toJSON()).sort((a, b) => a.x - b.x),
            );
          if (labels.length !== 2 || labels[0].right >= labels[1].left)
            throw new Error('Adjacent sleeve measurements overlap ' + JSON.stringify(labels));
          await capture(touch ? 'grading-curve-ipad' : 'grading-curve-desktop');
          await toggle('SET CURVE');
          const path = (size) =>
            sheet.locator('[data-grade-size="' + size + '"]').evaluate((el) =>
              el
                .getAttribute('points')
                .trim()
                .split(/\s+/)
                .map((pair) => pair.split(',').map(Number)),
            );
          const original = await path('L');
          await toggle('ONLY L · XY');
          await toggle('DIRECTION');
          await studio.getByLabel('Direction tool').selectOption('normal');
          await studio.getByLabel('Directed amount').fill('0,25');
          await toggle('PREVIEW');
          await studio.getByRole('button', { name: 'APPLY', exact: true }).waitFor();
          const changed = await path('L');
          const offset = (d) => changed[ix(d)].map((v, i) => v - original[ix(d)][i]);
          assert(Math.abs(Math.hypot(...offset(0)) - 0.25) < 0.001);
          for (const d of [-1, 1])
            assert(Math.hypot(...offset(d).map((v, i) => v - offset(0)[i])) < 0.001);
          for (const d of [-25, -24, -23, 23, 24, 25]) assert.deepEqual(offset(d), [0, 0]);
          assert.deepEqual(await path('S'), original);
          await toggle('APPLY');
          assert.deepEqual(await path('L'), changed);
          await page.keyboard.press('Control+z');
          assert.deepEqual(await path('L'), original);
          await toggle('ONLY L · XY');
          await toggle('CURVE');
          await toggle('Curve settings');
          assert.equal(await studio.getByLabel('Influence before').inputValue(), '70');
          await toggle('CANCEL');
          if (process.argv.includes('--marks')) {
            const notches = (s) =>
              sheet.locator('[data-grade-art-size="' + s + '"][data-grade-layer="notches"]');
            const sourceNotches = await notches('M').count();
            console.log('SL_R original notches:', sourceNotches);
            assert(sourceNotches > 0);
            assert.equal(await notches('L').count(), 0);
            await toggle('ONLY L · XY');
            await toggle('MARKS');
            await studio.getByLabel('Mark position', { exact: true }).selectOption('fraction');
            await studio.getByLabel('Mark start').selectOption('P1');
            await studio.getByLabel('Mark end').selectOption('P2');
            await studio.getByLabel('Mark distance').fill('37,5');
            const marker = sheet.locator('[data-grade-mark-preview="L"]');
            await marker.waitFor();
            const position = () => studio.locator('[data-grade-mark-position]').innerText();
            const first = await position();
            const [distance, total] = first.split(' mm')[0].split(' / ').map(Number);
            assert(total > 40 && total < 90);
            assert(Math.abs(distance / total - 0.375) < 0.001);
            await toggle('Reverse cut path');
            assert.notEqual(await position(), first);
            await toggle('Reverse cut path');
            assert.equal(await position(), first);
            await sheet.locator('[data-grade-mark-path="L"]').waitFor();
            await toggle('LENS');
            await toggle('8×');
            const focus = studio.locator(
              '[data-grade-overlay="lens"] [data-grade-mark-preview="L"]',
            );
            const box = await focus.boundingBox();
            const lensBox = await studio.getByLabel('Grading lens').boundingBox();
            assert(Math.abs(box.x + box.width / 2 - lensBox.x - lensBox.width / 2) < 2);
            assert(Math.abs(box.y + box.height / 2 - lensBox.y - lensBox.height / 2) < 2);
            await capture(touch ? 'grading-marks-ipad' : 'grading-marks-desktop');
            await toggle('LENS');
            await toggle('SET MARK');
            assert.equal(await notches('L').count(), 1);
            assert.equal(await notches('M').count(), sourceNotches);
            assert.equal(await notches('S').count(), 0);
            await toggle('ONLY L · XY');
            await toggle('MARKS');
            assert.equal(await position(), first);
            await studio.getByLabel('Mark position', { exact: true }).selectOption('end');
            await studio.getByLabel('Mark distance').fill('9999');
            assert(await studio.getByRole('button', { name: 'SET MARK' }).isDisabled());
            await toggle('CANCEL');
            await page.keyboard.press('Control+z');
            assert.equal(await notches('L').count(), 0);
            console.log(
              'SL_R L notch at',
              first,
              'reversed, saved, invalid end distance blocked, cancelled and undone',
              touch ? 'touch' : 'desktop',
            );
          }
          if (process.argv.includes('--smooth')) {
            await toggle('ONLY L · XY');
            await toggle('SMOOTH JOIN');
            assert.match(await studio.getByRole('alert').innerText(), /Release at least one/);
            await toggle('CURVE');
            await toggle('Curve settings');
            await toggle('Pin tangents after');
            await toggle('SET CURVE');
            await toggle('ONLY L · XY');
            await toggle('SMOOTH JOIN');
            const smooth = await path('L');
            assert.deepEqual(smooth[ix(0)], original[ix(0)]);
            assert.deepEqual(smooth[ix(-1)], original[ix(-1)]);
            assert.deepEqual(smooth[ix(23)], original[ix(23)]);
            assert.notDeepEqual(smooth[ix(1)], original[ix(1)]);
            const diff = (i, j) => smooth[ix(i)].map((v, k) => v - smooth[ix(j)][k]);
            const u = diff(0, -1),
              v = diff(1, 0);
            const rendered = await sheet
              .locator('[data-grade-size="L"]')
              .evaluate((el) => Array.from(el.points, (p) => [p.x, p.y]));
            const f = rendered[ix(0)].map((a, i) => a - rendered[ix(-1)][i]);
            const g = rendered[ix(1)].map((a, i) => a - rendered[ix(0)][i]);
            const residual = (a, b) => Math.abs(a[0] * b[1] - a[1] * b[0]);
            console.log(
              'SL_R cross products, SVG attribute and SVGPointList',
              residual(u, v),
              residual(f, g),
            );
            assert(residual(u, v) < 1e-8);
            for (const i of [-1, 0, 1])
              for (const axis of [0, 1]) {
                const x = smooth[ix(i)][axis];
                assert(Math.abs(rendered[ix(i)][axis] - x) < 0.00025);
              }
            assert(u[0] * v[0] + u[1] * v[1] > 0);
            assert.deepEqual(await path('S'), original);
            await capture(touch ? 'grading-smooth-ipad' : 'grading-smooth-desktop');
            await toggle('APPLY');
            assert.deepEqual(await path('L'), smooth);
            await page.keyboard.press('Control+z');
            assert.deepEqual(await path('L'), original);
            console.log(
              'SL_R protected tangents, smooth join to pinned incoming edge and undo passed',
              touch ? 'touch' : 'desktop',
            );
          }
          console.log(
            'SL_R',
            n,
            'vertices at cap',
            cap.index,
            'signed normal 0.25 mm, both pinned tangents, fixed ends, saved reach, undo passed',
            touch ? 'touch' : 'desktop',
          );
          assert.deepEqual(errors, []);
          await page.close();
          return;
        }
        const pick = await vertices.evaluateAll((nodes) => {
          const pts = nodes
            .map((n) => n.getBoundingClientRect())
            .map((r, index) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, index }));
          return pts.find(
            (p, i) =>
              i > 0 &&
              Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) < 1.2 &&
              document.elementFromPoint(p.x, p.y)?.closest('[data-grade-overlay]'),
          );
        });
        assert(pick, 'Need a real dense region of the sleeve');
        if (touch) await page.touchscreen.tap(pick.x, pick.y);
        else await page.mouse.click(pick.x, pick.y);
        const choices = studio.locator('.grade-footer').getByRole('button', { name: /^V[0-9]+ ·/ });
        await choices.first().waitFor();
        assert((await choices.count()) > 1);
        await capture(touch ? 'grading-dense-ipad' : 'grading-dense-desktop');
        await press(
          studio.getByRole('button', { name: new RegExp('^V' + (pick.index + 1) + ' ·') }),
        );
        await sheet.locator('[data-grade-point="P1"]').waitFor();
        await toggle('LENS');
        await toggle('8×');
        await toggle('LENS');
        await toggle('LENS');
        assert.equal(await lens.getByLabel('Lens magnification').inputValue(), '8');
        const order = ['XS', 'S', 'M', 'L', 'XL'];
        const sizes = studio.getByRole('button', { name: /^SIZES/ });
        for (const count of [5, 20]) {
          if (count === 20)
            order.push(...Array.from({ length: 15 }, (_, i) => 'LONG_SIZE_' + (i + 1)));
          await press(sizes);
          await studio.getByLabel('Size order including base').fill(order.join(' '));
          await toggle('SET SERIES');
          await matrix.getByLabel('P1 ' + order.at(-1) + ' X base mm', { exact: true }).waitFor();
          assert.equal(await matrix.locator('.grade-cells:not(.grade-axis)').count(), count);
          for (const [width, height] of touch
            ? [
                [1024, 768],
                [768, 1024],
                [600, 900],
              ]
            : [
                [1440, 900],
                [1280, 720],
              ]) {
            await page.setViewportSize({ width, height });
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
            );
            await check('SL_R ' + count + ' sizes ' + width + '×' + height);
            const last = matrix.getByLabel('P1 ' + order.at(-1) + ' X base mm', { exact: true });
            await last.scrollIntoViewIfNeeded();
            const r = await last.boundingBox();
            assert(
              await page.evaluate(
                ({ x, y, width, height }) =>
                  document.elementFromPoint(x + width / 2, y + height / 2)?.tagName === 'INPUT',
                r,
              ),
            );
            if (count === 20) {
              await press(last);
              if (touch) {
                await studio.getByLabel('Grade value in millimetres').waitFor();
                await toggle('CANCEL');
              }
              await last.waitFor();
              await studio
                .getByRole('button', { name: 'SIZES · LONG_SIZE_15', exact: true })
                .waitFor();
              await toggle('RULES');
              await toggle('RULES');
              await last.waitFor();
              await page.waitForFunction(() => {
                const x = document.querySelector('[aria-label="P1 LONG_SIZE_15 X base mm"]');
                if (!x) return false;
                const r = x.getBoundingClientRect();
                return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === x;
              });
              await capture('grading-series-' + width);
            }
            if (process.argv.includes('--dense-wide')) {
              const size = order.at(-1);
              const checkNames = async () => {
                const names = await matrix.locator('.grade-size-label').evaluateAll((nodes) =>
                  nodes.map((node) => {
                    const parts = Array.from(node.children);
                    const row = node.parentElement.getBoundingClientRect();
                    return {
                      target: parts.at(-1).textContent,
                      full: parts.every((el) => {
                        const box = el.getBoundingClientRect();
                        return (
                          el.scrollWidth <= el.clientWidth + 1 &&
                          box.left >= row.left - 1 &&
                          box.right <= row.right + 1 &&
                          box.top >= row.top - 1 &&
                          box.bottom <= row.bottom + 1
                        );
                      }),
                    };
                  }),
                );
                assert.equal(names.length, count);
                if (touch && count === 20) {
                  const clipped = await matrix.locator('.grade-scroll').evaluate((el) => {
                    const left = el.querySelector('.grade-axis').getBoundingClientRect().right;
                    const right = el.getBoundingClientRect().left + el.clientWidth;
                    return Array.from(el.querySelectorAll('.grade-cells:not(.grade-axis)')).flatMap(
                      (row) => {
                        const r = row.getBoundingClientRect();
                        if (r.right <= left + 1 || r.left >= right - 1) return [];
                        return r.left < left - 1 || r.right > right + 1
                          ? [
                              {
                                name: row.firstElementChild.textContent,
                                x: r.left,
                                w: r.width,
                                left,
                                right,
                              },
                            ]
                          : [];
                      },
                    );
                  });
                  assert.deepEqual(clipped, []);
                }
                assert(
                  names.every((n) => n.full),
                  JSON.stringify(names.filter((n) => !n.full)),
                );
                if (count === 20) assert.equal(names.at(-1).target, size);
              };
              const assertReachable = async (label) => {
                const current = matrix.locator('[data-grade-current="' + size + '"]');
                await current.waitFor({ timeout: 4000 });
                const cells = await current.evaluate((row) =>
                  Array.from(row.querySelectorAll('input,button')).map((el) => {
                    const box = el.getBoundingClientRect();
                    const hit = document.elementFromPoint(
                      box.x + box.width / 2,
                      box.y + box.height / 2,
                    );
                    return {
                      name: el.getAttribute('aria-label') || el.innerText,
                      visible: !!hit && el.contains(hit),
                      size: [box.width, box.height].map(Math.round),
                    };
                  }),
                );
                console.log('Expanded series', width, height, size, label, JSON.stringify(cells));
                assert.equal(cells.length, 5);
                assert(
                  cells.every((el) => el.visible),
                  JSON.stringify(cells),
                );
                assert.equal(await lens.getByLabel('Lens magnification').inputValue(), '8');
                await checkNames();
              };
              if (count === 5) {
                await press(last);
                if (touch) {
                  await studio.getByLabel('Grade value in millimetres').waitFor();
                  await toggle('CANCEL');
                }
              }
              await checkNames();
              await toggle('BOTH');
              const stepY = matrix.getByLabel('P1 ' + size + ' Y step mm', { exact: true });
              await stepY.waitFor({ timeout: 4000 });
              await check('Expanded ' + count + ' sizes ' + width + '×' + height);
              await capture('grading-wide-' + count + '-' + width);
              await assertReachable('open');
              const initial = await stepY.inputValue();
              await press(stepY);
              if (touch) {
                await studio.getByLabel('Grade value in millimetres').waitFor();
                await toggle('CANCEL');
              } else assert(await stepY.evaluate((el) => el === document.activeElement));
              await toggle('RULES');
              await toggle('RULES');
              await stepY.waitFor({ timeout: 4000 });
              await assertReachable('restored');
              assert.equal(await stepY.inputValue(), initial);
              await toggle('COMPACT');
              if (!(await last.count()))
                await press(matrix.getByRole('radio', { name: 'FROM M', exact: true }));
              await last.waitFor({ timeout: 4000 });
            }
          }
        }
        assert.deepEqual(errors, []);
        await page.close();
        return;
      }
      await check('rules');
      await toggle('LENS');
      await lens.waitFor();
      await check('lens and rules');
      if (touch) {
        await page.setViewportSize({ width: 650, height: 1024 });
        await check('split view');
        await page.setViewportSize({ width: 1180, height: 820 });
      }
      await toggle('RULES');
      await matrix.waitFor({ state: 'hidden' });
      await check('lens');
      await toggle('LENS');
      await lens.waitFor({ state: 'hidden' });
      await check('canvas');
      await toggle('RULES');
      await toggle('STACK');
      await toggle('CENTER');
      await toggle('RESET');
      await toggle('LAYERS');
      const native = studio.locator('[data-cad-zero-connect-piece="BP_1"]');
      assert.equal(await native.count(), 1);
      assert.equal(await native.isVisible(), false);
      await toggle('VECTORS');
      await toggle('CUT');
      assert.equal(await sheet.locator('[data-grade-size="M"]').getAttribute('opacity'), '0.38');
      await toggle('CUT');
      assert.equal(await sheet.locator('[data-grade-size="M"]').count(), 0);
      await toggle('CHECK');
      assert.equal(await sheet.locator('[data-grade-size="M"]').count(), 1);
      await toggle('RESTORE');
      assert.equal(await sheet.locator('[data-grade-size="M"]').count(), 0);
      await toggle('CUT');
      await press(studio.getByRole('radio', { name: 'PIECE', exact: true }));
      assert.equal(await studio.locator('[data-cad-zero-connect-piece]:visible').count(), 0);
      await toggle('GRID');
      assert.equal(
        await studio.locator('[data-draft-cad-grid-rulers-v1="grid"]:visible').count(),
        0,
      );
      await capture(touch ? 'ipad-layers' : 'desktop-layers');
      await toggle('GRID');
      await press(studio.getByRole('radio', { name: 'ALL', exact: true }));
      await toggle('LAYERS');
      await editGrade(studio, press);
      await toggle('+ POINT');
      const points = sheet.locator('[data-grade-vertex]');
      const count = await points.count();
      assert(count > 2);
      for (let i = 0; i < 2; i++) {
        if (i) await toggle('+ POINT');
        const p = await points.nth(i ? Math.floor(count / 2) : 0).boundingBox();
        assert.equal(
          await page.evaluate(({ x, y, width, height }) => {
            const el = document.elementFromPoint(x + width / 2, y + height / 2);
            return el?.closest('[data-grade-overlay]')?.getAttribute('data-grade-overlay');
          }, p),
          'sheet',
          'The canvas controls must leave the grade station reachable',
        );
        if (touch) await page.touchscreen.tap(p.x + p.width / 2, p.y + p.height / 2);
        else await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2);
        const choice = studio.getByRole('button', {
          name: new RegExp('^V' + (i ? Math.floor(count / 2) + 1 : 1) + ' ·'),
        });
        if (await choice.isVisible()) await press(choice);
        await sheet.locator('[data-grade-point="P' + (i + 1) + '"]').waitFor();
      }
      await toggle('Previous point');
      await toggle('STACK');
      await toggle('XY');
      await toggle('RESET');
      await toggle('STACK');
      await toggle('TWO POINTS');
      await toggle('CANCEL');
      await toggle('STACK');
      await toggle('TWO POINTS');
      await toggle('P2');
      await toggle('RESET');
      await press(studio.getByRole('button', { name: /^SIZES/ }));
      const order = studio.getByLabel('Size order including base');
      await order.fill((await order.inputValue()) + ' T1 T2');
      await toggle('SET SERIES');
      const field = studio.getByLabel('P1 T1 X base mm', { exact: true });
      await field.waitFor();
      assert.equal(await field.inputValue(), '0');
      if (process.argv.includes('--match')) {
        await press(studio.locator('.grade-focus'));
        await toggle('UNMATCH T1');
        await toggle('CONFIRM');
        assert.equal(await field.inputValue(), '');
        await press(matrix.getByRole('button', { name: /T2/ }));
        await toggle('STACK');
        await toggle('XY');
        await toggle('MATCH P1 · T1');
        const p = await points.first().boundingBox();
        if (touch) await page.touchscreen.tap(p.x + p.width / 2, p.y + p.height / 2);
        else await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2);
        await sheet.locator('[data-grade-point="P1"]').waitFor();
        assert.equal(await field.inputValue(), '0');
        assert(await field.isDisabled(), 'Restored station must still be protected by Stack');
        await toggle('RESET');
        assert(await field.isEnabled());
        console.log('Unmatch, recover missing P1 and resume XY Stack passed');
      }
      await toggle('LENGTHS');
      await toggle('T1 before P2 length');
      await toggle('LAYERS');
      await toggle('POINTS');
      assert.equal(await sheet.locator('[data-grade-point]').count(), 0);
      await toggle('POINTS');
      await toggle('POINTS');
      await toggle('LAYERS');
      const highlight = sheet.locator('[data-grade-length-highlight="T1"]');
      await highlight.waitFor();
      if (process.argv.includes('--pairs')) {
        await toggle('STACK');
        await toggle('CENTER');
        await press(studio.locator('.grade-check button'));
        const board = studio.locator('[data-seam-desk]');
        const pair = studio.getByLabel('Seam pair', { exact: true });
        await pair.waitFor();
        const choices = await pair.locator('option').count();
        assert(choices > 1);
        const [seam] = await pair.selectOption({ index: choices - 1 });
        await toggle('COMPARE SIZES');
        await board.getByLabel('Seam tolerance unit').selectOption('%');
        await board.getByLabel('Seam tolerance', { exact: true }).fill('2.5');
        await toggle('Check size M');
        await board.locator('[data-grade-pair="M"]').waitFor();
        assert.equal(await board.locator('[data-seam-piece]').count(), 2);
        await toggle('ISSUES');
        await toggle('Check size T1');
        const row = board.locator('[data-grade-size-check="T1"]');
        await board.locator('[data-grade-pair="T1"]').waitFor();
        console.log('Unchecked size', await row.innerText());
        assert.match(await row.innerText(), /No T1 on Left sleeve/);
        await capture(touch ? 'grading-pairs-ipad' : 'grading-pairs-desktop');
        await toggle('TO LENS');
        await lens.waitFor();
        await field.waitFor();
        await toggle('Return to seam pair');
        await row.waitFor();
        assert.equal(await pair.inputValue(), seam);
        assert.equal(await board.getByLabel('Seam tolerance', { exact: true }).inputValue(), '2.5');
        assert.equal(await board.getByLabel('Seam tolerance unit').inputValue(), '%');
        assert.equal(
          await board.getByRole('button', { name: 'ISSUES' }).getAttribute('aria-pressed'),
          'true',
        );
        assert.equal(await row.locator('button').getAttribute('aria-pressed'), 'true');
        await toggle('‹ LENGTHS');
        assert(!(await lens.isVisible()), 'restore initial layout');
        await toggle('RESET');
        console.log(
          'Seam review and return through Lens retained size, seam, scope, units, limit and Stack',
        );
      }
      await toggle('VALUES');
      assert(await highlight.isVisible(), 'The pinned span must remain visible while editing');
      if (touch) {
        await toggle('LENS');
        await capture('grading-ipad');
        await field.tap();
        const pad = studio.getByLabel('Grade value in millimetres');
        await pad.waitFor();
        assert.equal(await pad.inputValue(), '0', 'Opening the keypad must not type a digit');
        await toggle('1');
        await toggle('.');
        await page.setViewportSize({ width: 650, height: 1024 });
        assert.equal(await pad.inputValue(), '1.');
        await capture('grading-narrow-keypad');
        await toggle('5');
        await toggle('APPLY');
        await field.waitFor();
        assert.equal(await field.inputValue(), '+1.5');
        await page.setViewportSize({ width: 1180, height: 820 });
        if (!useWebKit && process.argv.includes('--gestures')) {
          await checkTouchInterruptions(page, sheet.locator('[data-grade-point="P1"]'), field);
          await toggle('FIT');
        }
      } else {
        await field.fill('-');
        await field.press('Tab');
        assert.equal(await field.inputValue(), '-');
        if (process.argv.includes('--protect')) {
          const unloading = () =>
            page.evaluate(
              () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
            );
          assert(await unloading(), 'Protect the incomplete value on reload');
          assert(await studio.getByRole('button', { name: '‹ GRADING' }).isDisabled());
          assert(await studio.getByRole('button', { name: 'Next point' }).isDisabled());
          await toggle('LENS');
          await toggle('RULES');
          await matrix.waitFor({ state: 'hidden' });
          assert.equal(await field.inputValue(), '-');
          await toggle('LENS');
          await toggle('RULES');
          await matrix.waitFor();
          await page.waitForFunction(
            () => document.activeElement?.getAttribute('aria-label') === 'P1 T1 X base mm',
          );
          assert.equal(await field.inputValue(), '-');
          await field.press('Escape');
          assert(!(await unloading()), 'Release the reload guard on cancel');
          await field.fill('1.');
          await toggle('LENS');
          assert.equal(await field.inputValue(), '1.');
          await toggle('CANCEL');
          await toggle('LENS');
          assert.equal(await field.inputValue(), '0');
          console.log('Incomplete entry, view switches, focus, cancel and unload guard passed');
          await field.fill('-');
        }
        await field.press('Escape');
        assert.equal(await field.inputValue(), '0');
        const otherY = studio.getByLabel('P1 T1 Y base mm', { exact: true });
        const otherX = studio.getByLabel('P1 T2 X base mm', { exact: true });
        await field.press('Tab');
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === 'P1 T1 Y base mm',
        );
        await otherY.press('Tab');
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === 'P1 T2 X base mm',
        );
        await otherX.press('Shift+Tab');
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === 'P1 T1 Y base mm',
        );
        await otherY.press('Shift+Tab');
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === 'P1 T1 X base mm',
        );
        console.log('Keyboard traversal and incomplete value cancel passed');
        await field.fill('0,5');
        await field.press('Enter');
        await page.waitForFunction(
          () => document.querySelector('[aria-label="P1 T1 X base mm"]')?.value === '+0.5',
        );
        assert.equal(await studio.getByLabel('P1 T2 X base mm', { exact: true }).inputValue(), '0');
        await toggle('LENS');
        const marker = studio.locator('[data-grade-overlay="lens"] [data-grade-point="P1"]');
        const rect = await marker.boundingBox();
        await capture('grading-desktop');
        const x = rect.x + rect.width / 2,
          y = rect.y + rect.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        const pixelsPerMm = (el) => {
          const m = el.getScreenCTM();
          return Math.hypot(m.a, m.b);
        };
        const sheetScale = await sheet.locator('[data-grade-point="P1"]').evaluate(pixelsPerMm);
        const lensScale = await marker.evaluate(pixelsPerMm);
        assert(
          Math.abs(lensScale / sheetScale - 4) < 0.01,
          'Lens should track the actual sheet magnification',
        );
        await page.mouse.move(x + 8, y, { steps: 4 });
        const expected = Math.round((0.5 + 8 / lensScale) * 100) / 100;
        // WebKit can deliver the final pointermove on the next animation frame.
        await page.waitForFunction(
          (n) => Number(document.querySelector('[aria-label="P1 T1 X base mm"]')?.value) === n,
          expected,
          { timeout: 5000 },
        );
        assert.equal(Number(await field.inputValue()), expected);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.equal(await field.inputValue(), '+0.5');
        await toggle('ONLY T1 · XY');
        await press(studio.getByRole('radio', { name: 'OUTWARD', exact: true }));
        await toggle('Close grading menu');
        await field.fill('1');
        await field.press('Enter');
        await toggle('CANCEL');
        const second = studio.getByLabel('P1 T2 X base mm', { exact: true });
        assert.equal(await field.inputValue(), '+0.5');
        assert.equal(await second.inputValue(), '0');
        await field.fill('1');
        await field.press('Enter');
        await toggle('APPLY');
        const expectPair = async (a, b) => {
          await page.waitForFunction(
            ([x, y]) =>
              document.querySelector('[aria-label="P1 T1 X base mm"]')?.value === x &&
              document.querySelector('[aria-label="P1 T2 X base mm"]')?.value === y,
            [a, b],
          );
        };
        await expectPair('+1', '+0.5');
        await page.keyboard.press('Control+z');
        await expectPair('+0.5', '0');
        await page.keyboard.press('Control+Shift+z');
        await expectPair('+1', '+0.5');
        console.log('Outward preview, cancel, apply, undo and redo passed');
        const sizes = studio.getByRole('button', { name: /^SIZES/ });
        await press(sizes);
        await toggle('Hide T2');
        await toggle('Lock T2');
        await press(sizes);
        assert.equal(await sheet.locator('[data-grade-size="T2"]').count(), 0);
        assert(await second.isDisabled());
        await field.fill('2');
        await field.press('Enter');
        await studio.getByText('Locked sizes: T2', { exact: true }).waitFor();
        await field.press('Escape');
        await expectPair('+1', '+0.5');
        await press(sizes);
        await toggle('Show T2');
        assert(await second.isDisabled());
        await toggle('Unlock T2');
        await press(sizes);
        await expectPair('+1', '+0.5');
        assert(await second.isEnabled());
        console.log('Hidden size protection passed');
        await press(studio.locator('.grade-focus'));
        await toggle('REPEAT STEP');
        await toggle('APPLY');
        await expectPair('+1', '+2');
        await page.keyboard.press('Control+z');
        await expectPair('+1', '+0.5');
        console.log('Repeated step and undo passed');
      }
      await toggle('BOTH');
      const stepX = studio.getByLabel('P1 T2 X step mm', { exact: true });
      await stepX.waitFor();
      await matrix.getByRole('button', { name: /T1→T2/ }).waitFor();
      assert.equal(await stepX.inputValue(), touch ? '-1.5' : '-0.5');
      assert.equal(await field.inputValue(), touch ? '+1.5' : '+1');
      await check('expanded rules');
      const stepBox = await stepX.boundingBox();
      const bounds = await matrix.boundingBox();
      assert(
        stepBox.x >= bounds.x &&
          stepBox.y >= bounds.y &&
          stepBox.x + stepBox.width <= bounds.x + bounds.width + 1 &&
          stepBox.y + stepBox.height <= bounds.y + bounds.height + 1,
      );
      await capture(touch ? 'grading-both-ipad' : 'grading-both-desktop');
      await toggle('COMPACT');
      await toggle('LAYERS');
      await toggle('PREVIOUS');
      await sheet.locator('[data-grade-layer="previous"]').first().waitFor();
      await studio
        .locator('[data-grade-overlay="lens"] [data-grade-layer="previous"]')
        .first()
        .waitFor();
      await toggle('PREVIOUS');
      await toggle('PREVIOUS');
      await toggle('LAYERS');
      await toggle('+ POINT');
      await press(studio.getByRole('radio', { name: 'ON EDGE', exact: true }));
      const mid = await points.evaluateAll((nodes) => {
        const pts = nodes
          .map((n) => n.getBoundingClientRect())
          .map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
        return pts
          .map((p, i) => {
            const q = pts[(i + 1) % pts.length];
            return {
              x: (p.x + q.x) / 2,
              y: (p.y + q.y) / 2,
              length: Math.hypot(p.x - q.x, p.y - q.y),
            };
          })
          .sort((a, b) => b.length - a.length)[0];
      });
      if (touch) await page.touchscreen.tap(mid.x, mid.y);
      else await page.mouse.click(mid.x, mid.y);
      await sheet.locator('[data-grade-insertion]').waitFor();
      await lens.locator('[data-grade-insertion]').waitFor();
      await capture(touch ? 'grading-ipad-insert' : 'grading-desktop-insert');
      await toggle('INSERT');
      await sheet.locator('[data-grade-point="P3"]').waitFor();
      const p3 = studio.getByLabel('P3 T1 X base mm', { exact: true });
      await p3.waitFor();
      assert(await p3.isEnabled());
      await toggle('STACK');
      await toggle('SEGMENT');
      await toggle('P1');
      await studio.getByRole('button', { name: 'STACK SEGMENT P3 P1', exact: true }).waitFor();
      assert(await p3.isDisabled(), 'Both segment endpoints are protected');
      await toggle('LENGTHS');
      await toggle('VALUES');
      assert(await p3.isDisabled());
      await toggle('RESET');
      assert(await p3.isEnabled());
      console.log('Straight edge stack, compare and reset passed');
      await press(studio.locator('.grade-focus'));
      await toggle('REMOVE POINT');
      await toggle('CONFIRM');
      await field.waitFor();
      assert.equal(await sheet.locator('[data-grade-point="P3"]').count(), 0);
      assert.equal(await field.inputValue(), touch ? '+1.5' : '+1');
      console.log('Previous overlay and non-destructive insert/remove passed');
      if (await lens.isVisible()) await toggle('LENS');
      assert.equal(await lens.count(), 0);
      // The point picker and Rules leave different amounts of room for the pattern.
      // Use the current contour in screen coordinates after leaving insertion mode.
      const overlap = await sheet.locator('[data-grade-size="T1"]').evaluate((polygon) => {
        const transform = polygon.getScreenCTM();
        const pts = Array.from(polygon.points, (p) => p.matrixTransform(transform));
        return pts
          .map((p, i) => {
            const q = pts[(i + 1) % pts.length];
            const x = (p.x + q.x) / 2;
            const y = (p.y + q.y) / 2;
            return { x, y, length: Math.hypot(p.x - q.x, p.y - q.y) };
          })
          .filter(({ x, y }) => document.elementFromPoint(x, y)?.matches('polygon'))
          .sort((a, b) => b.length - a.length)[0];
      });
      assert(overlap, 'Expected a visible, clickable contour');
      if (touch) await page.touchscreen.tap(overlap.x, overlap.y);
      else await page.mouse.click(overlap.x, overlap.y);
      const footer = studio.locator('.grade-footer');
      await footer.getByText('Choose size', { exact: true }).waitFor();
      await lens.locator('[data-lens-choice]').waitFor();
      await footer.getByRole('button', { name: 'T2', exact: true }).focus();
      await lens.locator('[data-lens-choice="T2"]').waitFor();
      await capture(touch ? 'grading-pick-ipad' : 'grading-pick-desktop');
      await press(footer.getByRole('button', { name: 'T2', exact: true }));
      assert.equal(await lens.count(), 0, 'Temporary magnifier closes after selection');
      await studio.getByRole('button', { name: 'SIZES · T2', exact: true }).waitFor();
      console.log('Choose overlapping size passed');
      await toggle('‹ GRADING');
      await studio.waitFor({ state: 'hidden' });
      if (!touch) {
        await page.reload({ waitUntil: 'commit' });
        await material.waitFor({ timeout: 120000 });
        await press(button('Grading'));
        await toggle('RULES');
        await studio.locator('select[aria-label="Graded piece"]').selectOption('BP_1');
        await field.waitFor();
        assert.equal(await field.inputValue(), '+1');
        assert.equal(
          await studio.getByLabel('P1 T2 X base mm', { exact: true }).inputValue(),
          '+0.5',
        );
        assert(await field.isDisabled(), 'Reopening must start in View');
        console.log('Reopen in View passed');
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    if (!phone && !process.argv.includes('--touch-only')) await editor();
    if (!process.argv.includes('--draw') && !process.argv.includes('--desktop-only'))
      await editor(true);
    console.log('Grading smoke passed');
  } catch (error) {
    console.error(errors);
    if (current && !current.isClosed() && process.env.LEKALO_GRADING_SCREENSHOTS) {
      await current
        .screenshot({
          path: join(process.env.LEKALO_GRADING_SCREENSHOTS, 'grading-failure.png'),
          timeout: 6000,
        })
        .catch(() => {});
      console.error(
        await current
          .evaluate(() => [
            innerWidth,
            innerHeight,
            document.documentElement.scrollWidth,
            document.documentElement.scrollHeight,
          ])
          .catch(() => []),
      );
    }
    if (current && !current.isClosed())
      console.error((await current.locator('body').innerText()).slice(-1400));
    throw error;
  }
} finally {
  await browser?.close();
  await server?.close();
}

// Verify the real solver request independently of the visible warning count.
// Both wings meet one yoke node. No sewing weight belongs to the free return.
function verifyPleatStations({
  size,
  lengths,
  weights,
  nodes,
  flat,
  side,
  intake,
  flatLength,
  runs,
}) {
  assert.equal(side, 1);
  assert.equal(runs.length, 2);
  assert.equal(nodes.length, weights.length);
  const joins = nodes.flatMap(([a], i) => (i > 0 && a === nodes[i - 1][0] ? [i] : []));
  assert.equal(joins.length, 1);
  const [cut] = joins;
  assert.notEqual(nodes[cut - 1][1], nodes[cut][1]);
  const near = (a, b) =>
    assert(Math.abs(a - b) < 0.1, size + ' expected ' + b + ' mm, received ' + a);
  near(flatLength - lengths[side] * 1000, intake);
  for (const axis of [0, 1])
    near(lengths[axis] * 1000, runs[0][axis].length + runs[1][axis].length);
  for (const [i, [start, end]] of [
    [0, cut - 1],
    [cut, nodes.length - 1],
  ].entries()) {
    assert(end > start);
    const weight = weights.slice(start, end + 1).reduce((a, b) => a + b, 0);
    near(weight * 1000, (runs[i][0].length + runs[i][1].length) / 2);
    for (const axis of [0, 1]) {
      const wing = runs[i][axis];
      for (const [k, target] of [
        [start, wing.start],
        [end, wing.end],
      ]) {
        const [x, y] = flat[k][axis];
        near(Math.hypot(x - target[0], y - target[1]), 0);
      }
    }
  }
  console.log(
    'Verified pleat',
    size,
    'intake mm',
    intake,
    'catch nodes',
    nodes[cut - 1],
    nodes[cut],
  );
}

// Exercise the real window drop handler, including its registration order over
// a modal. Playwright supplies the Files without depending on OS drag services.
async function dropPattern(page, target, files) {
  const picker = await page.evaluateHandle(() => {
    const el = document.createElement('input');
    el.type = 'file';
    el.multiple = true;
    el.hidden = true;
    document.body.append(el);
    return el;
  });
  try {
    await picker.asElement().setInputFiles(files);
    const accepted = await target.evaluate((el, input) => {
      const dataTransfer = new DataTransfer();
      for (const file of input.files) dataTransfer.items.add(file);
      return !el.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
      );
    }, picker);
    assert(accepted, 'File drop was not intercepted');
  } finally {
    await picker.evaluate((el) => el.remove());
    await picker.dispose();
  }
}

async function checkFrameHistory({
  page,
  press,
  touch,
  archive,
  enter,
  shot,
  studio,
  piece,
  action,
}) {
  const pieceId = 'SL_R';
  const device = touch ? 'ipad' : 'desktop';
  const read = () => page.evaluate((id) => window.gradeFrame.read(id), pieceId);
  const checkPeer = async (prepare, tag) => {
    if (!process.argv.includes('--backup-peer')) return;
    const result = await page.evaluate((flag) => window.gradeFrame.peer(flag), prepare);
    assert.equal(result.dart, 'waist-L');
    assert.equal(result.skipped, true);
    assert.equal(result.removed, '[]');
    assert.equal(result.facingOf, 'FP_R');
    assert.equal(result.automatic, false);
    assert.equal(result.sameOutline, true);
    assert(Math.abs(result.measured - result.level) < 1e-6);
    console.log(device, tag, 'XS waist anchor and manual facing on FP_R', result.measured);
    if (!prepare) assert(result.archiveId);
    console.log(device, tag, 'L waist dart and skipped side seam, S fasteners cleared');
  };
  const positions = ({ frame, curve, dart, projected }) => {
    assert(curve?.length > 2 && dart?.kind === 'fish-eye', 'Authored geometry missing');
    assert.equal(projected.drills.length, 3);
    assert.equal(projected.left.length + projected.right.length - 2, 48);
    return [
      ...curve,
      ...projected.left,
      ...projected.right,
      ...projected.drills,
      ...[dart.top, dart.bottom].map((p) => ({
        x: frame.minX + p.x * (frame.maxX - frame.minX),
        y: frame.minY + p.y * (frame.maxY - frame.minY),
      })),
    ];
  };
  const rings = () =>
    page
      .locator('[data-grade-overlay="sheet"] [data-grade-size]')
      .evaluateAll((nodes) =>
        Object.fromEntries(nodes.map((el) => [el.dataset.gradeSize, el.getAttribute('points')])),
      );
  const compare = (before, after) => {
    assert.equal(before.length, after.length);
    const drift = Math.max(
      ...before.map(({ x, y }, i) => Math.hypot(x - after[i].x, y - after[i].y)),
    );
    console.log(device, 'max movement of curve, dart legs, tips and three drills, mm', drift);
    assert(drift < 1e-6);
  };
  if (!archive) {
    await checkPeer(true, 'before grading');
    await page.evaluate(
      (id) =>
        window.gradeFrame.draw({
          id: 'history-line',
          pieceId: id,
          mode: 'line',
          points: [
            { x: 0.35, y: 0.42 },
            { x: 0.6, y: 0.57 },
          ],
          tangentFractions: [{ x: 0.1, y: 0.02 }, null],
        }),
      pieceId,
    );
    await page.waitForFunction((id) => !!window.gradeFrame.read(id).line, pieceId);
    await page.evaluate(
      (id) =>
        window.gradeFrame.dart({
          id: 'history-dart',
          pieceId: id,
          kind: 'fish-eye',
          widthMm: 8,
          top: { x: 0.7, y: 0.65 },
          bottom: { x: 0.7, y: 0.24 },
          widest: 0.5,
        }),
      pieceId,
    );
    await page.waitForFunction((id) => !!window.gradeFrame.read(id).dart, pieceId);
    if (process.argv.includes('--anchor-impact')) {
      const { pos, reference } = await page.evaluate(
        (id) => window.gradeFrame.anchor(id, 'P481'),
        pieceId,
      );
      await page.waitForFunction((id) => !!window.gradeFrame.read(id).attached, pieceId);
      console.log(device, 'attached 30 mm from sleeve corner, 12 mm inside', pos, reference);
    }
  }
  await piece.selectOption(pieceId);
  await page
    .locator('[data-grade-overlay="sheet"] [data-grade-size="M"]')
    .waitFor({ state: 'attached' });
  const checkArchive = async (tag) => {
    await checkPeer(false, tag);
    const now = await read();
    if (process.argv.includes('--anchor-impact')) {
      assert(now.attached);
      assert.deepEqual(now.attached, archive.expected.attached);
    }
    if (archive.expected.point) {
      const restored = await page.evaluate((id) => window.gradeFrame.linked(id, 'P481'), pieceId);
      assert.deepEqual(restored.active, archive.expected.point);
      assert.deepEqual(restored.rule, restored.active);
      assert.equal(restored.exception, true);
      assert.deepEqual(restored.stale, []);
      console.log(device, tag, 'retained the combined contour Y and rule X on M', restored.active);
    }
    compare(archive.expected.positions, positions(now));
    assert.deepEqual(now.frame, archive.expected.frame);
    assert.deepEqual(await rings(), archive.expected.rings);
    await studio
      .locator('.grade-sizebar')
      .getByRole('button', { name: 'L •', exact: true })
      .waitFor();
    await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'M', exact: true }));
    await action('LAYERS');
    const internal = studio.getByRole('button', { name: 'INTERNAL', exact: true });
    if ((await internal.getAttribute('data-layer-mode')) !== 'pick') await press(internal);
    await action('LAYERS');
    const art = page.locator('[data-grade-overlay="sheet"] [data-grade-art-size="M"]');
    const drawn = await art
      .locator('> polyline')
      .evaluateAll((nodes) =>
        nodes.map((el) => Array.from(el.points, (p) => ({ x: p.x, y: -p.y }))),
      );
    const { left, right, drills } = now.projected;
    const rim = [...left, ...right.slice(1, -1).reverse(), left[0]];
    const match = (points) =>
      drawn.find(
        (row) =>
          row.length === points.length &&
          Math.hypot(row[0].x - points[0].x, row[0].y - points[0].y) < 0.001,
      );
    for (const points of [rim, now.curve]) {
      const path = match(points);
      assert(
        path,
        'Authored line missing from grading canvas, expected ' +
          points.length +
          ' vertices. Got ' +
          drawn.map((p) => p.length),
      );
      for (const [i, p] of points.entries())
        assert(Math.hypot(path[i].x - p.x, path[i].y - p.y) < 0.001);
    }
    const dots = await art
      .locator('> circle')
      .evaluateAll((els) => els.map((c) => ({ x: c.cx.baseVal.value, y: -c.cy.baseVal.value })));
    for (const d of drills)
      assert(
        dots.some((p) => Math.hypot(p.x - d.x, p.y - d.y) < 0.001),
        'Dart drill missing on canvas',
      );
    console.log(device, tag, 'SVG confirmed curve, full dart perimeter and three drill centres');
    await shot('frame-' + tag + '-' + device);
    console.log(device, tag, 'L base, five contours, drawn curve and dart restored');
  };
  if (archive) {
    await checkArchive('reopened');
    // Test settled and immediate reloads separately. During a quick reload the
    // mannequin's background requests may still belong to the outgoing page.
    const early = process.argv.includes('--reload-early');
    if (!early) await page.waitForLoadState('networkidle', { timeout: 60000 });
    const resumeId = await page.evaluate(() => history.state.lekaloSourceId);
    assert(resumeId);
    if (early) {
      const previous = await page.evaluate(() => {
        const origin = performance.timeOrigin;
        window.location.reload();
        return origin;
      });
      await page.waitForFunction(
        (origin) => performance.timeOrigin !== origin && document.readyState !== 'loading',
        previous,
        { timeout: 90000 },
      );
      console.log(device, 'immediate reload created a new document');
    } else {
      const loaded = await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
      assert(loaded?.ok(), 'Archive tab did not reload');
    }
    assert.equal(await page.evaluate(() => history.state.lekaloSourceId), resumeId);
    console.log(device, 'reloaded the same archive history entry');
    await enter();
    await piece.selectOption(pieceId);
    await page
      .locator('[data-grade-overlay="sheet"] [data-grade-size="M"]')
      .waitFor({ state: 'attached' });
    await checkArchive('reloaded');
    return;
  }
  const original = await read();
  const unchanged = positions(original);
  const initial = await rings();
  assert.deepEqual(Object.keys(initial).sort(), ['L', 'M', 'S', 'XL', 'XS']);
  await editGrade(studio, press);
  await press(studio.getByRole('button', { name: /^SIZES ·/ }));
  await studio.getByLabel('Series action').selectOption('base');
  await studio.getByLabel('Size to change').selectOption('L');
  await action('SET BASE');
  await studio.getByLabel('Series action').waitFor({ state: 'hidden', timeout: 5000 });
  const before = await read();
  compare(unchanged, positions(before));
  assert.deepEqual(await rings(), initial);
  console.log(device, 'changed base M to L without moving outlines');
  await press(studio.locator('.grade-focus'));
  await action('P481');
  const field = studio.getByLabel('P481 M X base mm', { exact: true });
  if (!(await field.isVisible())) await action('RULES');
  await field.waitFor({ timeout: 6000 });
  let reapplyContour;
  if (process.argv.includes('--contour-jump')) {
    const snapshot = await read();
    const expected = await page.evaluate((id) => window.gradeFrame.vertex(id, 'P481'), pieceId);
    assert(expected);
    const focus = studio.locator('.grade-focus');
    const viewport = page.locator('svg[data-sheet-viewport]').first();
    const view = await viewport.getAttribute('viewBox');
    const camera = await viewport.getAttribute('data-sheet-camera');
    const rule = await field.inputValue();
    await press(studio.getByRole('button', { name: 'More tools' }));
    const editContour = studio.getByRole('button', { name: 'Edit contour · M' });
    await checkConflict('jump', editContour, snapshot, 0);
    if (!(await editContour.isVisible()))
      await press(studio.getByRole('button', { name: 'More tools' }));
    console.log(
      device,
      'before menu, before contour',
      view,
      await viewport.getAttribute('viewBox'),
    );
    assert.equal(await viewport.getAttribute('data-sheet-camera'), camera);
    await press(editContour);
    const chosen = page.locator('[data-contour-point][aria-pressed=true]');
    await chosen.waitFor({ timeout: 6000 }).catch(async (err) => {
      console.log((await page.locator('body').innerText()).slice(-900));
      await shot('jump-error-' + device);
      throw err;
    });
    assert.equal(await chosen.getAttribute('data-contour-point'), expected);
    assert.equal(await chosen.getAttribute('aria-label'), 'Contour point 481');
    await page
      .locator('svg[data-sheet-viewport] text')
      .filter({ hasText: /^P481$/ })
      .first()
      .waitFor({ timeout: 5000 });
    await shot('jump-cut-' + device);
    const tools = page.locator('[data-contour-tools]');
    const back = tools.getByRole('button', { name: 'Return to grading' });
    const fits = () =>
      tools
        .locator('header, footer')
        .evaluateAll(
          (nodes) =>
            nodes.length === 2 &&
            nodes.every(
              (n) =>
                n.scrollWidth <= n.clientWidth + 1 &&
                n.getBoundingClientRect().right <= innerWidth + 1 &&
                n.getBoundingClientRect().bottom <= innerHeight + 1,
            ),
        );
    assert(await fits(), 'Contour tools overflow');
    if (touch) {
      const { width, height } = page.viewportSize();
      await page.setViewportSize({
        width: Math.min(width, height),
        height: Math.max(width, height),
      });
      await shot('jump-portrait-' + device);
      assert(await fits(), 'Portrait controls overflow');
      await page.setViewportSize({ width, height });
    }
    const amount = tools.locator('footer input').first();
    const down = async () => {
      if (touch) {
        await amount.tap();
        const keys = tools.locator('[data-contour-keypad]');
        await keys.getByRole('button', { name: '2', exact: true }).tap();
        await keys.getByRole('button', { name: 'Hide keypad' }).tap();
      } else await amount.fill('2');
    };
    await down();
    await back.waitFor({ state: 'hidden', timeout: 3000 });
    assert(await tools.getByRole('button', { name: 'Back to pattern' }).isDisabled());
    await press(tools.getByRole('button', { name: /^Cancel$/i }));
    await back.waitFor({ timeout: 3000 });
    assert.deepEqual(await read(), snapshot);
    console.log(device, '2 mm contour preview blocked navigation, cancel retained original point');
    if (process.argv.includes('--contour-apply')) {
      const readPoint = () => page.evaluate((id) => window.gradeFrame.linked(id, 'P481'), pieceId);
      const prior = await readPoint();
      assert.deepEqual(prior.active, prior.rule);
      await down();
      const applyCut = tools.getByRole('button', { name: /^apply to M$/i });
      reapplyContour = async () => {
        await press(studio.getByRole('button', { name: 'More tools' }));
        await press(editContour);
        await chosen.waitFor({ timeout: 6000 });
        assert.equal(await chosen.getAttribute('data-contour-point'), expected);
        const start = await readPoint();
        await down();
        if (process.argv.includes('--contour-keep')) {
          await press(tools.getByRole('button', { name: 'Keep in draft' }));
          const applyAll = page.getByRole('button', { name: /^apply all to M$/i });
          await applyAll.waitFor();
          assert.equal(await chosen.getAttribute('data-contour-point'), expected);
          assert(await applyAll.evaluate((button) => button.scrollWidth <= button.clientWidth));
          await shot('linked-staged-' + device);
          if (process.argv.includes('--resume-contour')) {
            const raw = await page.evaluate(() => window.gradeFrame.draft());
            const kept = await page.evaluate(() => window.replayResult);
            assert(raw);
            const [time, project] = await page.evaluate(() => {
              const prior = [performance.timeOrigin, history.state.lekaloSourceId];
              window.location.reload();
              return prior;
            });
            await page.waitForFunction(
              (t) => performance.timeOrigin !== t && document.readyState !== 'loading',
              time,
              { timeout: 90000 },
            );
            const entry = process.argv.includes('--resume-peer') ? 'BP_1' : pieceId;
            console.log(device, 'opening contour on', entry);
            const material = page
              .locator(
                '[data-cad-zero-connect-piece="' + entry + '"] [data-cad-zero-connect-material]',
              )
              .first();
            await material.waitFor({ timeout: 90000 });
            assert.equal(await page.evaluate(() => history.state.lekaloSourceId), project);
            assert.equal(await page.evaluate(() => window.gradeFrame.draft()), raw);
            assert.deepEqual(await readPoint(), start);
            const box = await material.boundingBox();
            const x = box.x + box.width / 4,
              y = box.y + box.height / 2;
            if (touch) await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
            await press(page.getByRole('button', { name: /^edit contour$/i }));
            const resume = page.locator('[data-desk-panel="restore"]');
            await resume.waitFor({ timeout: 8000 });
            await resume
              .locator('[data-grade-resume] [data-pattern-preview="SL_R"]')
              .waitFor({ timeout: 5000 });
            await shot('resume-' + device);
            assert.match(await resume.innerText(), /2 mm down/i);
            assert.match(await resume.innerText(), /Right sleeve · M/i);
            assert.match(await resume.innerText(), /Front underarm/i);
            console.log(device, 'project reloaded with open draft', await resume.innerText());
            await press(resume.getByRole('button', { name: /^resume$/i }));
            await shot('resumed-' + device);
            const replayed = await page.evaluate(() => window.replayResult);
            console.log(
              device,
              'after Resume',
              await page.locator('[data-contour-desk]').first().innerText(),
            );
            console.log(
              device,
              'same serialized order',
              JSON.stringify(kept) === JSON.stringify(replayed),
            );
            await applyAll.waitFor({ timeout: 7000 });
            assert(replayed && kept);
            assert.deepEqual(replayed, kept);
            assert.equal(await chosen.getAttribute('data-contour-point'), expected);
            assert.equal(await chosen.getAttribute('aria-label'), 'Contour point 481');
            assert.deepEqual(await readPoint(), start);
            const checkpoint = JSON.parse(raw);
            for (const command of ['Undo', 'Redo']) {
              await press(tools.getByRole('button', { name: command, exact: true }));
              const restored = await page.evaluate(() => JSON.parse(window.gradeFrame.draft()));
              assert.deepEqual(restored.origin, checkpoint.origin);
              assert.equal(restored.past.length, command === 'Undo' ? 0 : 1);
              assert.equal(restored.future.length, command === 'Undo' ? 1 : 0);
              assert.deepEqual(await readPoint(), start);
              if (command === 'Redo') assert.equal(restored.result, checkpoint.result);
            }
            console.log(device, 'Draft undo and redo retained the grade link without applying');
          }
          await press(applyAll);
          await applyAll.waitFor({ state: 'hidden', timeout: 6000 }).catch(async (err) => {
            console.log(await page.locator('body').innerText());
            await shot('apply-draft-failed-' + device);
            throw err;
          });
          assert.equal(await page.evaluate(() => window.gradeFrame.draft()), null);
          await page.waitForFunction(
            ({ id, y }) => window.gradeFrame.linked(id, 'P481').active.y !== y,
            { id: pieceId, y: start.active.y },
            { timeout: 8000 },
          );
          console.log(device, 'Keep and Apply all committed the material size');
        } else await press(applyCut);
        await back.waitFor({ timeout: 6000 });
        const combined = await readPoint();
        assert.deepEqual(combined.active, combined.rule);
        assert.deepEqual(combined.stale, []);
        assert(Math.abs(combined.active.y - start.active.y + 2) < 1e-5);
        assert(Math.abs(combined.active.x - start.active.x) < 1e-5);
        await press(back);
        await field.waitFor({ timeout: 6000 });
        if (process.argv.includes('--resume-contour')) {
          for (const [command, point] of [
            ['Undo grading', start],
            ['Redo grading', combined],
          ]) {
            await press(
              studio.getByLabel(command, { exact: true }).filter({ visible: true }).first(),
            );
            await page.waitForFunction(
              ({ id, y }) => window.gradeFrame.linked(id, 'P481').active.y === y,
              { id: pieceId, y: point.active.y },
              { timeout: 8000 },
            );
            assert.deepEqual(await readPoint(), point);
            assert.equal(await page.evaluate(() => window.gradeFrame.draft()), null);
          }
          await shot('resumed-history-' + device);
          const coverage = await viewport.evaluate((svg) => {
            const outline = svg.querySelector('polygon[data-grade-size="M"]');
            const cut = outline.getBoundingClientRect();
            const area = svg.getBoundingClientRect();
            return Math.max(cut.width / area.width, cut.height / area.height);
          });
          console.log(device, 'Recovered sleeve coverage after return to grading', coverage);
          assert(coverage > 0.5 && coverage <= 1, 'Fit recovered sleeve to the grading canvas');
          console.log(
            device,
            'Undo and redo of the resumed contour kept rule, cut and closed draft together',
          );
        }
        return combined;
      };
      await press(applyCut);
      await page
        .waitForFunction(
          ({ id, y }) => window.gradeFrame.linked(id, 'P481').active.y !== y,
          { id: pieceId, y: prior.active.y },
          { timeout: 7000 },
        )
        .catch(async (e) => {
          console.log(await tools.innerText());
          throw e;
        });
      const moved = await readPoint();
      console.log(
        device,
        'P481 after 2 mm on the cut, material and grading',
        moved.active,
        moved.rule,
        moved.stale,
      );
      await shot('linked-applied-' + device);
      assert(Math.abs(moved.active.y - prior.active.y + 2) < 1e-5);
      assert.deepEqual(moved.active, moved.rule);
      assert.deepEqual(moved.stale, []);
      assert.equal(moved.exception, true);
      compare(unchanged, positions(await read()));
      await press(back);
      await field.waitFor({ timeout: 6000 });
      const yField = studio.getByLabel('P481 M Y base mm', { exact: true });
      assert.equal(Number(await yField.inputValue()), -2);
      const cuts = await rings();
      for (const k of ['XS', 'S', 'L', 'XL']) assert.equal(cuts[k], initial[k]);
      assert.notEqual(cuts.M, initial.M);
      await shot('linked-rule-' + device);
      const adjacent = await studio.locator('.grade-adjacent button:visible').allTextContents();
      console.log(device, 'P481 adjacent cuts', adjacent);
      assert.match(adjacent[0], /sleeve cap part/i);
      assert.match(adjacent[1], /front edge/i);
      for (const redo of [false, true, false]) {
        await press(
          studio
            .getByLabel(redo ? 'Redo grading' : 'Undo grading', { exact: true })
            .filter({ visible: true })
            .first(),
        );
        const target = redo ? moved : prior;
        await page.waitForFunction(
          ({ id, y }) => window.gradeFrame.linked(id, 'P481').active.y === y,
          { id: pieceId, y: target.active.y },
          { timeout: 5000 },
        );
        assert.deepEqual(await readPoint(), target);
        assert.deepEqual(await rings(), redo ? cuts : initial);
      }
      assert.deepEqual(await read(), snapshot);
      console.log(device, 'M-only contour apply, grade rule, undo, redo, undo passed');
    } else {
      await press(back);
    }
    await field.waitFor({ timeout: 6000 });
    assert.match(await focus.innerText(), /P481/);
    assert.equal(await field.inputValue(), rule);
    assert.deepEqual(await read(), snapshot);
    assert.deepEqual(await rings(), initial);
    await shot('jump-return-' + device);
    const restored = await viewport.getAttribute('viewBox');
    assert(view && restored);
    const values = restored.split(' ').map(Number);
    assert(
      view.split(' ').every((v, i) => Math.abs(values[i] - Number(v)) < 0.001),
      'viewport changed from ' + view + ' to ' + restored,
    );
    console.log(
      device,
      'P481 returned from',
      expected,
      'rule, drawing and sizes unchanged',
      view,
      restored,
    );
  }
  const value = Number(await field.inputValue()) + 1;
  console.log(device, 'P481 M X new value', value);
  if (touch) {
    await field.tap();
    for (const digit of String(value)) await action(digit);
    await action('PREVIEW');
  } else {
    await field.fill(String(value));
    await field.press('Enter');
  }
  const pending = studio.locator('[data-fitting="false"]');
  await pending.waitFor({ timeout: 5000 });
  const summary = await pending.locator('[data-grade-point-review]').innerText({ timeout: 5000 });
  assert.match(summary, /Right sleeve · M only/);
  assert.match(summary, /Move point 1 mm/);
  assert.match(summary, /Exception to rule 2228/);
  assert(!summary.includes('SL_R'));
  assert.deepEqual(await read(), before, 'Preview wrote to the project');
  await shot('frame-preview-' + device);
  let predicted;
  if (process.argv.includes('--anchor-impact')) {
    await pending.locator('[data-grade-linked-review]').waitFor({ timeout: 5000 });
    const marker = page.locator('[data-grade-overlay="sheet"] [data-grade-linked-mark="M"] circle');
    predicted = await marker.evaluate((c) => ({ x: c.cx.baseVal.value, y: -c.cy.baseVal.value }));
    assert(Math.hypot(predicted.x - before.attached.x, predicted.y - before.attached.y) > 0.1);
    console.log(device, 'linked preview', await pending.innerText(), predicted);
  }
  if (process.argv.includes('--replace-source')) {
    const file = process.env.LEKALO_SHIRT_TEST_DXF;
    const rule = file.replace(/\.dxf$/i, '.rul');
    const current = await page.evaluate(() => history.state.lekaloSourceId);
    assert(current);
    const alert = studio.getByRole('alert').filter({ hasText: /File not opened/ });
    await dropPattern(page, pending, [file, rule]);
    await alert.waitFor({ timeout: 5000 });
    await page.locator('input[accept=".rul"]').setInputFiles(rule);
    assert.equal(await page.evaluate(() => history.state.lekaloSourceId), current);
    assert.deepEqual(await read(), before);
    assert.equal(await pending.locator('[data-grade-point-review]').innerText(), summary);
    await shot('source-protected-' + device);
    console.log(device, 'DXF + RUL drop and RUL picker kept grade preview, source and drawing');
  }
  async function checkConflict(operation, button, state, index) {
    if (!process.argv.includes('--stale-grade')) return;
    const raw = state.saved[index];
    const key = await page.evaluate(
      (v) => Object.keys(localStorage).find((k) => localStorage.getItem(k) === v),
      raw,
    );
    assert(key && raw);
    const changed = JSON.stringify(
      JSON.parse(raw, (_, item) => {
        if (item?.id === 'history-line') item.points[0].x += 0.01;
        if (item?.id === 'history-dart') item.widthMm += 1;
        return item;
      }),
    );
    assert.notDeepEqual(JSON.parse(changed), JSON.parse(raw));
    const other = await page.context().newPage();
    try {
      await other.goto(new URL('/@vite/client', page.url()).href);
      await page.bringToFront();
      const write = (value) => other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
      await write(changed);
      await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, changed]);
      const expected = await read();
      assert.equal(expected.saved[index], changed);
      await press(button);
      assert(
        (await read()).saved[index] === changed,
        operation + ' overwrote the drawing saved in another tab',
      );
      const notice = studio
        .getByRole('alert')
        .filter({
          hasText: index
            ? /Darts changed in another tab/
            : /Internal markings changed in another tab/,
        })
        .first();
      await notice.waitFor({ timeout: 5000 });
      assert(
        await notice.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth;
        }),
        'Conflict notice must fit the viewport',
      );
      assert.deepEqual(await read(), expected);
      if (operation === 'jump') {
        assert(await field.isVisible());
        assert.equal(await page.locator('[data-contour-tools]').count(), 0);
      } else assert(await button.isEnabled());
      await shot('conflict-' + operation + '-' + device);
      await write(raw);
      await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, raw]);
      console.log(device, operation, 'preserved the other tab and kept the action available');
    } finally {
      await other.close();
    }
  }
  const apply = pending.getByRole('button', { name: 'APPLY', exact: true });
  await checkConflict('apply', apply, before, 0);
  await press(apply);
  await page.waitForFunction(
    ({ id, x }) => window.gradeFrame.read(id).frame.minX !== x,
    { id: pieceId, x: before.frame.minX },
    { timeout: 5000 },
  );
  const after = await read();
  if (process.argv.includes('--replace-source'))
    await studio.getByText(/File not opened/).waitFor({ state: 'hidden', timeout: 5000 });
  const edited = await rings();
  assert(Math.abs(after.frame.minX - before.frame.minX - 1) < 0.006);
  if (predicted) {
    assert(Math.hypot(predicted.x - after.attached.x, predicted.y - after.attached.y) < 0.001);
    console.log(device, 'linked mark matched prediction after Apply', after.attached);
  }
  for (const key of ['XS', 'S', 'L', 'XL'])
    assert.equal(edited[key], initial[key], key + ' was changed');
  assert.notEqual(edited.M, initial.M);
  compare(unchanged, positions(after));
  for (const i of [0, 1, 2]) assert.notEqual(before.saved[i], after.saved[i]);
  await shot('frame-changed-' + device);
  for (const redo of [false, true]) {
    const target = redo ? after : before;
    const historyButton = studio
      .getByLabel(redo ? 'Redo grading' : 'Undo grading', { exact: true })
      .filter({ visible: true })
      .first();
    await checkConflict(redo ? 'redo' : 'undo', historyButton, redo ? before : after, redo ? 0 : 1);
    await press(historyButton);
    await page.waitForFunction(
      ({ id, x }) => window.gradeFrame.read(id).frame.minX === x,
      { id: pieceId, x: target.frame.minX },
      { timeout: 5000 },
    );
    assert.deepEqual(await read(), target);
    assert.deepEqual(await rings(), redo ? edited : initial);
    console.log(device, redo ? 'redo' : 'undo', 'all stored records and all sizes restored');
  }
  const point = await reapplyContour?.();
  const finalDrawing = await read();
  const finalCuts = await rings();
  if (point) {
    compare(unchanged, positions(finalDrawing));
    for (const k of ['XS', 'S', 'L', 'XL']) assert.equal(finalCuts[k], initial[k]);
    assert.notEqual(finalCuts.M, edited.M);
    assert.equal(Number(await field.inputValue()), value);
    assert.equal(
      Number(await studio.getByLabel('P481 M Y base mm', { exact: true }).inputValue()),
      -2,
    );
    assert.deepEqual(point.rule, point.active);
    assert.deepEqual(point.stale, []);
  }
  return {
    positions: unchanged,
    frame: finalDrawing.frame,
    rings: finalCuts,
    projected: finalDrawing.projected,
    attached: finalDrawing.attached,
    point: point?.active,
  };
}

// A fresh browser context must be able to rebuild the grade from the downloaded
// ZIP alone. A reload in that context then exercises IndexedDB restoration.
// Read the actual companion-editor ZIP. Exercise the normal file chooser,
// save the edited drawing, then reopen in a fresh browser context.
async function checkInternalArchive(page, press, touch, archive) {
  const { unzipSync, strFromU8 } = await import('fflate');
  const button = (name) => page.getByRole('button', { name, exact: true }).first();
  const device = touch ? 'ipad' : 'desktop';
  const shot = async (tag) => {
    const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
    if (dir)
      await page.screenshot({
        path: join(dir, 'internal-' + tag + '-' + device + '.png'),
        animations: 'disabled',
      });
  };
  const file = process.env.LEKALO_PEER_CASE;
  assert(file, 'Set LEKALO_PEER_CASE to the internal contour project');
  const input = archive ?? {
    name: 'shirt.zip',
    mimeType: 'application/zip',
    buffer: readFileSync(file),
  };
  const read = (buffer) =>
    JSON.parse(
      strFromU8(
        unzipSync(buffer, { filter: (entry) => entry.name === 'project.json' })['project.json'],
      ),
    );
  const snapshot = read(input.buffer);
  const marks = snapshot.patternMarks;
  const pair = marks.filter((m) => m.stationPair?.kind === 'balance');
  const pocket = marks.find((m) => m.internalRecipe?.kind === 'pocket');
  assert.equal(pair.length, 2);
  assert(pocket);
  await press(button('File actions'));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    press(button('Open project ZIP')),
  ]);
  await chooser.setFiles(input);
  await page.waitForFunction(
    () => !!history.state?.lekaloSourceId && !location.search.includes('project=sample'),
    undefined,
    { timeout: 35000 },
  );
  const form = page.getByRole('form', { name: 'Link point' });
  const open = async (mark) => {
    await press(button('Precision'));
    await press(button('Link point'));
    if (await form.getByRole('button', { name: 'Choose mark' }).isVisible()) {
      await press(form.getByRole('button', { name: 'Choose mark' }));
    }
    await form.getByLabel('Pattern piece', { exact: true }).selectOption(mark.pieceId);
    await form.getByLabel('Target', { exact: true }).selectOption(mark.id);
  };
  const action = (name) => press(form.getByRole('button', { name, exact: true }));
  const distance = form.getByLabel('Distance on both pieces (mm)');
  const linked = page.locator('[data-point-binding]');
  const viewport = page.locator('svg[data-sheet-viewport]').first();
  const layout = async () =>
    viewport
      .locator('[data-cad-zero-connect-piece]')
      .evaluateAll((nodes) =>
        nodes
          .map((el) => [
            el.getAttribute('data-cad-zero-connect-piece'),
            el.getAttribute('transform'),
          ])
          .sort(),
      );
  const originalLayout = await layout();
  const camera = async () => viewport.getAttribute('data-sheet-camera');
  const right = form.getByLabel('Measure Right front from');
  const left = form.getByLabel('Measure Left front from');
  const tapMark = async (m) => {
    const target = page
      .locator('[data-cad-pattern-mark="' + m.id + '"] [data-landmark-target]')
      .first();
    await target.waitFor({ timeout: 5000 });
    await press(target);
    await right.waitFor({ timeout: 5000 });
    assert.equal(await distance.inputValue(), '80');
  };
  await open(pair[0]);
  await distance.waitFor({ timeout: 5000 });
  assert.equal(await distance.inputValue(), archive ? '100' : '80');
  assert.equal(await linked.count(), 2);
  if (archive) {
    assert.equal(await left.inputValue(), 'end');
    assert.equal(await right.inputValue(), 'start');
    await shot('reopened-pair');
    await action('Cancel');
    await open(pocket);
    assert.equal(await form.getByLabel('Distance (mm)', { exact: true }).inputValue(), '167');
    await shot('reopened');
    console.log(device, 'Reopened pair 100 mm and pocket 167 mm');
    return;
  }
  await action('Cancel');
  const previousCamera = await camera();
  await tapMark(pair[0]);
  assert.equal(await left.inputValue(), 'start');
  assert.equal((await layout()).length, 2);
  const pocketOnTable = viewport.locator('[data-cad-pattern-mark="' + pocket.id + '"]');
  assert.equal(await pocketOnTable.count(), 1);
  assert.equal(await pocketOnTable.getAttribute('tabindex'), null);
  assert.equal(await pocketOnTable.getAttribute('data-pattern-mark-piece-drag'), null);
  const pairedCamera = await camera();
  const box = await viewport.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 54, y + 22, { steps: 6 });
  await page.mouse.up();
  const panned = await camera();
  assert.notEqual(panned, pairedCamera, 'Can pan to inspect a pair');
  await left.selectOption('end');
  await distance.fill('110');
  assert.equal(await camera(), panned);
  await action('Cancel');
  assert.deepEqual(await layout(), originalLayout);
  assert.equal(await camera(), previousCamera);
  assert.equal(await pocketOnTable.getAttribute('tabindex'), '0');
  await tapMark(pair[0]);
  assert.equal(await left.inputValue(), 'start');
  await distance.fill('9999');
  assert(await form.getByRole('button', { name: 'MOVE BOTH' }).isDisabled());
  await distance.fill('100');
  if (touch) await page.setViewportSize(tabletPortrait);
  assert.equal(await linked.count(), 2);
  const follow = async (name) => {
    await press(form.getByRole('button', { name: 'Show ' + name, exact: true }));
    assert.equal(await distance.inputValue(), '100');
    assert.equal(await linked.count(), 2);
    assert.deepEqual(await page.locator('[data-matched-distance] text').allTextContents(), [
      '100 mm',
      '100 mm',
    ]);
    assert(
      (await page.locator('[data-cad-zero-connect-piece-label]').allTextContents()).includes(name),
    );
    assert.equal(await page.locator('[data-canvas-length]').count(), 0);
  };
  assert.equal(await left.locator('option:checked').innerText(), 'From hem');
  assert.equal(await right.locator('option:checked').innerText(), 'From armhole');
  await shot('before-align');
  const readLabels = async () => {
    const frame = await viewport.boundingBox();
    const labels = await page
      .locator('[data-matched-distance] text')
      .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()));
    assert.equal(labels.length, 2);
    for (const rect of labels) {
      assert(
        rect.left >= frame.x &&
          rect.right <= frame.x + frame.width &&
          rect.top >= frame.y &&
          rect.bottom <= frame.y + frame.height,
        JSON.stringify({ frame, rect }),
      );
    }
    return Math.abs(labels[0].y - labels[1].y);
  };
  assert((await readLabels()) > 50, 'Opposite origins should read at different ends');
  await follow('Left front');
  await shot('other-side');
  await left.selectOption('end');
  assert.equal(await left.locator('option:checked').innerText(), 'From armhole');
  await follow('Right front');
  await follow('Right front');
  await shot('pair');
  assert((await readLabels()) < 3, 'Both measurements from the armholes should align');
  assert.equal(await page.locator('[data-binding-original-point]').count(), 2);
  await action('MOVE BOTH');
  await form.waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual(await layout(), originalLayout);
  assert.equal(await camera(), previousCamera);
  if (touch) await page.setViewportSize({ width: 1180, height: 820 });
  await press(button('Undo'));
  await open(pair[1]);
  assert.equal(await distance.inputValue(), '80');
  assert.equal(await left.inputValue(), 'start');
  await action('Cancel');
  await press(button('Redo'));
  await open(pair[1]);
  assert.equal(await distance.inputValue(), '100');
  assert.equal(await left.inputValue(), 'end');
  await action('UNPAIR');
  await form.waitFor({ state: 'hidden', timeout: 5000 });
  await open(pair[0]);
  assert.equal(await distance.count(), 0);
  assert.equal(await form.getByLabel('Distance (mm)', { exact: true }).inputValue(), '100');
  await action('Cancel');
  await press(button('Undo'));
  await open(pair[0]);
  assert.equal(await distance.inputValue(), '100');
  await action('Cancel');
  await open(pocket);
  await form.getByLabel('Distance (mm)', { exact: true }).fill('167');
  await shot('pocket');
  await action('Apply link');
  await form.waitFor({ state: 'hidden', timeout: 5000 });
  const exp = page.getByRole('button', { name: /^export$/i }).first();
  if (!(await exp.isVisible())) await press(button('File actions'));
  await press(exp);
  const menu = page.getByLabel('Shirt export formats', { exact: true });
  await press(menu.getByRole('radio', { name: /^project$/i }));
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 90000 }),
    press(menu.getByRole('button', { name: 'Download ZIP', exact: true })),
  ]);
  const buffer = readFileSync(await download.path());
  const saved = read(buffer);
  assert.deepEqual(saved.placements, snapshot.placements);
  assert.equal(saved.patternMarks.length, marks.length);
  for (const m of marks) {
    const update = saved.patternMarks.find((row) => row.id === m.id);
    for (const key of [
      'internalRecipe',
      'stationPair',
      'selectionGroup',
      'linkedMirror',
      'internalSource',
    ])
      assert.deepEqual(update[key], m[key]);
    if (m.stationPair) {
      assert.equal(update.pointBindings[0].station.value, 100);
      assert.equal(!!update.pointBindings[0].fromEnd, m.pieceId === 'FP_L');
    }
    if (m.id === pocket.id) assert.equal(update.pointBindings[0].station.value, 167);
  }
  console.log(
    device,
    'Undo, redo, linked pair and pocket with dependent stitches saved',
    marks.length,
  );
  return { name: download.suggestedFilename(), mimeType: 'application/zip', buffer };
}

async function checkProjectArchive(page, press, touch, archive) {
  const button = (name) => page.getByRole('button', { name, exact: true }).first();
  const fileActions = () => press(button('File actions'));
  const phone = process.argv.includes('--phone') || smallPhone;
  const studio = page.locator('#lekalo-grade-studio');
  const action = (name) => gradeCommand(studio, press, name);
  const piece = studio.getByLabel('Graded piece', { exact: true });
  const select = studio.getByLabel('Seam pair', { exact: true });
  const form = page.getByRole('dialog', { name: 'Match seam marks' });
  const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
  const shot = async (name) => {
    if (dir)
      await page.screenshot({
        path: join(dir, 'archive-' + name + '.png'),
        animations: 'disabled',
      });
  };
  async function waitForMannequin() {
    const measure = 'measurement-open-reference-display-quality-worker/v1';
    await page.waitForFunction(
      (name) => performance.getEntriesByName(name, 'measure').length > 0,
      measure,
      { timeout: 90000 },
    );
    await page.getByText('Preparing mannequin…', { exact: true }).waitFor({
      state: 'hidden',
      timeout: 90000,
    });
  }
  const webkit = page.context().browser().browserType().name() === 'webkit';
  const verifyNoNetwork = async () => {
    if (!webkit) assert.equal(await page.evaluate(() => navigator.onLine), false);
    const accessible = await page.evaluate(() =>
      fetch(location.href, { cache: 'no-store' }).then(
        () => true,
        () => false,
      ),
    );
    assert.equal(accessible, false, 'Network remained available while reading archived rules');
  };
  if (archive) {
    if (archive.savedVersions) {
      // The WebKit worker may import the mannequin after the page is already idle.
      // On beta a fresh project starts with the model picker. There is
      // no mannequin worker until a model has actually been selected.
      if (webkit && !(await page.locator('[data-lekalo-model-tiles]').isVisible()))
        await waitForMannequin();
      await page.waitForLoadState('networkidle', { timeout: 90000 });
    }
    await fileActions();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      press(button('Open project ZIP')),
    ]);
    const { name, mimeType, buffer } = archive;
    if (archive.savedVersions) {
      // Start with just the loaded application in a fresh browser context.
      // No original project records or live catalogue during ZIP import.
      assert.equal(
        await page.evaluate(() => JSON.stringify(localStorage).includes('Sleeve width')),
        false,
      );
      if (webkit) {
        // Playwright WebKit setOffline also rejects File.arrayBuffer() on local blobs.
        // Block network requests while keeping the browser's file reader available.
        const denyHttp = (route) => {
          const request = route.request();
          console.log('Blocked', request.resourceType(), new URL(request.url()).pathname);
          return route.abort('connectionfailed');
        };
        await page.context().route(/^https?:/, denyHttp);
        await page.route(/^https?:/, denyHttp);
        console.log('HTTP(S) blocked before selecting project ZIP');
      } else {
        await page.context().setOffline(true);
        await page.waitForFunction(() => !navigator.onLine);
        console.log('Offline before selecting project ZIP');
      }
      await verifyNoNetwork();
      page.on('pageerror', (err) =>
        console.log('Archive exception', err.message, err.stack?.slice(0, 360)),
      );
    }
    await chooser.setFiles({ name, mimeType, buffer });
    console.log('Selected downloaded project in a new browser context');
  } else {
    const file = process.env.LEKALO_SHIRT_TEST_DXF;
    assert(file && /\.dxf$/i.test(file));
    await page
      .locator('input[accept=".dxf,.rul"]')
      .setInputFiles([file, file.replace(/\.dxf$/i, '.rul')]);
  }
  await page.waitForFunction(
    () => !!history.state?.lekaloSourceId && !location.search.includes('project=sample'),
    undefined,
    { timeout: 90000 },
  );
  const fromL = process.argv.includes('--archive-from-size');
  async function downloadProject() {
    const exp = page.getByRole('button', { name: /^export$/i }).first();
    if (!(await exp.isVisible())) await fileActions();
    await press(exp);
    const menu = page.getByLabel('Shirt export formats', { exact: true });
    await press(menu.getByRole('radio', { name: /^project$/i }));
    const download = menu.getByRole('button', { name: 'Download ZIP', exact: true });
    await download.waitFor();
    await shot('download');
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 90000 }),
      press(download),
    ]);
    assert.equal(await file.failure(), null);
    const name = file.suggestedFilename();
    assert.equal(name, fromL ? 'lekalo-shirt-L.zip' : 'lekalo-shirt-M.zip');
    const buffer = readFileSync(await file.path());
    console.log('Downloaded', name, buffer.length, 'bytes');
    return { name, buffer, mimeType: 'application/zip' };
  }
  async function checkDeskSize(size) {
    const file = button('File actions');
    const label = file.locator('[data-current-pattern-size]');
    await label.waitFor();
    assert.equal(await label.getAttribute('data-current-pattern-size'), size);
    assert((await file.getAttribute('title')).endsWith(' · ' + size));
    const metrics = await label.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const button = node.closest('button');
      const parent = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return [
        node.scrollWidth - node.clientWidth,
        box.left - parent.left,
        parent.right - box.right,
        button.contains(hit),
      ];
    });
    console.log('File action size', size, metrics);
    assert(
      metrics[0] <= 1 && metrics[1] >= 0 && metrics[2] >= 0 && metrics[3],
      'Current pattern size obscured in the header',
    );
  }
  const sourceId = () => page.evaluate(() => history.state.lekaloSourceId);
  const resume = await sourceId();
  if (archive && fromL) {
    // The exported document must resume on L before Grading explicitly
    // opens its M rule owner and creates a new local document handle.
    const deskL = page.getByText(/ · L$/).first();
    await deskL.waitFor({ timeout: 60000 });
    await page.reload({ waitUntil: 'commit' });
    if (phone) await openPhoneTable(page);
    await deskL.waitFor({ timeout: 60000 });
    assert.equal(await sourceId(), resume);
    await checkDeskSize('L');
    console.log('Resumed archived fitting size L before returning to grading');
  }
  const enter = async () => {
    await page
      .getByRole('button', {
        name: process.argv.includes('--profile-grading') ? 'Grading' : 'Size range',
        exact: true,
      })
      .waitFor({ state: 'attached', timeout: 90000 });
    await press(button('Grading'));
    await piece.waitFor({ timeout: 30000 });
  };
  const pickSeam = async (id, name, size) => {
    await piece.selectOption(id);
    await press(studio.locator('.grade-check button'));
    const opt = select.locator('option').filter({ hasText: name });
    await select.selectOption(await opt.getAttribute('value'));
    await studio.getByLabel('Seam size', { exact: true }).selectOption(size);
    return studio.locator('[data-grade-pair="' + size + '"]');
  };
  const chest = async (apply, tag) => {
    await piece.selectOption('FP_R');
    await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
    await editGrade(studio, press);
    await action('More tools');
    await action('MEASUREMENTS');
    await studio.getByLabel('Garment measurement').selectOption('pom:shirt-pom-half-chest');
    await action('Adjust half chest · L only');
    const sheet = page.locator('#lekalo-size-range');
    await sheet.getByLabel('Half chest result').waitFor({ timeout: 120000 });
    await press(button('Width distribution'));
    const report = sheet.getByRole('region', { name: 'Chest breakdown L' });
    if (apply) {
      await sheet.getByLabel('Half chest change (mm)').fill('10,0');
      await sheet.getByLabel('Front share (%)').fill('60');
      await press(button('Preview changes'));
      await button('Apply to L').waitFor({ timeout: 90000 });
    }
    const numbers = await report.innerText();
    console.log(tag, numbers.split('Half the sum')[0]);
    assert(numbers.includes('631.64 mm'));
    if (apply) assert((await sheet.getByLabel('Half chest result').innerText()).includes('621.64'));
    for (const mm of ['302.25', '658.78']) assert(numbers.includes(mm));
    await shot(tag + '-chest');
    await press(button(apply ? 'Apply to L' : 'Back to grading'));
    await piece.waitFor({ timeout: 90000 });
  };
  const matched = async (apply, tag) => {
    const row = await pickSeam('SL_R', 'Right armhole 2', 'S');
    if (apply) {
      await row
        .getByText(/Right sleeve · 2 notches.*Back yoke · no matching notch/)
        .waitFor({ timeout: 90000 });
      await action('Review seam marks');
      await form.getByLabel('Distance Back yoke in mm').fill('3');
      await press(form.getByRole('button', { name: 'APPLY MATCHES' }));
    }
    await row.getByText('Notches checked for S').waitFor({ timeout: 90000 });
    await action('Review seam marks');
    assert.match(await form.innerText(), /Right sleeve 2\.22 mm ↔ Back yoke 3 mm/);
    await shot(tag + '-pair');
    await press(form.getByRole('button', { name: 'CANCEL' }));
    await action('WALK');
    const sections = studio.getByLabel('Walk section');
    assert.equal(await sections.locator('option').count(), 2);
    await action('‹ SEAM PAIRS');
    console.log(tag, 'S manual match 2.22 to 3 mm and Walk restored');
    if (touch && tag === 'saved') {
      const viewport = page.viewportSize();
      await page.setViewportSize(phone ? phoneLandscape : tabletPortrait);
      for (const size of ['XL', 'XS', 'S']) {
        const menu = studio.getByLabel('Seam size', { exact: true });
        await menu.selectOption(size);
        const result = studio.locator('[data-grade-pair="' + size + '"]');
        await result.waitFor();
        assert.equal(await menu.inputValue(), size);
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        const box = await result.evaluate((el) => {
          const frame = el.parentElement.getBoundingClientRect();
          const item = el.getBoundingClientRect();
          const button = el.querySelector('button');
          const control = button.getBoundingClientRect();
          // The scrollport can itself be clipped by the footer on a short screen.
          const reachable = [...el.querySelectorAll('button')].every((target) => {
            const rect = target.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            return [rect.top + 2, rect.bottom - 2].every((y) =>
              target.contains(document.elementFromPoint(x, y)),
            );
          });
          return [
            reachable ? 0 : -2,
            control.left - frame.left,
            frame.right - control.right,
            control.top - frame.top,
            frame.bottom - control.bottom,
            item.width <= frame.width ? frame.right - item.right : 0,
          ];
        });
        console.log('Selected size in seam review', size, box);
        await shot('selected-' + size);
        assert(
          box.every((x) => x >= -1),
          'Active seam row outside viewport ' + size,
        );
      }
      await action('WALK');
      assert.equal(await sections.locator('option').count(), 2);
      await action('‹ SEAM PAIRS');
      await page.setViewportSize(viewport);
      await row.getByText('Notches checked for S').waitFor();
    }
  };
  const warmProfile =
    process.argv.includes('--profile-grading') && process.argv.includes('--profile-ready');
  if (warmProfile || (archive && process.argv.includes('--reload-after-mannequin'))) {
    // networkidle can be reached before the imported mannequin starts to load.
    // Wait for a completed background evaluation, leaving fast reload tested separately.
    assert(!process.argv.includes('--reload-early'));
    await button('Grading').waitFor({ state: 'visible', timeout: 90000 });
    await waitForMannequin();
    console.log(
      touch ? 'ipad' : 'desktop',
      'mannequin worker completed before',
      warmProfile ? 'profile' : 'project reload',
    );
  }
  await enter();
  let expected;
  if (process.argv.includes('--frame-history')) {
    if (process.argv.includes('--profile-grading')) {
      const { profileGrading } = await import('./lekalo-grading-profile.mjs');
      await profileGrading({ page, studio, piece, press, touch, action, editGrade, distProfile });
      return;
    }
    if (process.argv.includes('--panel-entry')) {
      const degrees = process.argv.includes('--tilt-sleeve') ? 27.5 : 0;
      if (degrees) {
        await page.evaluate((angle) => window.gradeFrame.rotateSleeve(angle), degrees);
        await page.waitForFunction(
          (angle) => window.gradeFrame.arrangement().layout.some((p) => p[2] === angle),
          degrees,
        );
      }
      await piece.selectOption('SL_R');
      const landscape = page.viewportSize();
      if (touch && process.argv.includes('--split-tablet'))
        await page.setViewportSize(tabletPortrait);
      await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
      await editGrade(studio, press);
      await action('STACK');
      await studio.getByLabel('Stack anchor', { exact: true }).selectOption('P1');
      if (process.argv.includes('--panel-motion')) {
        await studio.getByLabel('Second point', { exact: true }).selectOption('P100');
        await action('ALIGN');
        await action('RULES');
        await checkPanelMotion({ page, studio, action, press, touch, degrees, shot });
        return;
      }
      await action('XY');
      await press(studio.locator('.grade-focus'));
      await action('P481');
      await action('RULES');
      const field = studio.getByLabel('P481 L X base mm', { exact: true });
      await field.waitFor({ timeout: 5000 });
      const camera = () =>
        page.locator('svg[data-sheet-viewport]').first().getAttribute('data-sheet-camera');
      const records = () => page.evaluate(() => window.gradeFrame.read('SL_R').saved);
      const sleeve = () =>
        studio.locator('[data-grade-overlay="sheet"] [data-grade-size="L"]').getAttribute('points');
      const before = await records();
      const outline = await sleeve();
      if (process.argv.includes('--panel-across')) {
        await checkAcrossSleeves({ page, studio, press, action, records, shot, camera, touch });
        return;
      }
      if (process.argv.includes('--panel-shared')) {
        const savedVersions = async () => ({
          catalog: JSON.parse((await records())[2]).grading.library,
          sleeves: await page.evaluate(() =>
            ['SL_R', 'SL_L'].map((id) => window.gradeFrame.sleeveCut(id)),
          ),
        });
        if (archive?.savedVersions) {
          assert.deepEqual(await savedVersions(), archive.savedVersions);
          await press(studio.locator('.grade-scope'));
          await press(studio.getByRole('radio', { name: 'VIEW', exact: true }));
          await action('Rule library');
          const library = studio.locator('[data-grade-library]');
          assert.equal(await library.getByLabel('Rule version', { exact: true }).inputValue(), '2');
          const details = await library.textContent();
          const anchor = studio.locator('[data-grade-overlay="sheet"] [data-grade-label="P1"]');
          await anchor.waitFor({ state: 'visible' });
          const clear = await anchor.evaluate((el) => {
            const label = el.getBoundingClientRect();
            const zoom = document.querySelector('#lekalo-grade-studio .grade-zoom').getBoundingClientRect();
            return Math.max(zoom.left - label.right, zoom.top - label.bottom);
          });
          console.log('Stack label clearance from zoom control', clear, 'px');
          assert(clear >= 2, 'Stack label covered by zoom control');
          for (const pieceName of ['Right sleeve', 'Left sleeve'])
            assert(details.includes(pieceName + ' · P481 · LINK v2'), details);
          assert.match(details, /Left sleeve[\s\S]*LOCAL S/);
          await shot('reopened-links');
          await action('COMPARE');
          const compare = library.locator('[data-rule-versions]');
          assert.match(await compare.locator('[data-version-size="S"]').innerText(), /DOWN 1 mm/);
          assert.match(
            await compare.locator('[data-version-size="L"]').innerText(),
            /RIGHT 0.5 mm/,
          );
          await shot('reopened-versions');
          await action('BACK');
          await action('CLOSE');
          assert.deepEqual(await savedVersions(), archive.savedVersions);
          await verifyNoNetwork();
          console.log(
            'Offline ZIP restored both saved versions, links, local S and both sleeve contours',
          );
          return;
        }
        await checkSharedSleeves({
          page,
          studio,
          press,
          action,
          records,
          shot,
          piece,
          camera,
          touch,
        });
        if (process.argv.includes('--version-archive')) {
          const snapshot = await savedVersions();
          assert.equal(snapshot.catalog.rules[0].versions.length, 2);
          assert.equal(snapshot.catalog.assignments.length, 2);
          await action('‹ GRADING');
          await studio.waitFor({ state: 'hidden', timeout: 60000 });
          await checkDeskSize('M');
          return { ...(await downloadProject()), savedVersions: snapshot };
        }
        return;
      }
      if (process.argv.includes('--panel-paste')) {
        await checkPanelPaste({ page, studio, press, action, records, touch, shot, piece });
        return;
      }
      if (process.argv.includes('--panel-keys')) {
        await checkPanelKeys({ page, studio, action, records, touch, shot });
        return;
      }
      if (process.argv.includes('--panel-gestures')) {
        await checkPenInterruptions({ page, studio, field, action, records });
        await checkTouchInterruptions(
          page,
          studio.locator('[data-grade-overlay="sheet"] [data-grade-point="P481"]'),
          field,
        );
        assert.deepEqual(await records(), before);
        return;
      }
      const initial = await field.inputValue();
      const value = String(Number(initial) + 0.5).replace('.', ',');
      const focus = () =>
        field.evaluate((n) => [n === document.activeElement, n.selectionStart, n.selectionEnd]);
      await field.fill(value);
      await field.evaluate((n) => n.setSelectionRange(1, 2));
      const screen = await camera();
      const visibleLabels = async () => {
        const sheet = studio.locator('[data-grade-overlay="sheet"]');
        const labels = await sheet.locator('[data-grade-label]').evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const canvas = node.closest('svg[data-sheet-viewport]').getBoundingClientRect();
            const clearance = Math.min(
              box.left - canvas.left,
              canvas.right - box.right,
              box.top - canvas.top,
              canvas.bottom - box.bottom,
            );
            const label = node.getScreenCTM();
            const owner = node.parentElement.getScreenCTM();
            const angle = (m) => (Math.atan2(m.b, m.a) * 180) / Math.PI;
            return [node.dataset.gradeLabel, clearance, angle(label), angle(owner)];
          }),
        );
        assert.deepEqual(labels.map(([name]) => name).sort(), ['P1', 'P481']);
        for (const [name, clearance, angle, parent] of labels) {
          assert(clearance >= 0, name + ' clipped by ' + -clearance + 'px');
          assert(
            Math.abs(angle) < 0.001 && Math.abs(parent + degrees) < 0.001,
            name + ' label angle ' + angle + ' on piece ' + parent,
          );
        }
      };
      const preview = await sleeve();
      assert.notEqual(outline, preview);
      console.log('Stack P1 · P481', initial, value, screen, await focus(), 'piece angle', degrees);
      let lens = true,
        rules = true;
      for (const ctrl of ['LENS', 'RULES', 'LENS', 'RULES', 'RULES', 'LENS', 'RULES', 'LENS']) {
        await action(ctrl);
        if (ctrl === 'LENS') lens = !lens;
        else rules = !rules;
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        await shot('panel-' + Number(lens) + Number(rules));
        await visibleLabels();
        console.log(ctrl, 'Lens', lens, 'Rules', rules, await camera());
        assert.deepEqual(await records(), before, 'View change wrote to grading');
        assert.equal(await studio.getAttribute('data-lens'), String(lens));
        assert.equal(await studio.getAttribute('data-rules'), String(rules));
        assert.equal(await field.inputValue({ timeout: 2500 }), value);
        assert.deepEqual(await focus(), [true, 1, 2]);
        assert.equal(await sleeve(), preview);
        assert.equal(await camera(), screen);
        assert.equal(
          await studio.getByRole('button', { name: 'STACK XY P1', exact: true }).count(),
          1,
        );
        assert.equal(
          await studio.getByRole('button', { name: 'SIZES · L', exact: true }).count(),
          1,
        );
      }
      await field.press('Escape');
      assert.equal(await sleeve(), outline);
      assert.deepEqual(await records(), before);
      console.log(
        'Both panel cycles with decimal selection, locked Stack pivot and preview passed',
      );
      await press(studio.getByRole('radio', { name: 'STEP', exact: true }));
      const step = studio.getByLabel('P481 L Y step mm', { exact: true });
      const original = await step.inputValue();
      await step.fill('-0,');
      await step.evaluate((n) => n.setSelectionRange(3, 3));
      const frame = () =>
        page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
      const checkStep = async () => {
        await frame();
        assert.equal(await step.inputValue({ timeout: 3000 }), '-0,');
        assert.deepEqual(
          await step.evaluate((n) => [
            n === document.activeElement,
            n.selectionStart,
            n.selectionEnd,
          ]),
          [true, 3, 3],
        );
        assert.equal(await camera(), screen);
        assert.deepEqual(await records(), before);
        assert.equal(await sleeve(), outline);
      };
      await checkStep();
      const divider = studio.getByRole('separator', {
        name: touch ? 'Resize Rules height' : 'Resize grading sidebar',
      });
      const resize = async (cancel) => {
        const box = await divider.boundingBox();
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        const old = Number(await divider.getAttribute('aria-valuenow'));
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - (touch ? 0 : 35), y - (touch ? 35 : 0), { steps: 4 });
        await frame();
        assert(Number(await divider.getAttribute('aria-valuenow')) > old);
        if (cancel) await page.keyboard.press('Escape');
        await page.mouse.up();
        await checkStep();
        assert.equal(Number(await divider.getAttribute('aria-valuenow')), cancel ? old : old + 35);
      };
      await resize(true);
      await resize(false);
      await action('RULES');
      await checkStep();
      if (touch) await page.setViewportSize(tabletPortrait);
      await checkStep();
      await shot('panel-entry-step');
      await visibleLabels();
      await action('LENS');
      await checkStep();
      await action('RULES');
      await checkStep();
      await action('LENS');
      if (touch) await page.setViewportSize(landscape);
      await checkStep();
      await page.keyboard.type('5');
      assert.equal(await step.inputValue(), '-0,5');
      await step.press('Enter');
      const pending = studio.locator('[data-grade-point-review]');
      await pending.waitFor({ timeout: 4000 });
      assert.deepEqual(await records(), before);
      await action('APPLY');
      await pending.waitFor({ state: 'hidden', timeout: 4500 });
      const after = await records();
      assert.notDeepEqual(after, before);
      assert.equal(Number(await step.inputValue()), -0.5);
      await action('Undo grading');
      assert.deepEqual(await records(), before);
      assert.equal(await step.inputValue(), original);
      await action('Redo grading');
      assert.deepEqual(await records(), after);
      console.log(
        'Step Y, resize and Escape, -0, then 5, confirmation, single Undo and Redo passed',
      );
      if (touch) {
        await step.tap();
        const keypad = studio.locator('.grade-keypad');
        const tap = (key) => keypad.getByRole('button', { name: key, exact: true }).tap();
        for (const key of ['0', '±', '.']) await tap(key);
        await page.setViewportSize(tabletPortrait);
        const pad = keypad.getByLabel('Grade value in millimetres');
        assert.equal(await pad.inputValue(), '-0.');
        assert(await keypad.getByRole('button', { name: /APPLY|PREVIEW/ }).isDisabled());
        await tap('4');
        assert.equal(await pad.inputValue(), '-0.4');
        await tap('CANCEL');
        assert.deepEqual(await records(), after);
        assert.equal(Number(await step.inputValue()), -0.5);
        assert.equal(await studio.getAttribute('data-rules'), 'true');
        assert.equal(await studio.getAttribute('data-lens'), 'true');
        console.log('Touch keypad partial decimal, rotation, cancel and panel restoration passed');
      }
      return;
    }
    if (process.argv.includes('--fit-links')) {
      await page.evaluate(() => window.gradeFrame.manual());
      await piece.selectOption('neck-manual', { timeout: 5000 });
      await editGrade(studio, press);
      await action('LAYERS');
      await action('PIECES');
      const selected = studio.locator('.grade-link-tree [aria-pressed=true]');
      await selected.waitFor({ timeout: 5000 });
      const active = await selected.locator('..').innerText();
      console.log('Facing tree', active);
      assert.match(active, /Manual facing/);
      assert.match(active, /Right front/i);
      assert.equal(await studio.getByLabel('Show with', { exact: true }).inputValue(), 'FP_R');
      assert.equal(await studio.getByLabel('Leading piece').count(), 0);
      assert.equal(await studio.getByLabel('Facing width (mm)', { exact: true }).count(), 0);
      await shot('fit-linked-facing');
      if (touch) {
        await page.setViewportSize(tabletPortrait);
        await selected.scrollIntoViewIfNeeded();
        await shot('fit-linked-facing-portrait');
      }
      assert(await selected.isVisible());
      const savedDrawing = () =>
        page.evaluate(() => ({
          records: window.gradeFrame.read('SL_R').saved,
          arrangement: window.gradeFrame.arrangement(),
        }));
      const beforePair = await savedDrawing();
      assert(beforePair.arrangement.layout.length > 2);
      await action('SHOW PAIR');
      await selected.waitFor({ state: 'hidden', timeout: 3000 });
      assert.equal(await studio.getAttribute('data-isolate'), 'pair');
      const partner = studio.locator(
        '[data-cad-zero-connect-piece="FP_R"]:has([data-grade-context="pair"])',
      );
      await partner.waitFor({ state: 'visible', timeout: 4000 });
      assert.equal(await partner.evaluate((el) => getComputedStyle(el).opacity), '1');
      assert.equal(
        await partner.locator('[data-cad-zero-connect-piece-label]').textContent(),
        'Right front',
      );
      assert.equal(await studio.getAttribute('data-lens'), 'false');
      await shot('fit-linked-pair');
      const facing = studio.locator('[data-grade-overlay="sheet"] [data-grade-size="M"]').first();
      const first = await facing.boundingBox();
      const second = await partner.boundingBox();
      assert(first && second && first.x + first.width < second.x);
      assert(first.y + first.height > second.y && first.y < second.y + second.height);
      assert.deepEqual(await savedDrawing(), beforePair);
      await piece.selectOption('FP_R', { timeout: 5000 });
      await partner.waitFor({ state: 'hidden', timeout: 4000 });
      assert.equal(await studio.getAttribute('data-isolate'), 'piece');
      assert.deepEqual(await savedDrawing(), beforePair);
      await shot('fit-linked-return');
      return;
    }
    expected = await checkFrameHistory({
      page,
      press,
      touch,
      archive,
      enter,
      shot,
      studio,
      piece,
      action,
    });
    if (archive) return;
    if (process.argv.includes('--backup-grade') || process.argv.includes('--rescue-grade')) {
      const { key, raw } = await page.evaluate(() => {
        const saved = window.gradeFrame.read('SL_R').saved[2];
        return {
          key: Object.keys(localStorage).find((k) => localStorage.getItem(k) === saved),
          raw: saved,
        };
      });
      assert(key && raw);
      const { grading, ...legacy } = JSON.parse(raw);
      assert(grading?.sheets?.length);
      const other = await page.context().newPage();
      const modal = page.getByRole('dialog', { name: /pattern changed in another tab/i });
      const otherValue = JSON.stringify(legacy);
      const write = (value) => other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
      try {
        await other.goto(new URL('/@vite/client', page.url()).href);
        await page.bringToFront();
        if (process.argv.includes('--backup-grade')) {
          const url = new URL('?project=sample', page.url()).href;
          const { unzipSync, strFromU8 } = await import('fflate');
          await page.locator('[data-grade-backup="idle"]').waitFor({ timeout: 20000 });
          await page.waitForFunction(
            async (raw) => {
              const { listGradeBackups, readGradeBackup } = await import(
                '/src/components/managers/lekalo/grading/backup.ts'
              );
              const { readShirtProjectArchive } = await import(
                '/src/components/managers/lekalo/export-project.ts'
              );
              const [row] = await listGradeBackups();
              if (!row) return false;
              try {
                const result = await readShirtProjectArchive(await readGradeBackup(row.id));
                return (
                  JSON.stringify(result.editable.geometry.grading) ===
                  JSON.stringify(JSON.parse(raw).grading)
                );
              } catch {
                return false;
              }
            },
            raw,
            { timeout: 20000, polling: 350 },
          );
          await page.close();
          await write(otherValue);
          await other.goto(url, { waitUntil: 'commit' });
          const action = (name) => other.getByRole('button', { name, exact: true }).first();
          await action('File actions').waitFor({ timeout: 90000 });
          await press(action('File actions'));
          await press(action('grading backups'));
          const list = other.getByRole('dialog', { name: /grading backups/i });
          const download = list.getByRole('button', { name: /download zip/i });
          await download.waitFor();
          assert.equal(await download.count(), 1);
          if (touch) {
            await other.setViewportSize(tabletPortrait);
            await download.waitFor();
            console.log('Rotated with backups open', other.viewportSize());
          }
          assert(await list.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (dir)
            await other.screenshot({
              path: join(dir, 'archive-backups.png'),
              animations: 'disabled',
            });
          const [zip] = await Promise.all([other.waitForEvent('download'), press(download)]);
          const name = zip.suggestedFilename();
          const buffer = readFileSync(await zip.path());
          const entries = unzipSync(new Uint8Array(buffer));
          assert(!entries['patterns/current.dxf']);
          assert(entries['source/grade.rul']?.byteLength);
          if (process.argv.includes('--backup-peer')) {
            const { rows } = JSON.parse(strFromU8(entries['project.json'])).editable.sizeRange;
            assert.equal(rows.find((r) => r.size === 'L').cut.darts[0].id, 'waist-L');
            assert.deepEqual(rows.find((r) => r.size === 'S').cut.fasteners, []);
            const xs = rows.find((r) => r.size === 'XS').cut.geometry;
            assert.equal(xs.fitLandmarks[0].task, 'waist');
            assert.equal(xs.pieces[0].facingOf, 'FP_R');
          }
          assert.deepEqual(
            JSON.parse(strFromU8(entries['project.json'])).editable.geometry.grading,
            grading,
          );
          await press(list.getByRole('button', { name: /open copy/i }));
          await list.waitFor({ state: 'hidden', timeout: 45000 });
          await other.waitForFunction(
            () => !!history.state?.lekaloSourceId && !location.search.includes('project=sample'),
          );
          assert.equal(await other.evaluate((k) => localStorage.getItem(k), key), otherValue);
          assert(
            await other.evaluate(
              ([k, raw]) =>
                Object.keys(localStorage).some(
                  (other) =>
                    other !== k &&
                    other.includes('shirt-workspace-pieces') &&
                    JSON.stringify(JSON.parse(localStorage.getItem(other)).grading) ===
                      JSON.stringify(JSON.parse(raw).grading),
                ),
              [key, raw],
            ),
          );
          console.log(
            'Closed grading tab, overwrote original with older contour, downloaded ZIP and opened a separate editable copy. Original remained unchanged.',
            buffer.length,
          );
          const checks = await other.evaluate(async () => {
            const { listGradeBackups, readGradeBackup, writeGradeBackup } = await import(
              '/src/components/managers/lekalo/grading/backup.ts'
            );
            const [original] = await listGradeBackups();
            const file = await readGradeBackup(original.id);
            const write = (n, key, id = crypto.randomUUID()) =>
              writeGradeBackup({ ...original, saved: original.saved + n, key, id }, file);
            const missing = (id) =>
              readGradeBackup(id).then(
                () => false,
                () => true,
              );
            await write(-1, original.key);
            const olderIgnored = (await listGradeBackups())[0].id === original.id;
            const superseded = await writeGradeBackup(
              { ...original, saved: original.saved + 8, id: crypto.randomUUID() },
              file,
              () => false,
            ).then(
              () => false,
              () => true,
            );
            await write(1, 'another copy');
            const [second] = await listGradeBackups();
            const aborted = await write(2, original.key, second.id).then(
              () => false,
              () => true,
            );
            const preserved = (await readGradeBackup(original.id)).size === file.size;
            await write(3, original.key);
            const staleRejected = await missing(original.id);
            for (const n of [4, 5, 6, 7]) await write(n, 'copy ' + n);
            return {
              olderIgnored,
              superseded,
              aborted,
              preserved,
              staleRejected,
              retired: await missing(second.id),
              recent: (await listGradeBackups()).map((row) => row.saved - original.saved),
            };
          });
          assert.deepEqual(checks, {
            olderIgnored: true,
            superseded: true,
            aborted: true,
            preserved: true,
            staleRejected: true,
            retired: true,
            recent: [7, 6, 5, 4, 3],
          });
          console.log(
            'Verified failed transaction rollback, stale selection, out-of-order saves and retention of five latest copies.',
          );
          return { name, mimeType: 'application/zip', buffer, expected };
        }
        await write(otherValue);
        await modal.waitFor({ timeout: 8000 });
        await press(modal.getByRole('button', { name: /stay here/i }));
        await modal.waitFor({ state: 'hidden', timeout: 5000 });
        await press(studio.getByRole('button', { name: 'More tools' }));
        await press(studio.getByRole('button', { name: /save this tab.s grading/i }));
        await modal.waitFor({ timeout: 8000 });
        await write(raw);
        await modal.waitFor({ state: 'hidden', timeout: 8000 });
        const field = studio.getByLabel('P481 M X base mm', { exact: true });
        if (touch) {
          await field.tap();
          await action('9');
        } else {
          await field.fill('9');
          await field.press('Enter');
        }
        const preview = touch
          ? studio.getByRole('button', { name: '9', exact: true })
          : studio.locator('[data-fitting="false"]');
        await preview.waitFor({ timeout: 5000 });
        const draftValue = touch ? studio.getByLabel('Grade value in millimetres') : field;
        assert.equal(Number(await draftValue.inputValue()), 9);
        console.log('Unapplied grade preview', await preview.innerText());
        await write(otherValue);
        await modal.waitFor({ timeout: 8000 });
        if (touch) await page.setViewportSize(tabletPortrait);
        if (!touch) {
          await page.keyboard.press('Escape');
          await modal.waitFor({ state: 'hidden', timeout: 5000 });
          assert(await preview.isVisible());
          await write(raw);
          await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, raw]);
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          await write(otherValue);
          await modal.waitFor({ timeout: 8000 });
        }
        await shot('rescue');
        const download = modal.getByRole('button', { name: /download copy/i });
        const [file] = await Promise.all([
          page.waitForEvent('download', { timeout: 90000 }),
          press(download),
        ]);
        assert.equal(await file.failure(), null);
        const name = file.suggestedFilename();
        assert.equal(name, 'lekalo-shirt-M-copy.zip');
        const buffer = readFileSync(await file.path());
        const { unzipSync, strFromU8 } = await import('fflate');
        const entries = unzipSync(new Uint8Array(buffer));
        const project = JSON.parse(strFromU8(entries['project.json']));
        assert.deepEqual(project.editable.geometry.grading, grading);
        assert(entries['source/grade.rul']?.byteLength);
        assert.equal(await other.evaluate((k) => localStorage.getItem(k), key), otherValue);
        await modal.waitFor({ state: 'hidden', timeout: 5000 });
        assert(await preview.isVisible());
        assert.equal(Number(await draftValue.inputValue()), 9);
        await shot('rescue-retained');
        console.log(
          'Other tab retained its contour. Copied',
          name,
          buffer.length,
          'bytes, all applied grading rules and RUL',
        );
        return { name, mimeType: 'application/zip', buffer, expected };
      } finally {
        await other.close();
      }
    }
  }
  if (!archive) {
    if (!expected) {
      await chest(true, 'saved');
      await matched(true, 'saved');
      await action('GRADING');
    }
    await action('‹ GRADING');
    await studio.waitFor({ state: 'hidden', timeout: 60000 });
    // A screenshot forces a repaint in WebKit. Verify the header first.
    await button('File actions').waitFor();
    await checkDeskSize('M');
    console.log('Document bar restored on leaving grading');
    if (fromL) {
      if (phone) await press(button('Pattern tools and panels'));
      if (touch) await press(page.getByRole('button', { name: /^design tools$/i }));
      await press(page.getByRole('radio', { name: /^specs$/i }));
      const chooser = page.getByRole('combobox', { name: /^(pattern )?size$/i });
      await press(chooser);
      await press(page.getByRole('option', { name: 'L', exact: true }));
      await page.getByText(/ · L$/).first().waitFor({ timeout: 60000 });
      console.log('Opened L on the cutting table');
      if (await button('Close Design tools').isVisible()) await press(button('Close Design tools'));
      await checkDeskSize('L');
      await shot('desk-L');
    }
    const { name, buffer } = await downloadProject();
    if (expected) {
      const { unzipSync } = await import('fflate');
      const drawing = unzipSync(new Uint8Array(buffer), {
        filter: (entry) => entry.name === 'patterns/current.dxf',
      })['patterns/current.dxf'];
      assert(drawing?.byteLength);
      // Re-read the actual DXF as a separate pattern. A valid project.json alone
      // would hide a missing leg, a lost label or a shifted drill in the DXF.
      const pieces = await page.evaluate(
        (bytes) => window.gradeFrame.importDrawing(bytes),
        Array.from(drawing),
      );
      const darts = pieces.flatMap((p) =>
        p.internal
          .filter((m) => m.label === 'draft-cad:fish-eye')
          .map((line) => ({ line, drills: p.drills })),
      );
      assert.equal(darts.length, 1);
      const { line, drills } = darts[0];
      const { left, right, drills: original } = expected.projected;
      const path = [...left, ...right.slice(1, -1).reverse()];
      assert.equal(line.closed, true);
      assert.equal(line.pts.length, path.length);
      const dx = line.pts[0].x - path[0].x,
        dy = line.pts[0].y - path[0].y;
      const same = (a, b) => Math.hypot(a.x + dx - b.x, a.y + dy - b.y) < 0.001;
      for (const [i, p] of path.entries())
        assert(same(p, line.pts[i]), 'DXF changed dart vertex ' + i);
      for (const p of original)
        assert(
          drills.some(({ at }) => same(p, at)),
          'DXF changed dart drill',
        );
      console.log(
        'Re-imported current.dxf. Closed dart label, 48 vertices and all three drills within 0.001 mm after sheet translation',
        dx,
        dy,
      );
    }
    return { name, mimeType: 'application/zip', buffer, expected };
  }
  const gradingResume = await sourceId();
  if (fromL) assert.notEqual(gradingResume, resume);
  else assert.equal(gradingResume, resume);
  for (const tag of ['reopened', 'reloaded']) {
    if (tag === 'reloaded') {
      await page.reload({ waitUntil: 'commit' });
      if (phone) await openPhoneTable(page);
      await enter();
      assert.equal(await sourceId(), gradingResume);
    }
    await chest(false, tag);
    await matched(false, tag);
    await action('GRADING');
    const folded = await pickSeam('BP_1', 'Back yoke', 'S');
    await folded.waitFor();
    console.log(tag, 'Back yoke', await folded.innerText());
    await folded.getByText(/50\.21 mm in pleat/).waitFor({ timeout: 90000 });
    await shot(tag + '-fold');
    await action('WALK');
    assert.deepEqual(await studio.getByLabel('Walk section').locator('option').allTextContents(), [
      'Start → Pleat 1',
      'Pleat 1 → End',
    ]);
    console.log(tag, 'S fold and both wings restored');
    await action('‹ SEAM PAIRS');
    await action('GRADING');
    await action('‹ GRADING');
  }
  console.log('Verified real project ZIP and local reload', touch ? 'touch' : 'desktop');
}

async function checkSourceFit(page, press, touch) {
  const file = process.env.LEKALO_SHIRT_TEST_DXF;
  assert(file && /\.dxf$/i.test(file), 'Set LEKALO_SHIRT_TEST_DXF to the verified DXF + RUL pair');
  const phone = process.argv.includes('--phone') || smallPhone;
  const device = phone ? 'phone' : touch ? 'ipad' : 'desktop';
  const rotate = async (turned) => {
    const viewport = phone
      ? turned
        ? phoneLandscape
        : phonePortrait
      : turned
        ? tabletPortrait
        : { width: 1180, height: 820 };
    await page.setViewportSize(viewport);
    await page.waitForFunction(
      ({ width, height }) => innerHeight === height && innerWidth === width,
      viewport,
    );
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    console.log('Rotated to', viewport);
  };
  const capture = async (tag) => {
    const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-source-' + tag + '-' + device + '.png'),
        animations: 'disabled',
      });
  };
  await page
    .locator('input[accept=".dxf,.rul"]')
    .setInputFiles([file, file.replace(/\.dxf$/i, '.rul')]);
  const shortCut = process.argv.includes('--short-cut');
  await (
    shortCut
      ? page.locator('[data-cad-zero-connect-piece="FL_2"]').first()
      : page.getByRole('button', { name: 'Size range', exact: true })
  ).waitFor({ state: 'attached', timeout: shortCut ? 15000 : 90000 });
  if (process.argv.includes('--range-batch')) {
    const sheet = page.locator('#lekalo-size-range');
    const button = (name) => sheet.getByRole('button', { name, exact: true });
    const range = page.getByRole('button', { name: 'Size range', exact: true });
    const snapshot = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries(localStorage).filter(([k]) =>
            /lekalo:(shirt-(workspace-pieces|pieces|size-range|poms|pattern-marks|seams|fasteners)|grade-range-pending):/.test(
              k,
            ),
          ),
        ),
      );
    const open = async () => {
      await range.waitFor({ state: 'attached', timeout: 90000 });
      if (await range.isVisible()) await press(range);
      else await range.evaluate((el) => el.click());
      await button('Adjust only XL').waitFor({ timeout: 90000 });
    };
    await open();
    const before = await snapshot();
    const preview = async () => {
      await sheet.getByLabel('Half chest change (mm)').fill('5');
      await sheet.getByLabel('Front share (%)').fill('60');
      await press(button('Adjust only L'));
      await sheet.getByLabel('L change (mm)', { exact: true }).fill('10');
      await press(button('Preview changes'));
      console.log('Selected size preview', await sheet.innerText());
      await button('Apply to selected sizes').waitFor({ timeout: 15000 });
      assert.deepEqual(await snapshot(), before);
    };
    await preview();
    const checkTable = async () => {
      const rows = sheet.locator('tr[data-range-size]');
      const metrics = await rows.evaluateAll((els) =>
        els.map((el) => {
          const checkbox = el.querySelector('[role=checkbox]').getBoundingClientRect();
          const body = el.closest('.cad-panel-body').getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return [
            checkbox.width,
            checkbox.height,
            box.top - body.top,
            body.bottom - box.bottom,
            el.closest('table').parentElement.scrollWidth -
              el.closest('table').parentElement.clientWidth,
          ];
        }),
      );
      console.log('Checkbox, row clearance, horizontal overflow', metrics);
      assert.equal(metrics.length, 5);
      assert(
        metrics.every(
          ([w, h, top, bottom, overflow]) =>
            Math.abs(w - h) < 1 && w >= 11 && top >= -1 && bottom >= -1 && overflow <= 1,
        ),
      );
      const l = sheet.getByRole('button', { name: /Show width split for L · 631.64/ });
      if (touch) await press(l);
      else await l.hover();
      const split = sheet.locator('[data-range-share="L"]');
      await split.waitFor({ timeout: 5000 });
      const text = await split.innerText();
      assert(text.includes('Front +6 mm') && text.includes('Back +4 mm'));
    };
    await checkTable();
    await capture('batch-preview');
    if (touch) {
      await rotate(true);
      await sheet.locator('[data-range-share=L]').waitFor();
      await capture('batch-portrait');
      await rotate(false);
    }
    await press(button('Check seams and notches in size L'));
    const detail = sheet.getByRole('region', { name: 'Chest breakdown L' });
    await detail.waitFor();
    assert.match(await detail.innerText(), /Right front/);
    await capture('batch-detail');
    const seams = sheet.getByRole('region', { name: 'Seams and notches in L' });
    const first = seams.locator('li button[aria-expanded]').first();
    await press(first);
    await seams.locator('li table').first().waitFor();
    assert.equal(await seams.locator('li table').count(), 1);
    await press(button('Back to sizes'));
    await button('Check seams and notches in size L').waitFor();
    assert.match(await sheet.locator('tr[data-range-size=L]').innerText(), /631[.]64/);
    await button('Apply to selected sizes').waitFor();
    if (process.argv.includes('--layout-only')) return;
    await page.evaluate(() => {
      const set = Storage.prototype.setItem,
        remove = Storage.prototype.removeItem;
      let active = false,
        n = 0;
      const fail = () => {
        if (active && ++n >= 4) throw new DOMException('Storage full', 'QuotaExceededError');
      };
      Storage.prototype.setItem = function (k, v) {
        if (k.includes('lekalo:grade-range-pending:')) active = true;
        else if (k.includes('lekalo:shirt-')) fail();
        return set.call(this, k, v);
      };
      Storage.prototype.removeItem = function (k) {
        if (k.includes('lekalo:shirt-')) fail();
        return remove.call(this, k);
      };
    });
    await press(button('Apply to selected sizes'));
    await sheet.getByText(/Save interrupted/).waitFor({ timeout: 12000 });
    assert(Object.keys(await snapshot()).some((k) => k.includes('grade-range-pending')));
    for (let i = 0; i < 2; i++) {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
      await open();
      assert.deepEqual(await snapshot(), before);
    }
    console.log('Interrupted rollback recovered across two reloads', device);
    await preview();
    await press(button('Apply to selected sizes'));
    await button('Preview changes').waitFor({ timeout: 15000 });
    const saved = await snapshot();
    const series = Object.entries(saved).find(([k]) => k.includes('shirt-size-range'));
    assert(series);
    const sizes = JSON.parse(series[1]);
    assert.deepEqual(Object.keys(sizes).sort(), ['L', 'M', 'S', 'XL', 'XS']);
    for (const size of Object.keys(sizes)) assert.equal(sizes[size].independent, size === 'L');
    assert(!Object.keys(saved).some((k) => k.includes('grade-range-pending')));
    await capture('batch-saved');
    await press(button('Close size range'));
    await page.keyboard.press('Meta+z');
    if (JSON.stringify(await snapshot()) === JSON.stringify(saved))
      await page.keyboard.press('Control+z');
    assert.deepEqual(await snapshot(), before);
    await page.keyboard.press('Meta+Shift+z');
    if (JSON.stringify(await snapshot()) === JSON.stringify(before))
      await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await snapshot(), saved);
    console.log('All five sizes, local L, range undo and redo passed', device);
    return;
  }
  if (process.argv.includes('--outline-proof')) {
    await press(page.getByRole('button', { name: /^export$/i }).first());
    const menu = page.getByLabel('Shirt export formats', { exact: true });
    await press(menu.getByRole('radio', { name: /^pattern$/i }));
    await press(menu.getByRole('button', { name: /Graded sizes/ }));
    await press(menu.getByRole('radio', { name: 'WITH MARKS', exact: true }));
    await menu
      .locator('[aria-label="Export readiness"][aria-busy="false"]')
      .waitFor({ timeout: 120000 });
    console.log('Inspecting source', await menu.innerText());
    assert.match(await menu.innerText(), /Cuts and marks verified/);
    assert(await menu.getByRole('button', { name: 'Download DXF', exact: true }).isEnabled());
    await capture('outline-list');
    await inspectExport(menu, press, capture, 'SL_R', 'L', true, true);
    const desk = page.locator('#lekalo-grade-studio');
    await desk.getByLabel('Graded piece', { exact: true }).waitFor();
    assert.equal(await desk.getByLabel('Graded piece', { exact: true }).inputValue(), 'SL_R');
    assert.equal(
      await desk
        .locator('.grade-sizebar')
        .getByRole('button', { name: 'L', exact: true })
        .getAttribute('aria-pressed'),
      'true',
    );
    console.log('Opened size L of SL_R from export');
    return;
  }
  if (process.argv.includes('--history')) return checkHistory(page, press, touch, file);
  const pocketOffset = process.argv.includes('--pocket-offset');
  const planned = process.argv.includes('--planned-ease');
  if (planned) {
    // Author targets only on L in this isolated browser. Keep the imported geometry,
    // seam order and actual notch identities. Neither M nor the DXF sets these targets.
    await page.evaluate(async () => {
      const { fixture, document: doc } = await window.openPocketSize('L');
      const root = '/src/components/managers/lekalo/';
      const { wsLocal } = await import('/src/lib/workspace/storage.ts');
      const { seamSpanFromSide, shirtSeamStorageKey, applyShirtCustomSeams } = await import(
        root + 'sewing.ts'
      );
      const { planSeamWalk } = await import(root + 'seam-walk.ts');
      const { updateSectionEase } = await import(root + 'seam-pressing.ts');
      const key = shirtSeamStorageKey(doc.raw);
      if (wsLocal.getItem(key) !== null) throw Error('Use an unmodified L seam plan');
      const edits = ['Right side', 'R armhole 1'].map((name) => {
        const seam = fixture.seams.find((s) => s.name === name);
        const { id, direction, stitchOn, sideA, sideB } = seam;
        const base = {
          name,
          id,
          direction,
          stitchOn,
          a: seamSpanFromSide(sideA),
          b: seamSpanFromSide(sideB),
          preserveBaseGeometry: true,
        };
        if (name === 'Right side') return { ...base, plannedRatio: 1.00055 };
        const walk = planSeamWalk(fixture, seam);
        return {
          ...base,
          notchSections: true,
          sectionEase: updateSectionEase(undefined, walk.sections[1].key, -1),
        };
      });
      applyShirtCustomSeams(fixture, edits);
      wsLocal.setItem(key, JSON.stringify(edits));
    });
  }
  const pocketSize = process.argv.includes('--pocket-owner') ? 'M' : 'L';
  let pocketKey;
  if (pocketOffset) {
    // Add explicit construction to one size using the real drawing's stitching IDs.
    pocketKey = await page.evaluate(
      async ([size, withDirection, linkedPocket, overlap]) => {
        const { fixture: f, document: doc } = await window.openPocketSize(size);
        const root = '/src/components/managers/lekalo/';
        const { wsLocal } = await import('/src/lib/workspace/storage.ts');
        const { patternMarksKey, toPieceFraction } = await import(root + 'pattern-marks.ts');
        const { seamEdges } = await import(root + 'grading/seam-offset.ts');
        const { boundaryReferenceOptions, boundaryReferencePath, resolvePointLineBinding } =
          await import(root + 'point-line-binding.ts');
        const key = patternMarksKey(doc?.raw ?? f);
        if (size === 'L' && wsLocal.getItem(key) !== null)
          throw Error('Use an empty L drawing for this scenario');
        const front = seamEdges(f, f.seams.find((s) => s.name === 'Right side').id)[0];
        const pieceId = front.piece,
          piece = f.pieces.find((p) => p.pieceId === pieceId);
        const ends = new Set([front.stitch[0].vertexId, front.stitch.at(-1).vertexId]);
        const { reference } = boundaryReferenceOptions(f, pieceId).find(
          (o) =>
            o.reference.role === 'sewing-boundary' &&
            ends.has(o.reference.from) &&
            ends.has(o.reference.to),
        );
        const path = boundaryReferencePath(f, pieceId, reference);
        const at = (value, offset) => ({
          reference,
          station: { unit: 'mm', value },
          offsetMm: path.insideSign * offset,
        });
        const point = (mm, offset) =>
          toPieceFraction(piece, resolvePointLineBinding(path, at(mm, offset)).target);
        const drawing = [
          {
            id: 'pocket',
            text: 'Pocket',
            pieceId,
            mode: 'polygon',
            points: [point(120, 60), point(210, 60), point(210, 145), point(120, 145)],
          },
          {
            id: 'stitch',
            pieceId,
            mode: 'line',
            stitchMm: 3,
            points: [point(100, 7), point(260, 7)],
            pointBindings: [
              { index: 0, ...at(100, 7) },
              { index: 1, ...at(260, 7) },
            ],
          },
        ];
        if (linkedPocket)
          drawing.unshift({
            id: 'attached',
            text: 'Side pocket',
            pieceId,
            mode: 'polygon',
            points: [point(250, 60), point(340, 60), point(340, 145), point(250, 145)],
            pointBindings: [{ index: 0, ...at(250, 60), translate: true }],
          });
        if (overlap)
          drawing.unshift({
            id: 'mouth',
            text: 'Pocket opening',
            pieceId,
            mode: 'line',
            points: [point(250, 80), point(250, 175)],
          });
        if (withDirection)
          drawing.push({
            id: 'cross',
            text: 'Pocket guide',
            pieceId,
            mode: 'line',
            points: [point(140, 50), point(140, 10)],
            pointBindings: [
              {
                index: 1,
                ...at(140, 10),
                translate: true,
                direction: 'perpendicular',
                reverseDirection: path.insideSign < 0 ? true : undefined,
              },
            ],
          });
        if (size === 'M') window.addPocket(drawing);
        else wsLocal.setItem(key, JSON.stringify(drawing));
        return key;
      },
      [
        pocketSize,
        process.argv.includes('--line-direction'),
        process.argv.includes('--track-mark'),
        process.argv.includes('--overlap'),
      ],
    );
  }
  if (process.argv.includes('--two-guides')) {
    assert(pocketOffset && pocketSize === 'M');
    const form = page.getByRole('form', { name: 'Link point' });
    const field = (name) => form.getByLabel(name, { exact: true });
    const button = (name) => form.getByRole('button', { name, exact: true });
    const open = async (target = 'pocket') => {
      await press(page.getByRole('button', { name: 'Precision', exact: true }));
      await press(page.getByRole('button', { name: 'Link point', exact: true }));
      await capture('two-open');
      console.log(
        'opened tool',
        await form.count(),
        await page.locator('form[aria-label="Link point"]').count(),
      );
      await form.waitFor({ timeout: 3000 });
      await field('Pattern piece').selectOption('FP_R');
      await field('Target').selectOption(target);
    };
    const withDirection = process.argv.includes('--line-direction');
    const alignment = field('Line alignment');
    if (withDirection) {
      await open('cross');
      const readGuide = () =>
        page.evaluate(async () => {
          const { fixture, patternMarks } = window.readPocket();
          const { patternMarkControls } = await import(
            '/src/components/managers/lekalo/pattern-marks.ts'
          );
          const mark = patternMarks.find((m) => m.id === 'cross');
          const {
            points: [a, b],
            results: [{ binding, geometry }],
          } = patternMarkControls(fixture, mark);
          const { x, y } = geometry.tangent;
          return {
            binding,
            length: Math.hypot(a.x - b.x, a.y - b.y),
            along: (a.x - b.x) * x + (a.y - b.y) * y,
          };
        });
      const initial = await readGuide();
      assert.equal(await alignment.inputValue(), 'perpendicular');
      assert.equal(await field('Anchor end').inputValue(), '1');
      assert(Math.abs(initial.along) < 1e-6);
      assert(Math.abs(initial.length - 40) < 1e-6);
      await capture('direction-initial');
      await alignment.selectOption('tangent');
      assert.equal(await field('Offset (mm)').count(), 0);
      await press(button('Two guides'));
      assert.equal(await alignment.count(), 0);
      await press(button('Along line'));
      assert.equal(await alignment.inputValue(), 'tangent');
      await alignment.selectOption('parallel');
      assert.equal(await field('Offset (mm)').inputValue(), '10');
      await press(button('Reverse line'));
      if (touch) {
        await rotate(true);
        await capture('direction-portrait');
        assert(
          await form.evaluate((el) =>
            [el, ...el.children].every((c) => c.scrollWidth <= c.clientWidth + 1),
          ),
        );
        await rotate(false);
      }
      await capture('direction-parallel');
      await press(button('Apply link'));
      await form.waitFor({ state: 'hidden', timeout: 5000 });
      const saved = await readGuide();
      assert.equal(saved.binding.direction, 'parallel');
      assert.equal(saved.binding.index, 1);
      assert.notEqual(saved.binding.reverseDirection, initial.binding.reverseDirection);
      assert(Math.abs(Math.abs(saved.along) - 40) < 1e-6);
      await open('cross');
      assert.equal(await alignment.inputValue(), 'parallel');
      await alignment.selectOption('perpendicular');
      await press(button('Cancel'));
      assert.deepEqual(await readGuide(), saved);
      console.log(
        'Reoriented internal line, retained second end and length, cancel kept direction',
        device,
        saved,
      );
    }
    await open();
    await press(button('Two guides'));
    console.log('Guides', device, await form.innerText(), await field('Across from').innerText());
    await capture('two-initial');
    const input = field('Vertical distance (mm)');
    const across = field('Horizontal distance (mm)');
    await input.fill('5000');
    assert(await button('Apply link').isDisabled());
    await input.fill('250');
    await field('Horizontal direction').selectOption('minus');
    await across.fill('140,5');
    console.log('Preview', await form.innerText());
    await capture('two-guides');
    assert(await button('Apply link').isEnabled());
    const overlay = page.locator('[data-point-binding="preview"] [data-binding-height]');
    await overlay.waitFor();
    const height = field('Measure height from');
    const origin = await height.inputValue();
    assert.equal(await height.locator('option:checked').innerText(), 'Neckline');
    const [x, y] = await overlay
      .locator('polyline')
      .first()
      .evaluate((el, fromStart) => {
        const p = el
          .getPointAtLength(el.getTotalLength() * (fromStart ? 0.82 : 0.18))
          .matrixTransform(el.getScreenCTM());
        return [p.x, p.y];
      }, origin === 'start');
    await press(form.getByLabel('Pick height on pattern'));
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    console.log(
      'Height via canvas',
      device,
      x,
      y,
      await height.locator('option:checked').innerText(),
    );
    assert.equal(await height.locator('option:checked').innerText(), 'Armhole');
    await height.selectOption(origin);
    if (touch) {
      await rotate(true);
      await capture('two-portrait');
      assert(
        await form.evaluate((el) =>
          [el, ...el.children].every((c) => c.scrollWidth <= c.clientWidth + 1),
        ),
      );
      await rotate(false);
    }
    await press(button('Apply link'));
    await form.waitFor({ state: 'hidden' });
    const read = () =>
      page.evaluate(async () => {
        const { fixture, patternMarks } = window.readPocket();
        const { patternMarkControls } = await import(
          '/src/components/managers/lekalo/pattern-marks.ts'
        );
        const pocket = patternMarks.find((m) => m.id === 'pocket');
        const { points, results } = patternMarkControls(fixture, pocket);
        const { base, target, level } = results[0].geometry;
        return {
          delta: [target.x - base.x, level.at.y - target.y],
          shape: points.map((p) => [p.x - target.x, p.y - target.y]),
          rule: results[0].binding,
        };
      });
    const saved = await read();
    console.log('Saved', saved);
    assert.deepEqual(saved.delta, [-140.5, 250]);
    assert(saved.rule.translate);
    await open();
    assert.equal(await input.inputValue(), '250');
    await input.fill('260');
    await press(button('Apply link'));
    await form.waitFor({ state: 'hidden' });
    const moved = await read();
    assert.deepEqual(moved.delta, [-140.5, 260]);
    assert.equal(saved.shape.length, moved.shape.length);
    saved.shape.forEach(([x, y], i) =>
      assert(Math.hypot(moved.shape[i][0] - x, moved.shape[i][1] - y) < 1e-7),
    );
    console.log('Rigid translation', device, moved);
    await press(page.getByRole('button', { name: 'Grading', exact: true }));
    const desk = page.locator('#lekalo-grade-studio');
    const piece = desk.getByLabel('Graded piece', { exact: true });
    await piece.selectOption('FP_R');
    const base = desk.locator('.grade-sizebar').getByRole('button', { name: /^M\b/ });
    assert.equal(await page.getByRole('button', { name: /Edit point link/i }).count(), 0);
    await press(base);
    await editGrade(desk, press);
    const adjust = desk.getByLabel('Adjust pattern');
    const pocketFocus = desk.locator('[data-grade-drawing-focus]');
    if (withDirection) {
      await adjust.selectOption('along');
      const source = desk.getByLabel('Measure from', { exact: true });
      await source.selectOption({ label: 'Pocket guide' }, { timeout: 5000 });
      await capture('direction-grade');
      await press(desk.getByRole('button', { name: 'POSITION · M' }));
      await alignment.waitFor({ timeout: 5000 });
      assert.equal(await alignment.inputValue(), 'parallel');
      assert.equal(
        await page.locator('[data-cad-pattern-mark="pocket"][aria-pressed=true]').count(),
        0,
      );
      await capture('direction-return');
      if (process.argv.includes('--direction-only')) {
        await field('Distance (mm)').fill('160');
        await press(button('Apply link'));
        const selected = pocketFocus.filter({ hasText: 'Pocket guide' });
        await selected.waitFor({ timeout: 5000 });
        const trace = (side) =>
          desk.locator('[data-grade-overlay="' + side + '"] [data-grade-focused-path="M"]');
        for (const side of ['sheet', 'lens']) {
          await trace(side).waitFor({ state: 'attached', timeout: 5000 });
          const [length, gap] = await trace(side).evaluate((path) => {
            const mark = path.parentElement.parentElement.querySelector(
              '[data-grade-mark-preview="M"]',
            );
            const end = path.points.getItem(1);
            return [
              path.getTotalLength(),
              Math.hypot(end.x - mark.cx.baseVal.value, end.y - mark.cy.baseVal.value),
            ];
          });
          assert(
            Math.abs(length - 40) < 0.01 && gap < 0.01,
            'Show the linked end of the guide in ' + side,
          );
        }
        await capture('direction-focus');
        await press(desk.locator('.grade-sizebar').getByRole('button', { name: /^L\b/ }));
        await selected.getByRole('button', { name: 'ADD TO L' }).waitFor({ timeout: 5000 });
        await capture('direction-missing');
        assert.equal(
          await desk.locator('[data-grade-overlay="sheet"] [data-grade-focused-path]').count(),
          0,
        );
        await press(base);
        await selected.getByRole('button', { name: 'POSITION · M' }).waitFor({ timeout: 5000 });
        const hit = page.locator('[data-grade-overlay="sheet"] [data-grade-line-pick]');
        assert.equal(await hit.count(), 2);
        const [x, y] = await hit.last().evaluate((el) => {
          const p = el
            .getPointAtLength(el.getTotalLength() * 0.5)
            .matrixTransform(el.getScreenCTM());
          return [p.x, p.y];
        });
        if (touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await alignment.waitFor({ timeout: 5000 });
        assert.equal(await alignment.inputValue(), 'parallel');
        assert.equal(await field('Distance (mm)').inputValue(), '160');
        await press(button('Cancel'));
        await selected.waitFor({ timeout: 5000 });
        console.log(
          'Grade M → L (no rule) → M retained selected end, reopened by tapping guide',
          device,
        );
        return;
      }
      await press(button('Cancel'));
      await adjust.waitFor({ timeout: 5000 });
      console.log('Reopened directed line from grade ruler', device);
    }
    const leavePocket = async () => {
      await pocketFocus.waitFor({ timeout: 5000 });
      assert.match(await pocketFocus.innerText(), /Pocket/i);
      await press(pocketFocus.getByLabel('Back to grade points'));
      await adjust.waitFor({ timeout: 5000 });
    };
    const position = async () => {
      await adjust.selectOption('along');
      const source = desk.getByLabel('Measure from', { exact: true });
      console.log('Ruler options', await source.innerText());
      await source.selectOption({ label: 'Pocket' }, { timeout: 4000 });
      await capture('two-grade');
      await press(desk.getByRole('button', { name: 'POSITION · M' }));
      await input.waitFor({ timeout: 4000 });
      assert.equal(await form.locator('[data-position-target]').innerText(), 'Pocket');
      assert.equal(await field('Target').count(), 0);
      assert.equal(await input.inputValue(), '260');
      await input.fill('270');
      await press(button('Along line'));
      await press(button('Two guides'));
      assert.equal(await input.inputValue(), '270');
      await capture('two-position');
      assert(await button('Apply link').isEnabled());
    };
    await position();
    await press(button('Cancel'));
    await adjust.waitFor({ timeout: 5000 });
    assert.equal(
      await pocketFocus.count(),
      0,
      'Cancel keeps the previously hidden internal layer off',
    );
    assert.deepEqual(await read(), moved);
    assert.equal(await base.getAttribute('aria-pressed'), 'true');
    await position();
    const visibleSaveWarning = async (hasText) => {
      const alert = form.getByRole('alert').filter({ hasText });
      await alert.waitFor({ timeout: 8000 });
      const visible = await alert.evaluate((node) => {
        const { top, bottom, left, right } = node.getBoundingClientRect();
        return [top + 1, bottom - 1].every((y) =>
          [left + 1, right - 1].every((x) => node.contains(document.elementFromPoint(x, y))),
        );
      });
      assert(visible, 'Save warning hidden by the action bar on ' + device);
      const gap = await alert.evaluate((node) => {
        const form = node.closest('form');
        if (form.clientWidth < 576 || innerHeight < 780) return null;
        const bottom = Math.max(
          ...Array.from(
            form.querySelectorAll('input,select'),
            (el) => el.getBoundingClientRect().bottom,
          ),
        );
        return node.getBoundingClientRect().top - bottom;
      });
      console.log('Pocket save message clearance', device, gap);
      if (gap !== null) assert(gap >= 4, 'Last pocket field is clipped on ' + device);
    };
    if (process.argv.includes('--guide-conflict')) {
      const other = await page.context().newPage();
      try {
        await other.goto(new URL('/@vite/client', page.url()).href);
        await page.bringToFront();
        const key = await page.evaluate(() =>
          Object.keys(localStorage).find(
            (k) =>
              k.includes('shirt-pattern-marks') && localStorage.getItem(k)?.includes('"pocket"'),
          ),
        );
        assert(key);
        const raw = await page.evaluate((k) => localStorage.getItem(k), key);
        const remote = JSON.stringify(JSON.parse(raw).filter((m) => m.id !== 'pocket'));
        const write = async (value) => {
          await other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
          await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, value]);
        };
        await write(remote);
        await press(button('Apply link'));
        await visibleSaveWarning(/Internal markings changed in another tab/);
        assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), remote);
        await write(raw);
        console.log('Protected the other tab removing the pocket', device);
      } finally {
        await other.close();
      }
    }
    await press(button('Apply link'));
    if (await form.isVisible()) console.log('After commit', await form.innerText());
    await pocketFocus.waitFor({ timeout: 5000 });
    assert.equal(await piece.inputValue(), 'FP_R');
    assert.equal(await base.getAttribute('aria-pressed'), 'true');
    const final = await read();
    await capture('two-back');
    assert.deepEqual(final.delta, [-140.5, 270]);
    const pocketLine = page.locator('[data-grade-overlay="sheet"] [data-grade-line-pick]').first();
    await pocketLine.waitFor({ timeout: 4000 });
    const [px, py] = await pocketLine.evaluate((el) => {
      const p = el.getPointAtLength(el.getTotalLength() * 0.13).matrixTransform(el.getScreenCTM());
      return [p.x, p.y];
    });
    if (touch) await page.touchscreen.tap(px, py);
    else await page.mouse.click(px, py);
    await input.waitFor({ timeout: 5000 });
    assert.equal(await input.inputValue(), '270');
    await press(button('Cancel'));
    await pocketFocus.waitFor({ timeout: 5000 });
    console.log('Reopened by tapping the pocket itself', device);
    for (const cmd of ['Undo grading', 'Redo grading']) {
      await press(desk.getByLabel(cmd, { exact: true }).filter({ visible: true }).first());
      assert.deepEqual(await read(), cmd === 'Undo grading' ? moved : final);
    }
    console.log('Grade M to pocket, cancel, return, save, return, undo, redo', device);
    if (process.argv.includes('--mark-range')) {
      const panel = desk.locator('[data-grade-mark-editor]');
      const f = (name) => panel.getByLabel(name, { exact: true });
      const btn = (name) => panel.getByRole('button', { name, exact: true });
      const sizes = panel.getByRole('group', { name: 'Add a new mark in' });
      const state = () =>
        page.evaluate(() =>
          JSON.stringify(
            Object.entries(localStorage)
              .filter(([k]) => k.includes('shirt-workspace-pieces'))
              .sort(),
          ),
        );
      const selectPocket = async () => {
        await press(desk.locator('.grade-scope'));
        await gradeCommand(desk, press, 'MARKS');
        const source = f('Source mark');
        await source.waitFor({ timeout: 5000 });
        const option = source.locator('option').filter({ hasText: 'Pocket' }).first();
        await source.selectOption({ value: await option.getAttribute('value', { timeout: 3000 }) });
        if (await f('Match target mark').count()) await f('Match target mark').selectOption('add');
        console.log(
          'Pocket editor',
          device,
          await panel.innerText(),
          await f('Mark position').inputValue(),
        );
        assert.equal(await f('Mark position').inputValue(), 'guides');
        assert.equal(await f('Distance from shoulder').inputValue(), '270');
        assert.equal(await f('Distance from front cut').inputValue(), '140.5');
        await press(f('Add to other sizes'));
        assert(await sizes.getByRole('button', { name: /^M\b/ }).isDisabled());
      };
      await press(desk.locator('.grade-sizebar').getByRole('button', { name: /^L\b/ }));
      const initial = await state();
      const choose = async () => {
        await selectPocket();
        await press(sizes.getByRole('button', { name: 'S', exact: true }));
      };
      await choose();
      const save = btn('APPLY TO S + L');
      const sizeTab = (name) =>
        desk.locator('.grade-sizebar').getByRole('button', { name, exact: true });
      assert(await sizeTab('S').isDisabled(), 'The range is a pending write');
      const checkDimensions = async (container, vertical) => {
        const height = container.locator('[data-guide-height]');
        await height.waitFor({ timeout: 4000 });
        assert.equal(await height.textContent(), vertical + ' mm');
        const across = container.locator('[data-guide-across]');
        if (await across.count()) {
          assert.equal(await across.textContent(), '140.5 mm');
          const gap = await container.evaluate((root) => {
            const label = root.querySelector('[data-guide-across]');
            const edge = root.querySelector('[data-binding-offset],[data-grade-point-offset]');
            const end = edge
              .getPointAtLength(edge.getTotalLength())
              .matrixTransform(edge.getScreenCTM());
            const box = label.getBBox();
            const bottom = new DOMPoint(box.x, box.y + box.height).matrixTransform(
              label.getScreenCTM(),
            );
            return end.y - bottom.y;
          });
          console.log('Pocket dimension clearance', device, gap, 'px');
          assert(gap > 0, 'Place the offset above the pocket');
        } else assert(touch, 'Dimension should fit on desktop');
      };
      await f('Distance from shoulder').fill('5000');
      assert(await save.isDisabled());
      await f('Distance from shoulder').fill('270');
      assert(await save.isEnabled());
      await desk
        .locator('[data-grade-overlay="sheet"] [data-grade-height-guide="L"]')
        .waitFor({ state: 'attached', timeout: 3000 });
      await capture('range-mark');
      await checkDimensions(desk.locator('[data-grade-overlay="sheet"]'), 270);
      if (touch) {
        await rotate(true);
        await capture('range-mark-portrait');
      }
      for (const action of [save, btn('CANCEL')]) {
        const box = await action.boundingBox();
        assert(
          box &&
            box.y + box.height <= page.viewportSize().height + 1 &&
            box.x + box.width <= page.viewportSize().width + 1,
        );
      }
      await press(btn('CANCEL'));
      assert.equal(await state(), initial);
      await choose();
      await press(save);
      await panel.waitFor({ state: 'hidden', timeout: 4000 });
      const committed = await state();
      assert.notEqual(committed, initial);
      const stepTo = async (target, status, drop) => {
        await press(
          desk
            .locator('.grade-sizebar')
            .getByRole('button', { name: new RegExp('^' + target + '\\b') }),
        );
        assert.equal(await pocketFocus.getAttribute('data-grade-drawing-focus'), status);
        assert.match(await pocketFocus.innerText(), /Pocket/i);
        const sheet = desk.locator('[data-grade-overlay="sheet"]');
        if (drop) {
          await checkDimensions(sheet, drop);
          assert.equal(
            await sheet.locator('[data-grade-height-guide="' + target + '"]').count(),
            1,
          );
        } else assert.equal(await sheet.locator('[data-guide-height]').count(), 0);
      };
      if (process.argv.includes('--follow-mark')) {
        await stepTo('S', 'graded', 270);
        assert.equal(await desk.locator('.grade-edge-summary').count(), 0);
        assert.equal(
          await desk.locator('[data-grade-overlay="lens"] [data-grade-mark-preview="S"]').count(),
          1,
        );
        await capture('follow-s');
        await leavePocket();
        const corner = desk.locator(
          '[data-grade-overlay="sheet"] [data-grade-layer="internal"][data-grade-art-size="S"] > g > polyline',
        );
        const [cx, cy] = await corner.evaluateAll((lines) => {
          const pocket = lines.find(
            (l) => l.points.numberOfItems > 3 && l.getBBox().width > 20 && l.getBBox().height > 20,
          );
          const p = pocket
            .getPointAtLength(pocket.getTotalLength() * 0.13)
            .matrixTransform(pocket.getScreenCTM());
          return [p.x, p.y];
        });
        if (touch) await page.touchscreen.tap(cx, cy);
        else await page.mouse.click(cx, cy);
        await pocketFocus.waitFor({ timeout: 4000 });
        assert.equal(await pocketFocus.getAttribute('data-grade-drawing-focus'), 'graded');
        await press(pocketFocus.getByRole('button', { name: 'EDIT · S' }));
        assert.equal(await f('Distance from shoulder').inputValue(), '270');
        const zoom = desk.getByLabel('Lens magnification', { exact: true });
        await zoom.selectOption('8');
        const switchRule = async (target, drop) => {
          const tab = sizeTab(target);
          assert(await tab.isEnabled(), 'Open the saved pocket in ' + target);
          await press(tab);
          assert.equal(await tab.getAttribute('aria-pressed'), 'true');
          assert.equal(await f('Source mark').locator('option:checked').innerText(), 'Pocket');
          assert.equal(
            await f('Match target mark').locator('option:checked').innerText(),
            'Separate line',
          );
          assert(await btn('APPLY TO ' + target).isEnabled());
          assert.equal(await f('Distance from shoulder').inputValue(), String(drop));
          assert.equal(await f('Distance from front cut').inputValue(), '140.5');
          assert.equal(await btn('REMOVE RULE').count(), 1);
          assert.equal(await sizes.count(), 0);
          assert.equal(await zoom.inputValue(), '8');
          const lens = desk.locator('[data-grade-lens-viewport]');
          const frame = await lens.boundingBox();
          const corner = await lens
            .locator('[data-grade-mark-preview="' + target + '"]')
            .boundingBox();
          for (const [axis, dim] of [
            ['x', 'width'],
            ['y', 'height'],
          ]) {
            const middle = (b) => b[axis] + b[dim] / 2;
            assert(Math.abs(middle(frame) - middle(corner)) < 2, 'Center on the saved corner');
          }
          await checkDimensions(desk.locator('[data-grade-overlay="sheet"]'), drop);
        };
        await switchRule('L', 270);
        await switchRule('S', 270);
        assert.equal(await state(), committed);
        await press(f('Add to other sizes'));
        const extra = sizes.getByRole('button', { name: 'XS', exact: true });
        await press(extra);
        assert(await sizeTab('L').isDisabled());
        await press(extra);
        assert(await sizeTab('L').isEnabled());
        await press(f('Add to other sizes'));
        await f('Distance from shoulder').fill('');
        assert(await sizeTab('L').isDisabled());
        await f('Distance from shoulder').fill('265');
        assert(await base.isDisabled());
        assert(await sizeTab('L').isDisabled());
        await press(btn('CANCEL'));
        assert.equal(await state(), committed);
        await press(pocketFocus.getByRole('button', { name: 'EDIT · S' }));
        await f('Distance from shoulder').fill('265');
        await press(btn('APPLY TO S'));
        await pocketFocus.waitFor({ timeout: 4000 });
        const exception = await state();
        assert.notEqual(exception, committed);
        await press(pocketFocus.getByRole('button', { name: 'EDIT · S' }));
        await switchRule('L', 270);
        await switchRule('S', 265);
        await capture('switch-rule-s');
        await zoom.selectOption('4');
        await stepTo('M', 'source', 270);
        assert.equal(await panel.count(), 0);
        assert.equal(await state(), exception);
        await press(
          desk.getByLabel('Undo grading', { exact: true }).filter({ visible: true }).first(),
        );
        assert.equal(await state(), committed);
        await stepTo('S', 'graded', 270);
        await press(pocketFocus.getByRole('button', { name: 'EDIT · S' }));
        await stepTo('XS', 'missing');
        assert.equal(await panel.count(), 0);
        console.log(
          'Switched pocket rules S 265 / L 270, protected draft, source and missing size',
          device,
        );
        assert.equal(
          await desk.locator('[data-grade-overlay="sheet"] [data-grade-mark-preview]').count(),
          0,
        );
        assert.equal(
          await desk.locator('[data-grade-overlay="lens"] [data-grade-mark-preview="M"]').count(),
          1,
        );
        assert.match(
          await desk.locator('[data-grade-reference-drawing="M"]').textContent(),
          /No rule · XS/,
        );
        await capture('follow-xs');
        await press(pocketFocus.getByRole('button', { name: 'ADD TO XS' }));
        assert(await btn('APPLY TO XS').isEnabled());
        assert(await sizeTab('L').isDisabled());
        if (await f('Match target mark').count())
          assert.equal(await f('Match target mark').inputValue(), 'add');
        await capture('follow-add');
        assert.equal(await f('Distance from shoulder').inputValue(), '270');
        await press(btn('CANCEL'));
        await stepTo('M', 'source', 270);
        await stepTo('L', 'graded', 270);
        assert.equal(await state(), committed);
        console.log(
          'S to XS to M to L, same pocket, cancelled changes and no phantom rule',
          device,
        );
      }
      for (const cmd of ['Undo grading', 'Redo grading']) {
        await press(desk.getByLabel(cmd, { exact: true }).filter({ visible: true }).first());
        assert.equal(await state(), cmd === 'Undo grading' ? initial : committed);
      }
      await selectPocket();
      assert(await sizes.getByRole('button', { name: /^S · Has rule/ }).isDisabled());
      await capture('range-protected');
      await press(btn('CANCEL'));
      if (touch) await rotate(false);
      console.log(
        'Grade linked M pocket on L and S, preview, cancel, apply undo redo and protect',
        device,
      );
      await press(base);
      await press(pocketFocus.getByRole('button', { name: 'POSITION · M' }));
      await input.fill('280');
      await press(button('Apply link'));
      await pocketFocus.waitFor({ timeout: 5000 });
      const rebased = await state();
      assert.notEqual(rebased, committed);
      assert.deepEqual((await read()).delta, [-140.5, 280]);
      if (process.argv.includes('--follow-mark')) {
        await stepTo('L', 'graded', 270);
        await stepTo('M', 'source', 280);
        await capture('follow-m');
        assert.equal(await state(), rebased);
      }
      for (const cmd of ['Undo grading', 'Redo grading']) {
        await press(desk.getByLabel(cmd, { exact: true }).filter({ visible: true }).first());
        assert.equal(await state(), cmd === 'Undo grading' ? committed : rebased);
        assert.deepEqual((await read()).delta, [-140.5, cmd === 'Undo grading' ? 270 : 280]);
      }
      await press(desk.locator('.grade-sizebar').getByRole('button', { name: /^L\b/ }));
      await selectPocket();
      assert(await btn('APPLY TO L').isEnabled());
      await capture('range-after-move');
      await press(btn('CANCEL'));
      console.log('Moved working M to 280 while L and S keep their own drop of 270', device);
      if (process.argv.includes('--range-shoulder')) {
        await press(base);
        await leavePocket();
        await adjust.selectOption('along');
        await desk
          .getByLabel('Measure from', { exact: true })
          .selectOption({ label: 'From neck point' });
        const measure = desk.getByLabel(/^Distance along (cut|stitching)$/);
        if (touch) {
          await measure.tap({ timeout: 4000 });
          for (const name of ['3', '5', 'DONE']) await gradeCommand(desk, press, name);
        } else await measure.fill('35', { timeout: 4000 });
        console.log('Neckline measure', device, await desk.locator('.grade-reach').innerText());
        await desk
          .getByRole('button', { name: 'Edit line · M', exact: true })
          .waitFor({ timeout: 4000 });
        await press(desk.getByRole('button', { name: 'Edit line · M', exact: true }));
        const controls = page.locator('[data-contour-tools]');
        const perform = async (name) => {
          const target = controls.getByRole('button', { name });
          await target.waitFor({ timeout: 5000 });
          await press(target);
        };
        console.log('Neck corner', device, await controls.innerText());
        await perform(/^from neck point · (cut|stitch)/i);
        await perform(/^move neck point$/i);
        const delta = controls.locator('footer input').first();
        if (touch) {
          await delta.tap({ timeout: 5000 });
          const pad = controls.locator('[data-contour-keypad]');
          await pad.getByRole('button', { name: '2', exact: true }).tap({ timeout: 5000 });
          await pad.getByRole('button', { name: 'Hide keypad' }).tap();
        } else await delta.fill('2', { timeout: 5000 });
        await capture('range-shoulder');
        await checkDimensions(page.locator('[data-point-binding="pocket"]'), 280);
        console.log('Shoulder change', device, await controls.innerText());
        await perform('Keep in draft');
        assert.equal(await state(), rebased);
        await perform(/apply 1 edit to M/i);
        await capture('range-shoulder-saved');
        const applied = await state();
        assert.notEqual(applied, rebased);
        await perform('Return to grading');
        await measure.waitFor({ timeout: 5000 });
        assert.equal(Number(await measure.inputValue()), 35);
        await press(desk.getByRole('button', { name: 'CANCEL', exact: true }));
        await adjust.waitFor({ timeout: 5000 });
        for (const cmd of ['Undo grading', 'Redo grading']) {
          await press(desk.getByLabel(cmd, { exact: true }).filter({ visible: true }).first());
          assert.equal(await state(), cmd === 'Undo grading' ? rebased : applied);
        }
        await press(desk.locator('.grade-sizebar').getByRole('button', { name: /^L\b/ }));
        await selectPocket();
        assert(await btn('APPLY TO L').isEnabled());
        await capture('range-after-shoulder');
        await press(btn('CANCEL'));
        console.log(
          'Working M neckline contour change with graded pocket exceptions, undo redo L verified',
          device,
        );
      }
      if (process.argv.includes('--interrupt-pocket')) {
        await press(base);
        if (process.argv.includes('--range-shoulder')) {
          await adjust.selectOption('along');
          await desk.getByLabel('Measure from', { exact: true }).selectOption({ label: 'Pocket' });
        }
        await press(desk.getByRole('button', { name: 'POSITION · M' }));
        const snapshot = () =>
          page.evaluate(() =>
            Object.fromEntries(
              Object.entries(localStorage).filter(([k]) =>
                /lekalo:(shirt-(workspace-pieces|pattern-marks|pieces|placement|darts)|contour-pending):/.test(
                  k,
                ),
              ),
            ),
          );
        const before = await snapshot();
        await input.fill('285');
        await page.evaluate(() => {
          const set = Storage.prototype.setItem;
          let saving = false,
            written = 0;
          Storage.prototype.setItem = function (k, v) {
            if (k.includes('lekalo:contour-pending:')) saving = true;
            if (saving && /lekalo:shirt-(workspace-pieces|pattern-marks):/.test(k) && ++written > 1)
              throw new DOMException('Storage full', 'QuotaExceededError');
            return set.call(this, k, v);
          };
        });
        await press(button('Apply link'));
        await visibleSaveWarning(/Save interrupted/);
        const partial = await snapshot();
        const pending = Object.keys(partial).find((k) => k.includes('lekalo:contour-pending:'));
        assert(pending);
        assert.equal(JSON.parse(partial[pending]).rows.length, 2);
        assert.notEqual(
          Object.entries(partial).find(([k]) => k.includes('shirt-pattern-marks'))[1],
          Object.entries(before).find(([k]) => k.includes('shirt-pattern-marks'))[1],
        );
        await capture('pocket-interrupted');
        for (let i = 0; i < 2; i++) {
          // The 2D desk is interactive before the fitting workers finish
          // loading. Let them settle before tearing down the WebKit page.
          if (i > 0) {
            await page.waitForFunction(
              (name) => performance.getEntriesByName(name, 'measure').length > 0,
              'measurement-open-reference-display-quality-worker/v1',
              { timeout: 90000 },
            );
            await page.getByText('Preparing mannequin…', { exact: true }).waitFor({
              state: 'hidden',
              timeout: 90000,
            });
          }
          await page.waitForLoadState('networkidle', { timeout: 90000 });
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
          await page
            .getByRole('button', { name: 'Size range', exact: true })
            .waitFor({ state: 'attached', timeout: 90000 });
          assert.deepEqual(await snapshot(), before);
          assert.deepEqual((await read()).delta, [-140.5, 280]);
          console.log('Pocket recovered after reload', i + 1, device);
        }
        await press(page.getByRole('button', { name: 'Grading', exact: true }));
        await piece.selectOption('FP_R');
        await press(desk.locator('.grade-sizebar').getByRole('button', { name: /^L\b/ }));
        await editGrade(desk, press);
        await selectPocket();
        assert(await sizes.getByRole('button', { name: /^S · Has rule/ }).isDisabled());
        await capture('pocket-recovered');
        await press(btn('CANCEL'));
        console.log('Recovered interrupted M pocket save twice, L and S rules present', device);
      }
    }
    return;
  }
  await press(page.getByRole('button', { name: 'Grading', exact: true }));
  const studio = page.locator('#lekalo-grade-studio');
  if (shortCut) {
    const btn = (name) => studio.getByRole('button', { name, exact: true });
    await studio.getByLabel('Graded piece').selectOption('FL_2');
    assert.equal(await studio.getByLabel('Graded piece').inputValue(), 'FL_2');
    await press(studio.getByLabel('Grading mode'));
    if ((await studio.getAttribute('data-rules')) !== 'true') await press(btn('RULES'));
    const field = studio.getByLabel('P1 XS X base mm', { exact: true });
    await capture('matrix');
    await field.waitFor({ timeout: 5000 });
    assert.equal(Number(await field.inputValue()), 0);
    if (touch) await press(field);
    const pad = studio.getByLabel('Grade value in millimetres');
    const input = touch ? pad : field;
    const enter = async (value) => {
      await input.fill(value);
      if (touch)
        await press(studio.locator('.grade-keypad').getByRole('button', { name: 'PREVIEW' }));
      else await field.press('Enter');
    };
    await enter('0.25');
    const alert = studio.getByRole('alert').filter({ hasText: 'Cut segment too short' });
    await alert.waitFor({ timeout: 5000 });
    assert.match(await alert.innerText(), /XS .*selected point \(0\.033 mm\)/);
    assert(await input.isEditable());
    assert.equal(await input.inputValue(), '0.25');
    assert(!(await btn('APPLY').isVisible()));
    await capture('diagnostic');
    if (touch) {
      await rotate(true);
      await capture('portrait');
      assert.equal(await pad.inputValue(), '0.25');
      assert(await alert.isVisible());
    }
    await enter('0.1');
    await studio.locator('[data-grade-point-review]').waitFor({ timeout: 5000 });
    assert(!(await alert.isVisible()));
    await press(btn('APPLY'));
    assert.equal(await field.inputValue(), '+0.1');
    console.log(device, 'Short cut prevented before review, corrected in place to +0.1 mm');
    await capture('corrected');
    return;
  }
  const inspectLine = async (target, tag, match, at = 0.5) => {
    const { x, y, length } = await target.evaluate((el, fraction) => {
      const length = el.getTotalLength();
      const p = el.getPointAtLength(length * fraction).matrixTransform(el.getScreenCTM());
      return { x: p.x, y: p.y, length };
    }, at);
    const info = page.locator('[data-line-hint] [role=tooltip]');
    const cdp =
      touch && !process.argv.includes('--webkit')
        ? await page.context().newCDPSession(page)
        : undefined;
    if (cdp)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
    else await page.mouse.move(x, y);
    await info.waitFor({ timeout: 4000 });
    const text = await info.innerText();
    console.log(tag, device, x, y, length, text);
    assert.match(text, match);
    if (pocketOffset && /^(back|pocket|topstitch)-(preview|portrait)$/.test(tag)) {
      const selected = await target.evaluate((node) =>
        Array.from(node.closest('.seam-plots').querySelectorAll('figcaption'))
          .filter((caption) => getComputedStyle(caption).boxShadow !== 'none')
          .map((caption) => caption.closest('figure').dataset.seamReading),
      );
      assert.deepEqual(selected, ['FP_R'], 'Inspecting the back must not mark both pieces active');
      if (tag === 'pocket-portrait') {
        const tip = await info.boundingBox();
        assert(Math.abs(tip.y + tip.height / 2 - y) < 150);
      }
    }
    if (tag === 'aligned-arc') {
      const lengths = await page
        .locator('[data-hint-path],[data-hint-peer]')
        .evaluateAll((lines) => {
          const scale = document.querySelector('svg[data-pattern-zoom]').getScreenCTM().a;
          return lines
            .map((line) => {
              const pts = Array.from(line.points);
              return (
                pts
                  .slice(1)
                  .reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0) /
                scale
              );
            })
            .sort((a, b) => a - b);
        });
      assert.equal(lengths.length, 2);
      console.log('Registered arc measurements before rounding', lengths);
      assert.deepEqual(
        [...text.matchAll(/([\d.]+) mm/g)].map((m) => Number(m[1])),
        [...lengths, lengths[1] - lengths[0]].map((n) => Number(n.toFixed(2))),
      );
    }
    if (tag === 'width-zoom') {
      const tip = await info.boundingBox();
      const pane = await target.evaluate((node) =>
        node.ownerSVGElement.getBoundingClientRect().toJSON(),
      );
      assert(tip.y >= pane.top && tip.y + tip.height <= pane.bottom);
      assert(tip.x >= pane.left && tip.x + tip.width <= pane.right);
      const gap = Math.max(tip.y - y, y - tip.y - tip.height);
      assert(
        gap >= 12 && gap <= 35,
        'Keep the reading next to the enlarged chest line, clear of the stroke',
      );
    }
    if (tag.startsWith('unassembled-')) {
      assert.equal(await page.locator('[data-hint-peer]').count(), 0);
      assert.equal(text.match(/ mm/g)?.length, 1);
    }
    if (tag === 'before' || tag === 'after') {
      const cap = parseFloat(text.match(/([\d.]+) mm/)[1]);
      assert(cap > 540 && cap < 550, text);
    }
    if (tag === 'side-cut' || tag === 'side-stitch') {
      assert.equal(await page.locator('[data-hint-peer]').count(), 1);
      const values = [...text.matchAll(/([\d.]+) mm/g)].map((m) => Number(m[1]));
      assert.deepEqual(
        values,
        tag === 'side-cut' ? [485.53, 491.52, 5.99] : [466.55, 472.54, 5.99],
      );
    }
    if (tag.startsWith('sleeve-mark-')) {
      assert.equal(await page.locator('[data-hint-peer]').count(), 0);
      assert.equal(text.match(/ mm/g)?.length, 1);
      assert(
        await info
          .locator('strong')
          .evaluate(
            (node) =>
              node.getBoundingClientRect().height <=
              parseFloat(getComputedStyle(node).lineHeight) + 1,
          ),
        'Keep the length and its unit together',
      );
      const n = Number(tag.slice(-1));
      const expected = [361.26, 261.21, 117.26, 388.9, 279.04, 125.28][n];
      assert(Math.abs(parseFloat(text.match(/([\d.]+) mm/)[1]) - expected) < 0.011, text);
    }
    if (tag === 'solo') {
      assert.equal(await page.locator('[data-hint-peer]').count(), 0);
      assert(!text.includes('wider in'));
    }
    if (tag === 'version') {
      assert.equal(await page.locator('[data-hint-peer]').count(), 1);
      assert.match(text, /L · Before[\s\S]*296.25 mm[\s\S]*L · After[\s\S]*301.24 mm/);
    }
    if (['segment', 'segment-first', 'notch', 'neck', 'version', 'cut', 'portrait'].includes(tag)) {
      const rect = await info.boundingBox();
      const bounds = page.viewportSize();
      assert(
        rect.x >= 0 &&
          rect.x + rect.width <= bounds.width &&
          rect.y >= 0 &&
          rect.y + rect.height <= bounds.height,
      );
      const outlines = page.locator('[data-grade-review="compare"] [data-cut-line]');
      assert.equal(await outlines.count(), 2);
      for (const path of await outlines.all()) {
        const box = await path.boundingBox();
        assert(
          rect.x + rect.width <= box.x ||
            rect.x >= box.x + box.width ||
            rect.y + rect.height <= box.y ||
            rect.y >= box.y + box.height,
          JSON.stringify({ rect, box, tag }),
        );
      }
    }
    if (tag === 'notch' || tag === 'neck') {
      assert.equal(await page.locator('[data-hint-peer]').count(), 1);
      const numbers = [...text.matchAll(/([\d.]+) mm/g)].map((m) => Number(m[1]));
      assert.deepEqual(numbers, tag === 'notch' ? [142.34, 152.07, 9.73] : [99.97, 102.78, 2.81]);
    }
    if (['segment', 'segment-first', 'cut'].includes(tag)) {
      assert.equal(await page.locator('[data-hint-peer]').count(), 1);
      const rect = await info.boundingBox();
      assert(rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width);
      if (tag.startsWith('segment')) {
        const numbers = [...text.matchAll(/([\d.]+) mm/g)].map((m) => Number(m[1]));
        assert.deepEqual(numbers, [278.23, 296.25, 18.02]);
        assert(Math.abs(numbers[tag === 'segment' ? 1 : 0] - length) < 0.02);
        const peer = page.locator('[data-hint-peer]');
        const source = page.locator('[data-fit-measure]');
        // Compare both projected centreline endpoints. Stroke widths and cap
        // styles differ between the source and the thicker hover overlay.
        const project = (el) =>
          el.evaluate((path) => {
            const m = path.getScreenCTM();
            return Array.from(path.points, ({ x, y }) => {
              const p = new DOMPoint(x, y).matrixTransform(m);
              return [p.x, p.y];
            });
          });
        const actual = [await project(peer), await project(page.locator('[data-hint-path]'))];
        const expected = [await project(source.first()), await project(source.last())];
        const order = (paths) =>
          paths.sort((a, b) => a[0][0] - b[0][0] || a.at(-1)[0] - b.at(-1)[0]);
        order(actual);
        order(expected);
        for (const [j, path] of actual.entries()) {
          assert.equal(path.length, expected[j].length);
          for (const [i, [x, y]] of path.entries())
            assert(
              Math.hypot(x - expected[j][i][0], y - expected[j][i][1]) < 0.1,
              JSON.stringify({ actual, expected }),
            );
        }
      }
    }
    if (tag === 'stitch')
      assert(Math.abs(parseFloat(text.match(/([\d.]+) mm/)[1]) - length) < 0.02, text);
    await capture('hint-' + tag);
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else await page.mouse.move(2, 2);
    await info.waitFor({ state: 'hidden', timeout: 2000 });
  };
  if (process.argv.includes('--native-allowance')) {
    const action = (name) => gradeCommand(studio, press, name);
    const piece = studio.getByLabel('Graded piece', { exact: true });
    const note = studio.locator('[data-grade-allowance-note]');
    const snapshot = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries(localStorage).filter(([k]) => k.includes('shirt-workspace-pieces')),
        ),
      );
    const records = (kind, size = 'L') =>
      studio
        .locator(
          '[data-grade-overlay="sheet"] [data-grade-layer="' +
            kind +
            '"][data-grade-art-size="' +
            size +
            '"] > polyline',
        )
        .evaluateAll((els) => els.map((el) => el.getAttribute('points')));
    const preview = async (mm = 10, master = 'CUT') => {
      await action('LAYERS');
      await action('ALLOWANCE');
      await studio.getByLabel('Allowance size').selectOption('L');
      assert.equal(
        await studio
          .locator('.grade-sizebar')
          .getByRole('button', { name: 'L', exact: true })
          .getAttribute('aria-pressed'),
        'true',
      );
      await press(studio.getByRole('radio', { name: master, exact: true }));
      await studio.getByLabel('Allowance width (mm)', { exact: true }).fill(String(mm));
      await action('PREVIEW ALLOWANCE');
    };
    await piece.selectOption('FP_R');
    await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
    await editGrade(studio, press);
    const before = await snapshot();
    const marks = await records('notches');
    assert.equal(marks.length, 2);
    const sewing = await records('sewing');
    await preview();
    await note.waitFor({ timeout: 5000 });
    assert.match(await note.innerText(), /2 notches kept/);
    const changed = await records('sewing');
    assert(changed.length && sewing.length);
    assert.notDeepEqual(changed, sewing);
    assert.deepEqual(await records('notches'), marks);
    assert.deepEqual(await snapshot(), before);
    const prior = studio.locator('[data-grade-overlay="sheet"] [data-allowance-before="sewing"]');
    const toggle = note.getByRole('button', { name: 'Show previous contour' });
    const sizes = studio.locator('[data-grade-overlay="sheet"] [data-grade-size]');
    const checkCompare = async () => {
      assert.equal(await prior.count(), 1);
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      assert.equal(await sizes.count(), 1);
      assert.equal(await sizes.first().getAttribute('data-grade-size'), 'L');
      assert(
        await note.evaluate(
          (el) =>
            el.clientWidth >= el.scrollWidth &&
            el.parentElement.clientHeight >= el.parentElement.scrollHeight,
        ),
      );
    };
    await checkCompare();
    await press(toggle);
    assert.equal(await prior.count(), 0);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await records('sewing'), changed);
    await press(toggle);
    await checkCompare();
    await capture('allowance-native');
    if (touch) {
      await rotate(true);
      assert.deepEqual(await records('notches'), marks);
      await checkCompare();
      await capture('allowance-portrait');
      await rotate(false);
    }
    await action('CANCEL');
    assert.equal(await prior.count(), 0);
    assert((await sizes.count()) > 1);
    assert.deepEqual(await records('sewing'), sewing);
    assert.deepEqual(await snapshot(), before);
    await preview();
    await action('APPLY');
    const saved = await snapshot();
    assert.notDeepEqual(saved, before);
    assert.deepEqual(await records('sewing'), changed);
    assert.deepEqual(await records('notches'), marks);
    await page.keyboard.press('Control+z');
    // Undo must also restore the absence of a record on the first edit.
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records('sewing'), sewing);
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await snapshot(), saved);
    assert.deepEqual(await records('sewing'), changed);
    assert.deepEqual(await records('notches'), marks);
    console.log(
      'Right front L: two unchanged cut marks, new stitching, cancel, apply, undo, redo',
      device,
    );
    if (process.argv.includes('--height-allowance')) {
      await piece.selectOption('SL_R');
      await editGrade(studio, press);
      await preview(10);
      await action('APPLY');
      const original = await records('notches');
      const originalSeam = await records('sewing');
      const grain = await records('grain');
      assert(grain.length);
      assert.equal(original.length, 3);
      assert(originalSeam.length);
      await action('SIZES · L');
      await studio.getByLabel('Series action').selectOption('heights');
      await studio.getByLabel('Original height in cm').fill('170');
      await studio.getByLabel('Heights including original').fill('170 176 182 188');
      await action('SET HEIGHTS');
      const row = studio.locator('[data-grade-menu="sizes"] [data-height-cells]');
      await press(row.getByRole('button', { name: 'Create L/176', exact: true }));
      assert.match(await row.innerText(), /COPY CUT \+ STITCHING \+ NOTCHES/);
      await press(row.getByText('DXF CODE', { exact: true }));
      assert.equal(await row.getByLabel('Height size code').inputValue(), 'LH176');
      await press(row.getByText('DXF CODE', { exact: true }));
      await capture('height-allowance-copy');
      await action('ADD CUT');
      await studio
        .getByRole('button', { name: 'SIZES · L/176', exact: true })
        .waitFor({ timeout: 8000 });
      const size = 'LH176';
      // The shaft is defined in millimetres. Arrowhead wings stay a fixed
      // number of pixels as the available drawing area changes.
      const copiedGrain = await records('grain', size);
      assert.equal(copiedGrain[0], grain[0]);
      assert.equal(copiedGrain.length, grain.length);
      for (let i = 1; i < grain.length; i++)
        assert.equal(copiedGrain[i].split(' ')[1], grain[i].split(' ')[1]);
      assert.deepEqual(await records('notches', size), original);
      assert.deepEqual(await records('sewing', size), originalSeam);
      const copied = await snapshot();
      await action('LAYERS');
      await action('ALLOWANCE');
      const selector = studio.getByLabel('Allowance size');
      assert.equal(await selector.inputValue(), size);
      assert.equal(await selector.locator('option:checked').innerText(), 'L/176');
      await studio.getByLabel('Allowance width (mm)', { exact: true }).fill('8');
      await action('PREVIEW ALLOWANCE');
      await note.waitFor({ timeout: 5000 });
      assert.match(await note.innerText(), /L\/176 · Stitching/);
      assert.match(await note.innerText(), /3 notches kept/);
      const newSeam = await records('sewing', size);
      assert(newSeam.length);
      assert.notDeepEqual(newSeam, originalSeam);
      assert.deepEqual(await snapshot(), copied);
      if (touch) await rotate(true);
      await capture('height-allowance-preview');
      await action('APPLY');
      assert.deepEqual(await records('notches', size), original);
      assert.deepEqual(await records('sewing', size), newSeam);
      const altered = await snapshot();
      assert.notDeepEqual(altered, copied);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), copied);
      assert.deepEqual(await records('sewing', size), originalSeam);
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), altered);
      assert.deepEqual(await records('sewing', size), newSeam);
      if (touch) await rotate(false);
      await action('LAYERS');
      await action('ALLOWANCE');
      assert.equal(await selector.inputValue(), size);
      await press(studio.getByRole('radio', { name: 'SEWING', exact: true }));
      await studio.getByLabel('Allowance width (mm)', { exact: true }).fill('15');
      await action('PREVIEW ALLOWANCE');
      await note.waitFor({ timeout: 5000 });
      assert.match(await note.innerText(), /L\/176 · Cut/);
      assert.match(await note.innerText(), /3 notches moved/);
      const recut = await records('notches', size);
      assert.equal(recut.length, 3);
      assert(recut.every((m, i) => original[i] !== m));
      assert.deepEqual(await records('sewing', size), newSeam);
      assert.deepEqual(await snapshot(), altered);
      const overlay = studio.locator('[data-grade-overlay="sheet"]');
      const last = overlay.locator('[data-allowance-prior-mark="notches"]');
      const current = overlay.locator(
        '[data-grade-layer="notches"][data-grade-art-size="LH176"] > polyline',
      );
      assert.equal(await last.count(), 3);
      await inspectLine(
        last.nth(1),
        'prior-mark',
        /Left corner to notch[\s\S]*Previous notch/,
        0.25,
      );
      await inspectLine(current.nth(1), 'new-mark', /Left corner to notch[\s\S]*Notch/, 0.25);
      await inspectLine(overlay.locator('[data-grade-size="LH176"]'), 'recut', /New cut/, 0.18);
      await action('APPLY');
      assert.deepEqual(await records('notches', size), recut);
      const cutSaved = await snapshot();
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), altered);
      assert.deepEqual(await records('notches', size), original);
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), cutSaved);
      assert.deepEqual(await records('notches', size), recut);
      assert.deepEqual(await records('sewing', size), newSeam);
      await press(
        studio.locator('.grade-desk-tabs').getByRole('button', { name: 'SEAMS', exact: true }),
      );
      const board = studio.locator('[data-seam-desk]');
      const select = board.getByLabel('Seam pair', { exact: true });
      await select.waitFor({ timeout: 90000 });
      const armhole = select.locator('option').filter({ hasText: 'Right armhole 1' });
      await select.selectOption(await armhole.getAttribute('value'));
      const heightChoice = board.getByLabel('Seam size', { exact: true });
      await board.locator('[data-grade-pair="LH176"]').waitFor({ timeout: 90000 });
      console.log('Height seam check', device, await board.innerText());
      assert.equal(await heightChoice.inputValue(), size);
      assert.equal(await heightChoice.locator('option:checked').innerText(), 'L/176');
      assert.match(await board.innerText(), /Right front needs a cut for L\/176/i);
      const activeCut = board.getByRole('img', { name: 'Right sleeve · L/176', exact: true });
      await activeCut.waitFor();
      assert.equal(await activeCut.locator('[data-pattern-preview="SL_R"]').count(), 1);
      assert.equal(await board.locator('[data-pattern-preview="FP_R"]').count(), 0);
      await capture('height-missing');
      assert.equal(await board.getByRole('button', { name: 'WALK', exact: true }).count(), 0);
      await action('COMPARE HEIGHTS');
      assert.equal(await board.locator('[data-grade-size-check]').count(), 2);
      assert.doesNotMatch(await board.innerText(), /LH176|L\/182|L\/188/);
      if (touch) await rotate(true);
      await capture('height-seams');
      await action('Check size L/170');
      await board.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
      assert.equal(await heightChoice.locator('option:checked').innerText(), 'L/170');
      if (touch) await rotate(false);
      await press(board.getByRole('button', { name: 'GRADING', exact: true }));
      assert.deepEqual(await snapshot(), cutSaved);
      assert.deepEqual(await records('notches'), original);
      assert.deepEqual(await records('sewing'), originalSeam);
      await action('L/176');
      await press(
        studio.locator('.grade-desk-tabs').getByRole('button', { name: 'SEAMS', exact: true }),
      );
      await board.locator('[data-grade-pair="LH176"]').waitFor({ timeout: 90000 });
      await select.selectOption(await armhole.getAttribute('value'));
      const returnLink = studio.getByRole('button', {
        name: 'Return to Right armhole 1 · L/176',
        exact: true,
      });
      const resumeSeam = async (expected) => {
        assert.equal(await returnLink.locator('strong').innerText(), 'L/176');
        assert(
          await returnLink.evaluate((el) =>
            [el, ...el.querySelectorAll('span,strong')].every(
              (child) => child.scrollWidth <= child.clientWidth + 1,
            ),
          ),
          'clipped return label',
        );
        await press(returnLink);
        await board.locator('[data-grade-pair="LH176"]').waitFor({ timeout: 90000 });
        assert.equal(await piece.inputValue(), 'SL_R');
        assert.equal(await heightChoice.inputValue(), size);
        assert.equal(await select.locator('option:checked').innerText(), 'Right armhole 1');
        assert.equal(await board.getByLabel('Seam tolerance unit').inputValue(), '%');
        assert.equal(await board.getByLabel('Seam tolerance', { exact: true }).inputValue(), '1.8');
        assert.equal(
          await board
            .getByRole('button', { name: 'ISSUES', exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        assert.equal(
          await board.getByRole('button', { name: 'HIDE HEIGHTS', exact: true }).count(),
          1,
        );
        assert.deepEqual(await snapshot(), expected);
        assert.equal(await board.getByRole('button', { name: 'WALK', exact: true }).count(), 0);
      };
      await board.getByLabel('Seam tolerance unit').selectOption('%');
      await board.getByLabel('Seam tolerance', { exact: true }).fill('1.8');
      await press(board.getByRole('button', { name: 'ISSUES', exact: true }));
      await press(board.getByRole('button', { name: 'Open Right front', exact: true }));
      const setup = studio.getByLabel('Original height in cm');
      await setup.waitFor({ timeout: 10000 });
      assert.equal(await piece.inputValue(), 'FP_R');
      assert.equal(await setup.inputValue(), '170');
      assert.equal(
        await studio.getByLabel('Heights including original').inputValue(),
        '170 176 182 188',
      );
      assert.deepEqual(await snapshot(), cutSaved);
      await capture('height-partner');
      await resumeSeam(cutSaved);
      assert.match(await board.innerText(), /Right front needs a cut for L\/176/i);
      await press(board.getByRole('button', { name: 'Open Right front', exact: true }));
      await setup.waitFor({ timeout: 10000 });
      await action('SET HEIGHTS');
      const empty = await snapshot();
      assert.notDeepEqual(empty, cutSaved);
      assert.match(await row.innerText(), /L\/176 · COPY CUT/);
      assert.equal(await row.getByLabel('Copy height from').inputValue(), 'L');
      assert.equal(await records('notches', size).then((marks) => marks.length), 0);
      await action('ADD CUT');
      await studio.getByRole('button', { name: 'SIZES · L/176', exact: true }).waitFor();
      assert.deepEqual(await records('notches', size), marks);
      const completed = await snapshot();
      assert.notDeepEqual(completed, empty);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), empty);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), cutSaved);
      await page.keyboard.press('Control+Shift+z');
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), completed);
      if (touch) await rotate(true);
      const bottom = studio.locator('.grade-quick');
      assert(
        await bottom.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        'clipped grading footer',
      );
      assert(
        await returnLink.evaluate(
          (e) =>
            e.getBoundingClientRect().right <
            document.querySelector('.grade-zoom').getBoundingClientRect().left,
        ),
      );
      await capture('height-added');
      await resumeSeam(completed);
      const otherCut = board.getByRole('img', { name: 'Right front · L/176', exact: true });
      await otherCut.waitFor({ timeout: 10000 });
      assert.equal(await activeCut.count(), 1);
      assert.equal(await otherCut.locator('[data-pattern-preview="FP_R"]').count(), 1);
      console.log('Height stitching availability', device, await board.innerText());
      assert.match(await board.innerText(), /Check both stitching lines · L\/176/);
      assert.equal(await board.locator('.seam-table th').count(), 2);
      const scales = await board
        .locator('.seam-board svg[data-seam-paper] [data-cut-preview]')
        .evaluateAll((els) => els.map((el) => el.getScreenCTM().a));
      assert.equal(scales.length, 2);
      assert(Math.abs(scales[0] - scales[1]) < 0.00001);
      await capture('height-return');
      await inspectLine(
        activeCut.locator('[data-cut-line]'),
        'unassembled-sleeve',
        /Right sleeve · L\/176[\s\S]*Cut[\s\S]*mm/,
        0.18,
      );
      await inspectLine(
        otherCut.locator('[data-sewing-line]'),
        'unassembled-front',
        /Right front · L\/176[\s\S]*Stitching[\s\S]*mm/,
        0.72,
      );
      await press(board.getByRole('button', { name: 'Show stitching', exact: true }));
      const localWalk = board.getByRole('button', { name: 'WALK', exact: true });
      await localWalk.waitFor({ timeout: 10000 });
      console.log('Live stitching preview', device, await board.innerText());
      assert.match(await board.innerText(), /Right sleeve is longer by 2\.73 mm/);
      assert.match(await board.innerText(), /2D preview · Ease not set/);
      await capture('height-stitching');
      assert.equal(await board.getByRole('button', { name: 'MOVE EDGE' }).count(), 0);
      assert.deepEqual(await snapshot(), completed);
      await press(localWalk);
      const previewSection = board.getByLabel('Walk section');
      await previewSection.selectOption('1');
      await capture('height-stitching-walk');
      console.log('Live stitching walk', device, await board.innerText());
      const walkSection = async () => {
        const lengths = await board.locator('[data-seam-reading] figcaption > b').allInnerTexts();
        assert.equal(lengths.length, 2);
        const result = await board.locator('[data-grade-section="1"]').innerText();
        return [...lengths, result].join(' ');
      };
      const localSection = await walkSection();
      assert.match(localSection, /Right sleeve is longer by 0\.88 mm/);
      await press(board.getByRole('radio', { name: /^align seams$/i }));
      assert.equal(await board.locator('[data-walk-piece]').count(), 2);
      await capture('height-stitching-aligned');
      assert.equal(await board.getByRole('radio', { name: /^check ends$/i }).count(), 0);
      assert.equal(await board.getByRole('button', { name: /level cut|move edge/i }).count(), 0);
      await press(board.getByRole('radio', { name: /^pieces$/i }));
      await previewSection.selectOption('1');
      await action('TO LENS');
      const localReturn = studio
        .getByRole('button', { name: 'Return to seam pair', exact: true })
        .filter({ hasText: 'L/176' });
      await localReturn.waitFor({ timeout: 10000 });
      const reading = studio.locator('[data-walk-reading="1"]');
      await reading.waitFor({ timeout: 15000 });
      assert.deepEqual(
        (await reading.innerText()).match(/[\d.]+ mm/g).sort(),
        localSection.match(/[\d.]+ mm/g).sort(),
      );
      await capture('height-stitching-lens');
      await press(localReturn);
      await previewSection.waitFor({ timeout: 15000 });
      assert.equal(await previewSection.inputValue(), '1');
      assert.deepEqual(await snapshot(), completed);
      await press(board.getByRole('button', { name: '‹ SEAM PAIRS', exact: true }));
      await press(board.getByRole('button', { name: 'Show cuts', exact: true }));
      assert.equal(await localWalk.count(), 0);
      assert.deepEqual(await snapshot(), completed);
      await press(board.getByRole('button', { name: 'Undo grading', exact: true }));
      await board
        .getByRole('button', { name: 'Open Right front', exact: true })
        .waitFor({ timeout: 90000 });
      assert.equal(await otherCut.count(), 0);
      assert.deepEqual(await snapshot(), empty);
      await press(board.getByRole('button', { name: 'Redo grading', exact: true }));
      await otherCut.waitFor({ timeout: 90000 });
      assert.deepEqual(await snapshot(), completed);
      if (touch) await rotate(false);
      console.log(
        'Returned twice to Right armhole 1 L/176 · issues ±1.8% · both cuts · undo/redo from seams',
        device,
      );
      const undoSeam = board.getByRole('button', { name: 'Undo grading', exact: true });
      await press(undoSeam);
      await press(undoSeam);
      await board.locator('[data-grade-pair="LH176"]').waitFor({ timeout: 90000 });
      assert.deepEqual(await snapshot(), cutSaved);
      await heightChoice.selectOption('M');
      await board.locator('[data-grade-pair="M"]').waitFor({ timeout: 90000 });
      assert.match(await board.innerText(), /Right front needs a height for M\/170/);
      assert.equal(await board.getByRole('button', { name: 'WALK', exact: true }).count(), 0);
      await press(board.getByRole('button', { name: 'Open Right front', exact: true }));
      await setup.waitFor({ timeout: 10000 });
      await action('SET HEIGHTS');
      assert.deepEqual(await snapshot(), empty);
      assert.equal(await row.getByRole('button', { name: 'ADD CUT', exact: true }).count(), 0);
      await action('Return to Right armhole 1 · M/170');
      await board.locator('[data-grade-pair="M"]').waitFor({ timeout: 90000 });
      assert.equal(await heightChoice.locator('option:checked').innerText(), 'M/170');
      console.log('Primary height verified', device, await board.innerText());
      await capture('height-primary');
      assert.match(await board.innerText(), /258\.32 mm/);
      assert.match(await board.innerText(), /258\.11 mm/);
      await press(board.getByRole('button', { name: 'WALK', exact: true }));
      await board
        .getByRole('button', { name: '‹ SEAM PAIRS', exact: true })
        .waitFor({ timeout: 10000 });
      const section = board.getByLabel('Walk section');
      await section.selectOption('1');
      const contact = board.locator('[data-seam-pin]').first();
      const beforeLens = await contact.getAttribute('transform');
      assert(beforeLens);
      const currentSection = await walkSection();
      await capture('height-primary-walk');
      await action('TO LENS');
      const resumeWalk = studio.getByRole('button', { name: 'Return to seam pair', exact: true });
      await resumeWalk.filter({ hasText: 'M/170' }).waitFor({ timeout: 10000 });
      await studio
        .locator('[data-grade-lens-viewport] [data-grade-contact]')
        .first()
        .waitFor({ timeout: 15000 });
      if (touch) await rotate(true);
      const lensSection = studio.locator('[data-walk-reading="1"]');
      const measuredSection = await lensSection.innerText();
      console.log('Walk / Lens section readings', device, currentSection, measuredSection);
      assert.match(measuredSection, /Notch 1 → End/);
      assert.match(measuredSection, /Right front is longer by/);
      assert.deepEqual(
        measuredSection.match(/[\d.]+ mm/g).sort(),
        currentSection.match(/[\d.]+ mm/g).sort(),
      );
      assert.doesNotMatch(await resumeWalk.innerText(), /0\.21/);
      await capture('height-primary-lens');
      assert(
        await bottom.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        'clipped Lens footer',
      );
      await press(resumeWalk);
      await section.waitFor({ timeout: 90000 });
      assert.equal(await section.inputValue(), '1');
      assert.equal(await contact.getAttribute('transform'), beforeLens);
      await action('‹ SEAM PAIRS');
      await board.locator('[data-grade-pair="M"]').waitFor({ timeout: 90000 });
      assert.equal(await heightChoice.locator('option:checked').innerText(), 'M/170');
      assert.equal(await board.getByLabel('Seam tolerance', { exact: true }).inputValue(), '1.8');
      if (touch) await rotate(false);
      console.log('Same contact, second section and tolerance after Lens', device);
      assert.deepEqual(await snapshot(), empty);
      console.log('Primary M/170 Walk available after confirming height only', device);
      console.log(
        'SL_R L/170 to L/176, 10 to 8 to 15 mm, 3 notches, partner FP_R setup, add, undo, redo',
        device,
      );
      return;
    }
    if (process.argv.includes('--review-allowance-notches')) {
      const match = studio.locator('[data-notch-decision]');
      const target = studio.locator('[data-grade-overlay="sheet"] [data-notch-review-target]');
      const checkStep = async (step) => {
        await studio.locator('[data-notch-decision="' + step + '"]').waitFor({ timeout: 8000 });
        await studio
          .locator('[data-grade-overlay="sheet"] [data-notch-review-target="' + (step - 1) + '"]')
          .waitFor({ timeout: 5000 });
        assert.equal(await target.count(), 1);
        assert.equal(await note.count(), 0);
        const box = await match.boundingBox();
        assert(
          box &&
            box.x >= -1 &&
            box.y >= -1 &&
            box.x + box.width <= page.viewportSize().width + 1 &&
            box.y + box.height <= page.viewportSize().height + 1,
          JSON.stringify(box),
        );
        assert.deepEqual(await snapshot(), saved);
        console.log('Notch review', device, step, box, await match.innerText());
      };
      await preview(15, 'SEWING');
      await checkStep(1);
      await capture('review-armhole');
      await action('Keep & next');
      await checkStep(2);
      await capture('review-neck');
      if (touch) {
        await rotate(true);
        await checkStep(2);
        await capture('review-neck-portrait');
        await rotate(false);
      }
      await action('Back to width');
      const width = studio.getByLabel('Allowance width (mm)', { exact: true });
      assert.equal(Number(await width.inputValue()), 15);
      await action('PREVIEW ALLOWANCE');
      await checkStep(1);
      const decide = async () => {
        await action('Keep & next');
        await checkStep(2);
        await action('Keep & preview');
        await note.waitFor({ timeout: 8000 });
        assert.equal(await match.count(), 0);
        assert.equal(await target.count(), 0);
        assert.deepEqual(await records('sewing'), changed);
        assert.deepEqual(await snapshot(), saved);
        const moved = await records('notches');
        assert.equal(moved.length, 2);
        assert(moved.every((m, i) => m !== marks[i]));
        return moved;
      };
      const moved = await decide();
      await capture('review-preview');
      await action('CANCEL');
      assert.deepEqual(await snapshot(), saved);
      assert.deepEqual(await records('notches'), marks);
      await preview(15, 'SEWING');
      await checkStep(1);
      assert.deepEqual(await decide(), moved);
      await action('APPLY');
      const committed = await snapshot();
      assert.notDeepEqual(committed, saved);
      assert.deepEqual(await records('notches'), moved);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), saved);
      assert.deepEqual(await records('notches'), marks);
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), committed);
      assert.deepEqual(await records('notches'), moved);
      console.log('Notch approval, reset, cancel, apply and single undo/redo passed', device);
      return;
    }
    await piece.selectOption('SL_R');
    await editGrade(studio, press);
    await preview(21);
    await studio
      .getByRole('alert')
      .filter({ hasText: /Check the circled notch/ })
      .waitFor({ timeout: 5000 });
    assert.equal(await note.count(), 0);
    assert.deepEqual(await snapshot(), saved);
    const review = studio.getByRole('img', { name: /Right sleeve · L · unmatched notch/ });
    await review.waitFor({ timeout: 5000 });
    const target = await review
      .locator(':scope > circle')
      .evaluate((circle) => [
        Number(circle.getAttribute('cx')),
        -Number(circle.getAttribute('cy')),
      ]);
    const visible = await review.locator('[data-cad-pattern-notch]').count();
    assert.equal(visible, 3);
    assert(Math.abs(target[0] - 521.6682) < 0.001 && Math.abs(target[1] - 1359.9381) < 0.001);
    await capture('allowance-protected');
    const width = studio.getByLabel('Allowance width (mm)', { exact: true });
    await width.fill('8');
    await action('PREVIEW ALLOWANCE');
    await checkCompare();
    const next = studio.locator(
      '[data-grade-overlay="sheet"] [data-grade-layer="sewing"][data-grade-art-size="L"] > polyline',
    );
    await inspectLine(prior, 'before', /Previous stitching/, 0.18);
    await inspectLine(next, 'after', /New stitching/, 0.18);
    await capture('allowance-compare');
    await action('CANCEL');
    assert.deepEqual(await snapshot(), saved);
    await preview(10);
    assert.equal(await review.count(), 0);
    assert.deepEqual(await snapshot(), saved);
    console.log(
      'Right sleeve L: unsupported third notch at 21 mm kept the original stitching',
      device,
    );
    const sleeveMarks = await records('notches');
    assert.equal(sleeveMarks.length, 3);
    await checkCompare();
    assert.match(await note.innerText(), /3 notches kept/);
    assert.deepEqual(await records('notches'), sleeveMarks);
    assert.deepEqual(await snapshot(), saved);
    await capture('allowance-sleeve');
    await action('APPLY');
    const sleeve = await snapshot();
    assert.notDeepEqual(sleeve, saved);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await snapshot(), saved);
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await snapshot(), sleeve);
    console.log(
      'Right sleeve L: verified 10 mm inset after correction, three original notches and history',
      device,
    );
    if (process.argv.includes('--local-edge')) {
      const open = async () => {
        await action('LAYERS');
        await action('ALLOWANCE');
        await studio.getByLabel('Allowance size').selectOption('L');
        await press(studio.getByRole('radio', { name: 'SEWING', exact: true }));
      };
      const runs = studio.locator('[data-grade-overlay="sheet"] [data-allowance-edge]');
      const selector = studio.getByLabel('Allowance edge', { exact: true });
      const edgeWidth = studio.getByLabel('Edge width (mm)', { exact: true });
      const stitching = await records('sewing');
      const cap = async () => {
        await open();
        await runs.first().waitFor({ timeout: 5000 });
        assert.equal(await runs.count(), 4);
        assert.equal(await selector.locator('option').count(), 4);
        const choose = async (index) => {
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
              ),
          );
          const [x, y, hit] = await runs.nth(index).evaluate((el) => {
            const p = el
              .getPointAtLength(el.getTotalLength() * 0.5)
              .matrixTransform(el.getScreenCTM());
            return [
              p.x,
              p.y,
              document.elementFromPoint(p.x, p.y)?.getAttribute('data-allowance-edge'),
            ];
          });
          assert.equal(hit, String(index), JSON.stringify({ x, y, hit }));
          if (touch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          assert.equal(await selector.inputValue(), String(index));
        };
        await inspectLine(runs.nth(1), 'stitch', /Stitching/);
        assert.equal(await selector.inputValue(), '0');
        await choose(3);
        assert.match(await selector.locator('option:checked').innerText(), /400.05/);
        if (touch) {
          await rotate(true);
          await choose(1);
          await choose(3);
          await capture('edge-hem-portrait');
          await rotate(false);
        }
        await choose(1);
        assert.match(await selector.locator('option:checked').innerText(), /541.22/);
        const readout = studio.locator('.grade-lens [data-allowance-measure]');
        if (await studio.locator('.grade-lens').isVisible())
          assert.match(await readout.innerText(), /Edge length[\s\S]*541.22 mm/i);
        await edgeWidth.fill('15');
        await capture('edge-picker');
        await action('PREVIEW ALLOWANCE');
        await note.waitFor({ timeout: 5000 });
        assert.match(await note.innerText(), /3 notches moved/);
        assert.deepEqual(await records('sewing'), stitching);
        assert.notDeepEqual(await records('notches'), sleeveMarks);
        assert.deepEqual(await snapshot(), sleeve);
        await capture('edge-cap');
      };
      await cap();
      await action('CANCEL');
      assert.deepEqual(await snapshot(), sleeve);
      await cap();
      await action('APPLY');
      const applied = await snapshot();
      assert.notDeepEqual(applied, sleeve);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), sleeve);
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), applied);
      console.log(
        'Right sleeve L: cap picked on the sheet, 3 transferred notches, fixed stitching, cancel, undo and redo',
        device,
      );
      await piece.selectOption('FP_R');
      await editGrade(studio, press);
      await open();
      assert.equal(await runs.count(), 6);
      await selector.selectOption('4');
      assert.equal(
        await studio.locator('[data-grade-overlay="sheet"] [data-allowance-selected="4"]').count(),
        1,
      );
      await edgeWidth.fill('15');
      await action('PREVIEW ALLOWANCE');
      await note.waitFor({ timeout: 5000 });
      assert.match(await note.innerText(), /2 notches kept/);
      assert.deepEqual(await records('notches'), marks);
      await capture('edge-side');
      await action('CANCEL');
      console.log('Right front L: six runs, separate side allowance, marks unchanged', device);
    }
    if (process.argv.includes('--transfer')) {
      await piece.selectOption('CLR_3');
      await editGrade(studio, press);
      await preview(10);
      await action('APPLY');
      const original = await snapshot(),
        fixed = await records('sewing'),
        raw = await records('notches');
      assert.equal(raw.length, 5);
      await preview(15, 'SEWING');
      await note.waitFor({ timeout: 8000 });
      const detail = await note.innerText();
      assert.match(detail, /326 points matched/);
      assert.match(detail, /5 notches moved/);
      const old = studio.locator(
        '[data-grade-overlay="sheet"] [data-allowance-prior-mark="notches"]',
      );
      const moved = await records('notches');
      assert.equal(moved.length, 5);
      assert.equal(await old.count(), 5);
      assert.deepEqual(await records('sewing'), fixed);
      assert.deepEqual(await snapshot(), original);
      const coords = (s) => s.trim().split(/[ ,]+/).map(Number);
      moved.forEach((value, i) => {
        const [x, y] = coords(value),
          [a, b] = coords(raw[i]);
        assert(Math.abs(Math.hypot(x - a, y - b) - 5) < 0.05);
      });
      await press(toggle);
      assert.equal(await old.count(), 0);
      assert.deepEqual(await records('notches'), moved);
      await press(toggle);
      await capture('allowance-transfer');
      const locate = note.getByRole('button', { name: 'Locate moved notch' });
      const measure = studio.locator('[data-allowance-measure]');
      const shift = studio.locator('[data-grade-overlay="sheet"] [data-grade-mark-path="L"]');
      const checkShift = async (i) => {
        await shift.waitFor({ timeout: 3000 });
        const [x, y] = coords(moved[i]);
        const [a, b] = await shift.evaluate((el) => [el.points[1].x, el.points[1].y]);
        assert(Math.hypot(x - a, y - b) < 0.001);
        assert.match(await measure.innerText(), /Notch shift[\s\S]*5\.0[0-2] mm/i);
      };
      if (!touch) {
        await locate.hover();
        await checkShift(0);
        await toggle.hover();
        assert.equal(await shift.count(), 0);
      }
      await press(locate);
      await checkShift(0);
      await capture('transfer-notches');
      for (let i = 1; i < 5; i++) {
        await press(locate);
        await checkShift(i);
      }
      await press(locate);
      assert.equal(await shift.count(), 0);
      if (touch) {
        await rotate(true);
        assert.equal(await old.count(), 5);
        assert.deepEqual(await records('notches'), moved);
        await capture('allowance-transfer-portrait');
        await rotate(false);
      }
      await action('CANCEL');
      assert.deepEqual(await snapshot(), original);
      assert.deepEqual(await records('notches'), raw);
      await preview(15, 'SEWING');
      await action('APPLY');
      const result = await snapshot();
      assert.notDeepEqual(original, result);
      assert.deepEqual(await records('notches'), moved);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await snapshot(), original);
      assert.deepEqual(await records('notches'), raw);
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await snapshot(), result);
      assert.deepEqual(await records('notches'), moved);
      console.log(
        'Collar L: fixed stitching, five notches transferred, before, cancel, apply, undo and redo',
        device,
      );
    }
    return;
  }
  if (process.argv.includes('--cut-desk')) {
    const desk = studio.locator('[data-seam-desk]');
    const click = async (name, root = desk) =>
      press(root.getByRole('button', { name, exact: true }));
    const seam = desk.getByLabel('Seam pair', { exact: true });
    const choose = async (name) => {
      await seam.selectOption(
        await seam.locator('option').filter({ hasText: name }).first().getAttribute('value'),
      );
      await desk.locator('[data-grade-pair]').waitFor({ timeout: 90000 });
    };
    const piece = studio.getByLabel('Graded piece', { exact: true });
    if (process.argv.includes('--named-ruler')) {
      await piece.selectOption('FP_R');
      // Prepare one real M → L rule in this disposable context. The new
      // notch and the contour change below both go through the UI.
      const linked = process.argv.includes('--linked-notch');
      const readLinked = (prepare = false) =>
        page.evaluate(
          async ({ prepare, reverse }) => {
            const {
              fixture,
              baseFixture,
              workspacePattern,
              patternMarks,
              prepare: save,
            } = window.linkedDrawing;
            const root = '/src/components/managers/lekalo/';
            const { readPieceGrading } = await import(root + 'grading/operations.ts');
            const { gradeScene } = await import(root + 'grading/view.ts');
            const { gradeArtwork } = await import(root + 'grading/layers.ts');
            const { markPreview, markOverlay } = await import(root + 'grading/marks.ts');
            const id = 'FP_R';
            const model = readPieceGrading(baseFixture, workspacePattern, id);
            const scene = gradeScene(model);
            const art = gradeArtwork(fixture, id, 'M');
            if (prepare) {
              const { gradeFrontLabels } = await import(root + 'grading/front-landmarks.ts');
              const { frontRulerOrigins, alongRun } = await import(root + 'grading/front-ruler.ts');
              const { contourRuler } = await import(root + 'grading/contour-ruler.ts');
              const { measuredNotch, rulerReference } = await import(
                root + 'grading/ruler-notch.ts'
              );
              const { applyShirtDrawnMarks } = await import(root + 'pattern-marks.ts');
              const origin = (size) => {
                const origins = frontRulerOrigins(
                  scene,
                  size,
                  gradeFrontLabels(scene, size),
                  art.get(size)?.sewing,
                );
                const start = origins.find(
                  (o) => o.name === (reverse ? 'Underarm' : 'Shoulder tip'),
                );
                const side = start.before.name === 'Armhole' ? 'before' : 'after';
                return { origins, start, side, path: start[side].cut };
              };
              const { origins, start, side, path } = origin('M');
              const line = contourRuler(
                model,
                fixture,
                'M',
                origins,
                start,
                { side, mm: 21, stitching: false },
                alongRun(path, 21).at,
              );
              const mark = measuredNotch(
                fixture,
                id,
                line.notchAt,
                rulerReference(line),
                crypto.randomUUID(),
              );
              const drawn = gradeArtwork(applyShirtDrawnMarks(fixture, [mark]), id, 'M');
              const index = drawn.get('M').features.notches.findIndex((n) => n.markId === mark.id);
              const at = alongRun(origin('L').path, 50).at;
              const result = markPreview(
                model,
                scene,
                drawn,
                { kind: 'notches', size: 'L', index },
                { mode: 'xy', offset: { x: at.x - line.notchAt.x, y: at.y - line.notchAt.y } },
              );
              save(result.state, mark);
              return mark.id;
            }
            const overlay = markOverlay(scene, art);
            const mark = patternMarks.find((m) => m.pieceId === id && m.notchDistance?.mm === 21);
            const rule = model.sheet.marks.find((m) => m.from.markId === mark.id && m.size === 'L');
            return {
              source: rule.from.segment,
              strokes: overlay.artwork.get('L').features.notches.map((n) => n.seg),
              errors: [...overlay.errors.values()],
            };
          },
          { prepare, reverse: process.argv.includes('--reverse-notch') },
        );
      if (linked) {
        const id = await readLinked(true);
        await page.waitForFunction(
          (id) => window.linkedDrawing.patternMarks.some((m) => m.id === id),
          id,
        );
      }
      const oldLink = linked && (await readLinked());
      const verifyLink = async (moved) => {
        if (!linked) return;
        const current = await readLinked();
        assert.deepEqual(current.errors, []);
        if (moved) assert.notDeepEqual(current.source, oldLink.source);
        else assert.deepEqual(current.source, oldLink.source);
        assert.equal(current.strokes.length, oldLink.strokes.length);
        current.strokes.forEach((s, i) =>
          s.forEach((p, j) => {
            const q = oldLink.strokes[i][j];
            assert(Math.hypot(p.x - q.x, p.y - q.y) < 1e-6);
          }),
        );
        console.log(device, 'Checked linked notch on L, source moved:', moved);
      };
      await verifyLink(false);
      await click('L', studio.locator('.grade-sizebar'));
      if (process.argv.includes('--inner-view')) {
        await click('M •', studio.locator('.grade-sizebar'));
        const layer = studio.getByRole('button', { name: 'INTERNAL', exact: true });
        await click('LAYERS', studio);
        assert.equal(await layer.getAttribute('data-layer-mode'), 'off');
        await press(layer);
        await click('LAYERS', studio);
        const line = page
          .locator('[data-grade-overlay="sheet"] [data-grade-line-pick="1"]')
          .first();
        const [x, y] = await line.evaluate(
          (el) => {
            const p = el
              .getPointAtLength(el.getTotalLength() * 0.52)
              .matrixTransform(el.getScreenCTM());
            return [p.x, p.y];
          },
          undefined,
          { timeout: 6000 },
        );
        const field = studio.getByLabel('Distance along internal line');
        const info = page.locator('[data-line-hint] [role=tooltip]');
        const cdp =
          touch && !process.argv.includes('--webkit')
            ? await page.context().newCDPSession(page)
            : undefined;
        if (cdp)
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x, y }],
          });
        else await page.mouse.move(x, y);
        await info.waitFor({ timeout: 4000 });
        console.log('Internal hint', device, await info.innerText());
        assert.match(await info.innerText(), /22\.5 mm from front edge/);
        assert.match(await info.innerText(), /653\.4 mm/);
        assert(
          await info.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
          ),
        );
        await capture('inside-hint');
        if (cdp) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await cdp.detach();
        }
        assert.equal(await field.count(), 0);
        if (touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await field.waitFor({ timeout: 4000 });
        if (touch) {
          await field.tap();
          await click('6', studio);
          await click('0', studio);
          await click('DONE', studio);
        } else await field.fill('60');
        const from = studio.getByLabel('Measure from', { exact: true });
        assert.equal(await from.locator('option:checked').innerText(), '22.5 mm from front edge');
        await capture('inside-view');
        assert.match(await studio.locator('.grade-reach').innerText(), /of 653\.4 mm/);
        await from.selectOption({ label: 'From shoulder tip' });
        await studio.getByLabel('Distance along cut').waitFor();
        assert.equal(await studio.getByRole('button', { name: 'ADD POINT' }).count(), 0);
        await click('CANCEL', studio);
        await click('LAYERS', studio);
        assert.equal(await layer.getAttribute('data-layer-mode'), 'pick');
        await press(layer);
        await press(layer);
        assert.equal(await layer.getAttribute('data-layer-mode'), 'off');
        await click('LAYERS', studio);
        console.log('View layer, tap line, measure and restore', device);
        await click('L', studio.locator('.grade-sizebar'));
      }
      await editGrade(studio, press);
      const chooser = studio.getByLabel('Adjust pattern');
      const snapshot = () =>
        page.evaluate(() =>
          JSON.stringify(
            Object.entries(localStorage)
              .filter(([k]) =>
                /shirt-(pieces|size-range|workspace-pieces|pattern-marks|placement|poms):|grade-offset:/.test(
                  k,
                ),
              )
              .sort(),
          ),
        );
      const before = await snapshot();
      await chooser.selectOption('along');
      const from = studio.getByLabel('Measure from', { exact: true });
      await from.selectOption({ label: 'From shoulder tip' });
      const action = async (group, name) =>
        press(
          studio
            .getByRole('radiogroup', { name: group, exact: true })
            .getByRole('radio', { name, exact: true }),
        );
      const cut = studio.getByLabel('Distance along cut');
      if (touch) {
        await cut.tap();
        await click('6', studio);
        await click('0', studio);
        await click('DONE', studio);
      } else await cut.fill('60');
      const sheet = page
        .locator('[data-grade-overlay="sheet"]')
        .filter({ has: page.locator('[data-grade-ruler-origin="L"]') })
        .first();
      const path = sheet.locator('[data-grade-mark-path="L"]');
      const read = async (line) => {
        // A vertical stroked polyline can have a zero-width fill box.
        await sheet
          .locator('[data-grade-ruler-run="' + line + '"]')
          .waitFor({ state: 'attached', timeout: 8000 });
        await path.waitFor({ state: 'attached', timeout: 8000 });
        await sheet.locator('[data-grade-mark-preview="L"]').waitFor({ timeout: 8000 });
        assert(
          await path.evaluate((p) => {
            const style = getComputedStyle(p),
              box = p.getBoundingClientRect();
            return (
              style.stroke !== 'none' &&
              parseFloat(style.strokeWidth) > 0 &&
              style.visibility === 'visible' &&
              Math.max(box.width, box.height) > 0
            );
          }),
        );
        const metrics = await path.evaluate((p) => {
          const a = p.points[0],
            b = p.points[p.points.length - 1];
          return [p.getTotalLength(), a.x, a.y, b.x, b.y];
        });
        console.log('60 mm', line, device, metrics);
        assert(Math.abs(metrics[0] - 60) < 0.02);
        return metrics;
      };
      const outside = await read('cut');
      if (process.argv.includes('--inline-notch'))
        assert.equal(await studio.getByRole('button', { name: 'NOTCH', exact: true }).count(), 0);
      if (process.argv.includes('--ruler-contour'))
        assert.equal(await studio.getByRole('button', { name: /Edit line/ }).count(), 0);
      assert.equal(await sheet.locator('[data-grade-size]').count(), 1);
      await capture('ruler-cut');
      if (process.argv.includes('--inner-ruler')) {
        const pickLine = async (index) => {
          const target = sheet.locator('[data-grade-line-pick="' + index + '"]');
          const [x, y] = await target.evaluate((el) => {
            const p = el
              .getPointAtLength(el.getTotalLength() * 0.41)
              .matrixTransform(el.getScreenCTM());
            return [p.x, p.y];
          });
          console.log('Pick at', index, x, y);
          if (touch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          await page.waitForTimeout(140);
          const label = await from.locator('option:checked').innerText();
          assert.equal(label, index === 0 ? '35 mm from front edge' : '22.5 mm from front edge');
        };
        await pickLine(0);
        const first = await read('internal');
        assert.equal(await studio.getByRole('button', { name: /^link point/i }).count(), 0);
        const mmInput = studio.getByLabel('Distance along internal line');
        assert.equal(await mmInput.inputValue(), '60');
        assert.equal(await studio.getByRole('button', { name: 'ADD POINT' }).count(), 0);
        assert.equal(
          await page
            .locator('[data-grade-overlay="lens"] [data-grade-ruler-run="internal"]')
            .count(),
          1,
        );
        await capture('inside');
        await pickLine(1);
        const second = await read('internal');
        assert(Math.abs(Math.abs(first[1] - second[1]) - 12.5) < 0.001);
        await action('Line direction', 'From bottom');
        const bottom = await read('internal');
        assert(Math.abs(Math.abs(second[2] - bottom[2]) - 661.4049) < 0.001);
        assert(Math.abs(Math.abs(second[4] - bottom[4]) - 541.4049) < 0.001);
        if (touch) {
          await rotate(true);
          assert.deepEqual(await read('internal'), bottom);
          await capture('inside-portrait');
          await mmInput.tap();
          await click('3', studio);
          await click('0', studio);
          await click('DONE', studio);
          assert(Math.abs((await path.evaluate((p) => p.getTotalLength())) - 30) < 0.01);
          await mmInput.tap();
          await click('6', studio);
          await click('0', studio);
          await click('DONE', studio);
          await rotate(false);
        } else {
          await mmInput.fill('662');
          await studio
            .getByText(/edge ends at 661.4/i)
            .first()
            .waitFor({ timeout: 3000 });
          assert.equal(await path.count(), 0);
          await mmInput.fill('60');
        }
        await from.selectOption({ label: '35 mm from front edge' });
        assert.deepEqual(await read('internal'), first);
        await from.selectOption({ label: 'From shoulder tip' });
        assert.deepEqual(await read('cut'), outside);
        assert.equal(await snapshot(), before);
        console.log(
          'Two inner lines by tap and by menu, both ends, return to cut without writes',
          device,
        );
      }
      await action('Measure along', 'Stitching');
      const inside = await read('stitching');
      assert(Math.hypot(outside[1] - inside[1], outside[2] - inside[2]) > 2);
      assert(Math.hypot(outside[3] - inside[3], outside[4] - inside[4]) > 2);
      assert.equal(await studio.getByRole('button', { name: 'ADD POINT' }).count(), 0);
      await capture('ruler-sewing');
      if (touch) {
        await rotate(true);
        assert.deepEqual(await read('stitching'), inside);
        await capture('ruler-portrait');
      }
      await action('Side at point', 'Shoulder');
      const turned = await read('stitching');
      assert(Math.hypot(turned[1] - inside[1], turned[2] - inside[2]) < 0.01);
      assert(Math.hypot(turned[3] - inside[3], turned[4] - inside[4]) > 20);
      await action('Side at point', 'Armhole');
      await action('Measure along', 'Cut');
      assert.deepEqual(await read('cut'), outside);
      if (!touch) {
        await cut.fill('500');
        await studio
          .getByText(/edge ends at/i)
          .first()
          .waitFor({ timeout: 4000 });
        assert.equal(await path.count(), 0);
        await cut.fill('60');
      }
      await from.selectOption({ label: 'From underarm' });
      const reverse = await read('cut');
      assert(Math.hypot(reverse[1] - outside[1], reverse[2] - outside[2]) > 100);
      await click('CANCEL', studio);
      await chooser.waitFor();
      assert.equal(await page.locator('[data-grade-ruler-origin]').count(), 0);
      assert.equal(await page.locator('[data-grade-overlay="sheet"] [data-grade-size]').count(), 5);
      assert.equal(await snapshot(), before);
      console.log('Named ruler and cancel passed', device);
      if (process.argv.includes('--ruler-history')) {
        if (touch) await rotate(false);
        await click('M •', studio.locator('.grade-sizebar'));
        const rings = () =>
          page
            .locator('[data-grade-overlay="sheet"] [data-grade-size]')
            .evaluateAll((els) =>
              Object.fromEntries(
                els.map((el) => [el.dataset.gradeSize, Array.from(el.points, (p) => [p.x, p.y])]),
              ),
            );
        const original = await rings();
        const base = await snapshot();
        if (process.argv.includes('--inner-link')) {
          const link = studio.getByRole('button', { name: 'LINK POINT · M', exact: true });
          const point = page.locator(
            '[data-grade-overlay="sheet"] [data-grade-internal-point="M"]',
          );
          const preview = page.locator(
            '[data-grade-overlay="sheet"] [data-grade-mark-preview="M"]',
          );
          const coord = (c) => [c.cx.baseVal.value, c.cy.baseVal.value];
          const station = async () => {
            await chooser.selectOption('along');
            await from.selectOption({ label: '22.5 mm from front edge' });
            await action('Line direction', 'From bottom');
            const input = studio.getByLabel('Distance along internal line');
            if (touch) {
              await input.tap();
              await click('6', studio);
              await click('0', studio);
              await click('DONE', studio);
            } else await input.fill('60');
            await preview.waitFor();
          };
          await station();
          if (touch) await rotate(true);
          await capture('linked-point-preview');
          const expected = await preview.evaluate(coord);
          assert.equal(await snapshot(), base);
          await press(link);
          await chooser.waitFor({ timeout: 5000 });
          await capture('linked-point');
          const after = await snapshot();
          const old = new Map(JSON.parse(base));
          const changes = JSON.parse(after).filter(([k, v]) => old.get(k) !== v);
          assert.equal(changes.length, 1);
          const [[key, raw]] = changes;
          assert.match(key, /shirt-pattern-marks/);
          const linked = JSON.parse(raw).at(-1);
          assert.equal(linked.placementKind, 'landmark');
          assert.equal(linked.pieceId, 'FP_R');
          assert.equal(linked.pointBindings[0].reference.kind, 'internal');
          assert.deepEqual(linked.pointBindings[0].station, { unit: 'mm', value: 60 });
          const saved = await point.evaluateAll((nodes) =>
            nodes.map((c) => [c.cx.baseVal.value, c.cy.baseVal.value]),
          );
          assert(saved.some(([x, y]) => Math.hypot(x - expected[0], y - expected[1]) < 0.001));
          if (process.argv.includes('--relink-point')) {
            const canvas = page
              .locator('[data-grade-overlay="sheet"]')
              .filter({ has: page.locator('[data-grade-size="M"]') })
              .first();
            const pick = canvas.locator('[data-grade-point-pick="' + linked.id + '"]');
            const panel = studio.locator('[data-grade-point-reference]');
            const select = panel.getByLabel('Reference line', { exact: true });
            const relink = panel.getByRole('button', { name: 'RELINK · M', exact: true });
            const checkRef = async (name) => {
              await select.waitFor({ timeout: 5000 });
              assert.equal(
                await select.locator('option:checked').innerText(),
                name + ' mm from front edge',
              );
              assert.match(await panel.innerText(), /60 mm from bottom/i);
              assert(
                Math.abs(
                  (await canvas
                    .locator('[data-grade-mark-path]')
                    .evaluate((el) => el.getTotalLength())) - 60,
                ) < 0.001,
              );
              const p = await preview.evaluate(coord);
              assert(Math.hypot(p[0] - expected[0], p[1] - expected[1]) < 0.001);
              if (name === 35) {
                assert.match(await panel.innerText(), /12.5 mm right/i);
                assert.equal(await canvas.locator('[data-grade-point-offset]').count(), 1);
              }
              assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            };
            await pick.waitFor({ timeout: 5000 });
            await press(pick);
            await checkRef(22.5);
            assert.equal(await relink.count(), 0);
            const line = canvas.locator('[data-grade-line-pick="0"]');
            const [px, py] = await line.evaluate((el) => {
              const p = el
                .getPointAtLength(el.getTotalLength() * 0.43)
                .matrixTransform(el.getScreenCTM());
              return [p.x, p.y];
            });
            if (touch) await page.touchscreen.tap(px, py);
            else await page.mouse.click(px, py);
            await relink.waitFor({ timeout: 5000 });
            await checkRef(35);
            await capture('relink-preview');
            assert.equal(await snapshot(), after);
            await click('CANCEL', panel);
            assert.equal(await snapshot(), after);
            if (touch) await rotate(false);
            await press(pick);
            await checkRef(22.5);
            await select.selectOption({ label: '35 mm from front edge' });
            await checkRef(35);
            if (touch) await capture('relink-landscape');
            if (process.argv.includes('--notch-conflict')) {
              const other = await page.context().newPage();
              try {
                await other.goto(new URL('/@vite/client', page.url()).href);
                await page.bringToFront();
                const write = (value) =>
                  other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
                const foreign = JSON.stringify(JSON.parse(raw).slice(0, -1));
                await write(foreign);
                await page.waitForFunction(
                  ([k, v]) => localStorage.getItem(k) === v,
                  [key, foreign],
                );
                const remote = await snapshot();
                await press(relink);
                await studio
                  .getByRole('alert')
                  .filter({ hasText: /Internal markings changed in another tab/ })
                  .first()
                  .waitFor({ timeout: 5000 });
                assert.equal(await snapshot(), remote);
                await write(raw);
                await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, raw]);
                console.log(device, 'Relink protected external removal of the landmark');
              } finally {
                await other.close();
              }
            }
            await press(relink);
            await chooser.waitFor({ timeout: 5000 });
            const changed = await snapshot();
            const revised = JSON.parse(new Map(JSON.parse(changed)).get(key));
            const prior = JSON.parse(raw);
            const next = revised.at(-1);
            assert.deepEqual(revised.slice(0, -1), prior.slice(0, -1));
            assert.deepEqual({ ...next, pointBindings: linked.pointBindings }, linked);
            assert.notDeepEqual(next.pointBindings[0].reference, linked.pointBindings[0].reference);
            assert(Math.abs(Math.abs(next.pointBindings[0].offsetMm) - 12.5) < 0.001);
            assert.deepEqual(await rings(), original);
            await press(pick);
            await checkRef(35);
            await click('CLOSE', panel);
            if (process.argv.includes('--inspect-link')) {
              await press(studio.locator('.grade-scope'));
              await action('Grading mode', 'VIEW');
              await press(pick);
              await checkRef(35);
              assert(await select.isDisabled());
              assert.equal(await relink.count(), 0);
              assert.equal(await canvas.locator('[data-grade-line-pick]').count(), 0);
              await capture('point-read-only');
              await click('CLOSE', panel);
              const layer = studio.getByRole('button', { name: 'INTERNAL', exact: true });
              for (const mode of ['background', 'off', 'pick']) {
                await click('LAYERS', studio);
                await press(layer);
                assert.equal(await layer.getAttribute('data-layer-mode'), mode);
                await click('LAYERS', studio);
                assert.equal(await pick.count(), mode === 'pick' ? 1 : 0);
              }
              await editGrade(studio, press);
              await chooser.waitFor({ timeout: 5000 });
              assert.equal(await snapshot(), changed);
              console.log(
                device,
                'Read-only point review, Internal background, off, pick, return to edit without writing',
              );
            }
            for (const cmd of ['Undo grading', 'Redo grading', 'Undo grading']) {
              await press(
                studio.getByLabel(cmd, { exact: true }).filter({ visible: true }).first(),
              );
              assert.equal(await snapshot(), cmd === 'Redo grading' ? changed : after);
              assert.deepEqual(await rings(), original);
            }
            console.log(
              device,
              'Relink by canvas and selector, 12.5 mm right, cancel, apply, reopen, undo and redo with unchanged point and five sizes',
            );
          }
          if (touch) await rotate(false);
          assert.deepEqual(await rings(), original);
          await station();
          await studio
            .getByText(/point already linked here/i)
            .first()
            .waitFor({ timeout: 5000 });
          assert.equal(await link.count(), 0);
          await click('CANCEL', studio);
          for (const cmd of ['Undo grading', 'Redo grading', 'Undo grading']) {
            await press(studio.getByLabel(cmd, { exact: true }).filter({ visible: true }).first());
            assert.equal(await snapshot(), cmd === 'Redo grading' ? after : base);
            assert.deepEqual(await rings(), original);
          }
          console.log(
            device,
            'Point linked 60 mm from bottom, same position in preview and drawing. Duplicate blocked. All five sizes, undo and redo verified.',
            expected,
          );
        }
        const inlineStrokes = new Map();
        if (process.argv.includes('--inline-notch')) {
          let previousMark;
          const review = studio.locator('[data-grade-notch-review]');
          const trigger = studio.getByRole('button', { name: 'NOTCH', exact: true });
          const apply = review.getByRole('button', { name: 'ADD NOTCH · M', exact: true });
          const glyph = (area) =>
            page.locator('[data-grade-overlay="' + area + '"] [data-grade-notch-preview="M"]');
          const coords = (p) => p.evaluate((el) => Array.from(el.points, (q) => [q.x, q.y]));
          const measure = async (label, mm) => {
            const field = studio.getByLabel('Distance along ' + label, { exact: true });
            if (touch) {
              await field.tap();
              for (const digit of String(mm)) await click(digit, studio);
              await click('DONE', studio);
            } else await field.fill(String(mm));
          };
          const open = async (line) => {
            await chooser.selectOption('along');
            await from.selectOption({ label: 'From shoulder tip' });
            if (line === 'stitching') {
              await action('Measure along', 'Stitching');
              await from.selectOption({ label: 'From underarm' });
            }
          };
          const draw = async (line) => {
            await press(trigger);
            await apply.waitFor({ timeout: 5000 });
            for (const area of ['sheet', 'lens']) {
              const label = await page
                .locator('[data-grade-overlay="' + area + '"] [data-grade-distance="M"]')
                .boundingBox();
              const stroke = await glyph(area).boundingBox();
              assert(
                label &&
                  stroke &&
                  (label.x + label.width < stroke.x ||
                    stroke.x + stroke.width < label.x ||
                    label.y + label.height < stroke.y ||
                    stroke.y + stroke.height < label.y),
                'Avoid covering the notch with its measurement in ' + area,
              );
            }
            assert.match(
              await review.innerText(),
              line === 'cut' ? /35 mm from shoulder tip/i : /45 mm from underarm/i,
            );
            const stroke = await coords(glyph('sheet'));
            assert.equal(stroke.length, 2);
            assert.deepEqual(await coords(glyph('lens')), stroke);
            const p = await page
              .locator('[data-grade-overlay="sheet"] [data-grade-mark-preview="M"]')
              .evaluate((e) => [e.cx.baseVal.value, e.cy.baseVal.value]);
            const gap = Math.hypot(stroke[0][0] - p[0], stroke[0][1] - p[1]);
            assert(line === 'cut' ? gap < 0.001 : gap > 1);
            assert.equal(await snapshot(), base);
            await capture('inline-' + line);
            return stroke;
          };
          for (const line of ['cut', 'stitching']) {
            await open(line);
            if (line === 'stitching') {
              await measure(line, 60);
              assert(await trigger.isDisabled());
              await studio
                .getByText(/notch would shift by 1.14 mm/i)
                .first()
                .waitFor({ timeout: 4000 });
              assert.equal(await review.count(), 0);
              assert.equal(await snapshot(), base);
              await capture('inline-miss');
            }
            const value = line === 'cut' ? 35 : 45;
            await measure(line, value);
            await capture('inline-input-' + line);
            const stroke = await draw(line);
            if (touch) {
              await rotate(true);
              await capture('inline-portrait-' + line);
              assert.deepEqual(await coords(glyph('sheet')), stroke);
              await click('BACK', review);
              await capture('inline-input-portrait-' + line);
            } else await page.keyboard.press('Escape');
            assert.equal(
              await studio.getByLabel('Distance along ' + line, { exact: true }).inputValue(),
              String(value),
            );
            assert.equal(await snapshot(), base);
            assert.equal(await glyph('sheet').count(), 0);
            assert.deepEqual(await draw(line), stroke);
            if (previousMark && process.argv.includes('--notch-conflict')) {
              const [key, raw] = previousMark;
              const other = await page.context().newPage();
              try {
                await other.goto(new URL('/@vite/client', page.url()).href);
                await page.bringToFront();
                const write = (value) =>
                  other.evaluate(
                    ([k, v]) =>
                      v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v),
                    [key, value],
                  );
                await write(raw);
                await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, raw]);
                const remote = await snapshot();
                await press(apply);
                await studio
                  .getByRole('alert')
                  .filter({ hasText: /Internal markings changed in another tab/ })
                  .first()
                  .waitFor({ timeout: 5000 });
                assert.equal(await snapshot(), remote);
                await capture('inline-conflict');
                await write(new Map(JSON.parse(base)).get(key) ?? null);
                console.log(device, 'Notch preview kept changes from another tab');
              } finally {
                await other.close();
              }
            }
            await press(apply);
            await chooser.waitFor({ timeout: 6000 });
            if (touch) await rotate(false);
            const after = await snapshot();
            const old = new Map(JSON.parse(base));
            const changes = JSON.parse(after).filter(([k, v]) => old.get(k) !== v);
            assert.equal(changes.length, 1);
            assert.match(changes[0][0], /shirt-pattern-marks/);
            previousMark = changes[0];
            inlineStrokes.set(line, stroke);
            const saved = JSON.parse(changes[0][1]).at(-1);
            assert.equal(saved.mode, 'notch');
            assert.equal(saved.notchDistance.mm, Number(value));
            assert.equal(!!saved.notchDistance.stitching, line === 'stitching');
            assert.equal(saved.edges.length, 2);
            assert.notEqual(saved.edges[0], saved.edges[1]);
            assert.equal(saved.edgeFraction, undefined);
            console.log(device, 'Measured notch stored', line, saved.notchDistance);
            assert.equal(saved.pieceId, 'FP_R');
            const marks = await page
              .locator(
                '[data-grade-overlay="sheet"] [data-grade-layer="notches"][data-grade-art-size="M"] > polyline',
              )
              .evaluateAll((nodes) => nodes.map((el) => Array.from(el.points, (p) => [p.x, p.y])));
            assert(marks.some((m) => JSON.stringify(m) === JSON.stringify(stroke)));
            assert.deepEqual(await rings(), original);
            await open(line);
            await measure(line, value);
            const editExisting = studio.getByRole('button', { name: 'EDIT NOTCH', exact: true });
            await editExisting.waitFor({ timeout: 4000 });
            assert.equal(await trigger.count(), 0);
            assert.equal(await review.count(), 0);
            assert.equal(await snapshot(), after);
            if (process.argv.includes('--ruler-contour')) {
              await click('Edit line · M', studio);
              const tools = page.locator('[data-contour-tools]');
              await tools
                .getByText(/already a notch here/i)
                .first()
                .waitFor({ timeout: 6000 });
              assert(await tools.getByRole('button', { name: /^notch$/i }).isDisabled());
              assert(await tools.getByRole('button', { name: /^point$/i }).isEnabled());
              await capture('inline-duplicate-' + line);
              await press(tools.getByRole('button', { name: 'Return to grading' }));
              await from.waitFor({ timeout: 6000 });
              assert(await editExisting.isEnabled());
              assert.equal(await trigger.count(), 0);
              assert.equal(await snapshot(), after);
              console.log(
                device,
                line,
                'Duplicate blocked through both entries, point still enabled',
              );
            }
            if (process.argv.includes('--edit-notch')) {
              const move = studio.locator('[data-grade-notch-move]');
              const input = move.getByLabel('Notch distance');
              const save = move.getByRole('button', { name: 'MOVE NOTCH · M' });
              const setDistance = async (mm) => {
                if (touch) {
                  await input.tap();
                  for (const digit of String(mm)) await click(digit, studio);
                  await click('DONE', studio);
                } else await input.fill(String(mm));
              };
              const current = page.locator(
                '[data-grade-overlay="sheet"] [data-grade-notch-id="' + saved.id + '"]',
              );
              const strokePos = () =>
                current.evaluate((el) => {
                  const q = el
                    .getPointAtLength(el.getTotalLength() * 0.55)
                    .matrixTransform(el.getScreenCTM());
                  return [q.x, q.y];
                });
              const pickStroke = async (target = input) => {
                const p = await strokePos();
                if (touch) await page.touchscreen.tap(...p);
                else await page.mouse.click(...p);
                await target.waitFor({ timeout: 4500 });
              };
              await press(editExisting);
              await input.waitFor({ timeout: 4000 });
              assert.equal(await input.inputValue(), String(value));
              assert(await save.isDisabled());
              assert.match(
                await move.innerText(),
                line === 'cut' ? /from shoulder tip · cut/i : /from underarm · stitching/i,
              );
              if (!touch) {
                await setDistance(900);
                assert(await save.isDisabled());
                assert.equal(await glyph('sheet').count(), 0);
                if (line === 'stitching') {
                  await setDistance(60);
                  assert(await save.isDisabled());
                  assert.match(await move.innerText(), /would shift/);
                }
              }
              await setDistance(40);
              if (!(await save.isEnabled())) console.log('Move disabled', await move.innerText());
              assert(await save.isEnabled());
              const preview = await coords(glyph('sheet'));
              assert.notDeepEqual(preview, stroke);
              assert.deepEqual(await coords(glyph('lens')), preview);
              assert.equal(await snapshot(), after);
              if (touch) await rotate(true);
              await capture('edit-notch-' + line);
              await click('CANCEL', move);
              if (touch) await rotate(false);
              await editExisting.waitFor({ timeout: 4000 });
              assert.equal(
                await studio.getByLabel('Distance along ' + line, { exact: true }).inputValue(),
                String(value),
              );
              await click('CANCEL', studio);
              await chooser.waitFor();
              assert.equal(await snapshot(), after);
              const info = page.locator('[data-line-hint] [role=tooltip]');
              const [x, y] = await strokePos();
              const hold =
                touch && !process.argv.includes('--webkit')
                  ? await page.context().newCDPSession(page)
                  : undefined;
              if (hold)
                await hold.send('Input.dispatchTouchEvent', {
                  type: 'touchStart',
                  touchPoints: [{ x, y }],
                });
              else await page.mouse.move(x, y);
              await info.waitFor({ timeout: 4000 });
              const hint = await info.innerText();
              console.log(device, line, 'Measured notch hint', hint);
              assert.match(hint, line === 'cut' ? /From shoulder tip/ : /From underarm/);
              assert(hint.includes(value + ' mm') && hint.includes('Notch depth'));
              assert(hint.includes(line === 'cut' ? 'Cut' : 'Stitching'));
              await capture('measured-hint-' + line);
              if (hold) {
                await hold.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await hold.detach();
              }
              assert.equal(await input.count(), 0);
              await press(studio.locator('.grade-scope'));
              await action('Grading mode', 'VIEW');
              const inspect = studio.locator('[data-grade-notch-inspect]');
              await pickStroke(inspect);
              assert((await inspect.innerText()).includes(value + ' mm'));
              assert.equal(await input.count(), 0);
              assert.equal(await save.count(), 0);
              await capture('measured-view-' + line);
              await click('DONE', inspect);
              await editGrade(studio, press);
              await chooser.waitFor();
              assert.equal(await snapshot(), after);
              await pickStroke();
              assert.equal(await input.inputValue(), String(value));
              await setDistance(40);
              assert.deepEqual(await coords(glyph('sheet')), preview);
              if (process.argv.includes('--notch-conflict') && line === 'cut') {
                const remote = await page.context().newPage();
                try {
                  await remote.goto(new URL('/@vite/client', page.url()).href);
                  await page.bringToFront();
                  const key = changes[0][0];
                  const other = JSON.parse(changes[0][1]);
                  other.at(-1).notchDistance.mm = 42;
                  const write = async (raw) => {
                    await remote.evaluate(([k, v]) => localStorage.setItem(k, v), [key, raw]);
                    await page.waitForFunction(
                      ([k, v]) => localStorage.getItem(k) === v,
                      [key, raw],
                    );
                  };
                  await write(JSON.stringify(other));
                  const external = await snapshot();
                  await press(save);
                  await studio
                    .getByRole('alert')
                    .filter({ hasText: /Internal markings changed in another tab/ })
                    .first()
                    .waitFor({ timeout: 5000 });
                  assert.equal(await snapshot(), external);
                  await write(changes[0][1]);
                  console.log(device, 'Move kept a different distance saved in another tab.');
                } finally {
                  await remote.close();
                }
              }
              await press(save);
              await chooser.waitFor({ timeout: 5000 });
              const moved = await snapshot();
              const updated = JSON.parse(new Map(JSON.parse(moved)).get(changes[0][0]));
              const prior = JSON.parse(changes[0][1]);
              assert.equal(updated.length, prior.length);
              assert.deepEqual(updated.slice(0, -1), prior.slice(0, -1));
              assert.equal(updated.at(-1).id, saved.id);
              assert.deepEqual(updated.at(-1).edges, saved.edges);
              assert.deepEqual(updated.at(-1).notchDistance, { ...saved.notchDistance, mm: 40 });
              assert.deepEqual(await coords(current), preview);
              assert.deepEqual(await rings(), original);
              await pickStroke();
              assert.equal(await input.inputValue(), '40');
              await click('CANCEL', move);
              for (const cmd of ['Undo grading', 'Redo grading', 'Undo grading']) {
                await press(
                  studio.getByLabel(cmd, { exact: true }).filter({ visible: true }).first(),
                );
                assert.equal(await snapshot(), cmd === 'Redo grading' ? moved : after);
                assert.deepEqual(await coords(current), cmd === 'Redo grading' ? preview : stroke);
                assert.deepEqual(await rings(), original);
              }
              console.log(
                device,
                line,
                'Edited same notch via ruler and canvas',
                value,
                'to 40. Same ID, exact stroke, five unchanged sizes, cancel, reopen and history passed.',
              );
            } else await click('CANCEL', studio);
            for (const cmd of ['Undo grading', 'Redo grading', 'Undo grading']) {
              await press(
                studio.getByLabel(cmd, { exact: true }).filter({ visible: true }).first(),
              );
              assert.equal(await snapshot(), cmd === 'Redo grading' ? after : base);
              assert.deepEqual(await rings(), original);
            }
            console.log(
              device,
              'Notch from grading ruler',
              line,
              stroke,
              'Preview, back, exact match on cut, duplicate, undo and redo passed',
            );
          }
        }
        const keepLayers = process.argv.includes('--return-layers');
        const layerState = async () => ({
          modes: await studio
            .locator('[data-layer-mode]')
            .evaluateAll((nodes) =>
              nodes.map((node) => [
                node.getAttribute('aria-label'),
                node.getAttribute('data-layer-mode'),
              ]),
            ),
          grid: await studio
            .getByRole('button', { name: 'GRID', exact: true })
            .getAttribute('aria-pressed'),
          restore: await studio.getByRole('button', { name: 'RESTORE', exact: true }).isEnabled(),
        });
        let wantedLayers, originalLayers;
        const keepSizes = keepLayers && process.argv.includes('--return-sizes');
        const nearSizes = async () =>
          assert.deepEqual(Object.keys(await rings()).sort(), ['L', 'M', 'S']);
        if (keepSizes) {
          assert.equal(Object.keys(original).length, 5);
          await click('SIZES · M', studio);
          await click('NEAR', studio.locator('.grade-sizes'));
          await click('SIZES · M', studio);
          await nearSizes();
        }
        if (keepLayers) {
          await click('LAYERS', studio);
          originalLayers = await layerState();
          await click('CHECK', studio.locator('.grade-presets'));
          await click('GRID', studio);
          await click('INTERNAL', studio);
          wantedLayers = await layerState();
          assert.notDeepEqual(wantedLayers, originalLayers);
          await capture('line-layers-start');
          await click('LAYERS', studio);
        }
        await chooser.selectOption('along');
        await from.selectOption({ label: 'From shoulder tip' });
        if (touch) {
          await cut.tap();
          await click('6', studio);
          await click('0', studio);
          await click('DONE', studio);
        } else await cut.fill('60');
        const marker = page.locator('[data-grade-overlay="sheet"] [data-grade-mark-preview="M"]');
        const [x, y] = await marker.evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
        assert.match(await studio.locator('.grade-reach').innerText(), /M only/i);
        assert.equal(await snapshot(), base);
        await capture('ruler-add');
        if (process.argv.includes('--ruler-contour')) {
          const editLine = studio.getByRole('button', { name: 'Edit line · M', exact: true });
          const controls = page.locator('[data-contour-tools]');
          const trace = page.locator('[data-contour-along]');
          const corner = controls.getByRole('button', { name: /From shoulder tip/i });
          const checkLabel = async () => {
            const clear = await trace.evaluate((group) => {
              const label = group.querySelector('[data-line-distance]').getBoundingClientRect();
              if (!label.width || !label.height) return false;
              for (const el of group.querySelectorAll(
                'polyline,line,circle,text:not([data-line-distance])',
              )) {
                if (el.tagName === 'text' || el.tagName === 'circle') {
                  const r = el.getBoundingClientRect();
                  if (
                    r.right > label.left - 2 &&
                    r.left < label.right + 2 &&
                    r.bottom > label.top - 2 &&
                    r.top < label.bottom + 2
                  )
                    return false;
                  continue;
                }
                const matrix = el.getScreenCTM();
                const step = 1 / Math.hypot(matrix.a, matrix.b);
                const length = el.getTotalLength();
                for (let s = 0; s <= length; s += step) {
                  const p = el.getPointAtLength(s).matrixTransform(matrix);
                  if (
                    p.x > label.left - 3 &&
                    p.x < label.right + 3 &&
                    p.y > label.top - 3 &&
                    p.y < label.bottom + 3
                  )
                    return false;
                }
              }
              return true;
            });
            assert(
              clear,
              'Keep the ruler distance clear of the measured line, endpoints and their names',
            );
          };
          const checkControls = async () => {
            await checkLabel();
            for (const el of [controls.locator('header'), controls.locator('footer')])
              assert(
                await el.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
                'Contour toolbar overflow',
              );
          };
          for (const stitching of [false, true]) {
            const label = stitching ? 'stitching' : 'cut';
            if (stitching) await action('Measure along', 'Stitching');
            await editLine.waitFor({ timeout: 5000 });
            const beforeLine = await marker.evaluate((c) => [
              c.cx.baseVal.value,
              c.cy.baseVal.value,
            ]);
            await press(editLine);
            await trace.waitFor({ timeout: 6000 });
            await capture('line-' + label);
            console.log(device, label, await controls.innerText());
            const readLocation = () =>
              trace
                .locator('[data-line-location]')
                .evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
            const at = await readLocation();
            const notch = controls.getByRole('button', { name: /^notch$/i });
            assert(await notch.isEnabled());
            console.log(device, label, 'grade, contour', beforeLine, at);
            assert(Math.hypot(at[0] - beforeLine[0], at[1] - beforeLine[1]) < 0.001);
            assert.equal(await controls.locator('footer input').first().inputValue(), '60');
            assert.equal(await snapshot(), base);
            await checkControls();
            if (touch) {
              await rotate(true);
              await capture('line-' + label + '-portrait');
              await checkControls();
            }
            if (stitching) {
              await press(corner);
              await press(controls.getByRole('button', { name: /^From underarm$/i }));
              await controls.getByText(/nearest point on the cut/i).waitFor({ timeout: 4000 });
              assert(await notch.isDisabled());
              await capture('line-ambiguous');
              await checkLabel();
              await controls.locator('footer input').first().fill('45');
              await capture('line-reverse');
              await checkLabel();
            }
            const now = await readLocation();
            await press(controls.getByRole('button', { name: 'Return to grading' }));
            await from.waitFor({ timeout: 6000 });
            await capture('line-return-' + label);
            assert.equal(
              await from.locator('option:checked').innerText(),
              stitching ? 'From underarm' : 'From shoulder tip',
            );
            assert.equal(
              await studio.getByLabel('Distance along ' + label).inputValue(),
              stitching ? '45' : '60',
            );
            const back = await marker.evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
            assert(Math.hypot(now[0] - back[0], now[1] - back[1]) < 0.001);
            assert.equal(await snapshot(), base);
            if (touch) await rotate(false);
          }
          await from.selectOption({ label: 'From shoulder tip' });
          if (process.argv.includes('--ruler-notch')) {
            await studio.getByLabel('Distance along stitching').fill('60');
            await press(editLine);
            await trace.waitFor({ timeout: 6000 });
            if (process.argv.includes('--width-only')) {
              const profile = controls.locator('[data-edge-allowance]');
              const start = async () => {
                await press(corner);
                await press(controls.getByRole('button', { name: /^armhole allowance$/i }));
                await profile.waitFor({ timeout: 4000 });
              };
              await start();
              await press(profile.getByRole('button', { name: /cancel/i }));
              assert.equal(await controls.locator('footer input').first().inputValue(), '60');
              await start();
              const amount = profile.locator('input').first();
              if (touch) {
                await amount.tap();
                const keyboard = profile.locator('[data-contour-keypad]');
                const flip = keyboard.getByRole('button', { name: 'Switch keypad side' });
                const pos = (await profile.boundingBox()).x;
                await flip.tap();
                assert(Math.abs((await profile.boundingBox()).x - pos) > 100);
                await flip.tap();
                await keyboard.getByRole('button', { name: '1', exact: true }).tap();
                await keyboard.getByRole('button', { name: '±', exact: true }).tap();
                await keyboard.getByRole('button', { name: 'Hide keypad' }).tap();
              } else {
                await press(profile.getByRole('button', { name: /narrow/i }));
                await amount.fill('1,0');
              }
              assert.equal(
                await profile.getByRole('button', { name: /narrow/i }).getAttribute('aria-pressed'),
                'true',
              );
              await capture('allowance-reduce');
              await press(profile.getByRole('button', { name: /add to draft/i }));
              const accept = controls.getByRole('button', { name: /apply 1 edit to M/i });
              await accept.waitFor({ timeout: 6000 });
              assert.equal(await snapshot(), base);
              await press(accept);
              await accept.waitFor({ state: 'hidden', timeout: 6000 });
              await press(controls.getByRole('button', { name: 'Return to grading' }));
              await from.waitFor({ timeout: 6000 });
              assert.equal(await studio.getByLabel('Distance along stitching').inputValue(), '60');
              await click('CANCEL', studio);
              await chooser.waitFor();
              const narrow = await rings();
              assert.notDeepEqual(narrow.M, original.M);
              for (const s of ['XS', 'S', 'L', 'XL']) assert.deepEqual(narrow[s], original[s]);
              for (const label of ['Undo grading', 'Redo grading', 'Undo grading']) {
                await press(
                  studio.getByLabel(label, { exact: true }).filter({ visible: true }).first(),
                );
                assert.deepEqual(await rings(), label === 'Redo grading' ? narrow : original);
              }
              assert.equal(await snapshot(), base);
              console.log(
                device,
                'Allowance only, cancel, narrow 1 mm, original stitching ruler, untouched sizes, undo redo passed',
              );
              return;
            }
            const reverse = process.argv.includes('--reverse-notch');
            const onCut = process.argv.includes('--cut-notch');
            let targetMm = onCut ? 35 : reverse ? 45 : 60;
            const expectedOrigin = reverse ? 'From underarm' : 'From shoulder tip';
            const notchButton = controls.getByRole('button', { name: /^notch$/i });
            if (reverse) {
              await press(corner);
              await press(controls.getByRole('button', { name: /^From underarm$/i }));
              await controls.getByText(/nearest point on the cut/i).waitFor({ timeout: 4000 });
              assert(await notchButton.isDisabled());
              await controls.locator('footer input').first().fill('45');
              await capture('line-notch-reversed');
              assert(
                await notchButton.isEnabled(),
                '45 mm from underarm must allow an exact notch',
              );
            }
            if (onCut) {
              await press(
                controls.getByRole('button', {
                  name: new RegExp('^' + expectedOrigin + ' · stitch$', 'i'),
                }),
              );
              await press(controls.getByRole('button', { name: /^cut line$/i }));
              await controls.locator('footer input').first().fill(String(targetMm));
              await capture('line-notch-cut');
              assert(await notchButton.isEnabled());
            }
            const combined = process.argv.includes('--notch-move');
            const pairedMove = combined && process.argv.includes('--follow-stitch');
            const firstMove = combined && process.argv.includes('--move-first');
            const revise = combined && process.argv.includes('--revise-notch');
            let revisedAt;
            let resumedAt;
            const notchOrigin = await trace
              .locator('[data-line-origin]')
              .evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
            const measuredAt = await trace
              .locator('[data-line-location]')
              .evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
            const cutAt = onCut
              ? measuredAt
              : await trace
                  .locator('[data-line-cut]')
                  .evaluate((l) => [l.x2.baseVal.value, l.y2.baseVal.value]);
            const confirm = page.getByRole('button', { name: /^apply (all|\d+ edits?) to M$/i });
            if (firstMove) {
              await press(
                controls.getByRole('button', {
                  name: new RegExp(
                    '^' + expectedOrigin + ' · ' + (onCut ? 'cut' : 'stitch') + '$',
                    'i',
                  ),
                }),
              );
              await press(
                controls.getByRole('button', {
                  name: reverse ? 'Move underarm' : 'Move shoulder tip',
                }),
              );
            } else {
              await press(notchButton);
              await confirm.waitFor({ timeout: 6000 });
            }
            await capture('line-notch-draft');
            assert.equal(await snapshot(), base);
            if (combined) {
              const points = page.locator('[data-contour-point]');
              const active = await points.evaluateAll(
                (els, [x, y]) =>
                  els
                    .map((el) => {
                      const r = el.getBBox();
                      return {
                        id: el.dataset.contourPoint,
                        d: Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y),
                      };
                    })
                    .sort((a, b) => a.d - b.d)
                    .slice(0, 3),
                notchOrigin,
              );
              console.log(device, 'nearest corners', active);
              // The nearest cut sample to a stitch corner need not be its paired corner.
              const pick = page
                .locator('[data-contour-point]')
                .and(
                  page.getByLabel(
                    reverse ? /Contour point Underarm/i : /Contour point Shoulder tip/i,
                  ),
                );
              if (!firstMove) await press(pick);
              const boundaries = async () => {
                const points = (kind) =>
                  page
                    .locator(
                      '[data-contour-basis="' +
                        kind +
                        '"], [data-contour-reference="' +
                        kind +
                        '"]',
                    )
                    .evaluate((el) => Array.from(el.points, (p) => [p.x, p.y]));
                return { cut: await points('cut'), stitch: await points('sewing') };
              };
              const beforeMove = await boundaries();
              const checkRange = async (target) => {
                await press(controls.getByRole('button', { name: /^Move range$/i }));
                const names = ['Armhole', reverse ? 'Side cut' : 'Shoulder'];
                for (const name of names) {
                  assert(await controls.getByLabel(name + ' (mm)', { exact: true }).isVisible());
                  assert.equal(await page.locator('[data-range-edge="' + name + '"]').count(), 1);
                }
                await capture('range-' + target);
                const checkLabels = async () => {
                  const clear = await page.locator('[data-move-limit]').evaluateAll((labels) => {
                    const rings = [
                      ...document.querySelectorAll(
                        '[data-contour-basis], [data-contour-reference]',
                      ),
                    ];
                    return (
                      labels.length === 2 &&
                      rings.length === 2 &&
                      labels.every((label) => {
                        const r = label.getBoundingClientRect();
                        return rings.every((line) => {
                          const matrix = line.getScreenCTM();
                          const length = line.getTotalLength();
                          for (let s = 0; s < length; s += 1 / Math.hypot(matrix.a, matrix.b)) {
                            const p = line.getPointAtLength(s).matrixTransform(matrix);
                            if (
                              p.x > r.left - 1 &&
                              p.x < r.right + 1 &&
                              p.y > r.top - 1 &&
                              p.y < r.bottom + 1
                            )
                              return false;
                          }
                          return true;
                        });
                      })
                    );
                  });
                  assert(clear, 'Move range label overlaps the stitching or cut');
                };
                await checkLabels();
                if (touch && target === 'stitch') {
                  await rotate(true);
                  await capture('range-portrait');
                  await checkLabels();
                  const overflow = await controls
                    .locator('footer > div')
                    .first()
                    .evaluate((n) => n.scrollWidth - n.clientWidth);
                  console.log('Move range horizontal overflow', overflow);
                  assert.equal(overflow, 0);
                  await rotate(false);
                }
                await press(controls.getByRole('button', { name: /^move$/i }));
                assert.equal(await controls.locator('footer input').count(), 1);
                assert(
                  await controls.getByRole('button', { name: 'Down', exact: true }).isVisible(),
                );
                assert.deepEqual(await boundaries(), beforeMove);
              };
              if (pairedMove) {
                await checkRange('cut');
                const switchTo = async (target) => {
                  await press(controls.getByRole('button', { name: 'Move boundary' }));
                  await capture('boundary-choice');
                  await press(controls.getByRole('button', { name: target, exact: true }));
                  await page
                    .locator(
                      '[data-contour-basis="' + (target === 'Cut only' ? 'cut' : 'sewing') + '"]',
                    )
                    .waitFor({ timeout: 3000 });
                  const active = page.locator('[data-contour-point][aria-pressed="true"]');
                  assert.equal(await active.count(), 1);
                  assert(
                    (await active.getAttribute('aria-label')).includes(
                      reverse ? 'Underarm' : 'Shoulder tip',
                    ),
                  );
                  assert.deepEqual(await boundaries(), beforeMove);
                };
                await switchTo('Stitching + cut');
                await switchTo('Cut only');
                await switchTo('Stitching + cut');
                await checkRange('stitch');
              }
              await capture('notch-move-selected');
              console.log(device, 'move fields', await controls.innerText());
              const input = controls.locator('footer input').first();
              if (touch) {
                await input.tap({ timeout: 4000 });
                const pad = controls.locator('[data-contour-keypad]');
                await pad.getByRole('button', { name: '2', exact: true }).tap({ timeout: 4000 });
                await pad.getByRole('button', { name: 'Hide keypad' }).tap();
              } else await input.fill('2', { timeout: 4000 });
              await capture('notch-move-preview');
              console.log(device, 'move preview', await controls.innerText());
              assert.equal(await snapshot(), base);
              await press(controls.getByRole('button', { name: 'Keep in draft' }));
              await capture('notch-move-staged');
              const stagedBoundaries = await boundaries();
              assert.notDeepEqual(stagedBoundaries.cut, beforeMove.cut);
              if (pairedMove) {
                const changes = stagedBoundaries.stitch.map(([x, y], i) =>
                  Math.hypot(x - beforeMove.stitch[i][0], y - beforeMove.stitch[i][1]),
                );
                assert(Math.abs(Math.max(...changes) - 2) < 0.001);
                // Compare perpendicular widths on the moving portion. A mitre
                // is the meeting of two offset edges, not a width sample.
                const width = (boundary, i) => {
                  const [x, y] = boundary.cut[i];
                  const ring = boundary.stitch;
                  let d = Infinity,
                    foot;
                  ring.forEach(([a, b], j) => {
                    const [c, e] = ring[(j + 1) % ring.length];
                    const t = Math.max(
                      0,
                      Math.min(
                        1,
                        ((x - a) * (c - a) + (y - b) * (e - b)) /
                          ((c - a) ** 2 + (e - b) ** 2 || 1),
                      ),
                    );
                    const gap = Math.hypot(x - a - t * (c - a), y - b - t * (e - b));
                    if (gap < d) {
                      d = gap;
                      foot = t;
                    }
                  });
                  return foot > 0.01 && foot < 0.99 ? d : undefined;
                };
                const errors = stagedBoundaries.cut.flatMap(([x, y], i) => {
                  if (Math.hypot(x - beforeMove.cut[i][0], y - beforeMove.cut[i][1]) < 0.1)
                    return [];
                  const from = width(beforeMove, i),
                    to = width(stagedBoundaries, i);
                  return from !== undefined && to !== undefined ? [Math.abs(to - from)] : [];
                });
                console.log(
                  device,
                  'Allowance widths on moved cut',
                  errors.length,
                  'maximum difference in mm',
                  Math.max(...errors),
                );
                assert(errors.length > 0 && Math.max(...errors) < 0.05);
                console.log(
                  device,
                  'Paired stitch and cut, max stitching shift',
                  Math.max(...changes),
                );
              } else assert.deepEqual(stagedBoundaries.stitch, beforeMove.stitch);
              assert.equal(await snapshot(), base);
              if (process.argv.includes('--edge-width')) {
                if (await controls.getByRole('button', { name: 'Move boundary' }).count())
                  await press(controls.getByRole('button', { name: 'Move boundary' }));
                await press(controls.getByRole('button', { name: /^armhole allowance$/i }));
                const panel = controls.locator('[data-edge-allowance]');
                const keep = panel.getByRole('button', { name: /add to draft/i });
                const amount = panel.locator('input').first();
                assert(!(await confirm.isVisible()), 'Do not offer Apply while a width is pending');
                const unobstructed = async () => {
                  const edge = await page
                    .locator('[data-allowance-preview] polyline')
                    .boundingBox();
                  const box = await panel.boundingBox();
                  assert(
                    edge &&
                      box &&
                      (box.x + box.width <= edge.x ||
                        box.x >= edge.x + edge.width ||
                        box.y + box.height <= edge.y ||
                        box.y >= edge.y + edge.height),
                    'Keypad covers the seam allowance',
                  );
                  assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
                };
                await press(panel.getByRole('button', { name: /narrow/i }));
                const enterWidth = async (value) => {
                  if (!touch) return amount.fill(value);
                  await amount.tap();
                  const keypad = panel.locator('[data-contour-keypad]');
                  for (const digit of value)
                    await keypad
                      .getByRole('button', { name: digit, exact: true })
                      .tap({ timeout: 4000 });
                  if (value === '2') {
                    await unobstructed();
                    await capture('allowance-keypad');
                  }
                  await keypad.getByRole('button', { name: 'Hide keypad' }).tap();
                  assert.equal(await amount.inputValue(), value);
                };
                await enterWidth('20');
                assert(await keep.isDisabled());
                await panel.getByRole('alert').waitFor({ timeout: 3000 });
                await press(panel.getByRole('button', { name: /widen/i }));
                await enterWidth('2');
                console.log(device, 'Allowance preview', await panel.innerText());
                assert(await keep.isEnabled());
                await unobstructed();
                await capture('allowance-preview');
                if (touch) {
                  await rotate(true);
                  await unobstructed();
                  await capture('allowance-portrait');
                  await rotate(false);
                }
                const expected = await page
                  .locator('[data-allowance-preview] polyline')
                  .evaluate((el) => Array.from(el.points, (p) => [p.x, p.y]));
                assert(expected.length > 200);
                assert.deepEqual(await boundaries(), stagedBoundaries);
                await press(keep);
                await keep.waitFor({ state: 'hidden', timeout: 4000 });
                const wider = await boundaries();
                assert.deepEqual(wider.stitch, stagedBoundaries.stitch);
                assert.equal(wider.cut.length, stagedBoundaries.cut.length);
                const moved = wider.cut.filter(
                  ([x, y], i) =>
                    Math.hypot(x - stagedBoundaries.cut[i][0], y - stagedBoundaries.cut[i][1]) >
                    0.01,
                );
                assert.equal(moved.length, expected.length);
                for (const [x, y] of moved)
                  assert(expected.some(([a, b]) => Math.hypot(x - a, y - b) < 0.001));
                await press(controls.getByRole('button', { name: 'Undo', exact: true }));
                assert.deepEqual(await boundaries(), stagedBoundaries);
                await press(controls.getByRole('button', { name: 'Redo', exact: true }));
                assert.deepEqual(await boundaries(), wider);
                assert.equal(await snapshot(), base);
                console.log(
                  device,
                  'Material points widened on the armhole, fixed stitching, local undo and redo',
                  moved.length,
                );
              }
              if (firstMove) {
                await press(controls.getByRole('button', { name: 'Return to measured line' }));
                assert.equal(
                  await controls.locator('footer input').first().inputValue(),
                  String(targetMm),
                );
                await checkLabel();
                await capture('line-after-move');
                await press(notchButton);
                console.log(device, 'Measured notch added after moving its starting corner');
              }
              if (revise) {
                const shortcut = controls.getByRole('button', { name: 'Edit draft notch' });
                const moveNotch = controls.getByRole('button', { name: 'Move notch', exact: true });
                assert.equal((await confirm.innerText()).toLowerCase(), 'apply 2 edits to m');
                const field = controls.locator('footer input').first();
                await shortcut.waitFor({ timeout: 5000 });
                assert((await shortcut.innerText()).includes(targetMm + ' mm'));
                await press(shortcut);
                assert.equal(await confirm.count(), 0);
                assert(await moveNotch.isDisabled());
                await field.fill('900');
                assert(await moveNotch.isDisabled());
                await press(controls.getByRole('button', { name: 'Cancel', exact: true }));
                await press(page.locator('[data-draft-notch-hit]'));
                assert.equal(await field.inputValue(), String(targetMm));
                if (touch) {
                  await field.tap();
                  const pad = controls.locator('[data-contour-keypad]');
                  for (const digit of ['4', '0'])
                    await pad.getByRole('button', { name: digit, exact: true }).tap();
                  await pad.getByRole('button', { name: 'Hide keypad' }).tap();
                } else await field.fill('40');
                assert(await moveNotch.isEnabled());
                const glyphStart = () =>
                  page
                    .locator(
                      '[data-contour-preview-notches] [data-cad-pattern-mark] [data-cad-zero-connect-notch]',
                    )
                    .last()
                    .evaluate((el) => [el.points[0].x, el.points[0].y]);
                const strokePreview = await glyphStart();
                const goal = await trace
                  .locator(onCut ? '[data-line-location]' : '[data-line-cut]')
                  .evaluate(
                    (el, onCut) =>
                      onCut
                        ? [el.cx.baseVal.value, el.cy.baseVal.value]
                        : [el.x2.baseVal.value, el.y2.baseVal.value],
                    onCut,
                  );
                assert(Math.hypot(strokePreview[0] - goal[0], strokePreview[1] - goal[1]) < 0.001);
                if (touch) await rotate(true);
                await checkLabel();
                revisedAt = await trace
                  .locator('[data-line-location]')
                  .evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
                await capture('draft-edit-notch');
                if (touch) await rotate(false);
                await press(moveNotch);
                await shortcut.waitFor({ timeout: 5000 });
                assert.deepEqual(await glyphStart(), strokePreview);
                assert((await shortcut.innerText()).includes('40 mm'));
                await press(controls.getByRole('button', { name: 'Undo', exact: true }));
                assert((await shortcut.innerText()).includes(targetMm + ' mm'));
                await press(controls.getByRole('button', { name: 'Redo', exact: true }));
                assert((await shortcut.innerText()).includes('40 mm'));
                targetMm = 40;
                await capture('draft-revised');
                assert.equal(await snapshot(), base);
                console.log(
                  device,
                  'Same draft notch, cancel, tap, move to 40 mm, undo and redo before applying',
                );
              }
            }
            if (process.argv.includes('--resume-notch')) {
              const project = await page.evaluate(() => history.state.lekaloSourceId);
              console.log(device, 'Reloading the contour draft');
              await page.reload({ waitUntil: 'commit', timeout: 90000 });
              const material = page
                .locator('[data-cad-zero-connect-piece="FP_R"] [data-cad-zero-connect-material]')
                .first();
              await material.waitFor({ timeout: 90000 });
              assert.equal(await page.evaluate(() => history.state.lekaloSourceId), project);
              // Let the reloaded table settle and tap the body, away from the seam hit zones.
              await material.waitFor({ state: 'visible' });
              await capture('line-notch-table');
              const box = await material.boundingBox();
              const x = box.x + box.width * 0.54,
                y = box.y + box.height * 0.47;
              if (touch) await page.touchscreen.tap(x, y);
              else await page.mouse.click(x, y);
              await press(page.getByRole('button', { name: /^edit contour$/i }));
              const resume = page.locator('[data-desk-panel="restore"]');
              await resume.waitFor({ timeout: 10000 });
              await capture('line-notch-resume');
              console.log(device, 'notch after reload', await resume.innerText());
              if (process.argv.includes('--edge-width'))
                assert.match(await resume.innerText(), /armhole allowance · 2 mm wider/i);
              assert.match(await resume.innerText(), /New notch/i);
              assert.match(await resume.innerText(), /Armhole/i);
              assert(
                (await resume.innerText()).includes(
                  targetMm +
                    ' mm ' +
                    expectedOrigin.toLowerCase() +
                    ' · ' +
                    (onCut ? 'Cut' : 'Stitching'),
                ),
              );
              const distanceOnCard = await resume
                .locator('[data-notch-measurement]')
                .evaluate((l) => l.getTotalLength());
              assert(Math.abs(distanceOnCard - targetMm) < 0.001);
              const verifyDetail = async () => {
                const detail = resume.locator('[data-notch-detail]');
                const length = await detail
                  .locator('[data-notch-measurement]')
                  .evaluate(
                    (l) => l.getTotalLength() * Math.hypot(l.getScreenCTM().a, l.getScreenCTM().b),
                  );
                assert(length >= 44, 'Notch preview too small to see both ends');
                console.log(device, 'Notch length in the magnified view, px', length);
              };
              await verifyDetail();
              if (touch) {
                await rotate(true);
                await verifyDetail();
                await capture('line-notch-card-portrait');
                await rotate(false);
              }
              const pos = await resume
                .locator('[data-grade-resume] circle[data-notch-position]')
                .evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
              if (combined) {
                resumedAt = pos;
                assert.match(
                  await resume.innerText(),
                  pairedMove ? /Stitching 2 mm down/i : /Cut 2 mm down/i,
                );
              } else assert(Math.hypot(pos[0] - cutAt[0], pos[1] - cutAt[1]) < 0.001);
              await press(resume.getByRole('button', { name: /^resume$/i }));
              await confirm.waitFor({ timeout: 6000 });
              assert.equal(await snapshot(), base);
            }
            await press(confirm);
            await confirm.waitFor({ state: 'hidden', timeout: 6000 }).catch(async (e) => {
              console.log('Apply issue', (await page.locator('body').innerText()).slice(-1100));
              await capture('notch-apply-issue');
              throw e;
            });
            await press(controls.getByRole('button', { name: 'Return to grading' }));
            await from.waitFor({ timeout: 6000 });
            await capture('line-notch-return');
            const returned = await marker.evaluate((c) => [c.cx.baseVal.value, c.cy.baseVal.value]);
            const originName = await from.locator('option:checked').innerText();
            const distance = await studio
              .getByLabel('Distance along ' + (onCut ? 'cut' : 'stitching'))
              .inputValue();
            console.log(
              device,
              'Notch ruler before and after',
              measuredAt,
              returned,
              originName,
              distance,
            );
            assert.equal(originName, expectedOrigin);
            assert.equal(distance, String(targetMm));
            const shift = Math.hypot(measuredAt[0] - returned[0], measuredAt[1] - returned[1]);
            // A cut-only correction keeps the stitching station fixed.
            // A paired move changes the measured starting corner as well.
            if (revisedAt)
              assert(Math.hypot(revisedAt[0] - returned[0], revisedAt[1] - returned[1]) < 0.001);
            else assert(combined && (onCut || pairedMove) ? shift > 0.01 : shift < 0.001);
            if (combined) {
              const traceLength = await page
                .locator('[data-grade-overlay="sheet"] [data-grade-mark-path="M"]')
                .evaluate((el) => el.getTotalLength());
              assert(Math.abs(traceLength - targetMm) < 0.001);
              await studio
                .getByRole('button', { name: 'EDIT NOTCH', exact: true })
                .waitFor({ timeout: 4000 });
            }
            const adjacent = page.locator(
              '[data-grade-overlay="sheet"] [data-grade-layer="lengths"]',
            );
            if (keepLayers) assert.equal(await adjacent.count(), 0);
            await click('CANCEL', studio);
            await chooser.waitFor();
            await capture('line-notch-graded');
            if (keepLayers) assert.equal(await adjacent.count(), 2);
            if (keepSizes) {
              await nearSizes();
              const visibleBeforeRestore = await rings();
              await click('SIZES · M', studio);
              await click('RESTORE', studio);
              await click('SIZES · M', studio);
              assert.deepEqual(await rings(), { ...original, ...visibleBeforeRestore });
              console.log(device, 'Restored S, M, L and recovered all five sizes');
            }
            if (keepLayers) {
              await click('LAYERS', studio);
              await capture('line-layers-return');
              assert.deepEqual(await layerState(), wantedLayers);
              await click('RESTORE', studio);
              await click('GRID', studio);
              assert.deepEqual(await layerState(), originalLayers);
              await click('LAYERS', studio);
              console.log(device, 'Layer selection, grid and previous preset restored after notch');
            }
            const stored = await snapshot();
            assert.notEqual(stored, base);
            const previous = new Map(JSON.parse(base));
            const differences = JSON.parse(stored).filter(([k, v]) => previous.get(k) !== v);
            if (combined) assert(differences.some(([key]) => key.includes('workspace-pieces')));
            else assert.equal(differences.length, 1);
            const [key, raw] = differences.find(([k]) => k.includes('shirt-pattern-marks'));
            assert.match(key, /shirt-pattern-marks/);
            console.log(device, 'new notch expected on cut', cutAt);
            if (reverse || onCut) {
              const saved = JSON.parse(raw).at(-1);
              assert.equal(saved.notchDistance.mm, targetMm);
              assert.equal(!!saved.notchDistance.stitching, !onCut);
              console.log(device, 'Contour draft preserved measured notch', saved.notchDistance);
            }
            const marks = () =>
              page
                .locator(
                  '[data-grade-overlay="sheet"] [data-grade-layer="notches"][data-grade-art-size="M"] > polyline',
                )
                .evaluateAll((nodes) =>
                  nodes.map((el) => Array.from(el.points, (p) => [p.x, p.y])),
                );
            const after = await marks();
            if (!combined && inlineStrokes.size && (reverse || onCut)) {
              const stroke = inlineStrokes.get(onCut ? 'cut' : 'stitching');
              assert(after.some((m) => JSON.stringify(m) === JSON.stringify(stroke)));
              console.log(device, 'Direct and contour editors produced identical notch strokes');
            }
            console.log(device, 'notches after', JSON.stringify(after).slice(0, 600));
            const expectedAt = combined && onCut ? returned : cutAt;
            if (!combined || onCut)
              assert(
                after.some(
                  (poly) =>
                    Math.hypot(poly[0][0] - expectedAt[0], poly[0][1] - expectedAt[1]) < 0.01,
                ),
              );
            const appliedRings = await rings();
            await verifyLink(true);
            if (resumedAt)
              assert(
                after.some(
                  (poly) =>
                    Math.hypot(poly[0][0] - resumedAt[0], poly[0][1] - resumedAt[1]) < 0.001,
                ),
              );
            if (combined) {
              assert.notDeepEqual(appliedRings.M, original.M);
              for (const s of ['XS', 'S', 'L', 'XL'])
                assert.deepEqual(appliedRings[s], original[s]);
              console.log(device, 'Notch and move applied together, shift', shift);
            } else assert.deepEqual(appliedRings, original);
            if (process.argv.includes('--notch-conflict')) {
              const other = await page.context().newPage();
              try {
                await other.goto(new URL('/@vite/client', page.url()).href);
                await page.bringToFront();
                const write = (value) =>
                  other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
                const peer = JSON.parse(raw);
                const local = peer.find((item) => item.mode === 'notch' && item.pieceId === 'FP_R');
                local.edgeFraction = local.edgeFraction < 0.5 ? 0.8 : 0.2;
                const edited = JSON.stringify(peer);
                await write(edited);
                await page.waitForFunction(
                  ([k, v]) => localStorage.getItem(k) === v,
                  [key, edited],
                );
                const remote = await snapshot();
                await press(
                  studio
                    .getByLabel('Undo grading', { exact: true })
                    .filter({ visible: true })
                    .first(),
                );
                await studio
                  .getByRole('alert')
                  .filter({ hasText: /Internal markings changed in another tab/ })
                  .first()
                  .waitFor({ timeout: 5000 });
                assert.equal(await snapshot(), remote);
                await capture('line-notch-conflict');
                await write(raw);
                await page.waitForFunction(([k, v]) => localStorage.getItem(k) === v, [key, raw]);
                console.log(device, 'Notch history kept a concurrent mark edit');
              } finally {
                await other.close();
              }
            }
            for (const cmd of ['Undo grading', 'Redo grading', 'Undo grading']) {
              await press(
                studio.getByLabel(cmd, { exact: true }).filter({ visible: true }).first(),
              );
              assert.equal(await snapshot(), cmd === 'Redo grading' ? stored : base);
              assert.deepEqual(await rings(), cmd === 'Redo grading' ? appliedRings : original);
              await verifyLink(cmd === 'Redo grading');
              assert.equal(
                (await marks()).length,
                cmd === 'Redo grading' ? after.length : after.length - 1,
              );
            }
            await chooser.selectOption('along');
            await from.selectOption({ label: 'From shoulder tip' });
            console.log(
              device,
              onCut ? 'Cut' : 'Stitching',
              'notch, save, return and grading history passed',
            );
          }
          await action('Measure along', 'Cut');
          await cut.fill('60');
          console.log(
            device,
            'Return to graded cut and stitching from contour, including reverse, passed',
          );
        }
        if (touch) {
          await rotate(true);
          const reach = studio.locator('.grade-reach');
          await reach.getByText(/M only/i).waitFor();
          for (const control of [reach.getByText(/M only/i), reach.getByText('ADD POINT')]) {
            const box = await control.boundingBox();
            const screen = page.viewportSize();
            assert(box && box.x >= 0 && box.y >= 0);
            assert(box.x + box.width <= screen.width && box.y + box.height <= screen.height);
          }
          await capture('ruler-scope-portrait');
          await rotate(false);
          assert.equal(await snapshot(), base);
        }
        await click('ADD POINT', studio);
        await chooser.waitFor();
        const changed = await rings();
        const diff = await snapshot();
        assert.notEqual(diff, base);
        assert.equal(changed.M.length, original.M.length + 1);
        assert(changed.M.some(([u, v]) => Math.hypot(u - x, v - y) < 0.001));
        for (const size of ['XS', 'S', 'L', 'XL']) assert.deepEqual(changed[size], original[size]);
        await capture('ruler-added');
        for (const act of ['Undo grading', 'Redo grading', 'Undo grading']) {
          await press(studio.getByLabel(act, { exact: true }).filter({ visible: true }).first());
          await page.waitForTimeout(120);
          assert.deepEqual(await rings(), act === 'Redo grading' ? changed : original);
          assert.equal(await snapshot(), act === 'Redo grading' ? diff : base);
        }
        console.log('Point at 60 mm in M only, undo, redo and restore passed', device);
      }
      return;
    }
    if (process.argv.includes('--fit-versions')) {
      const modal = page.getByRole('dialog', { name: 'Compare size fittings' });
      const button = (name) => modal.getByRole('button', { name, exact: true });
      const switchTo = async (group, name) =>
        press(
          modal
            .getByRole('radiogroup', { name: group, exact: true })
            .getByRole('radio', { name, exact: true }),
        );
      const view = () => press(button('View options'));
      const started = () => page.evaluate(() => window.fitInvocations ?? []);
      const snapshots = modal.locator('canvas');
      const simulate = process.argv.includes('--simulate-versions');
      const waitFit = async () => {
        for (let i = 0; i < 360; i++) {
          const statuses = await modal.locator('section [role=status]').allTextContents();
          console.log(new Date().toISOString(), statuses.join(' / '));
          assert.equal(await modal.getByRole('alert').count(), 0, await modal.innerText());
          if (statuses.length === 2 && statuses.every((t) => /Calculated|Open seams/.test(t)))
            break;
          await page.waitForTimeout(5000);
        }
        await snapshots.nth(1).waitFor();
      };
      const getReady = async () => {
        await modal.waitFor({ timeout: 90000 });
        const back = modal.getByRole('button', { name: /BACK TO FIT/ });
        if (await back.isVisible()) await press(back);
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('.grade-fit-page button')].some(
              (b) => /Run fittings|Calculate missing|Run again/i.test(b.textContent) && !b.disabled,
            ),
          undefined,
          { timeout: 90000 },
        );
      };
      const pattern = async () => {
        await modal.getByLabel('Inspect pattern piece', { exact: true }).selectOption('FP_R');
        await modal
          .getByLabel('Linked measurement', { exact: true })
          .selectOption('shirt-pom-half-chest');
      };
      const before = () =>
        page.evaluate(() =>
          JSON.stringify(
            Object.entries(localStorage)
              .filter(([k]) =>
                /shirt-(pieces|size-range|workspace-pieces|poms):|grade-offset:/.test(k),
              )
              .sort(),
          ),
        );
      const hints = process.argv.includes('--line-hints');
      await piece.selectOption('FP_R');
      await click('S', studio.locator('.grade-sizebar'));
      if (hints) {
        await page.waitForTimeout(600);
        await inspectLine(
          page.locator('[data-grade-overlay="sheet"] [data-grade-size="S"]').first(),
          'sheet',
          /Cut · Neckline[\s\S]*134\.29 mm/i,
          0.72,
        );
        const adjacentText = await studio.innerText();
        assert.match(adjacentText, /armhole part\s*13\.3/i);
        assert.match(adjacentText, /side cut\s*485\.5/i);
        const sheet = page
          .locator('[data-grade-overlay="sheet"]')
          .filter({ has: page.locator('[data-grade-caption="S"]') })
          .first();
        const caption = sheet.locator('[data-grade-caption="S"]');
        // WebKit can return an untransformed origin for text with positioned tspans.
        const box = await caption.evaluate((label) => {
          const matrix = label.getScreenCTM();
          const { x, y, width, height } = label.getBBox();
          const a = new DOMPoint(x, y).matrixTransform(matrix);
          const b = new DOMPoint(x + width, y + height).matrixTransform(matrix);
          return {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(b.x - a.x),
            height: Math.abs(b.y - a.y),
          };
        });
        const shape = await sheet.locator('[data-grade-size="S"]').first().boundingBox();
        assert(
          box.x > shape.x &&
            box.x + box.width < shape.x + shape.width &&
            box.y > shape.y &&
            box.y + box.height < shape.y + shape.height,
          JSON.stringify({ box, shape }),
        );
        for (const target of await sheet
          .locator('[data-grade-layer="grain"],[data-grade-hardware]')
          .all()) {
          const other = await target.boundingBox();
          if (!other) continue;
          assert(
            box.x + box.width < other.x ||
              other.x + other.width < box.x ||
              box.y + box.height < other.y ||
              other.y + other.height < box.y,
            JSON.stringify({ box, other }),
          );
        }
        const adjacent = studio.locator(
          '.grade-edge-summary button:visible, .grade-adjacent button:visible',
        );
        const armhole = adjacent.filter({ hasText: /armhole part/i }).first();
        const side = adjacent.filter({ hasText: /side cut/i }).first();
        assert.match(await side.getAttribute('title'), /Side cut · S/);
        const highlight = sheet.locator('[data-grade-length-highlight="S"]');
        if (!touch) {
          await armhole.hover();
          await highlight.waitFor();
          assert(Math.abs((await highlight.evaluate((p) => p.getTotalLength())) - 13.337) < 0.02);
          await page.mouse.move(2, 2);
          await page.keyboard.press('Tab');
          await side.focus();
          await highlight.waitFor();
          assert(Math.abs((await highlight.evaluate((p) => p.getTotalLength())) - 485.535) < 0.02);
          await capture('front-side-focus');
          await side.blur();
          await highlight.waitFor({ state: 'hidden' });
        }
        console.log('Named adjacent cuts and unobstructed caption', device, box);
      }
      await click('FITTING', studio.locator('.grade-desk-tabs'));
      await getReady();
      const second = modal.getByLabel('Second size', { exact: true });
      await second.selectOption('L');
      await modal.getByLabel('Size L fitting', { exact: true }).waitFor({ timeout: 90000 });
      await pattern();
      const allowance = modal.getByRole('checkbox', { name: 'Seam allowance' });
      const align = modal.getByLabel('Align patterns by', { exact: true });
      if (hints || process.argv.includes('--pattern-camera')) {
        assert.equal(await align.inputValue(), 'front');
        const starts = await modal.locator('[data-fit-measure]').evaluateAll((lines) =>
          lines.map((l) => {
            const p = l.getPointAtLength(0).matrixTransform(l.getScreenCTM());
            return [p.x, p.y];
          }),
        );
        assert.equal(starts.length, 2);
        assert(
          Math.hypot(starts[0][0] - starts[1][0], starts[0][1] - starts[1][1]) < 0.01,
          'center fronts must coincide',
        );
        assert.equal(await modal.locator('svg[data-pattern-zoom]').count(), 1);
        assert.equal(await modal.locator('g[data-pattern-layer]').count(), 2);
        assert.equal(await allowance.isChecked(), false);
        const square = await allowance.locator('span').first().boundingBox();
        assert.equal(square.width, square.height);
        assert.equal(await modal.locator('[data-cut-line]').count(), 0);
        assert.equal(await modal.locator('[data-sewing-line]').count(), 2);
        const band = modal.locator('[data-difference]');
        const plain = await band.getAttribute('d');
        await capture('single-stitching');
        const saved = await before();
        const landmark = async (side, key, withCut) => {
          assert.equal(await align.inputValue(), key);
          const positions = await modal.locator('svg[data-pattern-zoom]').evaluate(
            (svg, { side, withCut }) => {
              const origin = svg.querySelector('[data-pattern-origin]');
              const marker = new DOMPoint(0, 0).matrixTransform(origin.getScreenCTM());
              return [
                ...svg.querySelectorAll(
                  withCut ? 'polygon[data-cut-line]' : 'polygon[data-sewing-line]',
                ),
              ].map((ring) => {
                const box = ring.getBBox();
                const nearest = Array.from(ring.points, (point) => {
                  const p = point.matrixTransform(ring.getScreenCTM());
                  return {
                    d: Math.hypot(p.x - marker.x, p.y - marker.y),
                    x: (point.x - box.x) / box.width,
                    y: (point.y - box.y) / box.height,
                  };
                }).sort((a, b) => a.d - b.d)[0];
                return { ...nearest, fromFront: side === 'FP_R' ? 1 - nearest.x : nearest.x };
              });
            },
            { side, withCut },
          );
          assert.equal(positions.length, 2);
          for (const pos of positions) {
            assert(pos.d < 0.1, JSON.stringify({ side, key, withCut, pos }));
            assert(
              key === 'shoulder'
                ? pos.fromFront > 0.72 && pos.y < 0.16
                : pos.fromFront < 0.02 && pos.y > 0.98,
              JSON.stringify({ side, key, withCut, pos }),
            );
          }
        };
        for (const side of ['FP_R', 'FP_L']) {
          if (side === 'FP_L')
            await modal.getByLabel('Inspect pattern piece', { exact: true }).selectOption(side);
          for (const key of ['shoulder', 'hem']) {
            await align.selectOption(key);
            await landmark(side, key, false);
            if (side === 'FP_R') await capture('front-' + key);
            await press(allowance);
            await landmark(side, key, true);
            if (side === 'FP_L') await capture('left-' + key + '-cut');
            await press(allowance);
            await landmark(side, key, false);
          }
          await align.selectOption('center');
          assert.equal(await modal.locator('[data-pattern-origin]').count(), 0);
        }
        await pattern();
        await align.selectOption('front');
        assert.equal(await band.getAttribute('d'), plain);
        assert.equal(await before(), saved);
        console.log('Both fronts: shoulder, hem, cut and stitching corners, no writes', device);
        await inspectLine(
          modal.locator('[data-sewing-line]').first(),
          'side-stitch',
          /Stitching/,
          0.125,
        );
        await press(allowance);
        assert.notEqual(await band.getAttribute('d'), plain);
        assert.equal(await modal.locator('[data-cut-line]').count(), 2);
        await press(allowance);
        assert.equal(await band.getAttribute('d'), plain);
      }
      if (process.argv.includes('--pattern-camera')) {
        const baseline = await before();
        const value = modal.locator('[data-fit-reading]');
        const choice = modal.getByLabel('Linked measurement', { exact: true });
        const paper = modal.locator('svg[data-pattern-zoom]');
        const measured = modal.locator('[data-fit-measure]');
        const world = () =>
          paper.locator('g[data-pattern-layer]').evaluateAll((els) =>
            els.map((g) => {
              const svg = g.ownerSVGElement;
              const { x, y, width, height } = svg.viewBox.baseVal;
              const { a } = svg.getScreenCTM();
              return { x, y, width, height, scale: a, zoom: Number(svg.dataset.patternZoom) };
            }),
          );
        const point = () =>
          measured.first().evaluate((p) => {
            const q = p
              .getPointAtLength(p.getTotalLength() * 0.4)
              .matrixTransform(p.getScreenCTM());
            return { x: q.x, y: q.y };
          });
        assert.match(await value.innerText(), /40\.04 mm more in L/);
        await choice.selectOption({ label: 'Piece · Chest width' });
        assert.match(await value.innerText(), /18\.02 mm wider in L/);
        assert.deepEqual(await modal.locator('[data-fit-piece-mm]').allInnerTexts(), [
          'Chest width 278.23 mm',
          'Chest width 296.25 mm',
        ]);
        const initial = await world();
        assert(
          await modal
            .locator('.grade-fit-page')
            .evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
            ),
          'clipped fit page',
        );
        assert.equal(initial.length, 2);
        assert(Math.abs(initial[0].scale - initial[1].scale) < 1e-5);
        await capture('camera-piece');
        const q = await point();
        const mobileWebKit = touch && process.argv.includes('--webkit');
        if (mobileWebKit) {
          await press(button('Zoom in on pattern'));
          await press(button('Zoom in on pattern'));
        } else if (touch) {
          const session = await page.context().newCDPSession(page);
          const send = (type, touchPoints) =>
            session.send('Input.dispatchTouchEvent', { type, touchPoints });
          const fingers = (d) => [
            { x: q.x - d, y: q.y, id: 1 },
            { x: q.x + d, y: q.y, id: 2 },
          ];
          await send('touchStart', fingers(35));
          for (const d of [40, 50, 60, 70]) await send('touchMove', fingers(d));
          await send('touchEnd', []);
          await session.detach();
        } else {
          await page.mouse.move(q.x, q.y);
          await modal.page().locator('[data-hint-peer]').waitFor({ timeout: 3000 });
          await page.mouse.wheel(0, -340);
        }
        await page.waitForFunction(
          () => Number(document.querySelector('[data-pattern-zoom]')?.dataset.patternZoom) > 1.65,
          undefined,
          { timeout: 5000 },
        );
        await page.locator('[data-line-hint]').waitFor({ state: 'hidden', timeout: 3000 });
        const zoomed = await world(),
          anchored = await point();
        console.log('Zoom at width line', device, JSON.stringify({ initial, zoomed, q, anchored }));
        if (mobileWebKit) {
          for (const [i, frame] of zoomed.entries()) {
            for (const [axis, extent] of [
              ['x', 'width'],
              ['y', 'height'],
            ]) {
              const center = (v) => v[axis] + 0.5 * v[extent];
              assert(Math.abs(center(frame) - center(initial[i])) < 0.002);
            }
          }
        } else assert(Math.hypot(q.x - anchored.x, q.y - anchored.y) < 4);
        assert.equal(zoomed[0].zoom, zoomed[1].zoom);
        assert(zoomed[1].scale / initial[1].scale > 1.65);
        await inspectLine(measured.first(), 'width-zoom', /18.02 mm wider in L/, 0.4);
        if (touch && !mobileWebKit) {
          const session = await page.context().newCDPSession(page);
          for (const d of [0, 5, 10, 20, 25])
            await session.send('Input.dispatchTouchEvent', {
              type: d ? 'touchMove' : 'touchStart',
              touchPoints: [{ x: anchored.x + d, y: anchored.y + d, id: 1 }],
            });
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await session.detach();
        } else {
          await page.mouse.move(anchored.x, anchored.y);
          await page.mouse.down();
          await page.mouse.move(anchored.x + 25, anchored.y + 24, { steps: 5 });
          await page.mouse.up();
        }
        const moved = await world();
        assert(Math.abs(moved[0].x - zoomed[0].x) > 5);
        for (const axis of ['x', 'y'])
          assert(
            Math.abs(moved[0][axis] - zoomed[0][axis] - moved[1][axis] + zoomed[1][axis]) < 0.002,
          );
        await switchTo('Compare view', /^L$/i);
        assert.equal((await world())[0].zoom, zoomed[0].zoom);
        assert.match(await value.innerText(), /L · 296.25 mm/);
        if (touch) await rotate(true);
        await switchTo('Compare view', /^Both$/i);
        assert.match(await value.innerText(), /18.02 mm wider in L/);
        assert.deepEqual(
          (await world()).map((v) => v.zoom),
          zoomed.map((v) => v.zoom),
        );
        await capture('camera-panned');
        if (touch && page.viewportSize().width >= 820) {
          const height = await modal.locator('footer').evaluate((f) => f.offsetHeight);
          assert(height <= 68, 'unbalanced pattern footer ' + height);
        }
        await press(button('Fit pattern'));
        assert((await world()).every((v) => v.zoom === 1));
        await press(button('Zoom in on pattern'));
        assert((await world()).every((v) => v.zoom === 1.5));
        await press(button('Zoom out on pattern'));
        assert((await world()).every((v) => v.zoom === 1));
        await choice.selectOption('shirt-pom-half-chest');
        assert.match(await value.innerText(), /40.04 mm more in L/);
        await capture('camera-total');
        if (touch && page.viewportSize().width >= 820)
          assert((await modal.locator('footer').evaluate((f) => f.offsetHeight)) <= 68);
        if (touch) await rotate(false);
        assert.equal(await before(), baseline);
        await press(button('Zoom in on pattern'));
        await modal.getByLabel('Inspect pattern piece', { exact: true }).selectOption('SL_R');
        assert((await world()).every((v) => v.zoom === 1));
        assert.equal(await modal.locator('[data-fit-reading="piece"]').count(), 0);
        await pattern();
        assert(
          (await world()).every((v) => v.zoom === 1),
          'stale camera on return to the front',
        );
        console.log('Camera, scale, rotation, local/garment widths, no writes', device);
      }
      if (hints) {
        await press(allowance);
        if (process.env.LEKALO_GRADING_SCREENSHOTS) {
          const geometry = await modal
            .locator('g[data-pattern-layer]:has([data-fit-measure])')
            .evaluateAll((nodes) =>
              nodes.map((el) => ({
                label: el.getAttribute('aria-label'),
                cut: el.querySelector('[data-cut-line]').getAttribute('points'),
                sewing: el.querySelector('[data-sewing-line]')?.getAttribute('d'),
                measure: el.querySelector('[data-fit-measure]').getAttribute('points'),
                paths: [...el.querySelectorAll('polyline,line,path')].map((n) => n.outerHTML),
              })),
            );
          const { writeFileSync } = await import('node:fs');
          writeFileSync(
            join(process.env.LEKALO_GRADING_SCREENSHOTS, 'patterns-' + device + '.json'),
            JSON.stringify(geometry),
          );
        }
        assert.equal(await modal.locator('[data-fit-piece-mm]').count(), 0);
        assert.match(await modal.innerText(), /40.04 mm more in L/);
        await inspectLine(
          modal.locator('[data-fit-measure]').first(),
          'segment-first',
          /Chest width/,
          0.32,
        );
        await inspectLine(
          modal.locator('[data-fit-measure]').last(),
          'segment',
          /Chest width/,
          0.65,
        );
        await inspectLine(modal.locator('[data-cut-line]').last(), 'cut', /Cut/, 0.38);
        await inspectLine(
          modal.locator('[data-cut-line]').first(),
          'side-cut',
          /Cut · Side seam/,
          0.125,
        );
        await inspectLine(
          modal.locator('[data-sewing-line]').first(),
          'side-stitch',
          /Stitching/,
          0.125,
        );
        const marks = modal.locator('[data-notch-edge="cut"]');
        assert.equal(await marks.count(), 4);
        await inspectLine(marks.first(), 'notch', /corner to notch/, 0.12);
        await inspectLine(marks.last(), 'neck', /corner to notch/, 0.12);
        await modal.getByLabel('Inspect pattern piece', { exact: true }).selectOption('SL_R');
        await marks.nth(5).waitFor();
        assert.equal(await marks.count(), 6);
        assert.equal(
          await align.locator('option[value="shoulder"],option[value="hem"]').count(),
          0,
        );
        const original = await before();
        const overlay = modal.locator('[data-difference]');
        const centered = await overlay.getAttribute('d');
        const notch = modal.locator('[data-align-choice]');
        await align.selectOption('pick');
        await notch.nth(2).waitFor();
        await press(notch.nth(1));
        await modal.locator('[data-picking-notch="L"]').waitFor();
        await press(modal.getByRole('button', { name: /^cancel$/i }));
        assert.equal(await overlay.getAttribute('d'), centered);
        if (!touch) {
          await align.selectOption('pick');
          await notch.nth(1).press('Enter');
          await modal.locator('[data-picking-notch="L"]').waitFor();
          await page.keyboard.press('Escape');
          assert.equal(await overlay.getAttribute('d'), centered);
        }
        await align.selectOption('pick');
        await notch.nth(2).waitFor();
        await capture('align-first');
        await press(notch.first());
        await modal.locator('[data-picking-notch="L"]').waitFor();
        if (touch) await rotate(true);
        await capture('align-second');
        await press(notch.first());
        await modal.locator('[data-pattern-origin]').waitFor({ state: 'attached' });
        const offsets = await modal.locator('svg[data-pattern-zoom]').evaluate((svg) => {
          const center = (el) => new DOMPoint(0, 0).matrixTransform(el.getScreenCTM());
          const p = center(svg.querySelector('[data-pattern-origin]'));
          return [...svg.querySelectorAll('g[data-pattern-layer]')].map((g) => {
            const l = g.querySelector('[data-notch-edge="cut"]');
            const q = l.getPointAtLength(0).matrixTransform(l.getScreenCTM());
            return Math.hypot(p.x - q.x, p.y - q.y);
          });
        });
        assert.equal(offsets.length, 2);
        assert(
          offsets.every((n) => n < 0.1),
          JSON.stringify(offsets),
        );
        assert.equal(await align.inputValue(), 'notches');
        assert.notEqual(await overlay.getAttribute('d'), centered);
        await capture('align-registered');
        assert.doesNotMatch(await modal.innerText(), /No linked measurement/);
        await inspectLine(
          marks.first(),
          'aligned-arc',
          /361\.26 mm[\s\S]*388\.9 mm[\s\S]*mm longer in L/,
          0.12,
        );
        await press(allowance);
        assert.equal(await align.inputValue(), 'notches');
        assert.equal(await modal.locator('[data-cut-line]').count(), 0);
        await capture('align-stitched');
        await press(allowance);
        if (touch) await rotate(false);
        await align.selectOption('center');
        assert.equal(await overlay.getAttribute('d'), centered);
        assert.equal(await before(), original);
        console.log('Front and notch registration, cancel, projected notch, no writes', device);
        for (let i = 0; i < 6; i++)
          await inspectLine(
            marks.nth(i),
            'sleeve-mark-' + i,
            /Cut\s+Left corner to notch/,
            i % 2 ? 0.95 : 0.1,
          );
        await inspectLine(
          modal.locator('[data-notch-edge="sewing"]').nth(1),
          'sleeve-mark-sewing-1',
          /Cut\s+Left corner to notch/,
          0.87,
        );
        if (process.argv.includes('--notch-hints-only')) return;
        await pattern();
        await switchTo('Compare view', /^L$/i);
        await inspectLine(modal.locator('[data-fit-measure]'), 'solo', /296.25 mm/, 0.65);
        await switchTo('Compare view', /^Both$/i);
        if (touch) {
          await rotate(true);
          await inspectLine(
            modal.locator('[data-fit-measure]').first(),
            'portrait',
            /18.02 mm wider in L/,
            0.3,
          );
          await rotate(false);
        }
      }
      await view();
      const ordered = modal.getByRole('radiogroup', { name: 'Calculation order' });
      assert.equal(
        await ordered
          .getByRole('radio', { name: touch ? /one at a time/i : /parallel/i })
          .getAttribute('aria-checked'),
        'true',
      );
      await press(button('Side'));
      await press(button('Zoom in'));
      await capture('version-settings');
      if (touch) {
        await rotate(true);
        assert(
          await modal
            .locator('.grade-fit-page')
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        await capture('version-settings-portrait');
        await rotate(false);
        if (simulate) await switchTo('Calculation order', /^Parallel$/i);
      }
      await press(button('Keep L as reference'));
      const baseline = await before();
      await switchTo('Compare', /L before/i);
      assert.match(await modal.innerText(), /Same pattern as the reference/);
      await switchTo('Compare', /^Sizes$/i);
      assert.equal(await second.inputValue(), 'L');
      if (simulate) {
        await press(button('Run fittings'));
        await waitFit();
        await capture('version-initial');
        console.log('Initial invocations', await started());
        assert.deepEqual((await started()).sort(), ['L', 'S']);
      }
      await modal.getByLabel('Inspect pattern piece', { exact: true }).selectOption('BP_1');
      await press(modal.locator('[data-seam-review="S"]'));
      await switchTo('Size to check', /^L /);
      console.log('Review L', await modal.innerText());
      await press(
        modal.locator('[data-seam-operation="140"]').getByRole('button', { name: /^Review / }),
      );
      await seam.waitFor({ timeout: 90000 });
      assert.equal(await desk.getByLabel('Seam size', { exact: true }).inputValue(), 'L');
      await capture('version-seam');
      if (hints) await inspectLine(desk.locator('[data-sewn-run]').first(), 'stitch', /mm/);
      await choose('Right side');
      const panel = studio.locator('[data-grade-offset]');
      await click('MOVE EDGE');
      await click('Move Right front', panel);
      await panel.getByLabel('Move edge by (mm)').fill('5');
      await click('PREVIEW', panel);
      await panel.locator('[data-original-edge]').first().waitFor({ state: 'attached' });
      await click('APPLY TO L', panel);
      await desk.waitFor();
      const edited = await before();
      assert.notEqual(edited, baseline);
      await click('FITTING');
      await getReady();
      console.log('After edit', device, await modal.innerText());
      const checkPair = async () => {
        assert.equal(await modal.getByLabel('First size', { exact: true }).inputValue(), 'S');
        assert.equal(await second.inputValue(), 'L');
      };
      await checkPair();
      await pattern();
      await switchTo('Compare', /L before/i);
      await pattern();
      console.log('Versions', device, await modal.innerText());
      const old = modal.getByLabel('Size L · Before fitting', { exact: true });
      const fresh = modal.getByLabel('Size L · After fitting', { exact: true });
      assert.match(await old.innerText(), /621.64 mm/);
      assert.match(await fresh.innerText(), /624.13 mm/);
      assert.match(await modal.innerText(), /2.49 mm more in L · After/);
      if (process.argv.includes('--pattern-camera')) {
        const select = modal.getByLabel('Linked measurement', { exact: true });
        await select.selectOption({ label: 'Piece · Chest width' });
        const delta = await modal.locator('[data-fit-reading="piece"]').innerText();
        console.log('Width of edited piece', device, delta);
        assert.match(delta, /4\.99 mm wider in L · After/);
        await capture('camera-version-width');
        await select.selectOption('shirt-pom-half-chest');
        assert.match(await modal.innerText(), /2.49 mm more in L · After/);
      }
      if (hints)
        await inspectLine(
          modal.locator('[data-fit-measure]').last(),
          'version',
          /wider in L · After/,
          0.65,
        );
      assert.equal(await before(), edited);
      await capture('versions');
      if (touch) {
        await rotate(true);
        assert(
          await modal
            .locator('.grade-fit-page')
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        await capture('versions-portrait');
        await rotate(false);
      }
      if (simulate) {
        assert.equal(await modal.getByRole('button', { name: 'Calculate missing' }).count(), 1);
        await press(button('Calculate missing'));
        await waitFit();
        await capture('versions-fitted');
        console.log('After edit invocations', await started());
        assert.deepEqual((await started()).sort(), ['L', 'L', 'S']);
        const cameras = () =>
          modal
            .locator('[data-fit-camera]')
            .evaluateAll((nodes) => nodes.map((el) => el.dataset.fitCamera));
        const values = await cameras();
        assert.equal(values.length, 2);
        assert.equal(values[0], values[1]);
        assert.equal(Number(values[0].split(',')[2]), 1.2);
        const map = modal.getByRole('radio', { name: /^strain$/i });
        if (await map.count()) {
          await press(map);
          await modal.locator('[data-strain-scale]').waitFor();
          await capture('versions-strain');
          const areas = modal.locator('[data-fit-camera]');
          const hit = modal.locator('[data-fit-layers]');
          for (const [x, y] of [
            [0.5, 0.5],
            [0.5, 0.4],
            [0.45, 0.45],
            [0.55, 0.45],
            [0.5, 0.6],
            [0.48, 0.55],
            [0.52, 0.55],
          ]) {
            const r = await areas.last().boundingBox();
            const p = [r.x + x * r.width, r.y + y * r.height];
            if (touch) await page.touchscreen.tap(...p);
            else await page.mouse.click(...p);
            if (await hit.count()) break;
          }
          await hit.waitFor({ timeout: 3000 });
          console.log('Local fabric reading', await hit.innerText());
          assert.equal(await hit.getAttribute('data-fit-layers'), 'L · After');
          assert.match(await hit.innerText(), /%/);
          await capture('versions-location');
          await press(hit.getByRole('button').first());
          await modal.getByRole('radio', { name: /^Pattern$/i, checked: true }).waitFor();
          if (process.argv.includes('--material-location')) {
            const location = modal.locator('[data-fit-location]');
            const readLocation = async () => {
              await location.waitFor({ state: 'attached', timeout: 4000 });
              assert.equal(await location.count(), 1);
              assert.equal(await location.getAttribute('data-fit-location'), 'L · After');
              return location.evaluate((el) => {
                const { e: x, f: y } = el.transform.baseVal.getItem(0).matrix;
                const svg = el.closest('[data-pattern-layer]');
                const cut = svg.querySelector('[data-outline]');
                if (!cut.isPointInFill(new DOMPoint(x, y))) throw Error('Outside the cut');
                return {
                  x,
                  y: -y,
                  id: svg.querySelector('[data-pattern-preview]').dataset.patternPreview,
                };
              });
            };
            const initial = await readLocation();
            console.log('Material location', initial);
            await capture('picked-point');
            if (touch) {
              await rotate(true);
              assert.deepEqual(await readLocation(), initial);
              await capture('picked-point-portrait');
              await rotate(false);
            }
            await press(map);
            await modal.locator('[data-strain-scale]').waitFor();
            const scan = () =>
              areas.last().evaluate((el) => {
                const r = el.getBoundingClientRect();
                let folded;
                for (
                  let y = Math.round(r.top + 0.12 * r.height);
                  y < r.top + 0.78 * r.height;
                  y += 4
                )
                  for (
                    let x = Math.round(r.left + 0.12 * r.width);
                    x < r.left + 0.88 * r.width;
                    x += 4
                  ) {
                    const layers = el.fabricHits(x, y);
                    if (layers.length < 2) continue;
                    const other = layers.findIndex((l) => l.id !== layers[0].id);
                    if (other > 0) return { x, y, layers, other };
                    folded ??= { x, y, layers, other: 1 };
                  }
                return folded;
              });
            const overlap = await scan();
            assert(overlap, 'Expected a multi-layer ray on this shirt');
            const { x, y, layers, other } = overlap;
            console.log('Overlapping cloth', JSON.stringify(overlap));
            if (touch) await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
            await hit.waitFor({ timeout: 4000 });
            await capture('cloth-layers');
            await press(hit.getByRole('button').nth(other));
            const chosen = await readLocation();
            console.log('Inner material location', chosen);
            assert.equal(chosen.id, layers[other].id);
            assert(
              Math.hypot(chosen.x - layers[other].pointMm.x, chosen.y - layers[other].pointMm.y) <
                0.02,
            );
            await capture('cloth-inner');
            await modal
              .getByLabel('Inspect pattern piece', { exact: true })
              .selectOption(chosen.id === 'FP_L' ? 'FP_R' : 'FP_L');
            assert.equal(await location.count(), 0);
          }
          await press(map);
          await modal.locator('[data-strain-scale]').waitFor();
        }
        await view();
        await press(button('Side'));
        await press(button('Zoom in'));
        await view();
        assert.equal((await started()).length, 3);
      } else {
        await view();
        await switchTo('Calculation order', /^One at a time$/i);
        await view();
        await press(button('Run fittings'));
        await button('Stop calculation').waitFor();
        if (touch) await rotate(true);
        await press(button('Stop calculation'));
        await modal.getByText('Calculation stopped').waitFor();
        assert.deepEqual(await started(), ['L']);
        if (touch) await rotate(false);
        await capture('versions-cancel');
      }
      await switchTo('Compare', /^Sizes$/i);
      await checkPair();
      if (simulate) {
        await snapshots.nth(1).waitFor({ timeout: 5000 });
        console.log('After switching back', await started());
        assert.equal((await started()).length, 3);
        await capture('versions-return');
      }
      console.log('Pair after versions', await modal.innerText());
      await press(button('close'));
      await click('Undo grading');
      assert.equal(await before(), baseline);
      console.log('Versions, settings, calculation and undo passed', device);
      return;
    }
    if (process.argv.includes('--self-seam')) {
      await piece.selectOption('SL_R');
      await click('L', studio.locator('.grade-sizebar'));
      await click('SEAMS', studio.locator('.grade-desk-tabs'));
      await choose('Right sleeve underarm');
      console.log('Underarm', device, await desk.innerText());
      const panel = studio.locator('[data-grade-offset]');
      const walking = desk.locator('[data-grade-walk-panel="L"]');
      const labels = async (root) =>
        assert.deepEqual(
          (await root.locator('.seam-readings figcaption strong').allInnerTexts()).sort(),
          ['Back edge', 'Front edge'],
        );
      await labels(desk);
      await click('COMPARE SIZES');
      const heads = await desk.locator('.seam-table th').allInnerTexts();
      assert.match(heads.join(' '), /front edge/i);
      assert.match(heads.join(' '), /back edge/i);
      await capture('sleeve-edges');
      await click('HIDE SIZES');
      await click('WALK');
      await walking.waitFor();
      await labels(walking);
      // A stop belongs to both sides. Stepping forward with the keyboard or
      // touch must not silently switch which edge is opened for editing.
      const inspectSelection = async () => {
        await click('MOVE EDGE', walking);
        await panel.waitFor();
        const pressed = panel.getByRole('button', {
          name: /^Move (Front|Back) edge$/i,
          pressed: true,
        });
        const selected = await pressed.getAttribute('aria-label', { timeout: 5000 });
        assert(selected);
        await click('‹ WALK', panel);
        return selected;
      };
      const initialEdge = await inspectSelection();
      await click('‹ SEAM PAIRS', walking);
      await click('WALK');
      await walking.waitFor();
      const nextStop = walking.getByRole('button', { name: 'Next stop' });
      if (touch) await press(nextStop);
      else await nextStop.press('Enter');
      assert.equal(await inspectSelection(), initialEdge);
      await click('Previous stop', walking);
      console.log('Edge selection through stop navigation passed', device, initialEdge);
      const distance = walking.getByLabel('Distance along seam (mm)');
      for (const edge of ['Front edge', 'Back edge']) {
        const measure = walking.getByRole('button', { name: 'Measure along ' + edge, exact: true });
        await press(measure);
        await distance.fill('60');
        await click('Show point', walking);
        assert.match(await measure.innerText(), /60 mm/);
        if (touch) await rotate(edge === 'Front edge');
        await click('MOVE EDGE', walking);
        await panel.waitFor({ timeout: 8000 });
        await labels(panel);
        assert.equal(
          await panel
            .getByRole('button', { name: 'Move ' + edge, exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        await panel.getByLabel('Move edge by (mm)').fill('3');
        await click('PREVIEW', panel);
        console.log(edge, await panel.innerText());
        assert.equal(await panel.locator('[data-original-edge]').count(), 1);
        await capture(edge === 'Front edge' ? 'sleeve-front' : 'sleeve-back');
        await click('‹ WALK', panel);
        assert.match(await measure.innerText(), /60 mm/);
      }
      await press(walking.getByRole('radio', { name: /^align seams$/i }));
      assert.equal(await walking.locator('[data-walk-piece]').count(), 2);
      await capture('sleeve-aligned');
      await press(walking.getByRole('radio', { name: /^check ends$/i }));
      console.log('Checking ends', device, await walking.innerText());
      const inspection = walking.locator('[data-seam-ends]');
      await inspection.waitFor({ timeout: 5000 });
      assert.equal(await inspection.locator('[data-width-at-end]').count(), 0);
      assert.equal(await inspection.locator('[data-cut-step]').count(), 1);
      await capture('sleeve-end-start');
      const checkHem = process.argv.includes('--turn-hem');
      const readCut = () =>
        page.evaluate(() =>
          Object.fromEntries(
            Object.entries(localStorage).filter(([k]) =>
              /shirt-(pieces|size-range|workspace-pieces|poms):|grade-offset:/.test(k),
            ),
          ),
        );
      const beforeHem = await readCut();
      const pick = async (name) => press(walking.getByRole('radio', { name, exact: true }));
      if (checkHem) {
        await pick(/^turn hem$/i);
        console.log('Turn at stitching', device, await walking.innerText());
        assert.equal(await inspection.locator('[data-hem-turn="1"]').count(), 2);
        assert.equal(await inspection.locator('[data-hem-gap]').count(), 1);
        assert.equal(await inspection.locator('[data-cut-step]').count(), 0);
        assert.equal(await inspection.locator('[data-reading]').textContent(), '6.69 mm');
        await capture('hem-once');
        if (touch) await rotate(true);
        await pick(/^double turn$/i);
        assert.equal(await inspection.locator('[data-hem-turn="2"]').count(), 2);
        console.log('Double turn', device, await walking.innerText());
        assert(await walking.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        assert.equal(await inspection.locator('[data-reading]').textContent(), '3.35 mm');
        await capture('hem-twice');
        assert.deepEqual(await readCut(), beforeHem);
        await pick(/^cut step$/i);
      } else if (touch) await rotate(true);
      await press(walking.getByRole('radio', { name: /^sleeve cap$/i }));
      await walking.locator('[data-seam-ends="end"]').waitFor({ timeout: 5000 });
      console.log('Checking other end', device, await walking.innerText());
      await capture('sleeve-end-finish');
      assert.match(await inspection.locator('[data-reading]').textContent(), /0.61 mm/);
      const cuts = Array.from(
        (await inspection.innerText()).matchAll(/End to cut ([0-9.]+) mm/g),
        (m) => Number(m[1]),
      );
      assert.equal(cuts.length, 2);
      assert.equal((cuts[0] - cuts[1]).toFixed(2), '0.61');
      if (checkHem) {
        assert.equal(await walking.getByRole('radio', { name: /^turn hem$/i }).count(), 0);
        await click('Preview level cuts', walking);
        console.log('Trial', device, await walking.innerText());
        const reading = walking.locator('[data-level-preview]');
        assert.match(await reading.innerText({ timeout: 8000 }), /Back edge · trim 0.61 mm/);
        assert.equal(await inspection.locator('[data-former-cut]').count(), 1);
        await capture('level-trim');
        await pick(/^back edge$/i);
        assert.match(await reading.innerText({ timeout: 8000 }), /Front edge · extend 0.61 mm/);
        if (touch) await rotate(false);
        await capture('level-extend');
        assert.deepEqual(await readCut(), beforeHem);
        await click('Cancel', walking);
        assert.match(await inspection.locator('[data-reading]').textContent(), /0.61 mm/);
        assert.deepEqual(await readCut(), beforeHem);
        if (touch) await rotate(true);
      }
      await press(walking.getByRole('radio', { name: /^angle$/i }));
      assert.equal(await inspection.locator('[data-end-angle]').count(), 1);
      assert.match(await inspection.locator('[data-reading]').textContent(), /32.8°/);
      await capture('sleeve-angle');
      await press(walking.getByRole('radio', { name: /^allowance$/i }));
      assert.equal(await inspection.locator('[data-width-at-end]').count(), 2);
      assert.equal(await inspection.locator('[data-cut-step],[data-end-angle]').count(), 0);
      assert.match(await inspection.innerText(), /10.01 mm/);
      await capture('sleeve-width');
      if (checkHem) {
        await pick(/^cut step$/i);
        await click('Preview level cuts', walking);
        await click('APPLY TO L', walking);
        console.log('Applied level', device, await desk.innerText());
        const applied = await readCut();
        assert.notDeepEqual(applied, beforeHem);
        await walking.waitFor({ timeout: 30000 });
        const verifyLevel = async (expected) => {
          await walking.waitFor({ timeout: 30000 });
          if (!(await inspection.isVisible())) await pick(/^check ends$/i);
          await pick(/^sleeve cap$/i);
          const val = await inspection.locator('[data-reading]').textContent({ timeout: 5000 });
          console.log('Verified cut', device, val);
          assert.equal(val, expected);
        };
        await verifyLevel('0 mm');
        await capture('level-applied');
        await click('Undo grading');
        assert.deepEqual(await readCut(), beforeHem);
        await verifyLevel('0.61 mm');
        await click('Redo grading');
        assert.deepEqual(await readCut(), applied);
        await verifyLevel('0 mm');
        await click('Undo grading');
        await verifyLevel('0.61 mm');
        assert.deepEqual(await readCut(), beforeHem);
        console.log('Turn and level cuts passed', device);
      }
      assert(await walking.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await click('Whole pieces', walking);
      await press(walking.getByRole('radio', { name: /^align seams$/i }));
      assert.match(
        await walking.getByRole('button', { name: 'Measure along Back edge' }).innerText(),
        /60 mm/,
      );
      if (touch) await rotate(false);
      await click('‹ SEAM PAIRS');
      await click('GRADING');
      console.log('Two edges of one sleeve passed', device);
    }
    if (process.argv.includes('--level-base')) {
      await piece.selectOption('FP_R');
      await press(studio.locator('.grade-sizebar').getByRole('button', { name: /^M\b/ }));
      await click('SEAMS', studio.locator('.grade-desk-tabs'));
      await choose('Right side');
      await click('WALK');
      const base = desk.locator('[data-grade-walk-panel="M"]');
      const atArm = async () => {
        await base.waitFor({ timeout: 30000 });
        if (!(await base.locator('[data-seam-ends]').isVisible()))
          await press(base.getByRole('radio', { name: /^check ends$/i }));
        await press(base.getByRole('radio', { name: /^armhole$/i }));
        return base.locator('[data-reading]').textContent({ timeout: 5000 });
      };
      const gap = await atArm();
      console.log('Base M before', device, gap, await base.innerText());
      assert.notEqual(gap, '0 mm');
      await click('Preview level cuts', base);
      console.log('Base M preview', device, await base.innerText());
      assert.equal(await base.locator('[data-former-cut]').count(), 1);
      await capture('level-base');
      await click('APPLY TO M', base);
      assert.equal(await atArm(), '0 mm');
      await click('Undo grading');
      assert.equal(await atArm(), gap);
      await click('Redo grading');
      assert.equal(await atArm(), '0 mm');
      await click('Undo grading');
      assert.equal(await atArm(), gap);
      await click('‹ SEAM PAIRS', base);
      await click('GRADING');
      console.log('Base two-piece cut passed', device);
    }
    if (
      (process.argv.includes('--level-base') || process.argv.includes('--self-seam')) &&
      !process.argv.includes('--contour-bridge')
    )
      return;
    if (process.argv.includes('--contour-bridge')) {
      if (process.argv.includes('--pair-contact')) {
        await page.evaluate(() => window.linkFronts());
        await page.waitForFunction(
          () => window.frontPair()?.some((l) => l.a === 'FP_R' && l.b === 'FP_L'),
          undefined,
          { timeout: 10000 },
        );
      }
      const storage = () =>
        page.evaluate(() =>
          Object.fromEntries(
            Object.entries(localStorage).filter(([k]) =>
              /shirt-(pieces|size-range|workspace-pieces|poms|pattern-marks|seams):|grade-offset:/.test(
                k,
              ),
            ),
          ),
        );
      await piece.selectOption('FP_R');
      const rebased = process.argv.includes('--rebase-contact');
      if (rebased) {
        await editGrade(studio, press);
        await press(studio.getByRole('button', { name: /^SIZES ·/ }));
        await studio.getByLabel('Series action').selectOption('base');
        await studio.getByLabel('Size to change').selectOption('S');
        await click('SET BASE', studio);
        await studio.getByLabel('Series action').waitFor({ state: 'hidden', timeout: 5000 });
        await press(studio.locator('.grade-scope'));
        await press(studio.getByRole('radio', { name: 'VIEW', exact: true }));
        console.log('Changed base to S', device);
      }
      await click('L', studio.locator('.grade-sizebar'));
      const stacked = process.argv.includes('--stack-contact');
      const release = process.argv.includes('--hold-contact');
      const segment = release || process.argv.includes('--span-contact');
      const origin = release ? 'P404' : 'P1';
      const guide = release ? 'P405' : segment ? 'P2' : 'P100';
      const stackedLabel =
        'STACK ' + (segment ? 'SEGMENT' : 'DIRECTION') + ' ' + origin + ' ' + guide;
      const topFits = async () => {
        const layout = await studio.locator('.grade-top').evaluate((el) => ({
          width: el.clientWidth,
          scroll: el.scrollWidth,
          visible: ['LAYERS', 'RESET', 'More tools'].every((name) => {
            const r = el.querySelector('[aria-label="' + name + '"]')?.getBoundingClientRect();
            return r?.width > 0 && r.right <= innerWidth + 1 && r.left >= 0;
          }),
        }));
        console.log('Stack header', layout);
        assert(
          layout.visible && layout.scroll <= layout.width + 1,
          'Stack must leave Layers, Reset and More visible',
        );
      };
      if (stacked) {
        await click('STACK', studio);
        const anchor = studio.getByLabel('Stack anchor', { exact: true });
        assert.equal(await anchor.locator('option').count(), 470);
        assert((await studio.locator('.grade-stack button').count()) < 20);
        await anchor.selectOption('P25');
        await click('Pick anchor on canvas', studio);
        const points = studio.getByLabel('Choose Stack point', { exact: true });
        assert.equal(await points.locator('option').count(), 471);
        await points.selectOption('P1');
        assert.equal(await anchor.inputValue(), 'P1');
        await click('Pick anchor on canvas', studio);
        const sheet = studio.locator('[data-grade-overlay="sheet"]');
        const hit = await sheet.locator('[data-grade-point="P100"]').boundingBox();
        const x = hit.x + hit.width / 2,
          y = hit.y + hit.height / 2;
        if (touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        const candidate = studio.getByRole('button', { name: 'P100', exact: true });
        if (await candidate.isVisible()) await press(candidate);
        await anchor.waitFor({ timeout: 5000 });
        assert.equal(await anchor.inputValue(), 'P100');
        await anchor.selectOption(origin);
        await studio.getByLabel('Second point', { exact: true }).selectOption(guide);
        await sheet.locator('[data-grade-stack-guide="' + guide + '"]').waitFor({ timeout: 5000 });
        assert.match(await studio.locator('[data-grade-stack-distance]').innerText(), /mm/);
        if (release) {
          const label = sheet.locator('[data-grade-label="' + origin + '"]');
          assert.match(await label.textContent(), new RegExp(origin + ' · ' + guide));
          assert.equal(await sheet.locator('[data-grade-label="' + guide + '"]').count(), 0);
        }
        await capture('stack-menu');
        if (process.argv.includes('--tap-edge')) {
          assert.match(await studio.locator('.grade-stack').innerText(), /Side cut/i);
          await anchor.selectOption('P100');
          await click('SEGMENT', studio.locator('.grade-stack'));
          await sheet
            .locator('[data-grade-stack-edge]')
            .waitFor({ state: 'attached', timeout: 5000 });
          const spot = await sheet.evaluate((el) => {
            const at = (id) => el.querySelector('[data-grade-point="' + id + '"]').getScreenCTM();
            const a = at('P1'),
              b = at('P2');
            const x = a.e * 0.65 + b.e * 0.35,
              y = a.f * 0.65 + b.f * 0.35;
            return {
              x,
              y,
              edge: document.elementFromPoint(x, y)?.hasAttribute('data-grade-stack-edge'),
            };
          });
          assert(spot.edge, JSON.stringify(spot));
          assert.equal(await studio.locator('[data-grade-lens-anchor="P100"]').count(), 1);
          assert.equal(
            await studio
              .locator('[data-grade-overlay="lens"] [data-grade-selected="P100"]')
              .count(),
            1,
          );
          await capture('stack-pick-side');
          if (touch) await page.touchscreen.tap(spot.x, spot.y);
          else await page.mouse.click(spot.x, spot.y);
          console.log('Picked side cut by its edge', device);
        } else await click(segment ? 'SEGMENT' : 'ALIGN', studio.locator('.grade-stack'));
        await studio
          .getByRole('button', { name: stackedLabel, exact: true })
          .waitFor({ timeout: 5000 });
        await topFits();
        assert.equal(await sheet.locator('[data-grade-stack-guide]').count(), 0);
      }
      await click('SEAMS', studio.locator('.grade-desk-tabs'));
      await choose('Right side');
      if (pocketOffset && pocketSize === 'M') {
        await desk.getByLabel('Seam size', { exact: true }).selectOption('M', { timeout: 90000 });
        await desk.locator('[data-grade-pair="M"]').waitFor({ timeout: 90000 });
      }
      const panel = studio.locator('[data-grade-offset]');
      const start = async () => {
        await click('MOVE EDGE');
        console.log('Opened', await studio.locator('.grade-review-page').innerText());
        await panel.waitFor({ timeout: 5000 });
      };
      const amount = panel.getByLabel('Move edge by (mm)');
      const options = panel.locator('[data-move-options]');
      const changes = panel.locator('[data-show-impact]');
      const openChanges = async () => {
        assert.equal(await changes.getAttribute('aria-expanded'), 'false');
        await press(changes);
        await panel.getByRole('region', { name: 'Changes in this size' }).waitFor();
      };
      const before = await storage();
      if (process.argv.includes('--lens-edit')) {
        await choose('Right armhole 1');
        const seamId = await seam.inputValue();
        await click('COMPARE SIZES');
        await click('ISSUES');
        const limit = desk.getByLabel('Seam tolerance', { exact: true });
        await limit.fill('0.2');
        await click('WALK');
        const walking = desk.locator('[data-grade-walk-panel="L"]');
        await walking.getByLabel('Walk section').selectOption('1');
        const section = walking.locator('[data-grade-section="1"]');
        const initial = await section.innerText();
        console.log('Initial', device, initial);
        assert.match(initial, /Right sleeve is longer by 1\.17 mm/);
        const aligned = walking.getByRole('radio', { name: /^align seams$/i });
        await press(aligned);
        await click('Zoom seam', walking);
        const contact = walking.locator('[data-walk-contact]');
        const contactPoint = () =>
          contact.evaluate((el) => {
            const { e, f } = el.transform.baseVal.getItem(0).matrix;
            return [e, f];
          });
        const position = await contactPoint();
        await click('TO LENS', walking);
        const reading = studio.locator('[data-walk-reading="1"]');
        await reading.waitFor({ timeout: 10000 });
        if (release) {
          const hold = reading.locator('[data-walk-hold]');
          await hold.waitFor({ timeout: 5000 });
          console.log('Protected point', device, await reading.innerText());
          assert.equal(await reading.getByRole('radio', { name: /cut point/i }).count(), 0);
          assert.equal(
            await reading.getByRole('button', { name: /new point at contact/i }).count(),
            0,
          );
          await capture('route-held');
          await press(hold.getByRole('button', { name: /reset stack/i }));
          await reading
            .getByRole('button', { name: /new point at contact/i })
            .waitFor({ timeout: 5000 });
          assert.equal(
            await studio.getByRole('button', { name: stackedLabel, exact: true }).count(),
            0,
          );
          assert.deepEqual(await storage(), before);
        }
        await capture('route-first');
        const partner = studio.locator('[data-grade-destination="SL_R"] [data-grade-contact]');
        // WebKit can return a bounding box for SVG children of a hidden group.
        const partnerDisplay = () =>
          partner.evaluate(
            (el) => getComputedStyle(el.closest('[data-grade-destination]')).display,
          );
        assert.equal(await partnerDisplay(), 'none');
        const stitch = await reading.innerText();
        assert.match(stitch, /Stitching · Notch 1 → End/);
        const nearest = process.argv.includes('--nearest-cut');
        if (nearest) {
          const pick = reading.getByRole('radio', { name: /^cut point$/i });
          const show = reading.getByRole('radio', { name: /^stitching$/i });
          const lens = studio.locator('[data-grade-lens-viewport]');
          const centre = async (target) => {
            const box = await target.boundingBox(),
              viewport = await lens.boundingBox();
            assert(Math.abs(box.x + box.width / 2 - viewport.x - viewport.width / 2) < 2);
            assert(Math.abs(box.y + box.height / 2 - viewport.y - viewport.height / 2) < 2);
          };
          const at = lens.locator('[data-grade-contact="B"]');
          await centre(at);
          console.log('Point along cut', device, stitch);
          const direct = process.argv.includes('--direct-contact');
          const point = lens.locator('[data-grade-point="P405"]');
          if (!direct) {
            await press(pick);
            assert.match(await reading.innerText(), /From notch 1\s+50\.74 mm/);
            assert.match(await reading.innerText(), /To end\s+65\.74 mm/);
            assert.doesNotMatch(await reading.innerText(), /Right sleeve/);
            await centre(point);
            await capture('route-nearest');
            assert.deepEqual(await storage(), before);
            await press(show);
            await centre(at);
            await press(pick);
            await centre(point);
            await click('Grading mode', studio);
            await centre(point);
            assert.deepEqual(await storage(), before);
            await capture('route-edit-nearest');
          }
          if (process.argv.includes('--insert-at-walk')) {
            const add = reading.getByRole('button', { name: /new point at contact/i });
            const marker = lens.locator('[data-lens-insert] circle');
            const fits = async () =>
              assert(
                await reading.evaluate(
                  (el) =>
                    el.clientHeight + 1 >= el.scrollHeight && el.clientWidth + 1 >= el.scrollWidth,
                ),
                'Cut measurements must fit',
              );
            await add.waitFor({ timeout: 5000 });
            await fits();
            await press(add);
            await marker.waitFor({ timeout: 5000 });
            await centre(marker);
            await fits();
            const preview = await reading.innerText();
            console.log('Insert preview', device, preview);
            assert.match(preview, /To existing point\s+0\.39 mm/);
            if (process.argv.includes('--pair-contact'))
              assert.match(preview, /Also on Left front/);
            assert.match(preview, rebased ? /S \+ L/ : /M \+ L/);
            await capture('route-add');
            assert.equal(
              await studio.locator('[data-grade-overlay="sheet"] [data-lens-insert]').count(),
              1,
            );
            assert.equal(await studio.getByRole('button', { name: 'ONLY L · XY' }).count(), 0);
            assert.match(
              await studio.getByRole('status').filter({ hasText: 'Shape unchanged' }).innerText(),
              /Right front/,
            );
            if (touch) {
              const originalSize = page.viewportSize();
              for (const width of stacked && !release
                ? [1056, 1024, 820, 784, 768, 720, 680, 640, 624, 600, originalSize.width]
                : [820, 640, originalSize.width]) {
                await page.setViewportSize(
                  width === originalSize.width ? originalSize : { width, height: 1024 },
                );
                await page.evaluate(
                  () =>
                    new Promise((resolve) =>
                      requestAnimationFrame(() => requestAnimationFrame(resolve)),
                    ),
                );
                if (stacked && !release) await topFits();
                await fits();
                await centre(marker);
                assert.equal(await reading.innerText(), preview);
                await capture('route-add-' + width);
              }
            }
            await press(reading.getByRole('button', { name: /cancel/i }));
            await centre(direct ? at : point);
            if (direct) {
              assert.equal(await reading.innerText(), stitch);
              assert.equal(await studio.getByRole('button', { name: 'Grading mode' }).count(), 1);
              await press(add);
              await page.keyboard.press('Escape');
              await centre(at);
              assert.equal(await reading.innerText(), stitch);
            }
            assert.deepEqual(await storage(), before);
            await press(add);
            assert.equal(await reading.innerText(), preview);
            await press(reading.getByRole('button', { name: /add point/i }));
            await show.waitFor({ timeout: 90000 });
            const inserted = await storage();
            assert.notDeepEqual(inserted, before);
            if (process.argv.includes('--pair-contact')) {
              const geometry = Object.values(inserted)
                .map((v) => JSON.parse(v))
                .find((s) => s.grading?.sheets?.some((p) => p.pieceId === 'FP_R'));
              for (const id of ['FP_R', 'FP_L']) {
                const piece = geometry.grading.sheets.find((p) => p.pieceId === id);
                assert.equal(piece.stations?.length ?? 0, rebased ? 0 : 1);
                if (rebased) assert.equal(piece.rows.find((r) => r.size === 'S').splits.length, 1);
                assert.equal(piece.rows.find((r) => r.size === 'L').splits.length, 1);
              }
            }
            for (const result of [preview, await reading.innerText()]) {
              assert.match(result, /From notch 1\s+50\.35 mm/);
              assert.match(result, /To end\s+66\.13 mm/);
              assert.match(result, /Cut length · 116\.47 mm/);
            }
            await capture('route-added');
            if (stacked && !release) {
              assert.equal(
                await studio.getByRole('button', { name: stackedLabel, exact: true }).count(),
                1,
              );
              await centre(lens.locator('[data-grade-selected]'));
              const focus = await lens
                .locator('[data-grade-selected]')
                .getAttribute('data-grade-selected');
              const reopen = studio.getByRole('button', { name: stackedLabel, exact: true });
              await press(reopen);
              const anchor = studio.getByLabel('Stack anchor', { exact: true });
              const second = studio.getByLabel('Second point', { exact: true });
              assert.equal(await anchor.inputValue(), origin);
              assert.equal(await second.inputValue(), guide);
              await capture('route-reopen');
              await anchor.selectOption('P25');
              assert.equal(await second.inputValue(), '');
              await press(reopen);
              assert.equal(
                await lens.locator('[data-grade-selected]').getAttribute('data-grade-selected'),
                focus,
              );
              await centre(lens.locator('[data-grade-selected]'));
              assert.deepEqual(await storage(), inserted);
              console.log('Stack reopened without losing cut selection', device, focus);
            }
            assert.equal(await add.count(), 0);
            await press(show);
            assert.equal(await reading.innerText(), stitch.replace(/\s*\+ New cut point\s*$/i, ''));
            await click('Return to seam pair', studio);
            await contact.waitFor({ timeout: 30000 });
            assert.equal(await section.innerText(), initial);
            await click('‹ SEAM PAIRS');
            for (const [command, target] of [
              ['Undo grading', before],
              ['Redo grading', inserted],
              ['Undo grading', before],
            ]) {
              await click(command);
              await desk.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
              assert.deepEqual(await storage(), target);
            }
            console.log('Insert, return and history passed', device);
            return;
          }
          await click('ONLY L · XY', studio);
          await press(studio.getByRole('radio', { name: '0.1', exact: true }));
          await click('Move up', studio);
          const draft = studio.locator('[data-walk-cut-preview]');
          await draft.waitFor({ timeout: 5000 });
          const cut = await draft.innerText();
          console.log('After moving', device, cut);
          assert.match(cut, /Toward notch 1/);
          assert.match(cut, /Toward end/);
          assert.match(cut, /0\.1 mm/);
          await capture('route-nearest-preview');
          assert.deepEqual(await storage(), before);
          await click('APPLY', studio);
          await reading.waitFor({ timeout: 90000 });
          assert.notDeepEqual(await storage(), before);
          console.log('After applying', device, await reading.innerText());
          await show.waitFor({ timeout: 10000 });
          await centre(point);
          assert.match(await reading.innerText(), /From notch 1\s+50\.70 mm/);
          const moved = Object.values(await storage())
            .map((v) => JSON.parse(v))
            .flatMap((s) => s.grading?.sheets ?? [])
            .find((p) => p.pieceId === 'FP_R');
          assert(moved.anchors.some((a) => a.links.some((l) => l.size === 'L' && l.exception)));
          const shifted = await storage();
          const visit = reading.getByRole('button', { name: /go to contact/i });
          assert.match(await visit.innerText(), /0\.4(0)? mm/i);
          await press(visit);
          await centre(lens.locator('[data-grade-point="P406"]'));
          assert.match(await reading.innerText(), /From notch 1\s+51\.09 mm/);
          await capture('route-existing');
          await press(reading.getByRole('button', { name: /back to edit/i }));
          await centre(point);
          assert.match(await reading.innerText(), /From notch 1\s+50\.70 mm/);
          assert.deepEqual(await storage(), shifted);
          assert.match(stitch, /\+ New cut point$/i);
          if (touch) await rotate(true);
          await capture('route-nearest-recalculated');
          const viewport = page.viewportSize();
          const windows = touch
            ? [
                [1024, 768],
                [768, 1024],
                [600, 1024],
              ]
            : [[1280, 720]];
          for (const [width, height] of [...windows, [viewport.width, viewport.height]]) {
            await page.setViewportSize({ width, height });
            await page.waitForFunction(
              ([w, h]) => innerWidth === w && innerHeight === h,
              [width, height],
            );
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
            );
            console.log('Lens and rules', width, height);
            await capture('route-cut-' + width);
            await centre(point);
            assert(
              await studio
                .locator('.grade-quick')
                .evaluate(
                  (el) =>
                    el.scrollWidth <= el.clientWidth + 1 &&
                    el.querySelector('.grade-toggles').getBoundingClientRect().right <= innerWidth,
                ),
              'Lens and rules must fit the screen',
            );
            assert(
              await reading.evaluate((el) =>
                [el, ...el.querySelectorAll('[role="radio"]')].every(
                  (item) =>
                    item.scrollWidth <= item.clientWidth + 1 &&
                    item.scrollHeight <= item.clientHeight + 1,
                ),
              ),
              'Lens measurements should be legible without scrolling',
            );
            await press(show);
            await centre(at);
            assert.equal(
              await reading.getByRole('button', { name: /new point at contact/i }).count(),
              0,
            );
            assert.equal(await reading.innerText(), stitch.replace(/\s*\+ New cut point\s*$/i, ''));
            if (width !== viewport.width) await press(pick);
          }
          await capture('route-nearest-after');
          await click('Return to seam pair', studio);
          await contact.waitFor({ timeout: 30000 });
          assert.equal(await section.innerText(), initial);
          await click('‹ SEAM PAIRS');
          await click('Undo grading');
          await desk.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
          assert.deepEqual(await storage(), before);
          if (touch) await rotate(false);
          console.log('Nearest point and return passed', device);
          return;
        }
        const arcs = studio.locator('.grade-adjacent button b');
        const original = await arcs.allTextContents();
        assert.equal(original.length, 2);
        await click('Grading mode', studio);
        const marker = studio.locator('[data-grade-overlay="lens"] [data-grade-point="P1"]');
        await capture('route-point');
        const box = await marker.boundingBox();
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        const viewport = await studio.locator('[data-grade-lens-viewport]').boundingBox();
        assert(
          Math.abs(x - viewport.x - viewport.width / 2) < 2 &&
            Math.abs(y - viewport.y - viewport.height / 2) < 2,
        );
        const cdp =
          touch && !process.argv.includes('--webkit')
            ? await page.context().newCDPSession(page)
            : null;
        const drag = async (type, dx = 0) => {
          if (cdp)
            return cdp.send('Input.dispatchTouchEvent', {
              type,
              touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }],
            });
          if (type === 'touchStart') {
            await page.mouse.move(x, y);
            await page.mouse.down();
          } else if (type === 'touchMove') await page.mouse.move(x + dx, y, { steps: 4 });
          else await page.mouse.up();
        };
        await drag('touchStart');
        await drag('touchMove', -12);
        const preview = studio.locator('[data-walk-cut-preview]');
        await preview.waitFor({ timeout: 5000 });
        assert.equal(await reading.count(), 0);
        assert.match(await preview.innerText(), /Seam not checked yet/);
        assert.deepEqual(await storage(), before);
        await capture('route-drag');
        await drag('touchEnd');
        await cdp?.detach();
        await capture('route-confirm');
        console.log('Draft', device, await preview.innerText());
        const lengths = (await preview.locator('strong').allTextContents())
          .slice(1)
          .map((s) => parseFloat(s));
        assert.equal(lengths.length, 2);
        assert.notDeepEqual(
          lengths.map((n) => n.toFixed(1)),
          original,
        );
        const apply = studio.getByRole('button', { name: 'APPLY', exact: true });
        await press(apply);
        assert.notDeepEqual(await storage(), before);
        const back = studio.getByRole('button', { name: 'Return to seam pair', exact: true });
        await reading.waitFor({ timeout: 90000 });
        assert.equal(await reading.innerText(), stitch);
        const saved = await arcs.allTextContents();
        lengths.forEach((value, i) => assert(Math.abs(parseFloat(saved[i]) - value) < 0.06));
        console.log('Cut lengths', original, saved, 'Stitching verified', stitch);
        await click('FIT PAIR', studio);
        await partner.waitFor({ timeout: 5000 });
        assert.notEqual(await partnerDisplay(), 'none');
        assert.equal(await studio.getAttribute('data-isolate'), 'pair');
        const hidden = studio.locator(
          '[data-cad-zero-connect-piece]:has([data-grade-context="other"])',
        );
        assert((await hidden.count()) > 0);
        assert(
          await hidden.evaluateAll((els) =>
            els.every((el) => getComputedStyle(el).display === 'none'),
          ),
        );
        if (touch) await rotate(true);
        await capture('route-saved');
        await press(back);
        await contact.waitFor({ timeout: 90000 });
        const resumed = await contactPoint();
        assert(resumed.every((n, i) => Math.abs(n - position[i]) < 1e-6));
        assert.equal(await section.innerText(), initial);
        assert(await walking.getByRole('button', { name: 'Whole pieces' }).isVisible());
        await capture('route-return');
        await click('‹ SEAM PAIRS');
        await desk.locator('[data-grade-pair="L"]').waitFor();
        assert.equal(await seam.inputValue(), seamId);
        assert.equal(await limit.inputValue(), '0.2');
        assert.equal(
          await desk.getByRole('button', { name: 'ISSUES' }).getAttribute('aria-pressed'),
          'true',
        );
        assert.match(await desk.innerText(), /Ease not set/);
        assert.doesNotMatch(await desk.innerText(), /WITHIN/);
        await click('Undo grading');
        await desk.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
        assert.deepEqual(await storage(), before);
        if (touch) await rotate(false);
        console.log(
          'Return, alignment, zoom, section, filter, tolerance, no target and undo passed',
          device,
        );
        return;
      }
      if (process.argv.includes('--walk-edit')) {
        if (planned) {
          await click('COMPARE SIZES');
          await desk.getByLabel('Seam tolerance', { exact: true }).fill('0.2');
          console.log('Target on L', await desk.innerText());
        }
        await click('WALK');
        const walking = desk.locator('[data-grade-walk-panel="L"]');
        const toleranceReading = async (parent, expected) => {
          const label = await parent.locator('[data-ease-reading]').innerText({ timeout: 10000 });
          console.log('Planned ease', device, label);
          assert.match(label, expected);
        };
        const priorTarget = /Back · 0\.21 mm below target\s+Target 472\.8 mm · Outside ±0\.2 mm/;
        const movedTarget = /Back · 0\.18 mm below target\s+Target 464\.81 mm · Within ±0\.2 mm/;
        if (planned) await toleranceReading(walking, priorTarget);
        const front = walking.getByRole('button', { name: 'Measure along Right front' });
        const back = walking.getByRole('button', { name: 'Measure along Back' });
        const mm = walking.getByLabel('Distance along seam (mm)');
        await press(back);
        await mm.fill('60');
        await click('Show point', walking);
        assert.match(await back.innerText(), /60 mm/);
        await click('MOVE EDGE', walking);
        await panel.waitFor();
        assert.equal(await panel.locator('[data-seam-pin]').count(), 1);
        assert.match(await panel.innerText(), /Move Back/i);
        await click('‹ WALK', panel);
        assert.deepEqual(await storage(), before);
        assert.match(await back.innerText(), /60 mm/);
        await press(front);
        await mm.fill('60');
        await click('Show point', walking);
        await press(walking.getByRole('radio', { name: /^align seams$/i }));
        await click('Zoom seam', walking);
        const confirm = async (tag) => {
          await walking.locator('[data-walk-contact]').waitFor({ timeout: 90000 });
          assert(await walking.getByRole('button', { name: 'Whole pieces' }).isVisible());
          const value = await front.innerText();
          console.log(device, tag, value, await back.innerText());
          return value;
        };
        assert.match(await confirm('Before'), /60 mm/);
        await click('MOVE EDGE', walking);
        assert.match(await panel.innerText(), /Move Right front/i);
        await amount.fill('5');
        await click('PREVIEW', panel);
        await panel.locator('[data-original-edge]').waitFor({ state: 'attached' });
        assert.equal(await panel.locator('[data-seam-pin]').count(), 1);
        await capture('walk-adjust');
        if (planned) {
          await openChanges();
          console.log('Planned changes', await panel.innerText());
          assert.match(
            await panel.locator('[data-review-seam]').filter({ hasText: 'Right side' }).innerText(),
            /0\.21 mm below target\s+Check length/,
          );
          await capture('walk-ease-changes');
          await press(panel.locator('[data-review-seam]').filter({ hasText: 'Right side' }));
          console.log('Seam preview', await panel.getByRole('status').innerText());
          await toleranceReading(panel, priorTarget);
          await capture('walk-ease-detail');
          await click('‹ CHANGES', panel);
          await press(changes);
        }
        await press(options);
        await press(panel.getByRole('radio', { name: /^armhole depth$/i }));
        await panel.getByLabel('Change armhole depth (mm)').fill('8');
        await click('PREVIEW', panel);
        await panel.getByRole('button', { name: 'APPLY TO L' }).waitFor();
        if (planned) {
          await openChanges();
          console.log('Depth changes', await panel.innerText());
          const side = panel.locator('[data-review-seam]').filter({ hasText: 'Right side' });
          assert.match(await side.innerText(), /0\.18 mm below target\s+Resolved/);
          await capture('walk-ease-depth');
          await press(side);
          await toleranceReading(panel, movedTarget);
          await click('‹ CHANGES', panel);
          await press(changes);
          assert.deepEqual(await storage(), before);
        }
        if (touch) await rotate(true);
        await click('APPLY TO L', panel);
        if (planned && (await panel.isVisible()))
          console.log('After apply', await panel.innerText());
        await desk.waitFor();
        assert.notDeepEqual(await storage(), before);
        const after = await confirm('After');
        if (planned) {
          await toleranceReading(walking, movedTarget);
          await click('TO LENS', walking);
          const reading = studio.locator('[data-walk-reading="0"]');
          await toleranceReading(
            reading,
            /Back target\s+464\.81 mm\s+0\.18 mm short\s+Within ±0\.2 mm/,
          );
          await capture('walk-ease-lens');
          await click('Return to seam pair', studio);
          assert.equal(await confirm('Lens return'), after);
        }
        assert.match(after, /58[.,]99 mm/);
        await capture('walk-after');
        await click('Undo grading');
        assert.deepEqual(await storage(), before);
        assert.match(await confirm('Undo'), /60 mm/);
        if (planned) await toleranceReading(walking, priorTarget);
        await click('Redo grading');
        assert.equal(await confirm('Redo'), after);
        if (planned) {
          await toleranceReading(walking, movedTarget);
          await click('‹ SEAM PAIRS');
          await desk.locator('[data-grade-pair="L"]').waitFor();
          await choose('Right armhole 1');
          await click('WALK');
          await walking.getByLabel('Walk section').selectOption('1');
          const part = walking.locator('[data-grade-section="1"]');
          await toleranceReading(
            part,
            /Right front · 2\.16 mm above target\s+Target 119\.41 mm · Outside ±0\.2 mm/,
          );
          assert.match(await part.innerText(), /1 mm planned ease on Right sleeve/);
          console.log('Armhole after', device, await part.innerText());
          const sectionPicker = walking.getByLabel('Walk section');
          const checkScope = async (index, lengths) => {
            const captions = await walking.locator('.seam-readings figcaption b').allTextContents();
            console.log('Walk section', device, index, captions);
            assert.deepEqual(captions, lengths, 'Each pattern must show its selected section');
            const drawn = await walking
              .locator('[data-walk-section-line]')
              .evaluateAll((runs) =>
                runs.map((r) => [
                  Number(r.dataset.walkSectionLine),
                  r.getTotalLength(),
                  Math.abs(r.getScreenCTM().a),
                ]),
              );
            assert.equal(drawn.length, 2);
            console.log('Drawn lengths and scale', drawn);
            for (const [i, [selected, mm, scale]] of drawn.entries()) {
              assert.equal(selected, index);
              assert(
                Math.abs(mm - parseFloat(lengths[i])) < 0.02,
                'Highlight follows the selected interval',
              );
              assert(Math.abs(scale - drawn[0][2]) < 0.0001, 'Both pieces share the same scale');
            }
            assert.equal(await walking.locator('[data-walk-endpoint]').count(), 4);
            assert.equal(await walking.locator('[data-seam-pin]').count(), 2);
          };
          await checkScope(1, ['120.41 mm', '121.57 mm']);
          await click('SECTIONS', walking);
          const total = walking.locator('[data-row-total]');
          assert.match(await total.innerText(), /Whole seam\s+267\.23\s+269\.24\s+△ 3\.01 mm over/);
          assert.match(await part.innerText(), /Right front is longer by 1\.16 mm/);
          assert.match(await total.innerText(), /Outside ±0\.2 mm/);
          assert(
            await walking
              .locator('.seam-table th')
              .last()
              .innerText()
              .then((text) => /right front vs target/i.test(text)),
          );
          assert(
            await walking
              .locator('.seam-table table')
              .evaluate((el) => el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1),
            'The table fits the viewport',
          );
          await capture('planned-whole');
          const viewport = page.viewportSize();
          const sizes = touch
            ? [
                [1024, 768],
                [768, 1024],
                [600, 1024],
              ]
            : [[1280, 720]];
          for (const [width, height] of [...sizes, [viewport.width, viewport.height]]) {
            await page.setViewportSize({ width, height });
            await page.waitForFunction(
              ([w, h]) => innerWidth === w && innerHeight === h,
              [width, height],
            );
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
            );
            await capture('planned-whole-' + width);
            await checkScope(1, ['120.41 mm', '121.57 mm']);
            assert.equal(await sectionPicker.inputValue(), '1');
            const layout = await walking.evaluate((el) => {
              const scroller = el.querySelector('.seam-table table').parentElement;
              const controls = [
                ...el.querySelectorAll(
                  'figcaption, .seam-tools button, .seam-actions button, [data-row-total]',
                ),
              ];
              return {
                overflow: scroller.scrollWidth - scroller.clientWidth,
                clipped: controls
                  .filter((control) => {
                    const r = control.getBoundingClientRect();
                    return (
                      r.left < -1 ||
                      r.right > innerWidth + 1 ||
                      r.top < -1 ||
                      r.bottom > innerHeight + 1
                    );
                  })
                  .map((item) => item.innerText),
              };
            });
            console.log('Walk layout', width, height, layout);
            assert(layout.overflow <= 1);
            assert.deepEqual(layout.clipped, []);
          }
          await press(walking.locator('[data-grade-section-reading="0"] button'));
          assert.equal(await sectionPicker.inputValue(), '0');
          assert.equal(
            await walking.locator('[data-grade-section-reading="0"]').getAttribute('aria-current'),
            'true',
          );
          await click('SECTIONS', walking);
          await checkScope(0, ['146.82 mm', '147.67 mm']);
          await capture('planned-first');
          await sectionPicker.selectOption('1');
          await checkScope(1, ['120.41 mm', '121.57 mm']);
          await click('Zoom seam', walking);
          await checkScope(1, ['120.41 mm', '121.57 mm']);
          await inspectLine(
            walking.locator('[data-walk-section-line]').last(),
            'walk-section',
            /Notch 1 → End[\s\S]*121\.57 mm/,
            0.32,
          );
          await click('Whole pieces', walking);
          await press(walking.getByRole('radio', { name: /^align seams$/i }));
          const aligned = walking.locator('[data-joined-walk]');
          assert.deepEqual(await aligned.locator('figcaption b').allTextContents(), [
            '120.41 mm',
            '121.57 mm',
          ]);
          await capture('planned-aligned');
          await press(walking.getByRole('radio', { name: /^pieces$/i }));
          await sectionPicker.selectOption('0');
          await sectionPicker.selectOption('1');
          await checkScope(1, ['120.41 mm', '121.57 mm']);
          await capture('planned-arm');
          await click('TO LENS', walking);
          const lens = studio.locator('[data-walk-reading="1"]');
          await toleranceReading(
            lens,
            /Right front target\s+119\.41 mm\s+2\.16 mm over\s+Outside ±0\.2 mm/,
          );
          await capture('planned-arm-lens');
          assert(
            await lens.evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
            ),
            'Armhole target should fit in the lens',
          );
          await click('Return to seam pair', studio);
          await click('Undo grading');
          await part
            .locator('[data-ease-reading]')
            .filter({ hasText: '0.17 mm below target' })
            .waitFor({ timeout: 15000 });
          await toleranceReading(
            part,
            /Right front · 0\.17 mm below target\s+Target 119\.41 mm · Within ±0\.2 mm/,
          );
          await capture('planned-arm-undo');
          await checkScope(1, ['120.41 mm', '119.24 mm']);
          await click('TO LENS', walking);
          await toleranceReading(
            lens,
            /Right front target\s+119\.41 mm\s+0\.17 mm short\s+Within ±0\.2 mm/,
          );
          await capture('planned-arm-undo-lens');
          assert(
            await lens.evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
            ),
            'Restored target should fit with cut point switch',
          );
          await click('Return to seam pair', studio);
          assert.deepEqual(await storage(), before);
          if (touch) await rotate(false);
          return;
        }
        await click('Undo grading');
        assert.match(await confirm('Restored'), /60 mm/);
        await click('‹ SEAM PAIRS');
        await desk.locator('[data-grade-pair="L"]').waitFor();
        if (touch) await rotate(false);
        console.log('Walk direct edit, cancel, apply and history passed', device);
        if (!process.argv.includes('--continue-bridge')) return;
      }
      await start();
      const live = process.argv.includes('--live-measure');
      const follow = panel.getByLabel('Follow measurement');
      const result = panel.getByLabel('Live measurement', { exact: true });
      const reading = async () =>
        Number(
          await result.locator('[data-edge-mm]').getAttribute('data-edge-mm', { timeout: 8000 }),
        );
      const half = 'pom:shirt-pom-half-chest';
      if (pocketOffset) {
        const frontButton = panel.getByRole('button', { name: 'Move Right front', exact: true });
        const backButton = panel.getByRole('button', { name: 'Move Back', exact: true });
        await press(backButton);
        assert.equal(await backButton.getAttribute('aria-pressed'), 'true');
        await press(frontButton);
        assert.equal(await frontButton.getAttribute('aria-pressed'), 'true');
        const lines = panel.locator(
          '[data-pattern-preview="FP_R"] [data-cad-zero-connect-internal]',
        );
        const paths = () =>
          lines.evaluateAll((nodes) =>
            nodes.slice(-2).map((node) => Array.from(node.points, ({ x, y }) => [x, y])),
          );
        const original = await paths();
        assert.equal(original.length, 2);
        await amount.fill('5');
        await click('PREVIEW', panel);
        await panel.locator('[data-original-edge]').waitFor({ state: 'attached', timeout: 8000 });
        const after = await paths();
        for (const [i, pts] of after.entries()) {
          for (const [j, [x, y]] of pts.entries()) {
            const [a, b] = original[i][j];
            assert(Math.abs(Math.hypot(x - a, y - b) - (i ? 5 : 0)) < 0.001);
          }
        }
        const inspect = async (tag) => {
          await inspectLine(
            panel.locator('[data-seam-piece="BP_1"] [data-sewn-run]').first(),
            'back-' + tag,
            /Right side/,
          );
          assert.equal(await frontButton.getAttribute('aria-pressed'), 'true');
          await inspectLine(
            lines.nth(-2),
            'pocket-' + tag,
            /Pocket · edge\s+90 mm[\s\S]*Unchanged/,
            0.12,
          );
          await inspectLine(
            lines.last(),
            'topstitch-' + tag,
            /Topstitch[\s\S]*Moved\s+5 mm[\s\S]*Ends from stitching[\s\S]*7 mm/,
          );
          assert(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
        };
        await inspect('preview');
        const track = process.argv.includes('--track-mark');
        const pinned = panel.locator('[data-tracked-mark]');
        const paper = panel.locator('svg[data-seam-paper]');
        const checkCamera = async () => {
          assert.equal(await paper.count(), 1);
          const sample = () =>
            paper.evaluate((svg) =>
              Array.from(svg.querySelectorAll('[data-seam-piece]'), (g) => {
                const { a, d, e, f } = g.getScreenCTM();
                return { a, d, e, f };
              }),
            );
          const initial = await sample();
          assert.equal(initial.length, 2);
          assert.equal(initial[0].a, initial[1].a);
          const b = await paper.boundingBox();
          const x = Math.round(b.x + b.width / 2);
          const y = Math.round(b.y + b.height / 2);
          const cdp =
            touch && !process.argv.includes('--webkit')
              ? await page.context().newCDPSession(page)
              : undefined;
          if (cdp) {
            const fingers = (width) => [
              { x: x - width, y, id: 0 },
              { x: x + width, y, id: 1 },
            ];
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: fingers(60),
            });
            for (const r of [69, 82, 90])
              await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: fingers(r),
              });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          } else if (touch) {
            // Playwright's mobile WebKit driver has neither multitouch nor mouse.wheel.
            await paper.dispatchEvent('wheel', { clientX: x, clientY: y, deltaY: -200 });
          } else {
            await page.mouse.move(x, y);
            await page.mouse.wheel(0, -200);
          }
          const fit = panel.getByRole('button', { name: 'Fit seam view' });
          await fit.waitFor({ timeout: 4000 });
          const magnified = await sample();
          assert(magnified[0].a > initial[0].a * 1.1);
          assert.equal(magnified[0].a, magnified[1].a);
          if (cdp) {
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [{ x, y }],
            });
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{ x: x + 34, y: y - 18 }],
            });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
          } else {
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + 34, y - 18, { steps: 5 });
            await page.mouse.up();
          }
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
          );
          const shifted = await sample();
          for (const [i, p] of shifted.entries()) {
            const before = magnified[i];
            assert(Math.abs(p.a - before.a) < 1e-4);
            assert(
              Math.abs(p.e - before.e - 34) < 1 && Math.abs(p.f - before.f + 18) < 1,
              JSON.stringify({ p, before }),
            );
          }
          assert.equal(await frontButton.getAttribute('aria-pressed'), 'true');
          assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
          await capture('one-camera');
          console.log(
            'Shared seam paper',
            device,
            cdp ? 'pinch' : touch ? 'synthetic wheel' : 'wheel',
            initial,
            magnified,
            shifted,
          );
          return await paper.getAttribute('viewBox');
        };
        const marked = panel.getByLabel('Mark position');
        const testOverlap = async (label) => {
          const dialog = page.getByRole('dialog', { name: 'Choose line' });
          const overlay = paper.locator('[data-drawing-candidate]');
          const crossing = async (selection = 'attached') => {
            const point = await lines.nth(-4).evaluate((el) => {
              const { x, y } = el.getPointAtLength(25).matrixTransform(el.getScreenCTM());
              return { x, y };
            });
            if (touch) await page.touchscreen.tap(point.x, point.y);
            else await page.mouse.click(point.x, point.y);
            await dialog.waitFor({ timeout: 3000 });
            const bounds = await dialog.boundingBox();
            const { width, height } = page.viewportSize();
            assert(
              bounds.x >= 0 &&
                bounds.y >= 0 &&
                bounds.x + bounds.width <= width + 1 &&
                bounds.y + bounds.height <= height + 1,
              JSON.stringify(bounds),
            );
            assert(
              point.x < bounds.x ||
                point.x > bounds.x + bounds.width ||
                point.y < bounds.y ||
                point.y > bounds.y + bounds.height,
            );
            assert.equal(await dialog.locator('strong').count(), 2);
            assert.equal(await overlay.count(), 1);
            assert.equal(await follow.inputValue(), 'mark:' + selection);
          };
          const free = dialog.getByRole('button', { name: /Pocket opening/ });
          const bound = dialog.getByRole('button', { name: /Side pocket/ });
          await crossing();
          assert.match(await free.innerText(), /Unlinked · 95 mm/);
          assert.match(await bound.innerText(), /60 mm/);
          assert((await free.boundingBox()).height >= 44);
          const first = await overlay.getAttribute('data-drawing-candidate');
          await page.keyboard.press('ArrowDown');
          assert.notEqual(await overlay.getAttribute('data-drawing-candidate'), first);
          await page.keyboard.press('ArrowUp');
          assert.equal(await overlay.getAttribute('data-drawing-candidate'), first);
          if (!touch) {
            await bound.hover();
            assert.equal(await overlay.getAttribute('data-drawing-candidate'), 'attached');
            await free.hover();
            assert.equal(await overlay.getAttribute('data-drawing-candidate'), 'mouth');
            assert(await free.evaluate((el) => el === document.activeElement));
          } else await free.focus();
          await capture('overlap-' + label);
          await bound.focus();
          assert.equal(await overlay.getAttribute('data-drawing-candidate'), 'attached');
          await capture('shape-' + label);
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden', timeout: 3000 });
          assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
          assert.equal(await overlay.count(), 0);
          if (label === 'first') {
            await crossing();
            await press(dialog.getByRole('button', { name: 'close', exact: true }));
            await dialog.waitFor({ state: 'hidden', timeout: 3000 });
            assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
            await crossing();
            if (touch) {
              await rotate(true);
            } else {
              const { x, y } = await paper.boundingBox();
              await page.mouse.click(x + 12, y + 12);
            }
            await dialog.waitFor({ state: 'hidden', timeout: 3000 });
            assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
            if (touch) await rotate(false);
          }
          await crossing();
          if (touch) await press(free);
          else {
            await free.hover();
            await page.keyboard.press('Enter');
          }
          await dialog.waitFor({ state: 'hidden', timeout: 3000 });
          assert.equal(await pinned.getAttribute('data-tracked-mark'), 'mouth');
          assert.match(await marked.innerText(), /Unlinked/);
          assert.equal(await panel.locator('[data-position-action]').count(), 0);
          await capture('opening-' + label);
          await crossing('mouth');
          await press(bound);
          assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
          assert.equal(await panel.locator('[data-position-action]').count(), 1);
          assert.deepEqual(await paths(), after);
          assert.deepEqual(await storage(), before);
          console.log(
            device,
            label,
            'overlapping lines, preview, escape and both choices confirmed',
          );
        };
        const tapInternal = async (target) => {
          const [x, y] = await target.evaluate((el) => {
            const point = el.getPointAtLength(45).matrixTransform(el.getScreenCTM());
            return [point.x, point.y];
          });
          if (touch) await page.touchscreen.tap(x, y);
          else {
            await page.mouse.click(x, y);
            await page.mouse.move(2, 2);
          }
        };
        const checkTracking = async (tag) => {
          await pinned.waitFor({ timeout: 4000 });
          assert.equal(await pinned.getAttribute('data-tracked-mark'), 'attached');
          const text = await marked.innerText();
          console.log('Pocket anchor', device, tag, text);
          assert.match(text, /250 mm from armhole/);
          assert.match(text, /60 mm from stitching/);
          assert.match(text, /Moved 5 mm/);
          const closeBox = await panel
            .getByRole('button', { name: 'Stop measuring' })
            .boundingBox();
          const selectBox = await follow.boundingBox();
          assert(
            Math.abs(closeBox.y + closeBox.height / 2 - selectBox.y - selectBox.height / 2) < 2,
            'Keep close in the same row as the selected drawing',
          );
          assert.equal(await pinned.locator('[data-binding-offset]').count(), 1);
          assert.equal(await pinned.locator('[data-mark-before]').count(), 1);
          const lengths = await pinned.locator('text').evaluateAll((nodes) =>
            nodes.map((el) => {
              const box = el.getBoundingClientRect(),
                frame = el.ownerSVGElement.getBoundingClientRect();
              return {
                text: el.textContent,
                margin: Math.min(
                  box.left - frame.left,
                  frame.right - box.right,
                  box.top - frame.top,
                  frame.bottom - box.bottom,
                ),
              };
            }),
          );
          assert(lengths.some((l) => l.text === '250 mm'));
          assert(
            lengths.every((l) => l.margin >= 4),
            JSON.stringify(lengths),
          );
          if (!touch && page.viewportSize().height >= 900)
            assert(lengths.some((l) => l.text === '60 mm'));
          assert.equal(await frontButton.getAttribute('aria-pressed'), 'true');
          assert.deepEqual(await paths(), after);
          const overflow = await panel.evaluate((n) => {
            const b = n.getBoundingClientRect();
            if (n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1) return;
            return {
              size: [n.clientWidth, n.clientHeight, n.scrollWidth, n.scrollHeight],
              nodes: Array.from(n.querySelectorAll('*'))
                .filter((el) => el instanceof HTMLElement)
                .flatMap((el) => {
                  const rect = el.getBoundingClientRect();
                  return rect.right > b.right + 1 ||
                    rect.bottom > b.bottom + 1 ||
                    el.scrollWidth > el.clientWidth + 1 ||
                    el.matches('.seam-panel,.seam-key')
                    ? [
                        [
                          el.className,
                          rect.left,
                          rect.right,
                          rect.bottom,
                          el.scrollWidth,
                          el.clientWidth,
                          getComputedStyle(el).transform,
                        ],
                      ]
                    : [];
                })
                .slice(0, 8),
            };
          });
          assert(!overflow, JSON.stringify(overflow));
          await capture('pocket-tracked-' + tag);
        };
        if (track) {
          assert.equal(await pinned.count(), 0);
          await tapInternal(lines.nth(-2));
          await capture('pocket-free');
          assert.match(await marked.innerText({ timeout: 3000 }), /Unlinked\s+Unchanged/);
          assert.equal(await pinned.locator('[data-binding-offset]').count(), 0);
          await follow.selectOption('mark:stitch');
          await capture('pocket-ends');
          assert.match(await marked.innerText(), /Ends from stitching\s+7 mm/);
          assert.equal(await pinned.locator('[data-binding-offset]').count(), 2);
          await follow.selectOption(half);
          assert.equal(await pinned.count(), 0);
          const chestBefore = await reading();
          await tapInternal(lines.nth(-3));
          assert.equal(await reading(), chestBefore);
          await follow.selectOption('');
          await tapInternal(lines.nth(-3));
          await checkTracking('first');
          if (process.argv.includes('--overlap')) await testOverlap('first');
          if (process.argv.includes('--paper')) {
            await checkCamera();
            await click('Fit seam view', panel);
            assert.equal(await paper.getAttribute('data-pattern-zoom'), '1');
          }
          const originalSize = page.viewportSize();
          for (const [width, height] of touch
            ? [
                [1024, 768],
                [768, 1024],
                [600, 1024],
              ]
            : [[1280, 720]]) {
            await page.setViewportSize({ width, height });
            await page.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
                  ),
                ),
            );
            await checkTracking(width + 'x' + height);
            if (width === 600 && process.argv.includes('--overlap')) await testOverlap('narrow');
            assert.deepEqual(await storage(), before);
            for (const control of [
              follow,
              amount,
              changes,
              panel.getByRole('button', { name: 'APPLY TO ' + pocketSize, exact: true }),
            ]) {
              assert(
                await control.evaluate((el) => {
                  const r = el.getBoundingClientRect();
                  return (
                    r.left >= 0 &&
                    r.right <= innerWidth + 1 &&
                    r.top >= 0 &&
                    r.bottom <= innerHeight + 1 &&
                    el.contains(
                      document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
                    )
                  );
                }),
                control.toString(),
              );
            }
          }
          await page.setViewportSize(originalSize);
          await click('Zoom seam', panel);
          await checkTracking('zoom');
          await click('Whole pieces', panel);
          await page.keyboard.press('Escape');
          assert.equal(await pinned.count(), 0);
          assert.deepEqual(await paths(), after);
          await tapInternal(lines.nth(-3));
        }
        await openChanges();
        const checkArmhole = panel
          .locator('[data-review-seam]')
          .filter({ hasText: /Right armhole/i })
          .first();
        await press(checkArmhole);
        await panel.locator('[data-seam-piece="SL_R"]').waitFor({ timeout: 5000 });
        assert.equal(await panel.locator('[data-sewn-run]').count(), 2);
        await capture('pocket-armhole');
        await click('‹ CHANGES', panel);
        if (track) await checkTracking('back');
        assert.equal(await frontButton.getAttribute('aria-pressed'), 'true');
        assert.deepEqual(await paths(), after);
        await press(changes);
        if (touch) {
          await rotate(true);
          await inspect('portrait');
          if (track) await checkTracking('portrait');
          await rotate(false);
        }
        assert.deepEqual(await storage(), before);
        const frontPane = panel.locator('svg[data-seam-paper]');
        if (track) await click('Zoom seam', panel);
        const frame = track ? await frontPane.getAttribute('viewBox') : null;
        await click('KEEP STEP', panel);
        await click('‹ SEAMS', panel);
        await click('SAVE FOR LATER', panel);
        await start();
        await click('RESUME', panel);
        assert.deepEqual(await paths(), after);
        if (track) {
          assert.equal(
            await panel.getByRole('button', { name: 'Whole pieces' }).getAttribute('aria-pressed'),
            'true',
          );
          assert.equal(await frontPane.getAttribute('viewBox'), frame);
          await checkTracking('resume');
        }
        const editPosition = track && process.argv.includes('--edit-anchor');
        const changeGuide = editPosition && process.argv.includes('--switch-guide');
        // SVGPointList exposes float32 values. Read the actual polyline
        // coordinates before comparing translations at sub-micron accuracy.
        const anchorPath = () =>
          lines.nth(-3).evaluate((node) =>
            node
              .getAttribute('points')
              .trim()
              .split(/\s+/)
              .map((pair) => pair.split(',').map(Number)),
          );
        let adjusted;
        if (editPosition) {
          const untouched = await anchorPath();
          const origin = panel.getByLabel('Measure from', { exact: true });
          const along = panel.getByLabel('Anchor distance (mm)');
          const inset = panel.getByLabel('Anchor offset (mm)');
          const guide = panel.getByLabel('Offset from', { exact: true });
          const movement = panel.getByLabel('Corner movement', { exact: true });
          const cut = async (before) => {
            assert.equal(await guide.inputValue(), 'stitching');
            await guide.selectOption('cut');
            await movement.waitFor({ timeout: 5000 });
            assert.equal(await movement.innerText(), 'Corner fixed');
            assert.equal(await panel.locator('[data-mark-before]').count(), 0);
            assert.equal(await guide.inputValue(), 'cut');
            assert(await panel.getByRole('button', { name: 'USE CUT', exact: true }).isEnabled());
            const fixed = await anchorPath();
            fixed.forEach(([x, y], i) =>
              assert(Math.hypot(x - before[i][0], y - before[i][1]) < 1e-6),
            );
            const read = [await along.inputValue(), await inset.inputValue()];
            console.log('Same corner, new cut distances', device, pocketSize, read);
            return read;
          };
          await click('Whole pieces', panel);
          const panned = process.argv.includes('--paper') ? await checkCamera() : null;
          await click('POSITION', panel);
          assert.equal(await panel.locator('[data-seam-piece]').count(), 1);
          assert.equal(await along.inputValue(), '250');
          assert.equal(await inset.inputValue(), '60');
          assert.match(await origin.locator('option:checked').innerText(), /armhole/);
          if (changeGuide) {
            const values = await cut(untouched);
            assert(Number(values[0]) > 250 && Number(values[1]) > 60);
            const corner = panel.getByRole('radio', { name: /^keep corner$/i });
            const distances = panel.getByRole('radio', { name: /^keep distances$/i });
            const fit = async () =>
              assert(
                await panel.evaluate(
                  (n) => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1,
                ),
              );
            await fit();
            await capture('guide-corner');
            await press(distances);
            assert.match(await movement.innerText(), /Moved/);
            assert.equal(await panel.locator('[data-mark-before]').count(), 1);
            assert.equal(await along.inputValue(), '250');
            assert.equal(await inset.inputValue(), '60');
            const moved = await anchorPath();
            const dx = moved[0][0] - untouched[0][0],
              dy = moved[0][1] - untouched[0][1];
            assert(Math.hypot(dx, dy) > 1);
            moved.forEach(([x, y], i) =>
              assert(Math.hypot(x - untouched[i][0] - dx, y - untouched[i][1] - dy) < 1e-6),
            );
            await fit();
            await capture('guide-distance');
            if (touch) {
              await rotate(true);
              await fit();
              assert.deepEqual(await anchorPath(), moved);
              await capture('guide-distance-portrait');
            }
            await press(corner);
            assert.equal(await movement.innerText(), 'Corner fixed');
            assert.deepEqual([await along.inputValue(), await inset.inputValue()], values);
            if (touch) {
              await fit();
              await capture('guide-corner-portrait');
              await rotate(false);
            }
            await guide.selectOption('stitching');
            assert.equal(await along.inputValue(), '250');
            assert.equal(await inset.inputValue(), '60');
            assert(await panel.getByRole('button', { name: 'PREVIEW', exact: true }).isDisabled());
            assert.equal(await panel.getByRole('button', { name: 'KEEP POSITION' }).count(), 0);
            assert.deepEqual(await storage(), before);
          }
          await along.fill('10000');
          await click('PREVIEW', panel);
          assert.match(await panel.getByRole('alert').innerText({ timeout: 4000 }), /distance/);
          assert.deepEqual(await anchorPath(), untouched);
          await along.fill('250');
          await origin.selectOption('end');
          assert.match(await origin.locator('option:checked').innerText(), /hem/);
          await click('PREVIEW', panel);
          assert.deepEqual(await anchorPath(), untouched);
          await capture('pocket-origin');
          await page.keyboard.press('Escape');
          if (panned) {
            assert.equal(await paper.getAttribute('viewBox'), panned);
            await click('Fit seam view', panel);
          }
          await checkTracking('cancelled');
          await click('POSITION', panel);
          await along.fill('260,5');
          await origin.selectOption('end');
          await origin.selectOption('start');
          assert.equal(await along.inputValue(), '260.5');
          await inset.fill('65');
          await click('PREVIEW', panel);
          await panel.getByRole('button', { name: 'KEEP POSITION' }).waitFor({ timeout: 5000 });
          adjusted = await anchorPath();
          adjusted.forEach(([x, y], i) => {
            const [a, b] = untouched[i];
            assert(Math.abs(Math.hypot(x - a, y - b) - Math.hypot(10.5, 5)) < 0.002);
          });
          assert.deepEqual(await paths(), after);
          assert(
            await panel.evaluate(
              (n) => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1,
            ),
          );
          const checkPocketPaper = async () => {
            assert.equal(await paper.count(), 1);
            assert.deepEqual(
              await paper
                .locator('[data-seam-piece]')
                .evaluateAll((pieces) => pieces.map((piece) => piece.dataset.seamPiece)),
              ['FP_R'],
            );
            // A single SVG can still reserve an empty column for the back.
            const frame = await paper.boundingBox();
            const front = await paper.locator('[data-seam-piece] > rect').first().boundingBox();
            assert(Math.abs(front.x + front.width / 2 - frame.x - frame.width / 2) < 3);
            assert(front.height > frame.height * 0.75);
            assert.equal(await paper.locator('[data-anchor-distance]').textContent(), '65 mm');
          };
          await checkPocketPaper();
          await capture('pocket-edit');
          if (touch) {
            await rotate(true);
            assert(
              await panel.evaluate(
                (n) => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1,
              ),
            );
            await checkPocketPaper();
            await capture('pocket-edit-portrait');
            await rotate(false);
          }
          await inset.fill('');
          assert.deepEqual(await anchorPath(), untouched);
          assert(await panel.getByRole('button', { name: 'PREVIEW' }).isDisabled());
          await inset.fill('65');
          await click('PREVIEW', panel);
          let cutReadings;
          if (changeGuide) {
            cutReadings = await cut(adjusted);
            adjusted = await anchorPath();
          }
          await click(changeGuide ? 'USE CUT' : 'KEEP POSITION', panel);
          assert.equal(await panel.locator('[data-seam-piece]').count(), 2);
          assert.deepEqual(await storage(), before);
          await click('Undo step', panel);
          assert.deepEqual(await paths(), original);
          await click('Redo step', panel);
          assert.deepEqual(await anchorPath(), adjusted);
          const savedView = process.argv.includes('--paper') ? await checkCamera() : null;
          await click('‹ SEAMS', panel);
          await click('SAVE FOR LATER', panel);
          await start();
          await click('RESUME', panel);
          assert.deepEqual(await anchorPath(), adjusted);
          if (changeGuide) {
            const reading = await marked.innerText();
            assert(reading.includes(cutReadings[0] + ' mm from armhole'), reading);
            assert(reading.includes(cutReadings[1] + ' mm from cut'), reading);
            await capture('guide-resume');
          } else {
            assert.match(await marked.innerText(), /260.5 mm from armhole/);
            assert.match(await marked.innerText(), /65 mm from stitching/);
          }
          if (savedView) {
            assert.equal(await paper.getAttribute('viewBox'), savedView);
            await click('Fit seam view', panel);
          }
          await capture('pocket-placed');
          console.log(device, pocketSize, 'anchor edit, origin, cancel, undo, redo, resume passed');
        }
        await click('APPLY TO ' + pocketSize, panel);
        await desk.locator('[data-grade-pair="' + pocketSize + '"]').waitFor({ timeout: 90000 });
        const saved = await storage();
        const markKeys = Object.keys(saved).filter(
          (k) => k.includes('shirt-pattern-marks:') && saved[k] !== before[k],
        );
        assert.equal(markKeys.length, 1);
        assert.equal(markKeys[0], pocketKey);
        if (changeGuide) {
          const record = JSON.parse(saved[pocketKey]).find((mark) => mark.id === 'attached');
          assert.equal(record.pointBindings[0].reference.role, 'cut-boundary');
        }
        await start();
        if (editPosition) assert.deepEqual(await anchorPath(), adjusted);
        assert.deepEqual(await paths(), after);
        await click('‹ SEAMS', panel);
        await click('Undo grading');
        assert.deepEqual(await storage(), before);
        await click('Redo grading');
        assert.deepEqual(await storage(), saved);
        await click('Undo grading');
        assert.deepEqual(await storage(), before);
        console.log(
          device,
          '5 mm on ' +
            pocketSize +
            ', pocket fixed, 7 mm from stitching, restore, apply, reopen, undo and redo passed',
        );
        return;
      }
      if (live) {
        await follow.selectOption(half);
        console.log('Half chest L', await result.innerText());
        assert.equal((await reading()).toFixed(2), '621.64');
        assert.equal(await panel.locator('[data-live-line]').count(), 2);
        await follow.selectOption('pom:shirt-pom-back-width');
        assert.equal((await reading()).toFixed(2), '638.95');
        assert.equal(await panel.locator('[data-live-line="BP_1"]').count(), 1);
        await follow.selectOption(half);
      }
      await amount.fill('8,');
      assert(await panel.getByRole('button', { name: 'PREVIEW' }).isDisabled());
      await amount.fill('5');
      await click('PREVIEW', panel);
      console.log('Preview', await panel.innerText());
      await panel.locator('[data-original-edge]').waitFor({ state: 'attached', timeout: 8000 });
      await capture('offset');
      if (live) {
        assert.equal((await reading()).toFixed(2), '624.13');
        await capture('live-chest');
      }
      await openChanges();
      assert.match(
        await panel.locator('[data-chest-delta]').innerText(),
        /Full chest [+]([45])[.,0-9]* mm/,
      );
      await capture('seam-changes');
      const armChange = panel
        .locator('[data-review-seam]')
        .filter({ hasText: /Right armhole/i })
        .first();
      const liveValue = live && (await reading());
      if (!touch) {
        await armChange.hover();
        await panel
          .locator('[data-seam-piece="FP_R"] [data-review-edge]')
          .waitFor({ state: 'attached', timeout: 4000 });
        assert.equal(await panel.locator('[data-seam-piece="BP_1"] [data-review-edge]').count(), 0);
        assert.equal(
          await panel
            .getByRole('button', { name: 'Move Right front', exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        await capture('seam-changes-hover');
      }
      await press(armChange);
      await panel.locator('[data-seam-piece="SL_R"]').waitFor({ timeout: 5000 });
      assert.equal(await panel.getByRole('button', { name: 'APPLY TO L' }).count(), 0);
      assert.match(
        await panel.locator('[data-seam-reading="FP_R"]').innerText(),
        /Length change \+5 mm/,
      );
      assert.match(
        await panel.locator('[data-seam-reading="SL_R"]').innerText(),
        /Length unchanged/,
      );
      assert.match(await panel.getByRole('status').innerText(), /Right front is longer by 4.68 mm/);
      assert.equal(await panel.locator('[data-original-edge]').count(), 1);
      const checkScale = async () => {
        await page.waitForFunction(
          () => {
            const panes = Array.from(
              document.querySelectorAll('[data-grade-offset] [data-seam-frame]'),
            );
            return (
              panes.length === 2 &&
              Math.abs(panes[0].getScreenCTM().a - panes[1].getScreenCTM().a) < 0.0001
            );
          },
          undefined,
          { timeout: 4000 },
        );
        console.log(
          'Same px per mm',
          device,
          await panel
            .locator('[data-seam-frame]')
            .evaluateAll((panes) => panes.map((p) => p.getScreenCTM().a)),
        );
      };
      await checkScale();
      await capture('seam-pair');
      await click('Zoom seam', panel);
      await checkScale();
      await capture('seam-changes-zoom');
      if (touch) {
        await rotate(true);
        await checkScale();
        await capture('seam-changes-zoom-portrait');
      }
      if (touch) await click('‹ CHANGES', panel);
      else await page.keyboard.press('Escape');
      await changes.waitFor();
      assert.equal(await changes.getAttribute('aria-expanded'), 'true');
      assert.equal(await amount.inputValue(), '5');
      if (live) assert.equal(await reading(), liveValue);
      await capture('seam-changes-return');
      if (touch) {
        for (const [width, height] of [
          [662, 861],
          [390, 844],
          [820, 1180],
        ]) {
          await page.setViewportSize({ width, height });
          assert(
            await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
            'Unexpected horizontal scroll at ' + width,
          );
          const apply = await panel.getByRole('button', { name: 'APPLY TO L' }).boundingBox();
          assert(
            apply.height >= 44 && apply.y + apply.height <= height + 1,
            'Apply position ' + JSON.stringify(apply),
          );
          assert.equal(await amount.inputValue(), '5');
          await capture('seam-width-' + width);
        }
      }
      assert.deepEqual(await storage(), before);
      await press(options);
      await press(panel.getByRole('switch', { name: 'Keep chest circumference' }));
      await click('BLEND ENDS', panel);
      await panel.getByLabel('Blend at each end (mm)').fill('20');
      await capture('seam-options');
      await click('PREVIEW', panel);
      await openChanges();
      assert.match(await panel.innerText(), /Full chest unchanged/);
      assert.equal(await panel.locator('[data-original-edge]').count(), 2);
      assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      assert.doesNotMatch(await panel.innerText(), /last of 2/);
      await capture('transfer');
      if (live) {
        assert.equal((await reading()).toFixed(2), '621.64');
        assert.match(await result.innerText(), /Unchanged/);
        await capture('live-transfer');
      }
      await click('KEEP STEP', panel);
      await click('Undo step', panel);
      assert.equal(await panel.locator('[data-original-edge]').count(), 0);
      await click('Redo step', panel);
      assert.equal(await panel.locator('[data-original-edge]').count(), 2);
      await openChanges();
      assert.match(await panel.innerText(), /Full chest unchanged/);
      await click('‹ SEAMS', panel);
      await click('DISCARD', panel);
      assert.deepEqual(await storage(), before);
      await start();
      let measuredDraft;
      if (live) {
        await follow.selectOption('stitch');
        const pickEnd = async (index, piece = 'FP_R') => {
          const p = await panel
            .locator('[data-seam-piece="' + piece + '"] [data-sewn-run]')
            .evaluate((line, i) => {
              const point = line
                .getPointAtLength(i * line.getTotalLength())
                .matrixTransform(line.getScreenCTM());
              return { x: point.x, y: point.y };
            }, index);
          if (touch) await page.touchscreen.tap(p.x, p.y);
          else await page.mouse.click(p.x, p.y);
        };
        await pickEnd(0);
        await panel.locator('[data-measure-start]').waitFor({ state: 'attached', timeout: 5000 });
        await pickEnd(0, 'BP_1');
        assert.match(await panel.innerText(), /same piece/);
        await pickEnd(1);
        await press(panel.getByRole('radio', { name: /^along edge$/i }));
        const normal = await reading();
        assert.equal(normal.toFixed(2), '472.54');
        await click('OTHER WAY', panel);
        assert((await reading()) > normal);
        await click('OTHER WAY', panel);
        assert.equal(await reading(), normal);
        await panel.getByLabel('Trial target (mm)').fill('470,5');
        assert.match(await result.innerText(), /above/);
        await capture('live-edge');
        assert.deepEqual(await storage(), before);
      }
      await press(options);
      await press(panel.getByRole('radio', { name: /^armhole depth$/i }));
      const depth = panel.getByLabel('Change armhole depth (mm)');
      const blend = panel.getByLabel('Blend at each end (mm)');
      await depth.fill('8');
      await blend.fill('4');
      await click('PREVIEW', panel);
      assert.match(await panel.innerText(), /Choose a blend/);
      await blend.fill('60');
      assert.match(await panel.innerText(), /Shoulder and sleeve fixed/);
      await click('PREVIEW', panel);
      console.log('Armhole depth preview', await panel.innerText());
      assert.equal(await panel.locator('[data-original-edge]').count(), 2);
      assert.equal(await panel.locator('[data-seam-pin]').count(), 2);
      assert.equal(await options.getAttribute('aria-expanded'), 'false');
      assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await capture('armhole-depth');
      if (live) {
        measuredDraft = await reading();
        console.log('Live edge after armhole change', measuredDraft);
        assert(measuredDraft < 470);
        assert.match(await result.innerText(), /below/);
        const target = await panel.getByLabel('Trial target (mm)').boundingBox();
        const close = await panel.getByLabel('Stop measuring').boundingBox();
        assert(Math.abs(target.y - close.y) < 8, 'Keep the close action next to the target');
        await capture('live-depth');
      }
      await click('KEEP STEP', panel);
      if (live) {
        await click('Undo step', panel);
        assert.equal((await reading()).toFixed(2), '472.54');
        await click('Redo step', panel);
        assert.equal(await reading(), measuredDraft);
      }
      await click('‹ SEAMS', panel);
      await click('SAVE FOR LATER', panel);
      await start();
      await click('RESUME', panel);
      if (live) {
        assert.equal(await reading(), measuredDraft);
        assert.equal(await panel.getByLabel('Trial target (mm)').inputValue(), '470.5');
        await click('Stop measuring', panel);
        assert.equal(await panel.locator('[data-live-line]').count(), 0);
      }
      assert.equal(await panel.locator('[data-seam-pin]').count(), 2);
      await click('APPLY TO L', panel);
      await desk.waitFor({ timeout: 30000 });
      assert.notDeepEqual(await storage(), before);
      await click('Undo grading');
      assert.deepEqual(await storage(), before);
      await desk.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
      await start();
      await amount.fill('5');
      await click('Move Back', panel);
      await press(options);
      await press(panel.getByRole('radio', { name: /Cut only/i }));
      for (const piece of await panel.locator('.seam-panel').all()) {
        const id = await piece.getAttribute('data-seam-reading');
        const mm = await panel
          .locator('[data-seam-piece="' + id + '"] [data-sewn-run]')
          .evaluate((el) => el.getTotalLength());
        assert.equal(
          await piece.locator('figcaption small').innerText(),
          'Cut · ' + Number(mm.toFixed(2)) + ' mm',
        );
      }
      await click('PREVIEW', panel);
      await panel.locator('[data-original-edge]').waitFor({ state: 'attached' });
      assert.doesNotMatch(await panel.innerText(), /BP_1|FP_R/);
      await capture('offset-cut');
      assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await click('‹ SEAMS', panel);
      assert.deepEqual(await storage(), before);
      await start();
      await amount.fill('5,0');
      await click('PREVIEW', panel);
      await click('KEEP STEP', panel);
      await click('Move Back', panel);
      await press(panel.getByRole('radio', { name: /^In$/i }));
      await amount.fill('3');
      assert.equal(await changes.count(), 0, 'Wait for the new preview before showing checks');
      await click('PREVIEW', panel);
      await panel.getByRole('alert').waitFor();
      assert.match(await panel.innerText(), /seam end would shift/);
      await press(panel.getByRole('button', { name: /blend ends/i }));
      await panel.getByLabel('Blend at each end (mm)').fill('20');
      await click('PREVIEW', panel);
      await click('KEEP STEP', panel);
      await click('Undo step', panel);
      await click('Redo step', panel);
      await click('‹ SEAMS', panel);
      await click('KEEP EDITING', panel);
      await click('‹ SEAMS', panel);
      await click('SAVE FOR LATER', panel);
      await start();
      await click('RESUME', panel);
      assert.match(await panel.innerText(), /blend 20 mm/);
      assert.equal(
        await panel.getByRole('radio', { name: /^In$/i }).getAttribute('aria-checked'),
        'true',
      );
      await capture('offset-draft');
      assert.deepEqual(await storage(), before);
      await click('APPLY TO L', panel);
      console.log('Applied', await studio.locator('.grade-review-page').innerText());
      await desk.waitFor({ timeout: 10000 });
      await desk.locator('[data-grade-pair="L"]').waitFor({ timeout: 90000 });
      console.log('Rechecked', await desk.innerText());
      const saved = await storage();
      assert.notDeepEqual(saved, before);
      const pieces = JSON.parse(
        Object.entries(saved).find(
          ([key]) => key.includes('shirt-pieces:') && key.endsWith(':L'),
        )[1],
      );
      assert.equal(pieces.FP_R.moves.length, 1);
      assert.equal(pieces.BP_1.moves.length, 1);
      assert.equal(await desk.locator('[data-pattern-preview]').count(), 2);
      await click('Undo grading');
      assert.deepEqual(await storage(), before);
      await click('Redo grading');
      assert.deepEqual(await storage(), saved);
      await click('Undo grading');
      await desk.getByLabel('Seam size', { exact: true }).selectOption('M', { timeout: 90000 });
      await start();
      await amount.fill('5');
      await click('PREVIEW', panel);
      console.log('Base preview', await panel.innerText());
      if (live) {
        await follow.selectOption(half);
        console.log('M half chest', await reading());
        assert((await reading()) > 603);
        await capture('live-base');
      }
      await press(options);
      await press(panel.getByRole('switch', { name: 'Keep chest circumference' }));
      await click('BLEND ENDS', panel);
      await panel.getByLabel('Blend at each end (mm)').fill('20');
      await click('PREVIEW', panel);
      await openChanges();
      assert.match(await panel.innerText(), /Full chest unchanged/);
      assert.equal(await panel.locator('[data-original-edge]').count(), 2);
      await click('APPLY TO M', panel);
      await desk.waitFor();
      await click('Undo grading');
      assert(!Object.keys(await storage()).some((k) => k.includes('grade-offset:')));
      if (touch) await rotate(false);
      await click('GRADING');
      assert.equal(await piece.inputValue(), 'FP_R');
      console.log('Contour bridge · cancel / cut / stitching / restore / base passed', device);
      if (!process.argv.includes('--continue-walk')) return;
    }
    await piece.selectOption('SL_R');
    await click('S', studio.locator('.grade-sizebar'));
    await capture('new-studio');
    if (process.argv.includes('--review-route')) {
      const initialRules = await studio.getAttribute('data-rules');
      const picker = studio.getByRole('combobox', { name: 'Grading views' });
      if (touch) {
        for (const width of [820, 768, 640]) {
          await page.setViewportSize({ width, height: 1024 });
          if (width < 784) await picker.waitFor();
          else await studio.locator('.grade-desk-tabs').waitFor();
          const header = studio.locator('.grade-top');
          assert(
            await header.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            'Header overflow ' + width,
          );
          await capture('navigation-' + width);
        }
        await picker.selectOption('fit');
      } else await click('FITTING', studio.locator('.grade-desk-tabs'));
      const modal = page.getByRole('dialog', { name: 'Compare size fittings' });
      await modal.waitFor({ timeout: 120000 });
      const second = modal.getByLabel('Second size', { exact: true });
      assert.equal(await second.inputValue(), 'M');
      assert.equal(await second.locator('option[value="S"]').count(), 0);
      for (const s of ['L', 'XL', 'L']) await second.selectOption(s);
      await modal.getByLabel('Size L fitting', { exact: true }).waitFor({ timeout: 90000 });
      assert.equal(await second.inputValue(), 'L');
      const choosePiece = modal.getByLabel('Inspect pattern piece', { exact: true });
      await choosePiece.selectOption('SL_L');
      await press(modal.locator('[data-seam-review="S"]'));
      const rows = modal.locator('[data-seam-operation]');
      assert.equal(await rows.count(), 3);
      assert.equal(
        await rows.getByRole('button', { name: /^Review / }).count(),
        3,
        await modal.innerText(),
      );
      const left = modal.locator('[data-seam-operation="150"]');
      await capture('left-review');
      await press(left.getByRole('button', { name: /^Review / }));
      await seam.waitFor({ timeout: 120000 });
      assert.match(await seam.locator('option:checked').innerText(), /Left armhole 2/);
      assert.equal(await desk.getByLabel('Seam size', { exact: true }).inputValue(), 'S');
      await capture('left-seam');
      await click('FITTING');
      await modal.waitFor({ timeout: 120000 });
      assert.equal(await second.inputValue(), 'L');
      assert.equal(
        await left.getByRole('button', { name: /^Show / }).getAttribute('aria-pressed'),
        'true',
      );
      await press(modal.getByRole('button', { name: /BACK TO FIT/ }));
      assert.equal(await choosePiece.inputValue(), 'SL_L');
      await click('close', modal);
      await click('GRADING');
      await desk.waitFor({ state: 'hidden' });
      assert.equal(await piece.inputValue(), 'SL_R');
      assert.equal(await studio.getAttribute('data-rules'), initialRules);
      await capture('route-return');
      console.log('S/M → S/L → left armhole → fitting → original sheet passed', device);
      return;
    }
    if (process.argv.includes('--edge')) {
      await click('RULES', studio);
      const table = studio.getByRole('region', { name: 'Edge length rules' });
      await table.waitFor();
      assert.match(await table.innerText(), /392\.34/);
      assert.match(await table.innerText(), /416\.94/);
      await click('Measure size L', table);
      await press(table.getByRole('radio', { name: 'STEP' }));
      assert.match(await table.innerText(), /\+12\.3/);
      if (touch) await rotate(true);
      await capture('new-edge');
      const heights = await table.evaluate((el) => {
        const area = el.querySelector('table').parentElement.parentElement;
        return [area.clientHeight, area.scrollHeight, el.scrollWidth - el.clientWidth];
      });
      console.log('Edge table viewport, content, horizontal overflow', heights);
      assert(heights[0] >= 200 && heights[2] <= 1, 'Insufficient space for the five-size table');
      if (touch) {
        await rotate(false);
        await capture('new-edge-wide');
        await rotate(true);
      }
      await click('CHANGE LENGTH · L', table);
      const review = studio.locator('[data-measure-review]');
      await click('Increase length value', review);
      assert.equal(await review.getByLabel('Length change in mm').inputValue(), '1');
      await review.getByLabel('Length change in mm').fill('5');
      assert(
        Math.abs(
          Number(
            await review.locator('[data-measure-target]').getAttribute('data-measure-target'),
          ) - 421.94,
        ) < 0.02,
      );
      await capture('new-change');
      await click('PREVIEW', review);
      await click('APPLY', studio);
      await click('Undo grading', studio);
      if (touch) await rotate(false);
      console.log('Edge length, step, change by 5 mm, preview, apply and undo passed', device);
      return;
    }
    if (process.argv.includes('--cut-fit')) {
      await click('FITTING', studio.locator('.grade-desk-tabs'));
      const modal = page.getByRole('dialog', { name: 'Compare size fittings' });
      await modal.waitFor({ timeout: 120000 });
      const review = modal.locator('[data-seam-review]');
      await review.waitFor({ timeout: 60000 });
      assert.equal(await review.count(), 1);
      assert.equal(await modal.locator('[data-pattern-preview]').count(), 2);
      assert.doesNotMatch(await modal.innerText(), /P\d+–P\d+|SL_R|PIECE A|PIECE B/);
      assert.match(await modal.innerText(), /12\.3 mm longer in M/);
      await capture('new-fit');
      await press(review);
      const checks = modal.getByRole('region', { name: 'Seam checks · S' });
      await checks.waitFor();
      assert.equal(await checks.locator('[data-seam-operation]').count(), 3);
      await modal.locator('[data-seam-drawing]').waitFor();
      await capture('new-seams');
      const switcher = modal.getByRole('radiogroup', { name: 'Size to check' });
      await press(switcher.getByRole('radio', { name: /^M/ }));
      await modal.getByRole('region', { name: 'Seam checks · M' }).waitFor();
      if (touch) await rotate(true);
      await capture('new-seams-other');
      await press(modal.getByRole('button', { name: /BACK TO FIT/ }));
      await review.waitFor();
      await click('View options', modal);
      await capture('new-settings');
      if (process.argv.includes('--strain')) {
        await click('View options', modal);
        const run = modal.getByRole('button', { name: 'Run fittings', exact: true });
        await run.click({ timeout: 150000 });
        const display = modal.getByRole('radiogroup', { name: 'Display' });
        for (let i = 0; i < 180; i++) {
          if (await display.isVisible()) break;
          if (await modal.getByRole('alert').count()) throw Error(await modal.innerText());
          if (i % 6 === 0)
            console.log(
              new Date().toISOString(),
              await modal.getByRole('status').allTextContents(),
            );
          await page.waitForTimeout(5000);
        }
        await display.waitFor({ timeout: 5000 });
        await modal.locator('canvas').nth(1).waitFor();
        await capture('new-3d');
        await press(display.getByRole('radio', { name: /strain/i }));
        await modal.locator('[data-strain-scale]').waitFor();
        assert.equal(await modal.locator('canvas').count(), 2);
        await capture('new-strain');
        if (touch) {
          await rotate(false);
          await capture('new-strain-wide');
          await press(display.getByRole('radio', { name: /garment/i }));
          await capture('new-3d-wide');
          await rotate(true);
        }
        await press(display.getByRole('radio', { name: /pattern/i }));
        assert.equal(await modal.locator('[data-pattern-preview]').count(), 2);
        await press(display.getByRole('radio', { name: /garment/i }));
        await modal.locator('canvas').nth(1).waitFor();
        assert.equal(await modal.locator('[data-strain-scale]').count(), 0);
        console.log('Both sizes simulated. Garment, strain, pattern and back passed');
      }
      await click('close', modal);
      if (touch) await rotate(false);
      console.log('Fitting overview, seam drawings, switching sizes and back passed', device);
    }
    await click('SEAMS', studio.locator('.grade-desk-tabs'));
    await choose('Right armhole 2');
    const row = desk.locator('[data-grade-pair="S"]');
    await row.waitFor({ timeout: 90000 });
    console.log('selected seam', await desk.innerText());
    assert.match(await row.innerText(), /1.94 mm/);
    assert.equal(await desk.locator('[data-pattern-preview]').count(), 2);
    await capture('new-overview');
    const pairBeforeDepth = await seam.inputValue();
    await click('ARMHOLE DEPTH');
    const fromArmhole = studio.locator('[data-grade-offset="S"]');
    await fromArmhole.waitFor({ timeout: 8000 });
    assert.equal(await fromArmhole.locator('[data-seam-pin]').count(), 2);
    assert.match(await fromArmhole.innerText(), /Right armhole/);
    await fromArmhole.getByLabel('Change armhole depth (mm)').fill('8');
    await click('PREVIEW', fromArmhole);
    assert.equal(
      await fromArmhole.locator('[data-original-edge]').count(),
      2,
      await fromArmhole.innerText(),
    );
    await click('‹ SEAMS', fromArmhole);
    await row.waitFor();
    assert.equal(await seam.inputValue(), pairBeforeDepth);
    assert.match(await row.innerText(), /1.94 mm/);
    await click('ALL SEAMS ›');
    await desk.locator('[data-seam-piece]').first().waitFor();
    await capture('new-list');
    await click('BACK');
    await click('Review seam marks');
    const form = page.getByRole('dialog', { name: 'Match seam marks' });
    const field = form.locator('input[inputmode=decimal]').last();
    const run = form.locator('[data-sewn-run]').last();
    const point = await run.evaluate((el) => {
      const p = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM());
      return { x: p.x, y: p.y };
    });
    if (touch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    assert(Math.abs(Number(await field.inputValue()) - 47.865) < 2);
    await field.fill('0.2');
    await form.getByRole('alert').waitFor();
    await field.fill('3');
    if (touch) await rotate(true);
    await capture('new-match');
    const handle = form.locator('[data-match-handle]').last();
    const shifted = await handle.evaluate((el) => {
      const m = el.getScreenCTM();
      const pin = el.closest('[data-seam-pin]').getScreenCTM();
      return { x: m.e, y: m.f, dx: m.e - pin.e, dy: m.f - pin.f };
    });
    assert(Math.abs(Math.hypot(shifted.dx, shifted.dy) - 25) < 0.1);
    const dest = { x: point.x + shifted.dx, y: point.y + shifted.dy };
    if (!touch) {
      await page.mouse.move(shifted.x, shifted.y);
      await page.mouse.down();
      await page.mouse.move(dest.x, dest.y, { steps: 10 });
      await page.mouse.up();
    } else if (!process.argv.includes('--webkit')) {
      const cdp = await page.context().newCDPSession(page);
      const send = (type, touchPoints) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const willScroll = async (x, y) => {
        await form.evaluate((node) => {
          node.ownerDocument.addEventListener(
            'touchstart',
            (ev) => {
              node.scrollBlocked = ev.defaultPrevented;
            },
            { once: true, passive: true },
          );
        });
        await send('touchStart', [{ x, y }]);
        const blocked = await form.evaluate((node) => node.scrollBlocked);
        await send('touchCancel', []);
        return !blocked;
      };
      const blank = await run.evaluate((el) => {
        const r = el.ownerSVGElement.getBoundingClientRect();
        return [r.left + 10, r.top + 10];
      });
      assert(await willScroll(...blank), 'Keep blank paper scrollable');
      assert(!(await willScroll(shifted.x, shifted.y)), 'Reserve a handle for dragging');
      assert.equal(await field.inputValue(), '3');
      await send('touchStart', [{ x: shifted.x, y: shifted.y }]);
      const target = await run.evaluate((el) => {
        const p = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM());
        return { x: p.x, y: p.y };
      });
      await send('touchMove', [{ x: target.x + shifted.dx, y: target.y + shifted.dy }]);
      await send('touchEnd', []);
      assert(Math.abs(Number(await field.inputValue()) - 47.865) < 2);
      await field.fill('3');
      await send('touchStart', [{ x: shifted.x, y: shifted.y }]);
      await send('touchMove', [{ x: target.x + shifted.dx, y: target.y + shifted.dy }]);
      await send('touchCancel', []);
      assert.equal(await field.inputValue(), '3', 'Cancelling drag restores the previous station');
      console.log(
        'Blank sheet remains scrollable, handle captured, cancelled drag restored at 3 mm',
      );
      const finger = { x: target.x + shifted.dx, y: target.y + shifted.dy, id: 0 };
      const other = (dx) => ({ x: finger.x + dx, y: finger.y, id: 1 });
      await send('touchStart', [{ x: shifted.x, y: shifted.y, id: 0 }]);
      await send('touchMove', [finger]);
      assert(Math.abs(Number(await field.inputValue()) - 47.865) < 2);
      await send('touchStart', [finger, other(90)]);
      await send('touchMove', [finger, other(130)]);
      await send('touchEnd', []);
      const fitView = form.getByRole('button', { name: 'Fit seam view' });
      await fitView.waitFor({ timeout: 3500 });
      assert.equal(await field.inputValue(), '3', 'Pinching cancels a pending notch change');
      await fitView.tap();
      assert.equal(await field.inputValue(), '3');
      console.log('Second finger zoomed the paper and restored the original notch');
      await cdp.detach();
    }
    if (!touch) {
      assert(
        Math.abs(Number(await field.inputValue()) - 47.865) < 2,
        'Drag the offset label without moving the grab point',
      );
      await field.fill('3');
      console.log('Offset match handle moved from 3 mm to the middle of the seam', device);
    }
    await click('SECTIONS', form);
    assert.match(await form.innerText(), /92.73/);
    await click('APPLY MATCHES', form);
    await click('WALK');
    const walk = desk.locator('[data-grade-walk-panel]');
    assert.equal(await walk.locator('option').count(), 2);
    await click('Next stop');
    await capture('new-walk');
    const distances = walk.getByRole('button', { name: /^Measure along / });
    assert.equal(await distances.count(), 2);
    await press(distances.first());
    const mm = walk.getByLabel('Distance along seam (mm)');
    const locate = walk.getByRole('button', { name: 'Show point', exact: true });
    await mm.fill('8,');
    assert(await locate.isDisabled());
    await mm.fill('1000');
    assert(await locate.isDisabled());
    await mm.fill('60,0');
    await press(locate);
    assert.match(await distances.first().innerText(), /60(?:[.,]0+)? mm/);
    await capture('walk-distance');
    const align = async () => {
      await press(walk.getByRole('radio', { name: /^align seams$/i }));
      const panel = walk.locator('[data-joined-walk]');
      await panel.waitFor();
      assert.equal(await panel.locator('[data-pattern-preview]').count(), 2);
      assert.equal(await panel.locator('[data-walk-contact]').count(), 1);
      // WebKit's bounding box includes the 2px stroke, Chromium's does not.
      const contact = await panel
        .locator('[data-walk-contact] circle')
        .first()
        .evaluate((el) => {
          const m = el.getScreenCTM();
          return 2 * el.r.baseVal.value * Math.hypot(m.a, m.b);
        });
      assert(Math.abs(contact - 18) < 0.2, String(contact));
      const lines = panel.locator('[data-walk-piece]');
      assert.equal(await lines.count(), 2);
      const scales = await lines.evaluateAll((els) =>
        els.map((el) => {
          const m = el.getScreenCTM();
          return m.a * m.d - m.b * m.c;
        }),
      );
      assert(scales[0] > 0 && Math.abs(scales[0] - scales[1]) < 1e-5);
      return panel;
    };
    const separate = () => press(walk.getByRole('radio', { name: /^pieces$/i }));
    const joined = await align();
    assert.match(await distances.first().innerText(), /60(?:[.,]0+)? mm/);
    await capture('joined');
    await click('Zoom seam', walk);
    if (touch && !phone) await rotate(false);
    await capture('joined-zoom');
    await click('Whole pieces', walk);
    if (touch && !phone) await rotate(true);
    await press(distances.first());
    await mm.fill('61');
    await press(locate);
    await joined.waitFor();
    assert.match(await distances.first().innerText(), /61(?:[.,]0+)? mm/);
    for (const [axis, proportion] of [
      ['a', 0.21],
      ['b', 0.85],
    ]) {
      const curve = joined
        .locator('[data-walk-piece="' + axis + '"] [data-joined-section="1"]')
        .first();
      const p = await curve.evaluate((el, f) => {
        const q = el.getPointAtLength(f * el.getTotalLength()).matrixTransform(el.getScreenCTM());
        return { x: q.x, y: q.y };
      }, proportion);
      if (touch) await page.touchscreen.tap(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
      const actual = Number((await distances.first().innerText()).match(/[0-9.]+/)[0]);
      assert(
        Math.abs(actual - (2.22 + 95.45 * proportion)) < 5,
        JSON.stringify({ axis, proportion, actual }),
      );
    }
    await click('Previous stop', walk);
    assert.match(await distances.first().innerText(), /2[.,]22 mm/);
    await separate();
    await press(distances.first());
    await mm.fill('60');
    await press(locate);
    console.log('Joined seam, scale, rotation, both pieces, measurement and return passed', device);

    await press(distances.first());
    await press(walk.getByRole('radio', { name: /^cut$/i }));
    await mm.fill('60');
    assert.match(await walk.innerText(), /60 mm from start/);
    await walk.getByLabel('Measure from').selectOption({ index: 1 });
    assert.match(await walk.innerText(), /60 mm from end/);
    assert.equal(await walk.locator('[data-grade-section]').count(), 0);
    assert.equal(await walk.locator('[data-seam-pin]').count(), 1);
    await mm.press('Enter');
    assert.match(await walk.innerText(), /60 mm from end/);
    assert.equal(await walk.locator('[data-seam-pin]').count(), 1);
    assert(!(await mm.evaluate((input) => input === document.activeElement)));
    const checkArrangement = async (stacked) => {
      const boxes = await walk
        .locator('svg[data-seam-paper] [data-seam-piece] [data-outline]')
        .evaluateAll(
          (els, stacked) =>
            els
              .map((el) => el.getBoundingClientRect().toJSON())
              .sort((a, b) => (stacked ? a.top - b.top : a.left - b.left)),
          stacked,
        );
      assert.equal(boxes.length, 2);
      assert(
        stacked ? boxes[1].top >= boxes[0].bottom - 1 : boxes[1].left >= boxes[0].right - 1,
        JSON.stringify(boxes),
      );
      assert.equal(await walk.locator('[data-seam-pin]').count(), 1);
      assert.equal(await mm.inputValue(), '60');
    };
    if (!phone) {
      await checkArrangement(touch);
      if (touch) {
        await rotate(false);
        await checkArrangement(false);
        await capture('walk-cut-wide');
        await rotate(true);
        await checkArrangement(true);
      }
    }
    await capture('walk-cut');
    const checkMeasuredEnd = async () => {
      const plot = walk.locator('[data-seam-piece]').first();
      assert.match(await walk.locator('[data-seam-reading]').first().innerText(), /120 mm/);
      const gap = await plot.evaluate((root) => {
        const run = root.querySelector('[data-sewn-run]');
        const marker = root.querySelector('[data-seam-pin]');
        const a = run.getPointAtLength(run.getTotalLength()).matrixTransform(run.getScreenCTM());
        const b = marker.getScreenCTM();
        return Math.hypot(a.x - b.e, a.y - b.f);
      });
      assert(gap < 0.05, 'Distance between stroke and pin: ' + gap);
    };
    const extend = walk.getByRole('button', { name: /^Continue on Right armhole/i });
    await mm.fill('120');
    await press(extend);
    assert.equal(await walk.locator('[data-seam-pin]').count(), 1);
    assert.match(await walk.innerText(), /mm on Right armhole/);
    await checkMeasuredEnd();
    await capture('extend-cut');
    await press(walk.getByRole('radio', { name: /^stitching$/i }));
    await press(extend);
    assert.match(await walk.innerText(), /mm on Right armhole/);
    await checkMeasuredEnd();
    await capture('extend-stitch');
    await mm.fill('60');
    assert(await locate.isEnabled());
    await press(walk.getByRole('radio', { name: /^cut$/i }));
    await mm.fill('10000');
    await walk.getByRole('alert').waitFor();
    assert.equal(await walk.locator('[data-seam-pin]').count(), 0);
    console.log('Extension, mode change and clearing the temporary point passed', device);
    await press(walk.getByRole('button', { name: /back to walk/i }));
    assert.match(await distances.first().innerText(), /60(?:[.,]0+)? mm/);
    await press(distances.last());
    await walk.getByLabel('Measure from').selectOption('1');
    await walk.getByLabel('Measure towards').selectOption('start');
    await mm.fill('1');
    await press(locate);
    assert.match(await distances.last().innerText(), /2(?:[.,]0+)? mm/);
    await press(distances.first());
    await walk.getByLabel('Measure from').selectOption('2');
    await mm.fill('6');
    await press(walk.getByRole('button', { name: 'Cancel', exact: true }));
    assert.match(await distances.last().innerText(), /2(?:[.,]0+)? mm/);

    await click('‹ SEAM PAIRS');
    await click('Undo grading');
    await desk.getByLabel('Review seam marks').waitFor({ timeout: 90000 });
    await click('Redo grading');
    await desk.getByLabel('WALK', { exact: true }).waitFor({ timeout: 90000 });
    await click('COMPARE SIZES');
    await click('Check size L');
    await capture('new-matrix');
    await click('Review seam marks');
    assert.match(await form.innerText(), /0.07 mm before end/);
    await click('CONFIRM ENDS', form);
    await click('WALK');
    assert.equal(await walk.locator('option').count(), 1);
    await click('‹ SEAM PAIRS');
    await click('GRADING');
    await piece.selectOption('BP_1');
    await press(studio.getByRole('button', { name: /^SIZES ·/ }));
    const sizes = studio.locator('[data-grade-menu="sizes"]');
    await click('S', sizes);
    if (await sizes.isVisible()) await click('Close grading menu', studio);
    if (touch) await rotate(false);
    await click('SEAMS', studio.locator('.grade-desk-tabs'));
    await choose('Back yoke');
    assert.match(await desk.innerText(), /50.21 mm/);
    await capture('new-pleat');
    await click('WALK');
    await click('Next stop');
    await capture('new-pleat-walk');
    const pleat = await align();
    const readings = await distances.allInnerTexts();
    await capture('joined-pleat');
    await click('Next stop', walk);
    assert.match(await pleat.innerText(), /464[.,]81 mm/);
    await click('Previous stop', walk);
    assert.deepEqual(await distances.allInnerTexts(), readings);
    await separate();
    assert.deepEqual(await distances.allInnerTexts(), readings);

    console.log('Seam desk, matching, walking, size changes, history and pleats passed', device);
    return;
  }
  if (process.argv.includes('--source-chest')) {
    const command = (name) => gradeCommand(studio, press, name);
    let spec;
    const open = async () => {
      await editGrade(studio, press);
      await command('More tools');
      await command('MEASUREMENTS');
      assert.equal(await studio.getByLabel('Measured size').inputValue(), 'L');
      const choices = studio.getByLabel('Garment measurement');
      console.log('Measurements', await choices.innerText());
      await choices.selectOption('pom:shirt-pom-half-chest');
      const prior = await studio.getByText(/^Spec · /).allTextContents();
      if (spec) assert.deepEqual(prior, spec);
      else spec = prior;
      await command('Adjust half chest · L only');
    };
    await studio.getByLabel('Graded piece', { exact: true }).selectOption('FP_R');
    await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
    await open();
    const sheet = page.locator('#lekalo-size-range');
    const button = (name) => sheet.getByRole('button', { name, exact: true });
    const report = sheet.getByRole('region', { name: 'Chest breakdown L' });
    const input = sheet.getByLabel('Half chest change (mm)');
    const share = sheet.getByLabel('Front share (%)');
    const toggleSplit = () => press(button('Width distribution'));
    const toggleChecks = async () =>
      press(
        button(
          (await button('Back to half chest').isVisible()) ? 'Back to half chest' : 'Check seams',
        ),
      );
    async function showSplit() {
      await sheet.getByLabel('Half chest result').waitFor({ timeout: 180000 });
      assert.equal(await report.count(), 0);
      await toggleSplit();
      await report.waitFor();
    }
    const desk = page.getByRole('dialog', { name: 'Grading half chest L' });
    const svg = desk.getByRole('img', { name: 'Sewing lines and half chest in L' });
    const inspect = async () =>
      svg.locator('[data-pattern-preview]').evaluateAll((nodes) =>
        nodes.map((node) => ({
          piece: node.dataset.patternPreview,
          cut: node.querySelector('[data-cut-line]').points.length,
          allowance: node.querySelectorAll('[data-cad-zero-connect-seam-allowance]').length,
          seam: node.querySelectorAll('[data-sewing-line]').length,
          grain: node.querySelectorAll('[data-cad-zero-connect-grainline]').length,
          notches: node.querySelectorAll('[data-cad-zero-connect-notch]').length,
          internal: node.querySelectorAll('[data-cad-zero-connect-internal]').length,
          hardware: node.querySelectorAll('[data-grade-hardware]').length,
          drills: node.querySelectorAll('[data-cad-zero-connect-drill]').length,
        })),
      );
    await showSplit();
    const previousArt = await inspect();
    const original = await report.innerText();
    console.log('Original', original);
    await input.fill('10,0');
    await share.fill('101');
    assert(await button('Preview changes').isDisabled());
    await share.fill('60');
    assert.match(await report.innerText(), /Front \+6 mm · Back \+4 mm/);
    await press(button('Preview changes'));
    await button('Apply to L').waitFor({ timeout: 90000 });
    if (process.argv.includes('--range-conflict')) {
      const keys = await page.evaluate(async () => {
        const { wsKey } = await import('/src/lib/workspace/storage.ts');
        const { owner, members } = window.rangeFixture;
        const id = members.find((m) => m.size === 'L').identity;
        return {
          pattern: wsKey('lekalo:shirt-workspace-pieces:1:' + id),
          owner: wsKey('lekalo:shirt-workspace-pieces:1:' + owner.identity),
          pieces: wsKey('lekalo:shirt-pieces:1:' + id),
          range: wsKey('lekalo:shirt-size-range:1:' + owner.identity),
          pending: wsKey('lekalo:grade-range-pending:1:' + owner.identity),
        };
      });
      const snapshot = () =>
        page.evaluate(
          (keys) =>
            Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, localStorage.getItem(v)])),
          keys,
        );
      const initial = await snapshot();
      const other = await page.context().newPage();
      try {
        await other.goto(new URL('/@vite/client', page.url()).href);
        const write = async (value) =>
          other.evaluate(
            ({ key, value }) =>
              value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value),
            { key: keys.pattern, value },
          );
        const external = JSON.stringify({
          ...JSON.parse(initial.pattern ?? '{"pieces":[],"removed":[]}'),
          symmetryLinks: [],
        });
        assert.notEqual(external, initial.pattern);
        await write(external);
        await page.bringToFront();
        await press(button('Apply to L'));
        await sheet.getByText(/pattern changed in another tab/i).waitFor({ timeout: 10000 });
        assert.deepEqual(await snapshot(), { ...initial, pattern: external });
        await capture('range-conflict');
        await write(initial.pattern);
        console.log('Second tab change preserved', device);
      } finally {
        await other.close();
      }
      await page.evaluate((keys) => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === keys.pieces || key === keys.range) {
            Storage.prototype.setItem = set;
            throw new DOMException('Storage full', 'QuotaExceededError');
          }
          return set.call(this, key, value);
        };
      }, keys);
      await press(button('Apply to L'));
      await sheet.getByText(/free browser storage/i).waitFor({ timeout: 10000 });
      assert.deepEqual(await snapshot(), initial);
      await capture('range-quota');
      await press(button('Apply to L'));
      await studio.getByLabel('Graded piece', { exact: true }).waitFor({ timeout: 90000 });
      const saved = await snapshot();
      assert.equal(saved.owner, initial.owner);
      assert.notEqual(saved.pattern, initial.pattern);
      assert.equal(saved.pending, null);
      await command('Undo grading');
      assert.deepEqual(await snapshot(), initial);
      await command('Redo grading');
      assert.deepEqual(await snapshot(), saved);
      console.log('Quota rollback, retry, exact undo and redo with unchanged base passed', device);
      return;
    }
    const after = await report.innerText();
    console.log('Preview', after);
    assert.match(after, /Measured · L/);
    const widths = await report
      .locator('tbody tr')
      .evaluateAll((rows) =>
        rows.map((row) => Array.from(row.cells, (cell) => cell.textContent.trim())),
      );
    assert.deepEqual(widths, [
      ['Right front', '296.25', '302.25', '+6'],
      ['Left front', '296.25', '302.25', '+6'],
      ['Back', '650.78', '658.78', '+8'],
    ]);
    const emphasize = async (target) => (touch ? press(target) : target.hover());
    await emphasize(report.locator('tr[data-chest-reading="BP_1"]'));
    assert.equal(
      await svg.locator('[data-reading-active="true"]').getAttribute('data-chest-piece'),
      'BP_1',
    );
    const signature = (parts) =>
      parts.map((p) => [
        p.piece,
        p.allowance,
        p.seam,
        p.grain,
        p.notches,
        p.internal,
        p.hardware,
        p.drills,
      ]);
    const art = await inspect();
    console.log('L drawing', JSON.stringify(art));
    assert.deepEqual(signature(art), signature(previousArt));
    if (process.argv.includes('--line-hints')) {
      const chestLine = svg.locator('[data-chest-width]').first();
      const p = await chestLine.evaluate((el) => {
        const at = el
          .getPointAtLength(el.getTotalLength() * 0.3)
          .matrixTransform(el.getScreenCTM());
        return { x: at.x, y: at.y };
      });
      const cdp =
        touch && !process.argv.includes('--webkit')
          ? await page.context().newCDPSession(page)
          : undefined;
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      else await page.mouse.move(p.x, p.y);
      const tooltip = page.locator('[data-line-hint] [role=tooltip]');
      await tooltip.waitFor();
      console.log('Chest segment', device, await tooltip.innerText());
      assert.match(await tooltip.innerText(), /302\.25 mm/);
      assert.equal(
        await report
          .locator('[data-chest-reading][data-active]')
          .getAttribute('data-chest-reading'),
        'FP_R',
      );
      await capture('hint-width');
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else await page.mouse.move(2, 2);
      await tooltip.waitFor({ state: 'hidden' });
      assert.equal(await svg.locator('[data-chest-piece]').count(), 3);
      if (touch) {
        assert.equal(
          await report
            .locator('[data-chest-reading][data-active]')
            .getAttribute('data-chest-reading'),
          'BP_1',
        );
      }
    }
    await capture('chest-split');
    if (!phone) {
      const storage = () =>
        page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
      const stored = await storage();
      if (process.argv.includes('--draft-fit')) {
        const checkFit = button('Compare fit before applying');
        const modal = page.getByRole('dialog', { name: 'Compare size fittings' });
        const verifyReturn = async () => {
          await modal.waitFor({ state: 'hidden' });
          await button('Apply to L').waitFor();
          assert.equal(await input.inputValue(), '10,0');
          assert.equal(await share.inputValue(), '60');
          assert.equal(await report.innerText(), after);
          assert((await storage()) === stored, 'Opening a fitting must not change this document');
        };
        await capture('draft-ready');
        await press(checkFit);
        await modal.waitFor({ timeout: 5000 });
        const current = modal.getByLabel('Size Current fitting', { exact: true });
        const preview = modal.getByLabel('Size Preview fitting', { exact: true });
        console.log('Draft fit', device, await modal.innerText());
        assert.match(await current.innerText(), /621.64 mm/);
        assert.match(await preview.innerText(), /631.64 mm/);
        assert.match(await modal.innerText(), /10 mm more in Preview/);
        assert.equal(await modal.getByLabel('First size').count(), 0);
        const back = modal.getByRole('button', { name: /back to adjustment/i });
        const settings = modal.getByRole('button', { name: 'View options' });
        await capture('draft-fit');
        if (touch) {
          await rotate(true);
          assert(
            await modal
              .locator('.grade-fit-page')
              .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          );
          await capture('draft-fit-portrait');
          await rotate(false);
        }
        const piece = modal.getByLabel('Inspect pattern piece', { exact: true });
        await piece.selectOption('CLR_3');
        const arrows = await modal.locator('[data-pattern-preview="CLR_3"]').evaluateAll((parts) =>
          parts.map((el) => {
            const axis = el.querySelector('[data-cad-zero-connect-grainline]');
            const cut = el.querySelector('[data-outline]');
            const a = axis && [axis.x1.baseVal.value, axis.y1.baseVal.value];
            const b = axis && [axis.x2.baseVal.value, axis.y2.baseVal.value];
            return {
              count: el.querySelectorAll('[data-cad-zero-connect-grainline]').length,
              inside: !!axis && [a, b].every((p) => cut.isPointInFill(new DOMPoint(...p))),
            };
          }),
        );
        console.log('Collar grain', JSON.stringify(arrows));
        assert.deepEqual(arrows, [
          { count: 0, inside: false },
          { count: 1, inside: true },
        ]);
        await capture('draft-collar');
        await piece.selectOption('FP_R');
        await press(settings);
        assert.equal(await modal.getByText(/keep .* as reference|by size/i).count(), 0);
        await press(settings);
        await press(back);
        await verifyReturn();
        await press(checkFit);
        await modal.waitFor();
        const run = modal.getByRole('button', { name: /^run fittings$/i });
        if (!process.argv.includes('--webkit')) {
          await press(run);
          const stop = modal.getByRole('button', { name: /stop calculation/i });
          await stop.waitFor({ timeout: 10000 });
          if (process.argv.includes('--simulate-draft')) {
            for (let i = 0; i < 360; i++) {
              const statuses = await modal.locator('section [role=status]').allTextContents();
              console.log(new Date().toISOString(), statuses.join(' / '));
              assert.equal(await modal.getByRole('alert').count(), 0, await modal.innerText());
              if (statuses.length === 2 && statuses.every((t) => /Calculated|Open seams/.test(t)))
                break;
              await page.waitForTimeout(5000);
            }
            await modal.locator('canvas').nth(1).waitFor();
            assert.deepEqual(await page.evaluate(() => window.fitInvocations), ['L', 'L']);
            await capture('draft-computed');
            if (process.argv.includes('--material-location')) {
              await press(modal.getByRole('radio', { name: /^strain$/i }));
              await modal.locator('[data-strain-scale]').waitFor();
              const findCorner = async () =>
                modal
                  .locator('[data-fit-camera]')
                  .last()
                  .evaluate((el) => {
                    const r = el.getBoundingClientRect();
                    let single;
                    for (
                      let y = Math.round(r.top + 0.12 * r.height);
                      y < r.top + 0.62 * r.height;
                      y += 4
                    )
                      for (
                        let x = Math.round(r.left + 0.18 * r.width);
                        x < r.left + 0.82 * r.width;
                        x += 4
                      ) {
                        const hits = el.fabricHits(x, y);
                        for (let i = 0; i < hits.length; i++) {
                          const layer = hits[i],
                            seams = window.probeStitches(1, layer);
                          if (!seams.length) continue;
                          const entry = { x, y, i, layer, seams };
                          if (seams.length > 1) return entry;
                          single ??= entry;
                        }
                      }
                    return single;
                  });
              const target = await findCorner();
              assert(target, 'Expected a marked stitch in the preview');
              console.log('Sewing paths near hit', JSON.stringify(target));
              if (touch) await page.touchscreen.tap(target.x, target.y);
              else await page.mouse.click(target.x, target.y);
              const pop = modal.locator('[data-fit-layers="Preview"]');
              await pop.waitFor();
              await capture('draft-layers');
              await press(pop.getByRole('button').nth(target.i));
              const location = preview.locator('[data-fit-location="Preview"]');
              await location.waitFor({ state: 'attached' });
              const actual = await location.evaluate((el) => {
                const { e: x, f: y } = el.transform.baseVal.getItem(0).matrix;
                return { x, y: -y };
              });
              assert(
                Math.hypot(actual.x - target.layer.pointMm.x, actual.y - target.layer.pointMm.y) <
                  0.02,
              );
              assert.equal(await modal.locator('[data-fit-location]').count(), 1);
              const choices = modal.locator('[data-near-seam]');
              const operations = await choices.evaluateAll((buttons) =>
                buttons.map((b) => Number(b.dataset.nearSeam)),
              );
              assert.deepEqual(
                operations,
                target.seams.map((s) => s.op),
              );
              const selected = choices.last();
              if (!touch) await selected.hover();
              await capture('draft-near');
              await press(selected);
              const seamView = modal.getByRole('region', { name: 'Seam at fabric point' });
              await seamView.waitFor();
              const drawing = seamView.locator('[data-seam-drawing]');
              assert.equal(
                Number(await drawing.getAttribute('data-seam-drawing')),
                operations.at(-1),
              );
              assert.equal(await drawing.locator('[data-seam-pin="3D"]').count(), 1);
              assert.equal(await seamView.getByRole('button', { name: 'REVIEW' }).count(), 0);
              await capture('draft-stitch');
              if (touch) {
                await rotate(true);
                await capture('draft-stitch-portrait');
                await rotate(false);
              }
              await press(seamView.getByRole('button', { name: /back to pattern/i }));
              await location.waitFor({ state: 'attached' });
              await press(modal.getByRole('radio', { name: /^garment$/i }));
              await modal.locator('canvas').nth(1).waitFor();
              console.log('Draft location and stitch choice passed', device);
            }
            await press(back);
            await verifyReturn();
            await press(checkFit);
            await modal.locator('canvas').nth(1).waitFor();
            assert.deepEqual(await page.evaluate(() => window.fitInvocations), ['L', 'L']);
          } else {
            await press(stop);
            await modal.getByText('Calculation stopped').waitFor();
          }
        }
        await page.keyboard.press('Escape');
        await verifyReturn();
        console.log('Draft compare and return passed', device);
      }
      await press(button('Check range'));
      const range = page.locator('#lekalo-chest-range');
      const readings = await range
        .locator('[data-range-size]')
        .evaluateAll((rs) => rs.map((r) => Array.from(r.cells, (c) => c.textContent.trim())));
      console.log('Read-only size comparison', JSON.stringify(readings));
      assert.deepEqual(
        readings.map((r) => [r[0], r[2], r[4]]),
        [
          ['XS', '561.57', '0'],
          ['S', '581.59', '0'],
          ['M', '601.62', '0'],
          ['L', '631.64', '2'],
          ['XL', '641.66', '0'],
        ],
      );
      assert.equal(readings[3][1], 'Preview');
      // Double the measured half chest before rounding for display.
      assert.equal(readings[3][3], '1263.27');
      const line = range.getByLabel('Compare line');
      const verifyTouchRows = async () => {
        if (!touch) return;
        const heights = await range
          .locator('tbody button, select, button[aria-label="Back to adjustment"]')
          .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().height));
        console.log('Range touch heights', JSON.stringify(heights));
        assert(heights.length >= 7 && heights.every((h) => h >= 44));
      };
      await verifyTouchRows();
      await capture('range');
      const steps = range.getByRole('radio', { name: /^Keep steps$/i });
      const local = range.getByRole('radio', { name: /^L only$/i });
      const switchHeight = (await steps.boundingBox()).height;
      assert(switchHeight >= (touch ? 44 : 32));
      assert(Math.abs(switchHeight - (await line.boundingBox()).height) <= 1);
      console.log('Step and line height', switchHeight);
      await press(steps);
      const forecast = range.locator('[data-range-size=XL] td');
      console.log('Forecast XL', await forecast.allTextContents());
      assert.deepEqual((await forecast.allTextContents()).slice(0, 3), [
        'XL',
        'Forecast',
        '651.66',
      ]);
      await press(range.getByRole('button', { name: 'Inspect XL', exact: true }));
      await capture('range-steps');
      await line.selectOption({ label: 'Left side' });
      await capture('range-steps-side');
      await press(local);
      assert.equal((await forecast.allTextContents())[1], readings[4][1]);
      await line.selectOption('');
      assert.deepEqual(await forecast.allTextContents(), readings[4]);
      await press(range.getByRole('button', { name: 'Inspect L', exact: true }));
      await line.selectOption({ label: 'Left side' });
      const pair = page.locator('[data-grade-review="chest"] [data-seam-drawing]');
      await pair.waitFor();
      assert.deepEqual(await range.locator('[data-range-size=L] td').allTextContents(), [
        'L',
        'Preview',
        '473.53',
        '472.97',
        'Left front +0.56 mm',
      ]);
      const seam = await pair.getAttribute('data-seam-drawing');
      assert(seam);
      await press(range.getByRole('button', { name: 'Inspect S', exact: true }));
      await page.getByRole('dialog', { name: 'Grading half chest S' }).waitFor();
      assert.equal(await pair.getAttribute('data-seam-drawing'), seam);
      await capture('range-side');
      if (touch) {
        await rotate(true);
        assert.equal(await pair.getAttribute('data-seam-drawing'), seam);
        assert(
          await range
            .locator('table')
            .evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth + 1),
        );
        await verifyTouchRows();
        await capture('range-portrait');
        await rotate(false);
      }
      await line.selectOption('');
      await page.getByRole('img', { name: 'Sewing lines and half chest in S' }).waitFor();
      await press(range.getByRole('button', { name: 'Back to adjustment' }));
      await report.waitFor();
      assert.equal(await input.inputValue(), '10,0');
      assert.equal(await share.inputValue(), '60');
      assert.equal(await report.innerText(), after);
      assert.equal(await storage(), stored, 'Comparison changed local storage');
      console.log('Left side L to S, back to local preview, unchanged storage.');
    }
    await toggleChecks();
    assert.equal(await report.count(), 0);
    const impact = sheet.getByRole('region', { name: 'Seams and notches in L' });
    console.log('After chest change', await impact.innerText());
    const shown = await impact.locator('li').count();
    assert(shown >= 2);
    const filter = sheet.getByLabel('Seams to show');
    const trigger = await filter.evaluate((node) => {
      const current = node.closest('label');
      const nearby = current.parentElement.querySelector('[aria-label="Back to half chest"]');
      const center = (item) =>
        item.getBoundingClientRect().top + item.getBoundingClientRect().height / 2;
      return {
        aligned: Math.abs(center(current) - center(nearby)) < 1,
        border: getComputedStyle(node).borderLeftWidth,
        chevron: current.querySelector('svg').getBoundingClientRect().width,
        height: current.getBoundingClientRect().height,
      };
    });
    console.log('Inline seam filter', trigger);
    assert.equal(trigger.border, '0px');
    assert.equal(trigger.chevron, 14);
    if (!phone) assert(trigger.aligned);
    if (touch) assert(trigger.height >= 44);
    const filterCount = async (value) =>
      Number((await filter.locator('option[value="' + value + '"]').innerText()).match(/\d+/)[0]);
    assert.equal(await filterCount('changes'), shown);
    const priorCount = await filterCount('previous');
    assert(priorCount > 0);
    await filter.selectOption('previous');
    assert.equal(await impact.locator('li').count(), priorCount);
    await filter.selectOption('changes');
    assert.equal(await impact.locator('li').count(), shown);
    assert.equal(await impact.locator('[aria-expanded="true"]').count(), 0);
    assert.doesNotMatch(await impact.innerText(), /→/);
    const left = impact.getByRole('button', { name: /Left side/i });
    assert.match(await left.innerText(), /Left front longer by\s+0.56 mm/);
    assert.equal(await input.isVisible(), false);
    assert.equal(await button('Width distribution').isVisible(), false);
    assert.equal(await svg.locator('[data-chest-seam]').count(), 2);
    await press(left);
    assert.equal(await left.getAttribute('aria-expanded'), 'true');
    assert.equal(await impact.locator('li').count(), 1);
    await press(button('Seam information'));
    assert.match(await sheet.innerText(), /Ease not set/);
    await press(button('Seam information'));
    const detailRows = impact.locator('tr[data-chest-reading]');
    const detailNumbers = await detailRows.evaluateAll((rows) =>
      rows.map((row) => Array.from(row.cells, (cell) => cell.textContent.trim())),
    );
    console.log('Sewing lengths', JSON.stringify(detailNumbers));
    assert.deepEqual(
      detailNumbers.map((row) => row.slice(0, 3)),
      [
        ['Left front', '472.54', '473.53'],
        ['Back', '472.53', '472.97'],
      ],
    );
    assert.doesNotMatch(await impact.innerText(), /→/);
    assert.equal(await svg.locator('[data-pattern-preview="FP_L"]').count(), 1);
    assert.equal(await svg.locator('[data-chest-seam]').count(), 2);
    for (const [index, id] of [
      [1, 'BP_1'],
      [0, 'FP_L'],
    ]) {
      await emphasize(detailRows.nth(index));
      assert.equal(
        await svg.locator('[data-reading-active="true"]').getAttribute('data-chest-piece'),
        id,
      );
      assert.equal(
        await svg.locator('[data-chest-piece="' + id + '"] [data-chest-seam][data-active]').count(),
        1,
      );
      const note = await desk.locator('[data-chest-focus="' + id + '"]').innerText();
      assert(note.includes(detailNumbers[index][2]), note);
    }
    await capture('chest-detail');
    if (touch && !phone) {
      await rotate(true);
      assert.equal(
        await svg.locator('[data-reading-active="true"]').getAttribute('data-chest-piece'),
        'FP_L',
      );
      assert.equal(await input.inputValue(), '10,0');
      await capture('chest-detail-portrait');
      await rotate(false);
      assert.equal(
        await svg.locator('[data-reading-active="true"]').getAttribute('data-chest-piece'),
        'FP_L',
      );
      await press(detailRows.first());
      assert.equal(await svg.locator('[data-reading-active="true"]').count(), 0);
      console.log('Selected seam, value and tap to clear passed across both rotations.');
    }
    if (!touch) {
      await page.mouse.move(5, 5);
      assert.equal(await svg.locator('[data-reading-active="true"]').count(), 0);
    }
    await filter.selectOption('previous');
    await desk.locator('[data-seam-drawing]').waitFor();
    await capture('chest-other');
    const expectCentered = async () => {
      if (phone) return;
      const shifts = await desk.locator('[data-chest-focus]').evaluateAll((labels) =>
        labels.map((label) => {
          const box = label.getBoundingClientRect();
          const art = document
            .querySelector('[data-chest-piece="' + label.dataset.chestFocus + '"] [data-cut-line]')
            .getBoundingClientRect();
          return Math.abs(box.left + box.width / 2 - art.left - art.width / 2);
        }),
      );
      assert.equal(shifts.length, 3);
      console.log('Caption distance from cut center, pixels', shifts);
      assert(shifts.every((v) => v < 1));
    };
    await filter.selectOption('all');
    assert.equal(await impact.locator('li').count(), 20);
    await expectCentered();
    await filter.selectOption('changes');
    assert.equal(await impact.locator('[aria-expanded="true"]').count(), 0);
    await expectCentered();
    await capture('chest-seams');
    await toggleChecks();
    const lengths = () =>
      svg
        .locator('[data-chest-width]')
        .evaluateAll((nodes) => nodes.map((node) => Number(node.getTotalLength().toFixed(2))));
    assert.deepEqual(await lengths(), [302.25, 302.25, 658.78]);
    assert.equal(await svg.locator('polygon[stroke-dasharray]').count(), 3);
    const focus = desk.getByLabel('Focus piece');
    await focus.selectOption('FP_R');
    assert.deepEqual(await lengths(), [302.25]);
    await capture('chest-focus');
    await focus.selectOption('');
    const checkCaptions = async () => {
      if (!phone) return;
      const labels = desk.locator('[data-chest-focus]');
      const readings = await labels.evaluateAll((elements) =>
        elements.map((el) => {
          const box = el.getBoundingClientRect();
          const text = el.querySelector('span').getBoundingClientRect();
          return [
            box.height,
            text.height,
            el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
            el.innerText,
          ];
        }),
      );
      console.log('Chest focus labels', readings);
      assert.equal(readings.length, 3);
      assert(readings.every(([h, t, reachable]) => h >= 44 && t >= 11 && reachable));
      assert.deepEqual(
        readings.map((r) => r[3].match(/\+\d+/)?.[0]),
        ['+6', '+6', '+8'],
      );
      for (const [i, id] of ['FP_R', 'FP_L', 'BP_1'].entries()) {
        await press(labels.nth(i));
        assert.equal(await focus.inputValue(), id);
        assert.deepEqual(await lengths(), [i === 2 ? 658.78 : 302.25]);
        await press(labels.first());
        assert.equal(await focus.inputValue(), '');
      }
      const area = await desk.locator('.grade-chest-stage').boundingBox();
      const last = await labels.last().boundingBox();
      assert(
        last.y + last.height <= area.y + area.height + 1,
        'Chest labels must stay above the controls',
      );
      for (const label of ['Check seams', 'Width distribution', 'Apply to L']) {
        const rect = await button(label).boundingBox();
        assert(
          rect.y + rect.height <= page.viewportSize().height + 1 && rect.height >= 44,
          label + ' visible without scrolling',
        );
      }
    };
    if (touch) {
      await checkCaptions();
      await rotate(true);
      await checkCaptions();
      await capture(phone ? 'chest-landscape' : 'chest-portrait');
      await rotate(false);
    }
    assert.deepEqual(await lengths(), [302.25, 302.25, 658.78]);
    await capture('chest');
    assert.equal(art.length, 3);
    assert(art.every((p) => p.cut > 3 && p.allowance === 1 && p.seam === 1));
    assert.deepEqual(
      art.map((p) => [p.piece, p.grain, p.notches, p.internal, p.hardware]),
      [
        ['FP_R', 1, 4, 2, 6],
        ['FP_L', 1, 4, 2, 6],
        ['BP_1', 1, 8, 2, 0],
      ],
    );
    assert.deepEqual(await inspect(), art);
    await press(svg.locator('polygon:not([stroke-dasharray])').first());
    assert.deepEqual(await lengths(), [302.25]);
    await press(svg.locator('polygon:not([stroke-dasharray])').first());
    assert.deepEqual(await lengths(), [302.25, 302.25, 658.78]);
    const grip = sheet.getByRole('separator');
    const height = async () => Number(await grip.getAttribute('aria-valuenow'));
    const compact = await height();
    await grip.press('ArrowUp');
    assert.equal(await height(), compact + 5);
    await toggleSplit();
    const expanded = await height();
    await grip.press('ArrowDown');
    assert.equal(await height(), expanded - 5);
    await toggleSplit();
    assert.equal(await height(), compact + 5);
    await toggleChecks();
    assert.equal(await height(), expanded - 5);
    await toggleChecks();
    if (!touch) {
      await grip.dblclick();
      assert.equal(await height(), compact);
    }
    await press(button('Apply to L'));
    await studio.getByLabel('Graded piece', { exact: true }).waitFor({ timeout: 90000 });
    await open();
    await showSplit();
    const next = await report.innerText();
    console.log('Saved', next);
    const measure = (t) => Number(t.match(/([\d.,]+) mm/)[1].replace(',', ''));
    assert(Math.abs(measure(next) - measure(original) - 10) < 0.05);
    await sheet.getByLabel('Half chest action').selectOption('reduce');
    await input.fill('5');
    await share.fill('0');
    assert.match(await report.innerText(), /Front 0 mm · Back -5 mm/);
    await sheet.getByLabel('Half chest action').selectOption('target');
    await sheet.getByLabel('Half chest target (mm)').fill(String(measure(original)));
    await press(button('Preview changes'));
    await button('Apply to L').waitFor({ timeout: 90000 });
    await press(desk.getByRole('button', { name: 'Close size range' }));
    await command('Undo grading');
    await open();
    await showSplit();
    assert.equal(await report.innerText(), original);
    await press(button('Back to grading'));
    await command('Redo grading');
    await open();
    await showSplit();
    assert.equal(await report.innerText(), next);
    console.log('Redo restored all three widths and the reference spec stayed unchanged.');
    console.log(
      device,
      'Real L half chest, 60/40, full panel widths, remeasure, target, reduce, cancel and undo passed',
    );
    return;
  }
  await studio.getByLabel('Graded piece', { exact: true }).selectOption('SL_R');
  await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
  const origin = await studio
    .locator('svg[data-sheet-viewport]')
    .first()
    .evaluate((s) => s.style.translate);
  const command = (name) => gradeCommand(studio, press, name);
  await command('More tools');
  await command('MEASUREMENTS');
  await command('SIZES & FIT');
  const range = studio.getByRole('region', { name: 'Measurements and fit' });
  const partner = range.getByLabel('Compare fitting with');
  const sheet = page.locator('[data-grade-overlay="sheet"]');
  assert.equal(await sheet.locator('[data-grade-point]').count(), 482);
  assert((await sheet.locator('[data-grade-compact]').count()) > 350);
  assert.match(await range.innerText(), /416\.94/);
  assert.match(await range.innerText(), /404\.64/);
  assert.equal(await partner.inputValue(), 'M');
  assert.deepEqual(
    await partner.locator('option').evaluateAll((nodes) => nodes.map((o) => o.value)),
    ['XS', 'S', 'M', 'XL'],
  );
  console.log(device, 'source DXF + RUL', await range.innerText());
  await capture('range');
  if (touch) {
    for (const [width, height] of phone
      ? [
          [phonePortrait.width, phonePortrait.height],
          [phoneLandscape.width, phoneLandscape.height],
          [phonePortrait.width, phonePortrait.height],
        ]
      : [
          [1180, 820],
          [820, 1180],
          [600, 900],
          [1180, 820],
        ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      await page.waitForFunction(
        () => {
          const line = document
            .querySelector('[data-grade-overlay="sheet"] [data-grade-measure]')
            ?.getBoundingClientRect();
          const menu = document
            .querySelector('[data-grade-menu="measurements"]')
            ?.getBoundingClientRect();
          return line && menu && line.bottom < menu.top - 24 && line.top > 0;
        },
        undefined,
        { timeout: 5000 },
      );
      if (width === 600) await capture('split');
      if (width === 820) await capture('portrait');
      const line = await sheet.locator('[data-grade-measure]').first().boundingBox();
      const menu = await studio.locator('[data-grade-menu="measurements"]').boundingBox();
      assert(line && menu && line.y + line.height < menu.y, JSON.stringify({ line, menu }));
      console.log(
        'Selected cut remains above the measurement tray',
        width,
        line.y + line.height,
        menu.y,
      );
    }
  }
  const originalStudio = await studio.elementHandle();
  const sameStudio = async () => {
    assert(
      await originalStudio.evaluate(
        (node) => node.isConnected && node === document.querySelector('#lekalo-grade-studio'),
      ),
      'Comparing sizes must not unmount grading',
    );
  };
  await command('COMPARE FIT');
  const dialog = page.getByRole('dialog', { name: 'Compare size fittings' });
  await dialog.waitFor({ timeout: 60000 });
  const firstSize = dialog.getByLabel('First size', { exact: true });
  const secondSize = dialog.getByLabel('Second size', { exact: true });
  assert.equal(await firstSize.inputValue(), 'L');
  assert.equal(await secondSize.inputValue(), 'M');
  assert.equal(await firstSize.locator('option[value="M"]').count(), 0);
  assert.equal(await secondSize.locator('option[value="L"]').count(), 0);
  assert.equal(await dialog.getByLabel('Inspect pattern piece').inputValue(), 'SL_R');
  const notice = dialog.locator('[data-seam-review]');
  const inlineChecks = dialog.getByRole('region', { name: /Seam checks · / });
  const closeChecks = async () => {
    await press(dialog.getByRole('button', { name: /BACK TO FIT/ }));
    await inlineChecks.waitFor({ state: 'hidden', timeout: 5000 });
  };
  assert.match(await notice.getAttribute('aria-label'), /Check seams · L · 5/);
  assert.match(await dialog.innerText(), /12\.3 mm longer in L/);
  await capture('compare');
  await sameStudio();
  await press(notice);
  const armhole = inlineChecks.locator('[data-seam-operation="110"]');
  assert.equal(await page.getByRole('dialog').count(), 1);
  assert.equal(await inlineChecks.locator('[data-seam-operation]').count(), 5);
  assert.deepEqual(
    await armhole
      .locator('[data-seam-piece]')
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.seamPiece)),
    ['SL_R', 'BP'],
  );
  assert.deepEqual(await armhole.locator('[data-notch-count]').allTextContents(), [
    '1 notch',
    'No notches',
  ]);
  assert.equal(await armhole.locator('svg polyline').count(), 2);
  assert.equal(await armhole.locator('[data-seam-piece="SL_R"] [data-seam-notch]').count(), 1);
  assert.equal(await armhole.locator('[data-seam-piece="BP"] [data-seam-notch]').count(), 0);
  assert.equal(await inlineChecks.locator('[data-seam-operation="50"]').count(), 0);
  assert.match(await inlineChecks.innerText(), /Back yoke · Pleat 50\.21 mm/i);
  assert.equal(await notice.count(), 0);
  const checkReviewLayout = async () => {
    const bounds = await inlineChecks.evaluate((node) => {
      const body = node.closest('.grade-fit-page');
      return [
        node.scrollWidth - node.clientWidth,
        node.scrollHeight - node.clientHeight,
        body.scrollHeight - body.clientHeight,
      ];
    });
    console.log('Seam layout overflow', bounds);
    if (phone) {
      assert(bounds[0] <= 1 && bounds[2] <= 1, 'Only the list may scroll on a phone');
      const last = inlineChecks.locator('[data-seam-operation]').last();
      await last.scrollIntoViewIfNeeded();
      const lastAction = last.getByRole('button', { name: /^Review / });
      if (await lastAction.count()) {
        const rect = await lastAction.boundingBox();
        assert(rect.width >= 44 && rect.height >= 44);
        assert(
          (await lastAction.locator('span').boundingBox()).width <= 1,
          'Use an icon in compact mode',
        );
        assert(
          await last.evaluate((row) => {
            const table = row.parentElement;
            return table.scrollWidth <= table.clientWidth + 1;
          }),
          'The seam list fits without horizontal scrolling',
        );
        await lastAction.tap({ trial: true });
      }
      await inlineChecks.evaluate((node) => (node.scrollTop = 0));
      await inlineChecks.getByRole('button', { name: /BACK TO FIT/ }).tap({ trial: true });
    } else assert(bounds.every((value) => value <= 1));
  };
  const showCap = inlineChecks.getByRole('button', { name: 'Show Right armhole 2' });
  const pairDrawing = dialog.locator('[data-seam-drawing="110"]');
  await pairDrawing.waitFor();
  assert.equal(await showCap.getAttribute('aria-pressed'), 'true');
  await press(showCap);
  await pairDrawing.waitFor({ state: 'hidden' });
  await press(showCap);
  await pairDrawing.waitFor();
  assert.equal(await pairDrawing.locator('[data-pattern-preview]').count(), 2);
  assert.equal(await pairDrawing.locator('[data-sewing-line]').count(), 2);
  await capture('notches');
  await checkReviewLayout();
  await press(inlineChecks.getByRole('button', { name: 'Show Back yoke', exact: true }));
  await dialog.locator('[data-seam-drawing="50"]').waitFor();
  const yokeDrawing = dialog.locator('[data-seam-drawing="50"]');
  assert.equal(await yokeDrawing.locator('[data-seam-notch]').count(), 3);
  assert.equal(await yokeDrawing.locator('[data-sewn-run]').count(), 3);
  await capture('notch-group');
  const icon = await armhole.locator('[data-seam-piece="BP"]').boundingBox();
  const iconX = icon.x + icon.width / 2;
  const iconY = icon.y + icon.height / 2;
  if (touch) await page.touchscreen.tap(iconX, iconY);
  else await page.mouse.click(iconX, iconY);
  await pairDrawing.waitFor();
  if (touch) {
    await rotate(true);
    await capture(phone ? 'notches-landscape' : 'notches-portrait');
    await checkReviewLayout();
    await sameStudio();
    await rotate(false);
    await sameStudio();
    await closeChecks();
  } else {
    await page.keyboard.press('Escape');
    await inlineChecks.waitFor({ state: 'hidden', timeout: 5000 });
    await notice.waitFor({ timeout: 5000 });
    await page.waitForFunction(
      () => document.activeElement?.matches('[data-seam-review="L"]'),
      undefined,
      { timeout: 5000 },
    );
  }
  if (process.argv.includes('--notches-only')) return;
  console.log('Prepared', await dialog.innerText());
  assert.match(await dialog.innerText(), /2D · 416\.94 mm/);
  assert.match(await dialog.innerText(), /\+12\.3 mm vs M/);
  const cutLength = (size) =>
    dialog
      .getByRole('img', { name: 'Right sleeve · ' + size + ' pattern' })
      .locator('[data-fit-measure]')
      .evaluate((line) => line.getTotalLength() * line.getScreenCTM().a);
  const views = dialog.getByRole('radiogroup', { name: 'Compare view' });
  if (touch) await press(views.getByRole('radio', { name: 'L', exact: true }));
  const lengthL = await cutLength('L');
  const tools = dialog.getByRole('button', { name: 'View options' });
  if (touch) {
    await press(dialog.getByRole('button', { name: 'Show M', exact: true }));
  }
  assert.match(await dialog.innerText(), /2D · 404\.64 mm/);
  assert.match(await dialog.innerText(), /-12\.3 mm vs L/);
  const lengthM = await cutLength('M');
  console.log('Projected cut in px', lengthL, lengthM);
  assert(Math.abs(lengthL / lengthM - 416.94 / 404.64) < 0.0001);
  if (touch) await press(views.getByRole('radio', { name: 'L', exact: true }));
  const run = dialog.getByRole('button', { name: 'Run fittings', exact: true });
  await page.waitForFunction(
    () =>
      document.querySelector('[data-grade-review=compare] [role=alert]') ||
      [...document.querySelectorAll('[data-grade-review=compare] button')].some(
        (b) => b.textContent.includes('Run fittings') && !b.disabled,
      ),
    undefined,
    { timeout: 60000 },
  );
  assert(await run.isEnabled(), await dialog.innerText());
  if (process.argv.includes('--mannequins')) {
    await press(tools);
    const group = dialog.getByRole('radiogroup', { name: 'Mannequins' });
    await press(group.getByRole('radio', { name: 'By size' }));
    assert.equal(await dialog.getByLabel('Mannequin for L').inputValue(), '');
    assert.equal(await dialog.getByLabel('Mannequin for M').inputValue(), '920050');
    assert(await run.isDisabled());
    await capture('mannequins');
    assert(
      await dialog
        .locator('.grade-fit-page')
        .evaluate((node) => node.scrollHeight <= node.clientHeight + 1),
    );
    await press(group.getByRole('radio', { name: 'One mannequin' }));
    await press(tools);
    assert(await run.isEnabled());
  }
  async function simulate(tag) {
    await press(run);
    if (touch) {
      await press(tools);
      await press(dialog.getByRole('radio', { name: 'Both', exact: true }));
      await press(tools);
    }
    for (let i = 0; i < 360; i++) {
      const progress = await dialog.locator('[role=status]').allTextContents();
      console.log(new Date().toISOString(), progress.join(' / '));
      if (await dialog.getByRole('alert').count()) throw Error(await dialog.innerText());
      if (progress.length === 2 && progress.every((p) => /Calculated|Open seams/.test(p))) break;
      await page.waitForTimeout(5000);
    }
    await dialog.locator('canvas').nth(1).waitFor({ timeout: 10000 });
    await capture(tag);
    const reviews = dialog.locator('[data-seam-review]');
    assert.equal(await reviews.count(), 1);
    console.log('Results', await dialog.innerText());
    for (let i = 0; i < 2; i++) {
      await press(reviews);
      if (i)
        await press(
          inlineChecks.getByRole('radiogroup', { name: 'Size to check' }).getByRole('radio').nth(1),
        );
      await inlineChecks.getByText(/3D seam gap max/).waitFor();
      console.log(await inlineChecks.innerText());
      await capture(tag + (i ? '-second-details' : '-details'));
      await closeChecks();
    }
    if (tag === 'match-fit') return;
    const cloth = dialog.locator('canvas').first();
    const size = await cloth.boundingBox();
    assert(size);
    for (const fraction of [0.46, 0.54, 0.42, 0.58]) {
      await cloth.click({ position: { x: size.width * fraction, y: size.height * 0.45 } });
      if ((await dialog.getByLabel('Inspect pattern piece').inputValue()) !== 'SL_R') break;
    }
    const picked = await dialog.getByLabel('Inspect pattern piece').inputValue();
    console.log('Picked 3D panel', picked);
    assert(picked && picked !== 'SL_R');
    const linked = dialog.getByRole('button', { name: 'Show linked 2D patterns' });
    assert.equal(await linked.getAttribute('aria-expanded'), 'true');
    const patterns = dialog.locator('[data-pattern-preview]');
    assert.deepEqual(
      await patterns.evaluateAll((nodes) => nodes.map((n) => n.dataset.patternPreview)),
      [picked, picked],
    );
    await capture('selection');
    await press(linked);
    assert.equal(await patterns.count(), 0);
    await dialog.getByLabel('Inspect pattern piece').selectOption('SL_R');
    const allowance = dialog.getByRole('checkbox', { name: 'Seam allowance' });
    if (!(await allowance.isChecked())) await press(allowance);
    assert.equal(await dialog.locator('[data-fit-measure]').count(), 2);
    await capture('linked-cut');
    await press(tools);
    await press(dialog.getByRole('button', { name: 'Side', exact: true }));
    await press(dialog.getByRole('button', { name: 'Zoom in' }));
    await capture('side');
    assert.equal(await dialog.getByRole('alert').count(), 0);
  }
  if (process.argv.includes('--simulate')) await simulate('fit');
  if (process.argv.includes('--review-notches')) {
    await press(notice);
    await press(inlineChecks.getByRole('button', { name: 'Review R armhole 2 in L' }));
    await sameStudio();
    await studio
      .locator('[data-grade-pair="L"]')
      .getByText(/Right sleeve · 1 notch.*Back yoke · no matching notch/)
      .waitFor({ timeout: 90000 });
    assert.equal(await dialog.count(), 0);
    console.log(device, 'Opened the exact seam and size from fitting preflight');
  } else {
    await press(dialog.getByRole('button', { name: 'close', exact: true }));
    await range.waitFor();
    assert.equal(await partner.inputValue(), 'M');
    await command('Close grading menu');
    assert.equal(
      await studio
        .locator('svg[data-sheet-viewport]')
        .first()
        .evaluate((s) => s.style.translate),
      origin,
    );
    await studio
      .locator('.grade-sizebar')
      .getByRole('button', { name: 'L', exact: true })
      .waitFor();
    console.log(device, 'Returned to the active grade after comparison');
    await command('LENGTHS');
    await command('SEAM PAIRS');
  }
  const select = studio.getByLabel('Seam pair', { exact: true });
  const pick = async (label) => {
    const option = select.locator('option').filter({ hasText: label });
    await select.selectOption(await option.getAttribute('value'));
  };
  await pick('Right armhole 1');
  const row = studio.locator('[data-grade-pair="L"]');
  await row.waitFor({ timeout: 90000 });
  const board = studio.locator('[data-seam-desk]');
  assert.match(await board.innerText(), /267\.23 mm/);
  assert.match(await board.innerText(), /266\.91 mm/);
  assert.match(await row.innerText(), /longer by 0\.32 mm/);
  await command('COMPARE SIZES');
  assert.equal(await board.locator('[data-grade-size-check]').count(), 5);
  await command('HIDE SIZES');
  await capture('pairs');
  await command('WALK');
  const sections = studio.getByLabel('Walk section');
  assert.equal(await sections.locator('option').count(), 2);
  const contact = board.locator('[data-seam-pin]').first();
  const x = await contact.getAttribute('transform');
  await command('Next stop');
  assert.notEqual(await contact.getAttribute('transform'), x);
  await capture('walk');
  await command('‹ SEAM PAIRS');
  await pick('Right armhole 2');
  await row.getByText(/Right sleeve · 1 notch.*Back yoke · no matching notch/).waitFor();
  assert.equal(await row.getByRole('button', { name: 'WALK' }).count(), 0);
  await command('COMPARE SIZES');
  assert.match(await board.locator('[data-grade-size-check="M"]').innerText(), /Check notches/);
  await command('HIDE SIZES');
  await capture('unpaired');
  if (process.argv.includes('--match')) {
    const form = page.getByRole('dialog', { name: 'Match seam marks' });
    const open = () => command('Review seam marks');
    const choose = (label) => press(form.getByRole('button', { name: label, exact: true }));
    const ready = async (target, text) => target.getByText(text).waitFor({ timeout: 90000 });
    await open();
    assert.match(await form.innerText(), /0\.07 mm before end/);
    await capture('match-ends');
    await choose('CANCEL');
    await ready(row, /Right sleeve · 1 notch.*Back yoke · no matching notch/);
    await open();
    await choose('CONFIRM ENDS');
    await ready(row, 'Notches checked for L');
    await command('COMPARE SIZES');
    assert.match(await board.locator('[data-grade-size-check="M"]').innerText(), /Check notches/);
    await command('HIDE SIZES');
    await command('WALK');
    assert.equal(await sections.locator('option').count(), 1);
    await command('‹ SEAM PAIRS');
    await command('Undo grading');
    await ready(row, /Right sleeve · 1 notch.*Back yoke · no matching notch/);
    await command('Redo grading');
    await ready(row, 'Notches checked for L');
    await command('MEASURES & FIT');
    await command('COMPARE FIT');
    await dialog.waitFor({ timeout: 90000 });
    assert.match(await notice.getAttribute('aria-label'), /Check seams · L · 4/);
    await press(notice);
    assert.match(await inlineChecks.innerText(), /1 seam matched manually/);
    assert.equal(await inlineChecks.locator('[data-seam-operation="110"]').count(), 0);
    await closeChecks();
    await press(dialog.getByRole('button', { name: 'close', exact: true }));
    await command('Close grading menu');
    await ready(row, 'Notches checked for L');
    await open();
    await choose('RESET TO SOURCE');
    await ready(row, /Right sleeve · 1 notch.*Back yoke · no matching notch/);
    console.log(
      device,
      'L boundary confirmation, cancel, one walk section, undo, redo and reset passed',
    );
    const s = studio.locator('[data-grade-pair="S"]');
    await board.getByLabel('Seam size').selectOption('S');
    await open();
    const number = form.getByLabel('Distance Back yoke in mm');
    const station = await form
      .locator('[data-sewn-run]')
      .last()
      .evaluate((el) => {
        const p = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM());
        return { x: p.x, y: p.y };
      });
    if (touch) await page.touchscreen.tap(station.x, station.y);
    else await page.mouse.click(station.x, station.y);
    assert(Math.abs(Number(await number.inputValue()) - 47.865) < 2);
    await choose('SECTIONS');
    await form.getByLabel('Measure Back yoke from').selectOption('end');
    await number.fill('3');
    assert.match(await form.innerText(), /92\.73/);
    await form.getByLabel('Measure Back yoke from').selectOption('start');
    await number.fill('0.2');
    await form.getByRole('alert').waitFor();
    assert(await form.getByRole('button', { name: 'APPLY MATCHES' }).isDisabled());
    await number.fill('3');
    await capture('match-preview');
    await choose('APPLY MATCHES');
    await ready(s, 'Notches checked for S');
    await command('WALK');
    assert.equal(await sections.locator('option').count(), 2);
    const panel = studio.locator('[data-grade-walk-panel="S"]');
    assert.match(await panel.innerText(), /3\.00 mm/);
    assert.match(await panel.innerText(), /2\.22 mm/);
    await capture('match-walk');
    await command('‹ SEAM PAIRS');
    await open();
    assert.match(await form.innerText(), /Right sleeve 2\.22 mm ↔ Back yoke 3 mm/);
    await capture('match-sections');
    if (process.argv.includes('--simulate-match')) {
      const scenes = [];
      const pleats = [];
      page.on('console', (message) => {
        if (message.text().startsWith('FIT_PLEAT ')) {
          console.log(message.text());
          pleats.push(JSON.parse(message.text().slice('FIT_PLEAT '.length)));
        }
        if (message.text().startsWith('FIT_STATIONS ')) {
          console.log(message.text());
          scenes.push(JSON.parse(message.text().slice('FIT_STATIONS '.length)));
        }
      });
      await choose('CANCEL');
      await command('MEASURES & FIT');
      await command('COMPARE FIT');
      await dialog.waitFor({ timeout: 90000 });
      assert.match(await dialog.locator('.seam-nav').innerText(), /S vs M/);
      const report = dialog;
      assert.match(
        await report.locator('[data-seam-review]').getAttribute('aria-label'),
        /Check seams · S · 2/,
      );
      await press(report.locator('[data-seam-review]'));
      assert.match(await inlineChecks.innerText(), /1 seam matched manually/);
      await closeChecks();
      await simulate('match-fit');
      for (const size of ['S', 'M']) {
        const seam = pleats.filter((p) => p.size === size).at(-1);
        assert(seam, 'Missing folded seam in ' + size);
        verifyPleatStations(seam);
      }
      // At spacing 14 mm the first interval is shorter than one sample. Its
      // endpoint weight is half its mean length, expressed in metres.
      const cloth = scenes.filter((item) => item.size === 'S').at(-1);
      assert(cloth && Math.abs(cloth.firstWeight * 4000 - (2.22 + 3)) < 0.01);
      assert(cloth.first.every((v, i) => v !== cloth.next[i]));
      assert(scenes.some((item) => item.size === 'M'));
      assert.match(
        await report.locator('[data-seam-review]').getAttribute('aria-label'),
        /Check seams · S · 2/,
      );
      await press(report.locator('[data-seam-review]'));
      assert.match(await inlineChecks.innerText(), /Matched by endpoints only/);
      await closeChecks();
      await press(dialog.getByRole('button', { name: 'close', exact: true }));
      await command('Close grading menu');
      await ready(s, 'Notches checked for S');
      await open();
    }
    await choose('RESET TO SOURCE');
    await ready(s, /Right sleeve · 2 notches.*Back yoke · no matching notch/);
    console.log(
      device,
      'S interior position, minimum length, section preview, Walk, reopen and reset passed',
    );
  }
  console.log(
    device,
    'Walked L to its notch. Unpaired armhole reports both sides and disables walk.',
  );
}

async function zoomGradeOrigin({ page, action, camera, touch }) {
  const fitted = await camera();
  await action('More tools');
  await action('Zoom in');
  await action('Zoom in');
  await action('Close grading menu');
  if (!touch) {
    const box = await page.locator('svg[data-sheet-viewport]').first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.mouse.wheel(0, -100);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
  }
  const initialCamera = (await camera()).split(' ').map(Number);
  assert(initialCamera[2] < Number(fitted.split(' ')[2]));
  const checkReturn = async (how) => {
    // A tap can finish before WebKit commits the queued viewport command.
    // Require the original bounds, then verify them again after the next paint.
    await page.waitForFunction(
      (expected) => {
        const bounds = document
          .querySelector('svg[data-sheet-viewport]')
          ?.getAttribute('data-sheet-camera')
          ?.split(' ')
          .map(Number);
        return bounds && expected.every((n, i) => Math.abs(n - bounds[i]) < 1e-7);
      },
      initialCamera,
      { timeout: 5000 },
    );
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const restored = (await camera()).split(' ').map(Number);
    console.log(how, 'camera', initialCamera, 'returned to', restored);
    assert(
      initialCamera.every((n, i) => Math.abs(n - restored[i]) < 1e-7),
      'Lost the zoom or position after ' + how,
    );
  };
  return checkReturn;
}

async function checkAcrossSleeves({ page, studio, press, action, records, shot, camera, touch }) {
  if (process.argv.includes('--primary-targets')) {
    const saved = await records();
    await action('FIT');
    await action('SELECT');
    await action('Select L X');
    await action('POINTS · 1');
    const target = studio.locator('[data-batch-targets="SL_R"]');
    const options = studio.locator('[data-batch-picker="SL_R"]');
    const at = async (id) => {
      const { x, y, hit } = await target.evaluate((g, id) => {
        const row = window.gradeFrame.sleeveCut().find((r) => r.size === 'L');
        const pos = row.outline[row.ids.find(([code]) => code === id)[1]];
        const { x, y } = new DOMPoint(pos.x, -pos.y).matrixTransform(g.getScreenCTM());
        return { x, y, hit: g.contains(document.elementFromPoint(x, y)) };
      }, id);
      assert(hit, 'Target outside grade canvas ' + id + ' at ' + x + ', ' + y);
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const centres = studio.locator('[data-grade-overlay="sheet"] [data-grade-selected]');
    const sourcePanels = async () => [
      await studio.getAttribute('data-lens'),
      await studio.getAttribute('data-rules'),
    ];
    assert.deepEqual(await sourcePanels(), ['true', 'true']);
    await at('P481');
    assert.equal(await centres.count(), 1);
    const initial = await camera();
    await at('P3');
    const choice = options.locator('[data-batch-option="P4"]');
    await choice.waitFor({ timeout: 5000 });
    await page.waitForFunction(
      (old) =>
        document.querySelector('svg[data-sheet-viewport]')?.getAttribute('data-sheet-camera') !==
        old,
      initial,
      { timeout: 5000 },
    );
    const location = await target.locator('[data-batch-nearby="P4"]').boundingBox();
    const area = await page.locator('svg[data-sheet-viewport]').first().boundingBox();
    assert(location && area);
    assert(Math.abs(location.x - area.x - area.width / 2) < area.width * 0.25);
    assert(Math.abs(location.y - area.y - area.height / 2) < area.height * 0.25);
    assert.deepEqual(await sourcePanels(), ['false', 'false']);
    await shot('target-rotated');
    await press(choice);
    await page.waitForFunction(
      (old) => {
        const next = document
          .querySelector('svg[data-sheet-viewport]')
          ?.getAttribute('data-sheet-camera')
          .split(' ')
          .map(Number);
        return old
          .split(' ')
          .map(Number)
          .every((n, i) => Math.abs(n - next[i]) < 1e-6);
      },
      initial,
      { timeout: 5000 },
    );
    assert.equal(await centres.count(), 2);
    assert.deepEqual(await sourcePanels(), ['true', 'true']);
    await press(options.locator('[data-batch-option="P4"]'));
    assert.equal(await centres.count(), 1);
    await action('ALL POINTS');
    assert.equal(await options.locator('[data-batch-option]').count(), 482);
    await press(options.locator('[data-batch-option="P1"]'));
    await studio.getByLabel('Batch operation').selectOption('add');
    await studio.getByLabel('Batch value').fill('0.5');
    await action('PREVIEW');
    await studio
      .getByText('Reset Stack to edit this anchor.', { exact: false })
      .first()
      .waitFor({ timeout: 5000 });
    await action('CANCEL');
    assert.deepEqual(await records(), saved);
    console.log(
      'Rotated primary, Stack focus, retained P481, extra point P4, full list, protected P1 and cancel passed',
    );
    return;
  }
  const checkReturn = await zoomGradeOrigin({ page, action, camera, touch });
  const isolation = await studio.getAttribute('data-isolate');
  const snapshot = () =>
    page.evaluate(() => ['SL_R', 'SL_L'].map((id) => window.gradeFrame.sleeveCut(id)));
  const before = await snapshot(),
    saved = await records();
  const sizes = () => press(studio.getByRole('button', { name: /^SIZES ·/ }));
  await sizes();
  await action('Hide XL');
  await sizes();
  const secondary = studio.locator('[data-grade-destination="SL_L"]');
  let firstPick = true;
  const pickOnCut = async () => {
    const target = studio.locator('[data-batch-targets="SL_L"]');
    const selected = secondary.locator('[data-batch-chosen="P481"]');
    const footer = studio.locator('[data-batch-picker="SL_L"]');
    const lookup = studio.getByLabel('Find point', { exact: true });
    const key = (id) => footer.locator('[data-batch-option="' + id + '"]');
    await target.waitFor({ state: 'attached', timeout: 7000 });
    assert.equal(await studio.locator('.grade-matrix').count(), 0);
    assert.equal(await studio.locator('[data-grade-overlay="sheet"]').count(), 0);
    assert.equal(
      await secondary.locator('[data-grade-layer="grain"][data-grade-art-size="L"]').count(),
      1,
    );
    assert.equal(
      await secondary.locator('[data-grade-layer="sewing"][data-grade-art-size="L"]').count(),
      1,
    );
    assert(
      (await secondary.locator('[data-grade-layer="notches"][data-grade-art-size="L"]').count()) >=
        2,
    );
    assert.equal(
      await studio.locator('[data-cad-zero-connect-piece="SL_L"]').first().isVisible(),
      false,
    );
    const clickAt = async (id, next) => {
      const row = before[1].find((r) => r.size === 'L');
      const coord = (id) => row.outline[row.ids.find(([k]) => k === id)[1]];
      const a = coord(id),
        b = coord(next ?? id);
      const at = await target.evaluate(
        (g, p) => {
          const { x, y } = new DOMPoint(p.x, -p.y).matrixTransform(g.getScreenCTM());
          const el = document.elementFromPoint(x, y);
          return {
            x,
            y,
            hit: g.contains(el),
            node: el?.tagName,
            outer: el?.parentElement?.tagName,
          };
        },
        { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      );
      console.log('Batch tap', id, next, at);
      assert(at.hit, JSON.stringify(at));
      if (touch) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
    };
    const waitChosen = () => selected.waitFor({ state: 'attached', timeout: 6000 });
    assert.equal(await footer.getByRole('button').count(), 1);
    await lookup.fill('481');
    assert.equal(await key('P481').count(), 1);
    if (!touch) await key('P481').hover();
    else await key('P481').focus();
    await target
      .locator('[data-batch-locate="P481"]')
      .waitFor({ state: 'attached', timeout: 5000 });
    await shot('target-find');
    await press(key('P481'));
    await waitChosen();
    await clickAt('P481');
    await selected.waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await studio.getByRole('button', { name: 'POINTS · 1', exact: true }).count(), 1);
    const fullWidth = Number((await camera()).split(' ')[2]);
    const waitWidth = async (near) =>
      page.waitForFunction(
        ({ fullWidth, near }) => {
          const current = Number(
            document
              .querySelector('svg[data-sheet-viewport]')
              ?.getAttribute('data-sheet-camera')
              ?.split(' ')[2],
          );
          return near ? current < fullWidth * 0.5 : Math.abs(current - fullWidth) < 1e-6;
        },
        { fullWidth, near },
        { timeout: 5000 },
      );
    await clickAt('P3', 'P4');
    await key('P3').waitFor({ timeout: 5000 });
    await waitWidth(true);
    assert((await target.locator('[data-batch-nearby]').count()) >= 2);
    await target.locator('[data-batch-origin]').waitFor({ state: 'attached', timeout: 3000 });
    const options = footer.locator('[data-batch-option]');
    const distances = await options.evaluateAll((items) =>
      items.map((el) => {
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.right - 2, box.top + box.height / 2);
        if (!el.contains(hit)) throw new Error('Partly hidden candidate ' + el.textContent);
        return Number(el.querySelector('strong').textContent);
      }),
    );
    assert(distances.every((mm, i) => Number.isFinite(mm) && (!i || mm >= distances[i - 1])));
    assert.equal(await key('P3').locator('strong').textContent(), '12.29');
    assert.equal(await key('P4').locator('strong').textContent(), '12.33');
    console.log(
      'Distances from corner',
      await footer.locator('[data-batch-option]').allTextContents(),
    );
    console.log('Zoom at candidates', fullWidth, await camera());
    await press(footer.getByRole('button', { name: '‹ BACK', exact: true }));
    await waitWidth(false);
    assert.equal(await secondary.locator('[data-batch-chosen]').count(), 0);
    await clickAt('P3', 'P4');
    await waitWidth(true);
    assert.equal(await key('P4').count(), 1);
    assert.equal(await secondary.locator('[data-batch-chosen]').count(), 0);
    await shot('target-nearby');
    await press(key('P4'));
    await secondary
      .locator('[data-batch-chosen="P4"]')
      .waitFor({ state: 'attached', timeout: 5000 });
    await waitWidth(false);
    await press(key('P4'));
    await clickAt('P481');
    await waitChosen();
    await shot('target-chosen');
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records(), saved);
    console.log('Search, pinpoint, remove, nearby candidates and direct pick passed');
  };
  const start = async () => {
    await action('SELECT');
    await action('Select L X');
    await action('Select XL X');
    await action('POINTS · 1');
    await studio.getByLabel('Target piece').selectOption('SL_L');
    if (firstPick && process.argv.includes('--panel-targets')) {
      firstPick = false;
      await pickOnCut();
    } else {
      await studio.getByLabel('Find point', { exact: true }).fill('481');
      await press(
        studio.locator('.grade-footer').getByRole('button', { name: 'P481', exact: true }),
      );
    }
    await studio.getByLabel('Batch operation').selectOption('add');
    await studio.getByLabel('Batch value').fill('0,5');
  };
  const preview = async () => {
    await action('PREVIEW');
    const info = studio.locator('[data-grade-review="SL_L"]');
    await info.waitFor({ timeout: 5000 });
    console.log('Other sleeve', await info.innerText());
    assert.match(
      await studio.locator('[data-grade-review="SL_R"]').innerText(),
      /L, XL \(hidden\) · Right sleeve · P481 · RIGHT 0\.5 mm · Exception to rule 2228/,
    );
    assert.match(
      await info.innerText(),
      /L, XL \(hidden\) · Left sleeve · P481 · RIGHT 0\.5 mm · Exception to rule 113/,
    );
    assert.equal(await studio.getAttribute('data-isolate'), 'pair');
    assert.equal(
      await studio.locator('[data-cad-zero-connect-piece="FP_R"]').first().isVisible(),
      false,
    );
    await action('FIT SELECTION');
    const fit = studio.locator('[data-grade-overview] button');
    const box = await fit.boundingBox();
    const caption = await studio
      .locator('[data-grade-overlay="sheet"] [data-grade-caption="L"]')
      .boundingBox();
    const anchor = await studio
      .locator('[data-grade-overlay="sheet"] [data-grade-label="P1"]')
      .boundingBox();
    assert(box && caption && anchor);
    for (const rect of [caption, anchor])
      assert(box.y + box.height <= rect.y, 'Fit control must clear labels');
    if (!touch) await fit.hover();
    const ink = await fit.evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(el).backgroundColor,
    ]);
    console.log('Fit selection colors', ink);
    assert.notEqual(ink[0], ink[1]);
    await shot('across-review');
    assert.equal(await secondary.locator('[data-grade-proposed="XL"]').count(), 0);
    await secondary
      .locator('[data-grade-proposed="L"]')
      .first()
      .waitFor({ state: 'visible', timeout: 5000 });
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records(), saved);
  };
  await start();
  await preview();
  await action('BACK');
  await checkReturn('Back');
  assert.equal(await studio.getAttribute('data-isolate'), isolation);
  await action('FIT SELECTION');
  await action('CANCEL');
  await checkReturn('Cancel');
  assert.equal(await studio.getAttribute('data-isolate'), isolation);
  assert.deepEqual(await snapshot(), before);
  await start();
  await preview();
  await action('APPLY');
  await checkReturn('Apply');
  assert.equal(await studio.getAttribute('data-isolate'), isolation);
  const updated = await snapshot();
  for (const [i, piece] of updated.entries()) {
    for (const row of piece) {
      const old = before[i].find((item) => item.size === row.size);
      if (!['L', 'XL'].includes(row.size)) {
        assert.deepEqual(row, old);
        continue;
      }
      const index = old.ids.find(([id]) => id === 'P481')[1];
      assert(Math.abs(row.outline[index].x - old.outline[index].x - 0.5) < 1e-7);
      assert.equal(row.outline[index].y, old.outline[index].y);
    }
  }
  await action('Undo grading');
  assert.deepEqual(await snapshot(), before);
  await action('Redo grading');
  assert.deepEqual(await snapshot(), updated);
  console.log(
    'Both sleeves L and hidden XL moved 0.5 mm in X. Camera, isolation and history restored.',
  );
}

async function checkSharedSleeves({
  page,
  studio,
  press,
  action,
  records,
  shot,
  piece,
  camera,
  touch,
}) {
  const left = await page.evaluate(() => window.gradeFrame.sleeveCut('SL_L'));
  const at = (size, id) => {
    const r = left.find((item) => item.size === size);
    return r.outline[r.ids.find((pair) => pair[0] === id)[1]];
  };
  const dest = 'P481';
  assert.equal(at('L', dest).x - at('M', dest).x, -5);
  const open = () => action('Rule library');
  const library = studio.locator('[data-grade-library]');
  const field = (id, size, axis) =>
    studio.getByLabel(id + ' ' + size + ' ' + axis + ' base mm', { exact: true });
  const choose = async (id, point) => {
    await piece.selectOption(id);
    await editGrade(studio, press);
    if (!(await studio.locator('.grade-matrix').isVisible())) await action('RULES');
    if (!(await field(point, 'L', 'X').count())) {
      await press(studio.locator('.grade-focus'));
      await action(point);
    }
    await field(point, 'L', 'X').waitFor({ timeout: 5000 });
  };
  const write = async (input, n) => {
    await input.fill(String(n));
    await input.press('Enter');
    if (await studio.locator('[data-grade-point-review]').count()) await action('APPLY');
    assert.equal(Number(await input.inputValue()), n);
  };
  await open();
  await action('NEW RULE');
  await library.getByLabel('Rule name').fill('Sleeve width');
  await library.getByLabel('Garment type').fill('Shirt');
  await action('SAVE & LINK');
  await choose('SL_L', dest);
  await open();
  await press(library.getByRole('button', { name: /Shirt.*Sleeve width/ }));
  await action('LINK ' + dest);
  await action('APPLY RULE');
  assert.equal(Number(await field(dest, 'L', 'X').inputValue()), -7.3);
  console.log('Linked both sleeves at P481, left L changed from -5 to -7.3 mm');
  await write(field(dest, 'S', 'Y'), -0.5);
  const locked = process.argv.includes('--shared-lock');
  const sizes = () => press(studio.getByRole('button', { name: /^SIZES ·/ }));
  if (locked) {
    await sizes();
    await action('Lock XL');
    await sizes();
  }
  await choose('SL_R', 'P481');
  await write(field('P481', 'S', 'Y'), -1);
  await write(field('P481', 'XL', 'X'), -14.4);
  await write(field('P481', 'L', 'X'), -6.8);
  await open();
  await action('VERSION FROM P481');
  await action('SAVE VERSION');
  await sizes();
  await action('Hide XL');
  await sizes();
  const checkReturn = await zoomGradeOrigin({ page, action, camera, touch });
  const snapshot = () =>
    page.evaluate(() => ['SL_R', 'SL_L'].map((id) => window.gradeFrame.sleeveCut(id)));
  const before = await snapshot(),
    saved = await records();
  if (process.argv.includes('--compare-versions')) {
    const initialCamera = await camera();
    await open();
    const version = library.getByLabel('Rule version', { exact: true });
    assert.equal(await version.inputValue(), '1');
    await action('BACK');
    const filter = library.getByLabel('Filter grading rules');
    await filter.fill('sleeve');
    await press(library.getByRole('button', { name: /Shirt.*Sleeve width/ }));
    assert.equal(await version.inputValue(), '2');
    await action('COMPARE');
    const compare = library.locator('[data-rule-versions]');
    const from = compare.getByLabel('From version');
    const to = compare.getByLabel('To version');
    const change = (size) => compare.locator('[data-version-size="' + size + '"]');
    assert.equal(await from.inputValue(), '1');
    assert.equal(await to.inputValue(), '2');
    assert.equal(await change('XS').count(), 0);
    assert.match(await change('L').innerText(), /RIGHT 0.5 mm/);
    assert.match(await change('XL').innerText(), /RIGHT 0.2 mm/);
    assert.match(await change('S').innerText(), /DOWN 1 mm/);
    assert.equal(await studio.getByRole('button', { name: 'APPLY RULE' }).count(), 0);
    const fits = async () => {
      const clips = await compare.evaluate((el) =>
        [el, ...el.querySelectorAll('button,select,table,td,th')]
          .filter((n) => n.scrollWidth > n.clientWidth + 1)
          .map((n) => n.tagName + ':' + n.innerText.slice(0, 40)),
      );
      assert.deepEqual(clips, []);
    };
    await fits();
    await shot('version-shifts');
    await from.selectOption('2');
    assert.equal(await to.inputValue(), '1');
    assert.match(await change('L').innerText(), /LEFT 0.5 mm/);
    await to.selectOption('2');
    assert.equal(await from.inputValue(), '1');
    await press(compare.getByRole('button', { name: 'X/Y' }));
    assert.match(await change('L').innerText(), /-7.3 \/ 0[\s\S]*-6.8 \/ 0/);
    await fits();
    await shot('version-xy');
    await action('BACK');
    assert.equal(await version.inputValue(), '2');
    await action('BACK');
    assert.equal(await filter.inputValue(), 'sleeve');
    await action('CLOSE');
    assert.equal(await camera(), initialCamera);
    await press(studio.locator('.grade-scope'));
    await press(studio.getByRole('radio', { name: 'VIEW', exact: true }));
    await open();
    assert.match(await studio.locator('.grade-footer').innerText(), /VIEW/);
    assert.equal(
      await library.getByRole('button', { name: /VERSION FROM|DETACH|REVIEW/ }).count(),
      0,
    );
    await action('COMPARE');
    assert.equal(await from.inputValue(), '1');
    assert.equal(await to.inputValue(), '2');
    assert.match(await change('S').innerText(), /DOWN 1 mm/);
    assert.equal(await studio.getByRole('button', { name: 'APPLY RULE' }).count(), 0);
    await fits();
    await shot('version-view');
    await action('BACK');
    assert.equal(await version.inputValue(), '1');
    await action('CLOSE');
    await editGrade(studio, press);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records(), saved);
    console.log(
      'Saved v1 vs v2, hidden XL, local exception, reverse, X/Y, Back, filter, read-only View and unchanged camera and project passed',
    );
  }
  const review = async () => {
    await open();
    await library.getByLabel('Rule version').selectOption('2');
    await action('REVIEW ALL · 2');
    console.log('Sleeve review', await library.innerText());
    assert.match(await library.innerText(), /Right sleeve.*P481[\s\S]*Left sleeve.*P481/);
    assert.match(await library.locator('[data-rule-size="XL"]').innerText(), /hidden/);
    assert.equal(
      (await library.locator('[data-rule-size="XL"]').innerText()).includes('Locked'),
      locked,
    );
    assert.match(await studio.locator('.grade-title > span').innerText(), /Left sleeve/);
    assert.equal(await studio.locator('.grade-lens').isVisible(), false);
    await shot('shared-rules');
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records(), saved);
    const fit = studio.getByRole('button', { name: 'FIT SELECTION', exact: true });
    assert(await fit.isVisible(), 'Other sleeve must have a visible Fit selection');
    const partner = studio.locator('[data-grade-destination="SL_L"]');
    const line = partner.locator('[data-grade-proposed="L"]').first();
    await line.waitFor({ state: 'visible', timeout: 4500 });
    const inCanvas = async () =>
      page.waitForFunction(
        () => {
          const el = document.querySelector(
            '[data-grade-destination="SL_L"] [data-grade-proposed="L"]',
          );
          if (!el) return false;
          const box = el.getBoundingClientRect(),
            surface = el.ownerSVGElement.getBoundingClientRect();
          return (
            box.width > 100 &&
            box.height > 60 &&
            box.left >= surface.left - 1 &&
            box.right <= surface.right + 1 &&
            box.top >= surface.top - 1 &&
            box.bottom <= surface.bottom + 1 &&
            Number(getComputedStyle(el).opacity) > 0
          );
        },
        null,
        { timeout: 5000 },
      );
    await inCanvas();
    await press(fit);
    await inCanvas();
    assert.equal(await partner.locator('[data-grade-proposed="XL"]').count(), 0);
    assert.equal(await partner.locator('[data-grade-proposed="S"]').count(), 0);
    const local = library.locator('[data-rule-size="S"]');
    await press(local.getByText('USE RULE', { exact: true }));
    await partner
      .locator('[data-grade-proposed="S"]')
      .first()
      .waitFor({ state: 'visible', timeout: 4000 });
    await press(local.getByText('KEEP LOCAL', { exact: true }));
    assert.equal(await partner.locator('[data-grade-proposed="S"]').count(), 0);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await records(), saved);
    await shot('shared-fit');
    return line.getAttribute('points');
  };
  await review();
  await action('CANCEL');
  await checkReturn('Cancel');
  assert.match(await studio.locator('.grade-title > span').innerText(), /Right sleeve/);
  assert.equal(await studio.locator('.grade-lens').isVisible(), true);
  assert.equal(await studio.locator('[data-grade-proposed]').count(), 0);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await records(), saved);
  const proposed = await review();
  await action('APPLY RULE');
  await checkReturn('Apply');
  const updated = await snapshot();
  assert.deepEqual(updated[0], before[0]);
  assert.notDeepEqual(updated[1], before[1]);
  const sizeRow = (cut, size) => cut[1].find((r) => r.size === size).outline;
  assert.equal(
    sizeRow(updated, 'L')
      .map((p) => p.x + ',' + -p.y)
      .join(' '),
    proposed,
  );
  for (const size of ['XS', 'S', 'M', ...(locked ? ['XL'] : [])])
    assert.deepEqual(sizeRow(updated, size), sizeRow(before, size));
  await action('Undo grading');
  assert.deepEqual(await snapshot(), before);
  await action('Redo grading');
  assert.deepEqual(await snapshot(), updated);
  await choose('SL_L', dest);
  assert.equal(Number(await field(dest, 'S', 'Y').inputValue()), -0.5);
  assert.equal(Number(await field(dest, 'L', 'X').inputValue()), -6.8);
  if (!locked) assert.equal(Number(await field(dest, 'XL', 'X').inputValue()), -14.4);
  console.log(
    'Right sleeve unchanged, local S kept, L matches preview, hidden XL',
    locked ? 'locked and unchanged' : 'updated',
    'one Undo and Redo.',
  );
}

async function checkPanelPaste({ page, studio, press, action, records, touch, shot, piece }) {
  const field = (size, axis) =>
    studio.getByLabel('P481 ' + size + ' ' + axis + ' base mm', { exact: true });
  const sizes = () => press(studio.getByRole('button', { name: /^SIZES ·/ }));
  const initial = () => page.evaluate(() => window.gradeFrame.sleeveCut());
  const cut = await initial();
  const selection = studio.getByLabel('Paste grade values');
  const values = () =>
    Promise.all(
      ['XS', 'S', 'M', 'L', 'XL'].map(async (size) => [
        Number(await field(size, 'X').inputValue()),
        Number(await field(size, 'Y').inputValue()),
      ]),
    );
  const original = await values();
  console.log('Initial sleeve deltas', original);
  const cells = '\t−0,5\n0\t\n0\t\n−14,8\t0,2';
  const expected = original.map((row) => row.slice());
  expected[1][1] = -0.5;
  expected[3][0] = 0;
  expected[4] = [-14.8, 0.2];
  await sizes();
  await action('Hide XL');
  await action('Lock XL');
  await sizes();
  assert(await field('XL', 'X').isDisabled());
  const hidden = () =>
    studio.locator('[data-grade-overlay="sheet"] [data-grade-size="XL"]').count();
  assert.equal(await hidden(), 0);
  const paste = async () => {
    if (touch) {
      await action('SELECT');
      await studio.getByLabel('Batch operation').selectOption('paste');
      await action('Select S X');
      await selection.fill(cells);
    } else {
      await field('S', 'X').focus();
      await field('S', 'X').evaluate((input, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        input.dispatchEvent(
          new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
        );
      }, cells);
    }
    assert.equal(await selection.inputValue({ timeout: 5000 }), cells);
  };
  const locked = await records();
  await paste();
  await action('PREVIEW');
  await studio.getByText('Locked sizes: XL', { exact: true }).waitFor({ timeout: 5000 });
  assert.deepEqual(await records(), locked);
  assert.deepEqual(await initial(), cut);
  await action('CANCEL');
  await sizes();
  await action('Unlock XL');
  await sizes();
  const before = await records();
  console.log('Hidden locked XL blocked the entire paste');
  await paste();
  for (const [text, reason] of [
    ['1\n2', /base row/],
    [cells + '\n2', /exceeds/],
    ['\t\n\t', /Select points/],
  ]) {
    await selection.fill(text);
    await action('PREVIEW');
    await studio.getByText(reason).waitFor({ timeout: 5000 });
    assert.deepEqual(await records(), before);
  }
  await selection.fill(cells);
  const preview = async () => {
    await action('PREVIEW');
    const summary = studio.locator('.grade-footer [data-fitting]');
    await summary.waitFor({ timeout: 5000 });
    const text = await summary.innerText();
    console.log('Paste preview', text);
    assert.match(text, /XL \(hidden\)/i);
    assert.match(text, /Right sleeve/);
    assert.match(text, /2228/);
    assert.deepEqual(await values(), expected);
    assert.equal(await hidden(), 0);
    assert.deepEqual(await records(), before);
    assert.deepEqual(await initial(), cut);
  };
  await preview();
  const changes = studio.locator('input[data-grade-changed]');
  assert.deepEqual(
    await changes.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('aria-label'))),
    ['P481 S Y base mm', 'P481 L X base mm', 'P481 XL X base mm', 'P481 XL Y base mm'],
  );
  const reading = studio.locator('[data-grade-reading]');
  const inspect = field('L', 'X');
  if (touch) await inspect.tap();
  else await inspect.hover();
  await reading.waitFor({ timeout: 4000 });
  assert.match(
    (await reading.innerText()).replace(/\s+/g, ' '),
    /L · X\s*Before\s*-7\.3 mm\s*After\s*0 mm/,
  );
  assert.equal(await studio.locator('.grade-keypad').count(), 0);
  assert.equal(await inspect.evaluate((n) => n.readOnly), true);
  assert.deepEqual(await records(), before);
  await shot('paste-preview');
  await field('XL', 'X').focus();
  assert.match(
    (await reading.innerText()).replace(/\s+/g, ' '),
    /XL · X\s*Before\s*-14\.6 mm\s*After\s*-14\.8 mm/,
  );
  await action('BACK');
  assert.equal(await selection.inputValue(), cells);
  await preview();
  await field('XL', 'Y').focus();
  await page.keyboard.press('Escape');
  assert.deepEqual(await values(), original);
  assert.deepEqual(await records(), before);
  await paste();
  await preview();
  await action('APPLY');
  assert.deepEqual(await values(), expected);
  const saved = await records();
  assert.notDeepEqual(saved, before);
  await action('Undo grading');
  assert.deepEqual(await records(), before);
  assert.deepEqual(await initial(), cut);
  await action('Redo grading');
  assert.deepEqual(await records(), saved);
  await piece.selectOption('SL_L');
  await editGrade(studio, press);
  await action('SELECT');
  assert.equal(await studio.getByLabel('Batch operation').inputValue(), 'set');
  assert.equal(await studio.locator('[aria-label^="Select "][aria-pressed=true]').count(), 0);
  assert.equal(await studio.getByLabel('Batch value').inputValue(), '');
  await action('CANCEL');
  console.log('Skip, base, 0, hidden XL, Back, cancel, grouped history and new piece passed');
}

async function checkPenInterruptions({ page, studio, field, action, records }) {
  const session = await page.context().newCDPSession(page);
  const initial = await records();
  const review = studio.locator('[data-grade-point-review]');
  const original = await field.inputValue();
  const pen = async (type, x, y) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      pointerType: 'pen',
      button: type === 'mouseMoved' ? 'none' : 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  for (const surface of ['sheet', 'lens']) {
    const node = studio.locator('[data-grade-overlay="' + surface + '"] [data-grade-point="P481"]');
    for (const end of ['palm', 'release', 'capture', 'blur', 'escape', 'pressed', 'returned']) {
      const { x, y } = await node.evaluate((el) => {
        const m = el.getScreenCTM();
        el.addEventListener(
          'pointerdown',
          (e) => {
            window.lastPen = [e.pointerType, e.pointerId];
          },
          { once: true, capture: true },
        );
        return { x: m.e, y: m.f };
      });
      await pen('mousePressed', x, y);
      if (end === 'pressed' || end === 'returned') {
        if (end === 'returned') {
          await pen('mouseMoved', x + 16, y);
          await frame();
          assert.notEqual(await field.inputValue(), original);
          await pen('mouseMoved', x + 1, y);
        }
        await frame();
        assert.equal(await field.inputValue(), original);
        await page.keyboard.press('Escape');
        await pen('mouseReleased', x + 16, y);
        await frame();
        assert(await studio.isVisible(), 'Escape closed grading during ' + surface + ' ' + end);
        assert.equal(await review.count(), 0);
        assert.equal(await field.inputValue(), original);
        assert.deepEqual(await records(), initial);
        console.log(surface, 'pen and', end, 'passed');
        continue;
      }
      await pen('mouseMoved', x + 16, y);
      await frame();
      const [type, id] = await page.evaluate(() => window.lastPen);
      assert.equal(type, 'pen');
      const value = await field.inputValue();
      assert.notEqual(value, original);
      assert(await node.evaluate((el, p) => el.hasPointerCapture(p), id));
      const simultaneous = end === 'palm' || end === 'release';
      if (simultaneous) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: x + 16, y, id: 1 }],
        });
        await session.send('Input.dispatchTouchEvent', {
          type: end === 'palm' ? 'touchCancel' : 'touchEnd',
          touchPoints: [],
        });
        await frame();
        assert.equal(
          await field.inputValue(),
          value,
          'Ignoring an unrelated palm contact must preserve the pen draft',
        );
      } else if (end === 'capture') {
        await node.evaluate((el, p) => el.releasePointerCapture(p), id);
        await pen('mouseMoved', x + 17, y);
      } else if (end === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      else await page.keyboard.press('Escape');
      await pen('mouseReleased', x + 16, y);
      await frame();
      if (simultaneous) {
        await review.waitFor({ timeout: 4000 });
        await action('CANCEL');
      }
      assert.equal(await review.count(), 0);
      assert.equal(await field.inputValue(), original);
      assert.deepEqual(await records(), initial);
      console.log(surface, 'pen and', end, 'passed');
    }
  }
  await session.detach();
}

async function checkPanelKeys({ page, studio, action, records, touch, shot }) {
  const field = (size, axis) =>
    studio.getByLabel('P481 ' + size + ' ' + axis + ' base mm', { exact: true });
  const small = field('S', 'Y'),
    large = field('L', 'X');
  const review = studio.locator('[data-grade-point-review]');
  const pad = studio.getByLabel('Grade value in millimetres');
  const focused = async (target) => {
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const active = await page.evaluate(
      () => document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName,
    );
    console.log('Keyboard focus', active);
    assert.equal(active, await target.getAttribute('aria-label'));
    assert(await target.evaluate((n) => n === document.activeElement));
  };
  const initial = await records();
  const value = await small.inputValue();
  assert(await field('M', 'X').isDisabled());
  assert(await field('M', 'Y').isDisabled());
  await small.press('Tab');
  await focused(large);
  await page.keyboard.press('Shift+Tab');
  await focused(small);
  const sleeve = () =>
    studio.locator('[data-grade-overlay="sheet"] [data-grade-size="S"]').getAttribute('points');
  const original = await sleeve();
  await small.fill('-0,5');
  const draft = await sleeve();
  assert.notEqual(draft, original);
  await small.fill('-0,');
  await page.keyboard.press('Tab');
  await focused(small);
  assert.equal(await small.inputValue(), '-0,');
  assert.equal(await sleeve(), draft);
  await page.keyboard.press('Escape');
  assert.equal(await small.inputValue(), value);
  assert.equal(await sleeve(), original);
  assert.deepEqual(await records(), initial);
  console.log(
    'Base skipped in both directions. Incomplete decimal retains last valid preview and cancels.',
  );
  for (const confirm of [false, true]) {
    if (touch) await small.tap();
    const input = touch ? pad : small;
    await input.fill('-0,5');
    await input.press('Tab');
    await review.waitFor({ timeout: 4000 });
    assert.deepEqual(await records(), initial);
    assert(
      await review.evaluate(
        (el) => document.activeElement?.contains(el) && document.activeElement !== document.body,
      ),
    );
    if (!confirm) await page.keyboard.press('Escape');
    else if (!touch) {
      for (const text of ['CANCEL', 'APPLY']) {
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.innerText), text);
      }
      await page.keyboard.press('Enter');
    } else await action('APPLY');
    await review.waitFor({ state: 'hidden', timeout: 4000 });
    await focused(confirm ? large : small);
    if (!confirm) assert.deepEqual(await records(), initial);
  }
  assert.equal(Number(await small.inputValue()), -0.5);
  const after = await records();
  assert.notDeepEqual(after, initial);
  await shot('keyboard-tab');
  await large.fill('-6,8');
  await large.press('Shift+Tab');
  await review.waitFor({ timeout: 4000 });
  await action('APPLY');
  await focused(small);
  assert.equal(Number(await large.inputValue()), -6.8);
  const second = await records();
  await small.fill('-0,6');
  await small.press('Enter');
  await focused(small);
  assert.equal(Number(await small.inputValue()), -0.6);
  const third = await records();
  assert.notDeepEqual(third, second);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await records(), second);
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await records(), third);
  await small.fill('-0,7');
  await small.press('Tab');
  await focused(large);
  assert.equal(Number(await small.inputValue()), -0.7);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await records(), third);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await records(), second);
  console.log('Local override Enter, Tab, Ctrl+Z and redo do not double commit on blur');
  await action('Undo grading');
  assert.deepEqual(await records(), after);
  await action('Undo grading');
  assert.deepEqual(await records(), initial);
  console.log('Forward, backward and canceled RUL confirmations restore focus. One undo per edit.');
}

async function checkPanelMotion({ page, studio, action, press, touch, degrees, shot }) {
  const cdp =
    touch && !process.argv.includes('--webkit') ? await page.context().newCDPSession(page) : null;
  const read = () => page.evaluate(() => window.gradeFrame.sleeveCut());
  const original = await read();
  const row = (size) => original.find((r) => r.size === size);
  const at = (r, id) => r.outline[r.ids.find((pair) => pair[0] === id)[1]];
  const angle = (r) => Math.atan2(at(r, 'P100').y - at(r, 'P1').y, at(r, 'P100').x - at(r, 'P1').x);
  const alpha = angle(row('M')) - angle(row('L'));
  console.log('Sleeve rotation and Stack in degrees', degrees, (alpha * 180) / Math.PI);
  assert(Math.abs(Math.sin(alpha)) > 1e-5);
  const select = async (id) => {
    if ((await studio.locator('.grade-focus').getAttribute('aria-label')) === 'Point ' + id) return;
    await press(studio.locator('.grade-focus'));
    await action(id);
  };
  const field = (id, mode = 'base') =>
    studio.getByLabel(id + ' L X ' + mode + ' mm', { exact: true });
  const drag = async (surface, id, z) => {
    const node = studio.locator(
      '[data-grade-overlay="' + surface + '"] [data-grade-point="' + id + '"]',
    );
    const start = await node.evaluate((el) => {
      const m = el.getScreenCTM();
      const sheet = document
        .querySelector(
          '[data-grade-overlay="sheet"] [data-grade-point="' + el.dataset.gradePoint + '"]',
        )
        .getScreenCTM();
      const out = {
        x: m.e,
        y: m.f,
        angle: Math.atan2(-m.b, m.a),
        scale: Math.hypot(m.a, m.b),
        sheetScale: Math.hypot(sheet.a, sheet.b),
        labelSlope: el.parentElement.querySelector('[data-grade-label]')?.getScreenCTM().b,
        hit: el === document.elementFromPoint(m.e, m.f),
      };
      window.observedMotion = [];
      for (const type of ['pointerdown', 'pointerup'])
        el.ownerDocument.addEventListener(
          type,
          (e) => window.observedMotion.push([e.clientX, e.clientY]),
          { capture: true, once: true },
        );
      return out;
    });
    const theta = alpha + (surface === 'lens' ? 0 : (degrees * Math.PI) / 180);
    console.log(surface, z, id, start);
    assert(start.hit);
    if (surface === 'lens') assert(Math.abs(start.scale / start.sheetScale - z) < 0.001);
    assert(Math.abs(start.labelSlope) < 1e-5);
    assert(Math.abs(Math.sin(theta - start.angle)) < 1e-5);
    const end = {
      x: start.x - 4 * start.scale * Math.cos(theta),
      y: start.y + 4 * start.scale * Math.sin(theta),
    };
    if (cdp) {
      for (const [type, pt] of [
        ['touchStart', start],
        ['touchMove', end],
        ['touchEnd', null],
      ])
        await cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: pt ? [{ id: 1, x: pt.x, y: pt.y }] : [],
        });
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 4 });
      await page.mouse.up();
    }
    const [[a, b], [x, y]] = await page.evaluate(() => window.observedMotion);
    const dx = ((x - a) * Math.cos(theta) - (y - b) * Math.sin(theta)) / start.scale;
    const dy = (-(x - a) * Math.sin(theta) - (y - b) * Math.cos(theta)) / start.scale;
    assert(Math.hypot(dx + 4, dy) <= Math.SQRT2 / start.scale + 0.001);
    return { dx, dy };
  };
  const review = studio.locator('[data-grade-point-review]');
  for (const id of ['P1', 'P100']) {
    await select(id);
    assert(await field(id).isDisabled());
    await studio.locator('.grade-focus').focus();
    await page.keyboard.press('ArrowLeft');
    await drag('lens', id, 4);
    await drag('sheet', id);
    if (await studio.getByText('Choose point', { exact: true }).isVisible()) await action(id);
    assert.equal(await review.count(), 0);
    assert.deepEqual(await read(), original);
    console.log('Protected', id);
  }
  await select('P481');
  const points = row('L').outline,
    origin = at(row('L'), 'P481');
  const distances = (outline) => {
    const pivot = points.indexOf(origin);
    return [-1, 1].map((sign) => {
      let total = 0,
        i = pivot;
      do {
        const next = (i + sign + outline.length) % outline.length;
        total += Math.hypot(outline[i].x - outline[next].x, outline[i].y - outline[next].y);
        i = next;
      } while (!row('L').ids.some((pair) => pair[1] === i));
      return total;
    });
  };
  const preciseX = origin.x - at(row('M'), 'P481').x;
  const verify = async (tag, { dx, dy } = { dx: -4, dy: 0 }) => {
    await review.waitFor({ timeout: 6000 });
    await action('APPLY');
    await review.waitFor({ state: 'hidden', timeout: 6000 });
    const rows = await read();
    for (const item of rows) if (item.size !== 'L') assert.deepEqual(item, row(item.size));
    const moved = rows.find((r) => r.size === 'L');
    const result = at(moved, 'P481');
    assert(Math.hypot(result.x - origin.x - dx, result.y - origin.y - dy) < 1e-6);
    const expected = points.map((p) => (p === origin ? { x: p.x + dx, y: p.y + dy } : p));
    const lengths = distances(moved.outline),
      reference = distances(expected);
    console.log(tag, 'local delta and adjacent lengths', dx, dy, lengths);
    for (let i = 0; i < 2; i++) assert(Math.abs(lengths[i] - reference[i]) < 1e-6);
    await action('Undo grading');
    assert.deepEqual(await read(), original);
  };
  for (const mode of ['base', 'step']) {
    if (mode === 'step') await press(studio.getByRole('radio', { name: 'STEP', exact: true }));
    const input = field('P481', mode);
    await input.fill((preciseX - 4).toFixed(10));
    await input.press('Enter');
    await verify(mode);
  }
  await press(studio.getByRole('radio', { name: 'FROM M', exact: true }));
  // Left/right inside the radio group switch modes. Return to the point first.
  await studio.locator('.grade-focus').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  await verify('four repeated arrows');
  for (const z of [0, 2, 4, 8]) {
    if (z) await action(z + '×');
    const motion = await drag(z ? 'lens' : 'sheet', 'P481', z);
    if (z === 8) await shot('motion-8');
    await verify(z ? z + '×' : 'sheet', motion);
  }
  await cdp?.detach();
}

async function editGrade(root, press) {
  const edit = root.getByRole('radio', { name: 'EDIT', exact: true });
  if (!(await edit.isVisible())) await press(root.locator('.grade-scope'));
  if (await edit.isVisible()) await press(edit);
  else assert.match(await root.locator('.grade-scope').getAttribute('aria-label'), /ONLY|OUTWARD/);
}
async function gradeCommand(root, press, name) {
  const button = (n) => root.getByRole('button', { name: n, exact: true });
  if (['2×', '4×', '8×'].includes(name))
    return root.getByLabel('Lens magnification').selectOption(name[0]);
  if (name === '+ POINT' && !(await button(name).count()))
    await press(root.locator('.grade-focus'));
  if (['LENGTHS', 'SELECT', 'BOTH'].includes(name) && !(await button(name).count()))
    await press(button('More tools'));
  if (
    ['TO LENS', 'MEASURES & FIT', '‹ LENGTHS'].includes(name) &&
    !(await button(name).count()) &&
    (await button('TOOLS +').count())
  )
    await press(button('TOOLS +'));
  return press(button(name));
}

async function checkRotation({ page, root, action, touch, useWebKit }) {
  const field = (id, axis) => root.getByLabel(id + ' L12 ' + axis + ' base mm', { exact: true });
  const write = async (id, axis, value) => {
    const el = field(id, axis);
    if (touch) {
      await el.tap();
      for (const key of String(value)) await action(key);
      await action('APPLY');
    } else {
      await el.fill(String(value));
      await el.press('Enter');
    }
    assert.equal(Number(await el.inputValue()), value);
  };
  const marker = (surface) =>
    root.locator('[data-grade-overlay="' + surface + '"] [data-grade-point="P1"]');
  const geometry = async () =>
    root.locator('[data-grade-overlay="sheet"] [data-grade-size="L12"]').getAttribute('points');
  const expectXY = async (x, y, epsilon = 0.005) => {
    const values = await Promise.all(
      ['X', 'Y'].map(async (a) => Number(await field('P1', a).inputValue())),
    );
    assert(
      Math.abs(values[0] - x) <= epsilon && Math.abs(values[1] - y) <= epsilon,
      'Expected ' + x + ',' + y + ' ± ' + epsilon + ', received ' + values,
    );
    return values;
  };
  await action('RESET');
  await action('Next point');
  await write('P2', 'X', 10);
  await write('P2', 'Y', 4);
  await action('Previous point');
  await action('Previous point');
  const unaligned = await geometry();
  for (const kind of ['X', 'Y', 'XY']) {
    await action('STACK');
    await action(kind);
    assert.equal(await geometry(), unaligned);
    await action('RESET');
  }
  await action('STACK');
  await action('TWO POINTS');
  await action('P2');
  await action('Next point');
  assert.equal(await geometry(), unaligned);
  await expectXY(2, 0);
  const stacked = Math.atan2(100, 120) - Math.atan2(104, 130);
  const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
  if (dir)
    await page.screenshot({
      path: join(dir, 'grading-rotated-' + (touch ? 'ipad' : 'desktop') + '.png'),
    });
  await write('P1', 'X', 5);
  await write('P1', 'Y', 4);
  const reference = await geometry();
  if (!touch) {
    await page.keyboard.press('Control+z');
    await expectXY(5, 0);
    await page.keyboard.press('Control+Shift+z');
    await expectXY(5, 4);
    console.log('Document history after Enter with focused input passed');
  }
  await write('P1', 'X', 2);
  await write('P1', 'Y', 0);
  assert.equal(await geometry(), unaligned);
  await action('4×');
  await page.evaluate(() => document.activeElement?.blur());
  for (const [key, n] of [
    ['ArrowRight', 3],
    ['ArrowUp', 4],
  ]) {
    for (let i = 0; i < n; i++) await page.keyboard.down(key);
    await page.keyboard.up(key);
  }
  await expectXY(5, 4);
  assert.equal(await geometry(), reference);
  await page.keyboard.press('Control+z');
  await expectXY(5, 0);
  await page.keyboard.press('Control+z');
  await expectXY(2, 0);
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('ArrowLeft');
  await expectXY(0, 0);
  await page.keyboard.press('Escape');
  await page.keyboard.up('ArrowLeft');
  await expectXY(2, 0);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expectXY(5, 4);
  console.log('Rotated 27.5°, nonzero two-point Stack, table and repeated arrow keys agree');
  await write('P1', 'X', 2);
  await write('P1', 'Y', 0);
  const cdp = touch && !useWebKit ? await page.context().newCDPSession(page) : undefined;
  for (const surface of ['sheet', 'lens']) {
    const at = await marker(surface).evaluate((el) => {
      const m = el.getScreenCTM();
      const hit = document.elementFromPoint(m.e, m.f);
      return {
        x: m.e,
        y: m.f,
        angle: Math.atan2(-m.b, m.a),
        scale: Math.hypot(m.a, m.b),
        hit: el === hit,
      };
    });
    console.log(surface, at);
    assert(at.hit, 'Active point should be reachable in ' + surface);
    const angle = (surface === 'sheet' ? (27.5 * Math.PI) / 180 : 0) + stacked;
    assert(Math.abs(at.angle - angle) < 1e-5, 'Wrong display rotation');
    if (surface === 'lens') assert.equal(at.scale.toFixed(2), '8.00');
    const end = {
      x: at.x + at.scale * (3 * Math.cos(angle) - 4 * Math.sin(angle)),
      y: at.y - at.scale * (3 * Math.sin(angle) + 4 * Math.cos(angle)),
    };
    if (cdp) {
      await marker(surface).evaluate((el) => {
        window.gradeTrace = [];
        const trace = (e) => window.gradeTrace.push(e.type);
        for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
          el.addEventListener(event, trace, { capture: true, once: true });
      });
      const event = (type, point) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: point ? [{ id: 1, x: point.x, y: point.y }] : [],
        });
      await event('touchStart', at);
      await event('touchMove', end);
      await event('touchEnd');
      const trace = await page.evaluate(() => window.gradeTrace);
      console.log(trace);
      assert.deepEqual(trace, ['pointerdown', 'pointermove', 'pointerup']);
    } else {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 4 });
      await page.mouse.up();
    }
    // Platform pointer events can round each endpoint to physical pixels.
    const values = await expectXY(5, 4, Math.SQRT2 / at.scale + 0.006);
    console.log(surface, cdp ? 'touch' : 'mouse', values);
    assert(
      !(await page.evaluate(() => document.activeElement?.hasAttribute('data-grade-axis'))),
      'Drawing takes focus from the previous numeric cell',
    );
    await page.keyboard.press('Control+z');
    await expectXY(2, 0);
    assert.equal(await geometry(), unaligned);
  }
  await action('RESET');
  assert.equal(await geometry(), unaligned);
  await cdp?.detach();
}

async function checkMirror({ page, root, action, touch, click }) {
  const piece = root.getByLabel('Graded piece');
  const edit = async (id) => {
    await piece.selectOption(id);
    await editGrade(root, click);
  };
  const sizes = () => click(root.getByRole('button', { name: /^SIZES ·/ }));
  const select = async (size) => {
    await sizes();
    await action(size);
    await sizes();
  };
  const input = (size) => root.getByLabel('P1 ' + size + ' X base mm', { exact: true });
  const attempt = async (value) => {
    if (touch) {
      await input('L').tap();
      await action(value);
      await action('PREVIEW');
    } else {
      await input('L').fill(value);
      await input('L').press('Enter');
    }
  };
  await edit('Right');
  await sizes();
  await action('Lock XL');
  await sizes();
  await edit('Left');
  await select('L');
  await action('Next point');
  await sizes();
  await action('Hide XL');
  await sizes();
  await action('ONLY L · XY');
  await click(root.getByRole('radio', { name: 'OUTWARD', exact: true }));
  await action('Close grading menu');
  await attempt('4');
  await root
    .getByRole('alert')
    .filter({ hasText: /Locked grade: Right \/ XL/ })
    .waitFor();
  const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
  if (dir)
    await page.screenshot({
      path: join(dir, 'grading-conflict-' + (touch ? 'ipad' : 'desktop') + '.png'),
    });
  await action('CANCEL');
  assert.equal(await input('L').inputValue(), '0');
  assert.equal(await input('XL').inputValue(), '0');
  await edit('Right');
  await sizes();
  await action('Unlock XL');
  await sizes();
  await edit('Left');
  await select('L');
  await action('Next point');
  await attempt('4');
  assert.match(await root.locator('.grade-footer').innerText(), /Left \+ Right/);
  await action('APPLY');
  assert.equal(await input('L').inputValue(), '+4');
  assert.equal(await input('XL').inputValue(), '0');
  await edit('Right');
  await select('L');
  for (let i = 0; i < 3 && !(await input('L').count()); i++) await action('Next point');
  assert.equal(await input('L').inputValue(), '-4');
  assert.equal(await input('XL').inputValue(), '0');
  await page.keyboard.press('Control+z');
  await edit('Left');
  await select('L');
  await action('Next point');
  assert.equal(await input('L').inputValue(), '0');
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await input('L').inputValue(), '+4');
  console.log(
    'Mirror lock on hidden XL blocked L+XL, independent L reflected, undo/redo across pieces passed',
    touch ? 'touch' : 'desktop',
  );
}

async function checkDraw(page) {
  const btn = (name) => page.getByRole('button', { name, exact: true });
  await btn('Shape').waitFor({ timeout: 120000 });
  await btn('Shape').click();
  await btn('Rectangle').click();
  const canvas = page.locator('[data-shape-tool="rectangle"] svg[data-sheet-viewport]').first();
  const box = await canvas.boundingBox();
  const x = box.x + box.width * 0.31,
    y = box.y + box.height * 0.32;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box.width * 0.26, y + box.height * 0.29, { steps: 10 });
  await page.mouse.up();
  const piece = page.locator('[data-cad-zero-connect-piece^="piece-"]').first();
  await piece.waitFor();
  console.log('Drew a new piece on the empty table');
  await page.keyboard.press('Escape');
  const root = page.locator('#lekalo-grade-studio');
  const action = (name) => gradeCommand(root, (el) => el.click(), name);
  await btn('Grading').click();
  await action('RULES');
  await editGrade(root, (el) => el.click());
  const sheet = root.locator('[data-grade-overlay="sheet"]');
  for (let i = 0; i < 4; i++) {
    await action('+ POINT');
    const vertex = sheet.locator('[data-grade-vertex]').nth(i);
    const p = await vertex.boundingBox();
    await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2);
    await sheet
      .locator('[data-grade-point="P' + (i + 1) + '"]')
      .first()
      .waitFor();
  }
  await action('SIZES · M');
  await root.getByLabel('Size order including base').fill('XS S M L XL');
  await action('SET SERIES');
  const field = (s) => root.getByLabel('P4 ' + s + ' X base mm', { exact: true });
  const set = async (size, n) => {
    await field(size).fill(n);
    await field(size).press('Enter');
  };
  await set('S', '-12');
  await set('L', '12');
  await set('XS', '-24');
  await set('XL', '24');
  const values = () =>
    Promise.all(['XS', 'S', 'M', 'L', 'XL'].map(async (s) => Number(await field(s).inputValue())));
  assert.deepEqual(await values(), [-24, -12, 0, 12, 24]);
  await set('L', '18');
  assert.deepEqual(await values(), [-24, -12, 0, 18, 24]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await values(), [-24, -12, 0, 12, 24]);
  await root.getByRole('button', { name: /^ONLY .* · XY/ }).click();
  await root.getByRole('radio', { name: 'OUTWARD', exact: true }).click();
  await action('Close grading menu');
  await set('S', '-15');
  await action('APPLY');
  assert.deepEqual(await values(), [-27, -15, 0, 12, 24]);
  await set('L', '18');
  await action('APPLY');
  assert.deepEqual(await values(), [-27, -15, 0, 18, 30]);
  console.log('Both sides of base checked. Reopening the same untitled drawing.');
  await action('‹ GRADING');
  const projectId = await page.evaluate(() => history.state?.lekaloDraft?.id);
  assert(projectId);
  await page.reload({ waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Shape', exact: true }).waitFor({ timeout: 120000 });
  assert.equal(await page.evaluate(() => history.state?.lekaloDraft?.id), projectId);
  await piece.waitFor();
  await btn('Grading').click();
  await action('RULES');
  await action('Previous point');
  assert.deepEqual(await values(), [-27, -15, 0, 18, 30]);
  console.log(
    '4 corner anchors, XS–XL in both directions, local edit, undo, outward edit, reopen passed',
  );
}

async function checkTouchInterruptions(page, control, field) {
  const session = await page.context().newCDPSession(page);
  const touchEvent = (type, ...touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const frame = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  await frame();
  const initial = await field.inputValue();
  const viewport = page.viewportSize();
  const origin = async () => {
    const box = await control.boundingBox();
    return { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const width = () => control.evaluate((node) => node.closest('svg').viewBox.baseVal.width);
  for (const action of ['cancel', 'rotate', 'pinch']) {
    const p = await origin();
    const q = { ...p, x: p.x - 16 };
    const before = await width();
    await touchEvent('touchStart', p);
    await touchEvent('touchMove', q);
    await frame();
    assert.notEqual(await field.inputValue(), initial, 'touch should start a preview');
    if (action === 'cancel') await touchEvent('touchCancel');
    else if (action === 'rotate') {
      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await frame();
      await touchEvent('touchEnd');
      await page.setViewportSize(viewport);
    } else {
      const dy = q.y < viewport.height / 2 ? 1 : -1;
      const dx = q.x < viewport.width / 2 ? 1 : -1;
      const second = { id: 2, x: q.x + dx * 80, y: q.y + dy * 80 };
      await touchEvent('touchStart', q, second);
      await touchEvent('touchMove', q, { ...second, x: second.x + dx * 48, y: second.y + dy * 48 });
      await frame();
      await touchEvent('touchEnd');
      assert((await width()) < before, 'Pinch must zoom the camera');
    }
    await frame();
    assert.equal(await field.inputValue(), initial, action + ' must not modify the document');
    console.log('Touch drag and ' + action + ' passed');
  }
  await session.detach();
}

async function openPhoneTable(page) {
  const menu = page.getByRole('button', { name: 'View and size', exact: true });
  await menu.waitFor({ timeout: 90000 });
  if ((await menu.innerText()).includes('3D')) {
    await menu.tap();
    await page
      .getByRole('group', { name: 'Workspace view' })
      .getByRole('button', { name: 'Pattern', exact: true })
      .tap();
    console.log('Opened 2D from fitting');
  }
}

async function checkRuleTable(page, press, touch) {
  const { baseDxf, SPEC_RUL } = await import('./pattern-import/rul-fixture.ts');
  await page.locator('input[accept=".dxf,.rul"]').setInputFiles([
    { name: 'B9000-FRONT.dxf', mimeType: 'application/dxf', buffer: Buffer.from(baseDxf()) },
    { name: 'B9000-FRONT.rul', mimeType: 'text/plain', buffer: Buffer.from(SPEC_RUL) },
  ]);
  await page.locator('[data-cad-zero-connect-piece="BP_1"]').first().waitFor({ state: 'detached' });
  const root = page.locator('#lekalo-grade-studio');
  const action = (name) => gradeCommand(root, press, name);
  const matrix = root.locator('.grade-matrix');
  const open = async () => {
    await press(page.getByRole('button', { name: 'Grading', exact: true }));
    await action('RULES');
  };
  const field = (size, mode = 'base') =>
    root.getByLabel('P3 ' + size + ' X ' + mode + ' mm', { exact: true });
  const value = async (size, mode) => Number(await field(size, mode).inputValue());
  const select = async () => {
    await open();
    await action('Next point');
    await action('Next point');
    if (await root.getByRole('button', { name: 'POINT X/Y' }).isVisible())
      await action('POINT X/Y');
    await field('38').waitFor();
    await press(matrix.getByRole('button', { name: /38/ }).first());
  };
  await select();
  assert(await field('38').isDisabled());
  assert.match(await matrix.innerText(), /#3/);
  const initial = [await value('38'), await value('40'), await value('48')];
  console.log('B9000 38,40,48 initial X', initial);
  assert(initial[0] > 0 && initial[1] > initial[0]);
  const fill = async (x, expectNewException = true) => {
    if (touch) {
      await field('38').tap();
      for (const k of String(x)) await action(k);
      await action('PREVIEW');
    } else {
      await field('38').fill(String(x));
      await field('38').press('Enter');
    }
    if (expectNewException)
      await root.getByText(/Exception to rule 3|LOCAL OVERRIDE OF RULE 3/).waitFor();
  };
  if (process.argv.includes('--touch-rules')) {
    if (!(await root.locator('.grade-lens').isVisible())) await action('LENS');
    await action('8×');
    await action('STACK');
    await action('XY');
    await action('LAYERS');
    await action('VECTORS');
    await action('LAYERS');
    await editGrade(root, press);
    assert(await field('38').isDisabled());
    await matrix.getByText(/P3 fixed by Stack/).waitFor();
    if (process.env.LEKALO_GRADING_SCREENSHOTS)
      await page.screenshot({
        path: join(process.env.LEKALO_GRADING_SCREENSHOTS, 'grading-stack-lock.png'),
      });
    await action('Release Stack anchor');
    assert(await field('38').isEnabled());
    if (process.argv.includes('--gestures') && !process.argv.includes('--webkit')) {
      const control = root.locator('[data-grade-overlay="sheet"] [data-grade-point="P3"]');
      await checkTouchInterruptions(page, control, field('38'));
      await action('FIT');
      assert.equal(await value('38'), initial[0]);
    }
    await action('STACK');
    await action('CENTER');
    await field('38').tap();
    const pad = root.getByLabel('Grade value in millimetres');
    await action('1');
    await action('.');
    const portrait = page.viewportSize().width < 500;
    const turn = async (flipped) =>
      page.setViewportSize(
        portrait
          ? flipped
            ? phoneLandscape
            : phonePortrait
          : flipped
            ? tabletPortrait
            : { width: 1180, height: 820 },
      );
    await turn(true);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.equal(await pad.inputValue(), '1.');
    if (portrait) {
      const clipped = await root.evaluate((el) => {
        const labels = el.querySelectorAll(
          '[data-grade-overlay="sheet"] [data-grade-label] text,[data-grade-ruler] text',
        );
        return [...labels]
          .filter((label) => {
            const frame =
              label.closest('[data-grade-ruler]')?.parentElement ?? el.firstElementChild;
            const area = frame.getBoundingClientRect(),
              box = label.getBoundingClientRect();
            return (
              box.top < area.top - 1 ||
              box.bottom > area.bottom + 1 ||
              box.right > area.right + 1 ||
              box.left < area.left - 1
            );
          })
          .map((label) => label.textContent);
      });
      assert.deepEqual(clipped, [], 'Point labels and lens ruler must fit after rotation');
      assert(await root.locator('[data-grade-ruler] text').count());
      assert((await root.locator('[data-grade-overlay="sheet"] [data-grade-label]').count()) >= 4);
    }
    if (process.env.LEKALO_GRADING_SCREENSHOTS)
      await page.screenshot({
        path: join(process.env.LEKALO_GRADING_SCREENSHOTS, 'grading-keypad.png'),
      });
    const keys = await root.locator('.grade-keypad button').evaluateAll((nodes) =>
      nodes
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.bottom > innerHeight + 1 ||
            r.top < 0 ||
            !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          );
        })
        .map((el) => el.textContent),
    );
    assert.deepEqual(keys, [], 'Every keypad key must be reachable before scrolling');
    await action('5');
    await action('PREVIEW');
    await root.getByText(/Exception to rule 3/).waitFor();
    await turn(false);
    await action('CANCEL');
    assert.equal(await value('38'), initial[0]);
    assert.equal(await root.getByLabel('Lens magnification').inputValue(), '8');
    assert.equal(await root.getByRole('button', { name: /^STACK CENTER/ }).count(), 1);
    console.log('PASS_cancel_rotation_stack_lens');
  } else await editGrade(root, press);
  await fill(12);
  await action('APPLY');
  assert.equal(await value('38'), 12);
  assert.equal(await value('40'), initial[1]);
  assert.equal(await value('36'), 0);
  assert.match(await matrix.innerText(), /#3 · local/i);
  await page.keyboard.press('Control+z');
  assert.equal(await value('38'), initial[0]);
  if (process.argv.includes('--touch-rules')) {
    await action('Redo grading');
    assert.equal(await value('38'), 12);
    await action('Undo grading');
    assert.equal(await value('38'), initial[0]);
    await action('LENS');
  }
  await action('ONLY 38 · XY');
  await press(root.getByRole('radio', { name: 'OUTWARD', exact: true }));
  await action('Close grading menu');
  await fill(12);
  await action('APPLY');
  assert.equal(await value('38'), 12);
  assert.equal(await value('40'), initial[1] + 12 - initial[0]);
  assert.equal(await value('48'), Number((initial[2] + 12 - initial[0]).toFixed(2)));
  await action('BOTH');
  assert.equal(await value('40', 'step'), initial[1] - initial[0]);
  const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
  if (dir)
    await page.screenshot({
      path: join(dir, 'grading-b9000-' + (touch ? 'ipad' : 'desktop') + '.png'),
    });
  if (process.argv.includes('--phone') || smallPhone) {
    const blocked = await root
      .locator('[data-grade-overlay="sheet"] [data-grade-point]')
      .evaluateAll((points) =>
        points
          .filter((p) => {
            const r = p.getBoundingClientRect();
            return document
              .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
              ?.closest('.grade-corners');
          })
          .map((p) => p.getAttribute('data-grade-point')),
      );
    assert.deepEqual(blocked, [], 'Fit must keep corner controls clear of points');
  }
  await action('COMPACT');
  if (process.argv.includes('--contours')) {
    const revision = root.locator('[data-grade-revision]');
    const files = ['50', '52'].map((size) => ({
      name: 'front-' + size + '.dxf',
      mimeType: 'application/dxf',
      buffer: Buffer.from(baseDxf({ size, sample: size })),
    }));
    await action('SIZES · 38');
    await root.getByLabel('Series action').selectOption('contours');
    await revision.getByLabel('Size DXF files').setInputFiles(files);
    await revision.getByLabel('Source DXF').waitFor();
    console.log('Contour sources', await revision.innerText());
    for (let i = 0; i < files.length; i++) {
      await revision.getByLabel('Source DXF').selectOption(String(i));
      const include = revision.getByRole('button', { name: 'INCLUDE', exact: true });
      if (await include.count()) await press(include);
      await revision.getByLabel('Assign size').fill(i ? '52' : '50');
      await revision.getByLabel('Drawing units').selectOption('1');
      await revision.getByLabel('DXF position').selectOption('shift');
      await revision.getByLabel('Offset X mm').fill(i ? '10' : '5');
      if (i === 0) {
        await action('MATCH POINTS');
        await revision.getByText('Suggested · 4 pairs · select to remove').waitFor();
        await action('PAIR V1 + V1');
        await revision.getByText('Manual · 4 pairs · select to remove').waitFor();
        assert(
          await revision.getByLabel('Incoming outline').evaluate((el) => {
            const viewport = el.closest('[data-grade-revision]').getBoundingClientRect();
            const r = el.getBoundingClientRect();
            return r.top >= viewport.top - 1 && r.bottom <= viewport.bottom + 1;
          }),
          'The matching diagram must stay visible while pairing',
        );
        if (dir)
          await page.screenshot({
            path: join(dir, 'grading-dxf-match-' + (touch ? 'ipad' : 'desktop') + '.png'),
          });
        await action('HIDE MATCHES');
      }
    }
    await action('CHECK CUTS');
    console.log(
      'Contour review',
      await revision.innerText(),
      await root.locator('.grade-footer').innerText(),
    );
    await revision.getByText('2 new sizes · 8 point matches').waitFor();
    await press(revision.getByRole('button', { name: '52', exact: true }));
    await root
      .locator('[data-grade-overlay="sheet"] [data-grade-size="52"]')
      .waitFor({ state: 'attached' });
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-dxf-review-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    await action('PREVIEW UPDATE');
    await action('APPLY UPDATE');
    assert.equal(await value('50'), 5);
    assert.equal(await value('52'), 10);
    assert.equal(await value('38'), 12);
    await page.keyboard.press('Control+z');
    assert.equal(await field('50').count(), 0);
    assert.equal(await field('52').count(), 0);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await value('52'), 10);
    await page.keyboard.press('Control+z');
    assert.equal(await value('38'), 12);
    console.log(
      'Separate DXFs, pairing, preview and single undo passed',
      touch ? 'touch' : 'desktop',
    );
  }
  if (process.argv.includes('--revision')) {
    const revision = root.locator('[data-grade-revision]');
    const changedAssignment = process.argv.includes('--match-rules');
    const update = async () => {
      await action('SIZES · 38');
      await root.getByLabel('Series action').selectOption('revision');
      await revision.locator('input[type=file]').setInputFiles([
        {
          name: 'front.dxf',
          mimeType: 'application/dxf',
          buffer: Buffer.from(changedAssignment ? baseDxf().replaceAll('# 3', '# 9') : baseDxf()),
        },
        {
          name: 'new.rul',
          mimeType: 'text/plain',
          buffer: Buffer.from(
            SPEC_RUL.replace(' 3.00, 0.00 6.00', ' 4.50, 0.00 6.00').replace(
              'DELTA 3',
              changedAssignment ? 'DELTA 9' : 'DELTA 3',
            ),
          ),
        },
      ]);
      if (changedAssignment) {
        const group = revision.getByRole('group', { name: 'Supplier rule assignment' });
        await group.waitFor();
        assert.match(await group.innerText(), /Original #3/);
        assert.match(await group.innerText(), /File #9/);
        assert(await root.getByRole('button', { name: 'PREVIEW UPDATE' }).isDisabled());
        assert.match(await root.locator('.grade-lens-title').innerText(), /P3 \/ 36/);
        if (dir)
          await page.screenshot({
            path: join(dir, 'match-rules-' + (touch ? 'ipad' : 'desktop') + '.png'),
          });
        await press(group.getByRole('button', { name: 'Match highlighted point' }));
      }
      await revision.getByLabel('Changed point').waitFor();
      const lens = root.locator('.grade-lens');
      assert.match(await lens.locator('.grade-lens-title').innerText(), /V3 \/ 38/);
      assert.equal(
        await lens.locator('[data-grade-revision-vertex="2"]').getAttribute('cx'),
        '198.75',
      );
      if (touch)
        assert(
          await revision.getByRole('button', { name: /^FILE ·/ }).evaluate((el) => {
            const bounds = el.closest('[data-grade-revision]').getBoundingClientRect();
            return el.getBoundingClientRect().bottom <= bounds.bottom + 1;
          }),
          'All three version choices should be visible on iPad',
        );
      console.log('Revision review', await revision.innerText());
    };
    const outline = () =>
      root.locator('[data-grade-overlay="sheet"] [data-grade-size="38"]').getAttribute('points');
    const original = await outline();
    await update();
    assert(await root.getByRole('button', { name: 'PREVIEW UPDATE' }).isDisabled());
    assert.notEqual(await outline(), original);
    await press(revision.getByRole('radio', { name: 'LOCAL' }));
    assert.match(await root.locator('.grade-lens').innerText(), /202.50/);
    assert.equal(await outline(), original);
    await press(revision.getByRole('radio', { name: 'BEFORE' }));
    assert.notEqual(await outline(), original);
    await action('CANCEL');
    assert.equal(await value('38'), 12);
    await update();
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-revision-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    for (let i = 0; i < 5; i++) {
      await press(revision.getByRole('button', { name: /^FILE ·/ }));
      if (await root.getByRole('button', { name: 'PREVIEW UPDATE' }).isEnabled()) break;
      await action('NEXT CONFLICT');
    }
    await action('PREVIEW UPDATE');
    await action('APPLY UPDATE');
    assert.match(await matrix.innerText(), /Updated · front.dxf \+ new.rul/);
    if (changedAssignment) assert.match(await matrix.innerText(), /File #9/);
    assert.equal(await value('38'), 4.5);
    assert.equal(await value('40'), initial[1] + 12 - initial[0]);
    await page.keyboard.press('Control+z');
    assert.equal(await value('38'), 12);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await value('38'), 4.5);
    await page.keyboard.press('Control+z');
    assert.equal(await value('38'), 12);
    console.log(
      'Supplier cut update, overlay, cancel, conflicts, undo/redo passed',
      touch ? 'touch' : 'desktop',
    );
  }
  if (process.argv.includes('--batch')) {
    const pick = async (name) =>
      press(root.getByRole('button', { name: 'Select ' + name, exact: true }));
    const preview = () => action('PREVIEW');
    const selectedCell = (name) =>
      root
        .getByRole('button', { name: 'Select ' + name, exact: true })
        .getAttribute('aria-pressed');
    await action('SELECT');
    await pick('38 X');
    await pick('40 X');
    assert.equal(await selectedCell('38 X'), 'true');
    assert.equal(await selectedCell('40 X'), 'true');
    await action('Adjust last cell');
    await pick('42 X');
    assert.equal(await selectedCell('42 X'), 'true');
    await action('Adjust last cell');
    await pick('40 X');
    assert.equal(await selectedCell('42 X'), 'false');
    await press(root.getByRole('radio', { name: 'ADD', exact: true }));
    await pick('44 Y');
    assert.equal(await selectedCell('44 Y'), 'true');
    await pick('44 Y');
    await root.getByLabel('Batch operation').selectOption('add');
    await root.getByLabel('Batch unit').selectOption('cm');
    await root.getByLabel('Batch value').fill('-0,2');
    await action('POINTS · 1');
    await press(root.locator('.grade-footer').getByRole('button', { name: 'P2', exact: true }));
    assert.equal(
      await root.locator('[data-grade-overlay="sheet"] [data-grade-selected]').count(),
      2,
    );
    for (const label of ['Batch value', 'Batch unit']) {
      assert(
        await root.getByLabel(label).evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el
          );
        }),
        label + ' is occluded',
      );
    }
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-batch-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    await preview();
    assert.equal(await value('38'), 10);
    assert.equal(await value('40'), 13);
    await action('BACK');
    assert.equal(await root.getByLabel('Batch value').inputValue(), '-0,2');
    await preview();
    await action('APPLY');
    await action('Previous point');
    const paired = await root.getByLabel('P2 38 X base mm').inputValue();
    await page.keyboard.press('Control+z');
    assert.equal(Number(await root.getByLabel('P2 38 X base mm').inputValue()), Number(paired) + 2);
    await action('Next point');
    assert.equal(await value('38'), 12);
    assert.equal(await value('40'), 15);
    if (touch) {
      await action('SELECT');
      await root.getByLabel('Batch operation').selectOption('paste');
      await pick('38 X');
      await press(root.getByRole('radio', { name: 'SIZE →', exact: true }));
      await root.getByLabel('Paste grade values').fill('4,5\t6,7\n1\t2');
    } else {
      await field('38').focus();
      await field('38').evaluate((el) => {
        const data = new DataTransfer();
        data.setData('text/plain', '4,5\t1\r\n6,7\t2\r\n');
        el.dispatchEvent(
          new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
        );
      });
    }
    await preview();
    assert.equal(await value('38'), 4.5);
    assert.equal(await value('40'), 6.7);
    await action('CANCEL');
    assert.equal(await value('38'), 12);
    await action('SELECT');
    await pick('38 X');
    await root.getByLabel('Batch operation').selectOption('paste');
    await root.getByLabel('Paste grade values').fill('4,5\t1\n6,7\t2');
    await preview();
    await action('APPLY');
    assert.equal(await value('38'), 4.5);
    assert.equal(await value('40'), 6.7);
    assert.equal(Number(await root.getByLabel('P3 40 Y base mm').inputValue()), 2);
    await page.keyboard.press('Control+z');
    assert.equal(await value('38'), 12);
    assert.equal(await value('40'), 15);
    console.log(
      'Batch range, independent cells, multi-point, preview/back, TSV, cancel and atomic undo passed',
    );
    await action('SIZES · 38');
    await root.getByLabel('Series action').selectOption('break');
    await root.getByLabel('Step boundary').selectOption('42');
    await action('ADD BREAK');
    await action('SIZES · 38');
    assert.equal(await matrix.locator('[data-grade-break]').count(), 1);
    await fill(14, false);
    await action('APPLY');
    assert.equal(await value('38'), 14);
    assert.equal(await value('40'), 17);
    assert.equal(await value('48'), Number((initial[2] + 9).toFixed(2)));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    assert.equal(await matrix.locator('[data-grade-break]').count(), 0);
    assert.equal(await value('38'), 12);
    console.log('Step boundary, outward limit and two independent undos passed');
  }
  await action('‹ GRADING');
  await page.waitForLoadState('networkidle', { timeout: 120000 });
  if (process.argv.includes('--export-cuts')) {
    if (
      !(await page
        .getByRole('button', { name: /^export$/i })
        .first()
        .isVisible())
    )
      await press(page.getByRole('button', { name: 'File actions', exact: true }).first());
    await press(page.getByRole('button', { name: /^export$/i }).first());
    const menu = page.getByLabel('Shirt export formats', { exact: true });
    await press(menu.getByRole('radio', { name: /^pattern$/i }));
    await press(menu.getByRole('button', { name: /Graded sizes/ }));
    const summary = menu.locator('[data-grade-export-summary]');
    await menu
      .locator('[aria-label="Export readiness"][aria-busy="false"]')
      .waitFor({ timeout: 30000 });
    console.log('Graded cuts preflight', await menu.innerText());
    assert.match(await summary.innerText(), /8 cuts · 8 sizes/);
    assert.match(await menu.innerText(), /No editable rules/);
    assert.equal(await menu.getByLabel('Review items').locator('li').count(), 2);
    const download = menu.getByRole('button', { name: 'Download DXF', exact: true });
    assert(await download.isEnabled());
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-export-cuts-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    const [file] = await Promise.all([page.waitForEvent('download'), press(download)]);
    assert.equal(file.suggestedFilename(), 'lekalo-graded-cut-outlines.dxf');
    assert.equal(await file.failure(), null);
    console.log('Validated graded cuts DXF download', touch ? 'touch' : 'desktop');
    await press(page.getByRole('button', { name: /^export$/i }).first());
    await press(menu.getByRole('radio', { name: 'WITH MARKS', exact: true }));
    await menu
      .locator('[aria-label="Export readiness"][aria-busy="false"]')
      .waitFor({ timeout: 30000 });
    console.log('Graded marks preflight', await menu.innerText());
    assert.match(await menu.innerText(), /Cuts and marks verified/);
    assert.doesNotMatch(await menu.innerText(), /Cut outlines only/);
    assert(
      await download.evaluate((el) => {
        const bounds = el.closest('[data-popover-scroll]').getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.bottom <= bounds.bottom + 1 && r.top >= bounds.top;
      }),
      'Download should be visible without scrolling',
    );
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-export-marks-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    const [marked] = await Promise.all([page.waitForEvent('download'), press(download)]);
    assert.equal(marked.suggestedFilename(), 'lekalo-graded-pattern.dxf');
    assert.equal(await marked.failure(), null);
    console.log('Validated graded DXF with marks', touch ? 'touch' : 'desktop');
    await press(page.getByRole('button', { name: /^export$/i }).first());
    await press(menu.getByRole('radio', { name: 'DXF + RUL', exact: true }));
    await menu
      .locator('[aria-label="Export readiness"][aria-busy="false"]')
      .waitFor({ timeout: 30000 });
    console.log('Graded rules preflight', await menu.innerText());
    assert.match(await menu.innerText(), /Rules verified/);
    await inspectExport(
      menu,
      press,
      async (tag) => {
        if (dir)
          await page.screenshot({
            path: join(dir, 'grading-export-' + tag + '-' + (touch ? 'ipad' : 'desktop') + '.png'),
          });
      },
      undefined,
      '38',
    );
    const assignments = menu.getByText('Compare rule assignments', { exact: true });
    await press(assignments);
    const report = menu.getByLabel('Rule assignments');
    const changes = report.getByRole('table', { name: 'Rule changes' });
    await changes.waitFor();
    assert.match(await changes.innerText(), /Table name/);
    assert.match(await changes.innerText(), /Exceptions/);
    assert.match(await changes.innerText(), /P3\/38/);
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-assignment-changes-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    await press(report.getByRole('radio', { name: /^Points/i }));
    console.log('Reopened RUL assignments', await report.innerText());
    assert.match(await report.innerText(), /Source B9000 · mm · 3 rules/);
    assert.match(await report.innerText(), /Local values baked in · P3\/38/);
    assert.equal((await report.innerText()).match(/positions verified/g)?.length, 4);
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-assignment-audit-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    assert(await report.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await press(report.getByRole('button', { name: /Back to export/i }));
    assert.match(
      await menu.locator('[data-grade-export-rules]').innerText(),
      /Base 36.*editable points/,
    );
    assert.equal(await download.count(), 0);
    const zip = menu.getByRole('button', { name: 'Download ZIP', exact: true });
    assert(await zip.isEnabled());
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-export-rules-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    const [packageFile] = await Promise.all([page.waitForEvent('download'), press(zip)]);
    assert.equal(packageFile.suggestedFilename(), 'lekalo-graded-pattern.zip');
    assert.equal(await packageFile.failure(), null);
    console.log('Verified new DXF + RUL archive', touch ? 'touch' : 'desktop');
    await press(page.getByRole('button', { name: /^export$/i }).first());
    await press(assignments);
    await press(report.getByRole('radio', { name: /^Points/i }));
    await press(report.getByRole('button', { name: 'Open FRONT P3 38', exact: true }));
    await field('38').waitFor();
    assert(await field('38').isDisabled());
    assert.equal(await value('38'), 12);
    assert.equal(
      await matrix.locator('[data-grade-current="38"] button').first().getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await page.getByLabel('Shirt export formats', { exact: true }).count(), 0);
    assert.equal(
      await page.locator('[aria-label="File actions"][aria-expanded="true"]').count(),
      0,
    );
    await action('LENS');
    await action('LENS');
    console.log('Reopened original P3 in 38 with the saved exception in View');
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-assignment-return-' + (touch ? 'ipad' : 'desktop') + '.png'),
      });
    await action('‹ GRADING');
  }
  await page.reload({ waitUntil: 'commit' });
  if (process.argv.includes('--phone') || smallPhone) await openPhoneTable(page);
  await page.locator('[data-cad-zero-connect-piece]').first().waitFor({ timeout: 120000 });
  await select();
  assert(await field('38').isDisabled());
  assert.equal(await value('38'), 12);
  assert.equal(await value('40'), initial[1] + 12 - initial[0]);
  console.log(
    'DXF + RUL import, local exception, undo, outward step, reload in View passed',
    touch ? 'touch' : 'desktop',
  );
  if (process.argv.includes('--legacy')) {
    const points = (size) =>
      root
        .locator('[data-grade-overlay="sheet"] [data-grade-size="' + size + '"]')
        .getAttribute('points');
    const edited = await points('38');
    await action('SIZES · 38');
    await action('BASE + ACTIVE');
    await press(root.getByText('COLOR & OPACITY', { exact: true }));
    await root.getByLabel('Opacity 38', { exact: true }).fill('62');
    await root.getByLabel('Color 38', { exact: true }).fill('#8033aa');
    await action('SIZES · 38');
    await action('‹ GRADING');
    const deskLines = page.locator('polygon[data-grade-size]');
    await deskLines.first().waitFor();
    assert.equal(await deskLines.count(), 1);
    assert.equal(await deskLines.getAttribute('stroke'), '#8033aa');
    assert.equal(await deskLines.getAttribute('opacity'), '0.62');
    assert.equal(await deskLines.getAttribute('points'), edited);
    const colorway = page.getByText('· Size 36', { exact: true });
    await press(colorway);
    const check = page.getByLabel('Show grade 40', { exact: true });
    await press(check);
    await press(colorway);
    await open();
    const lines = root.locator('[data-grade-overlay="sheet"] [data-grade-size]');
    assert.deepEqual(
      (
        await lines.evaluateAll((els) => els.map((el) => el.getAttribute('data-grade-size')))
      ).sort(),
      ['36', '38', '40'],
    );
    if (!touch) {
      await page.keyboard.press('Shift+Y');
      assert.equal(await lines.count(), 1);
      await page.keyboard.press('Shift+Y');
      assert.equal(await lines.count(), 8);
    }
    console.log('Shared size filter, opacity and color passed');
    await action('‹ GRADING');
    if (touch) await press(page.getByRole('button', { name: /^design tools$/i }));
    await press(page.getByRole('radio', { name: /^specs$/i }));
    const chooser = page.getByRole('combobox', { name: /^(pattern )?size$/i });
    const choose = async (size) => {
      await press(chooser);
      await press(page.getByRole('option', { name: size, exact: true }));
      await page
        .getByText('B9000-FRONT · ' + size, { exact: true })
        .first()
        .waitFor();
    };
    await choose('38');
    const deskCut = () =>
      page
        .locator('[data-cad-zero-connect-contour-role="cut-boundary"]')
        .first()
        .evaluate((el) =>
          Array.from(el.points, (p) => p.x + ',' + p.y)
            .slice(0, -1)
            .join(' '),
        );
    const actual = await deskCut();
    console.log('Size 38, grade then pattern', edited, actual);
    assert.equal(actual, edited, 'The pattern opened for fitting must use the edited grade.');
    await page.reload({ waitUntil: 'commit' });
    await page.getByText('B9000-FRONT · 38', { exact: true }).first().waitFor({ timeout: 120000 });
    assert.equal(await deskCut(), edited);
    await open();
    await root.getByRole('button', { name: 'SIZES · 38', exact: true }).waitFor();
    await page
      .getByText('B9000-FRONT · 36', { exact: true })
      .first()
      .waitFor({ state: 'attached' });
    await matrix.getByRole('radio', { name: 'FROM 36', exact: true }).waitFor();
    await action('Next point');
    await action('Next point');
    assert.equal(await points('38'), edited);
    assert.equal(await value('38'), 12);
    console.log('Project size round trip 36 → 38 → 36 retained grade overrides');
    if (process.argv.includes('--series')) {
      await editGrade(root, press);
      const make = async (method, order) => {
        await press(root.getByRole('button', { name: /^SIZES ·/ }));
        await root.getByLabel('Size order including base').fill(order);
        await root.getByLabel('New size method').selectOption(method);
        await action('APPLY SERIES');
      };
      await make('between', '34 36 37 38 40 42 44 46 48');
      assert.equal(await value('37'), 6);
      assert.equal(await points('38'), edited);
      const expected = 2 * (await value('48')) - (await value('46'));
      await make('extend', '34 36 37 38 40 42 44 46 48 50');
      assert(Math.abs((await value('50')) - expected) < 0.025);
      await make('gap', '34 36 37 38 40 42 44 46 48 50 52');
      assert.equal(await field('52').inputValue(), '');
      assert(await field('52').isDisabled());
      await press(root.getByRole('button', { name: /^SIZES ·/ }));
      await root.getByLabel('Size to fill').selectOption('52');
      await root.getByLabel('New size method').selectOption('extend');
      await action('APPLY SERIES');
      assert(Math.abs((await value('52')) - (2 * expected - (await value('48')))) < 0.035);
      await page.keyboard.press('Control+z');
      assert.equal(await field('52').inputValue(), '');
      await page.keyboard.press('Control+z');
      assert.equal(await field('52').count(), 0);
      await page.keyboard.press('Control+z');
      assert.equal(await field('50').count(), 0);
      assert.equal(await value('37'), 6);
      await action('‹ GRADING');
      await page.reload({ waitUntil: 'commit' });
      await page.locator('[data-cad-zero-connect-piece]').first().waitFor({ timeout: 120000 });
      await select();
      assert.equal(await value('37'), 6);
      assert.equal(await points('38'), edited);
      console.log(
        'Between, extend, missing size, explicit fill, three independent undos and persisted derived point passed',
      );
      await editGrade(root, press);
      await action('SIZES · 38');
      await root.getByLabel('Series action').selectOption('rename');
      await root.getByLabel('New size name').fill('MED');
      await action('RENAME');
      assert.equal(await field('38').count(), 0);
      assert.equal(await value('MED'), 12);
      assert.equal(await points('MED'), edited);
      await action('SIZES · MED');
      await root.getByLabel('Series action').selectOption('remove');
      await action('REMOVE');
      await action('CANCEL');
      assert.equal(await value('MED'), 12);
      await action('REMOVE');
      await action('CONFIRM REMOVE');
      assert.equal(await field('MED').count(), 0);
      assert.equal(await field('38').count(), 0);
      await page.keyboard.press('Control+z');
      assert.equal(await value('MED'), 12);
      await page.keyboard.press('Control+z');
      assert.equal(await value('38'), 12);
      console.log(
        'Renamed imported size, cancelled and confirmed removal, restored name and rule offsets via undo',
      );
      const beforeBase = await Promise.all(['36', '37', '38', '40'].map(points));
      await press(root.getByRole('button', { name: /^SIZES ·/ }));
      await root.getByLabel('Series action').selectOption('base');
      await root.getByLabel('Size to change').selectOption('38');
      await action('SET BASE');
      assert.equal(await value('38'), 0);
      assert(await field('38').isDisabled());
      assert.equal(await value('36'), -12);
      assert.equal(await value('37'), -6);
      assert.equal(await value('40'), 3);
      assert.deepEqual(await Promise.all(['36', '37', '38', '40'].map(points)), beforeBase);
      await action('‹ GRADING');
      await page.reload({ waitUntil: 'commit' });
      await page
        .getByText('B9000-FRONT · 36', { exact: true })
        .first()
        .waitFor({ timeout: 120000 });
      await open();
      await action('Next point');
      await action('Next point');
      assert.equal(await value('36'), -12);
      assert.equal(await value('38'), 0);
      console.log(
        'Rebased 36 → 38 without moving any checked outline, checked signed values and reopened at 38',
      );
    }
  }
}

async function checkHistory(page, press, touch, source) {
  const { twoPieceDxf, SPEC_RUL, P } = await import('./pattern-import/rul-fixture.ts');
  const pair = (updated) => [
    { name: 'both.dxf', mimeType: 'application/dxf', buffer: Buffer.from(twoPieceDxf()) },
    {
      name: 'both.rul',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        updated ? SPEC_RUL.replace(' 3.00, 0.00 6.00', ' 4.50, 0.00 6.00') : SPEC_RUL,
      ),
    },
  ];
  if (!source) {
    await page.locator('input[accept=".dxf,.rul"]').setInputFiles(pair(false));
    await page
      .locator('[data-cad-zero-connect-piece="BP_1"]')
      .first()
      .waitFor({ state: 'detached' });
  }
  const desk = page.locator('[role=dialog][data-grade-review="history"]');
  const click = (name) => press(desk.getByRole('button', { name, exact: true }));
  const open = async () => {
    await press(page.getByRole('button', { name: 'File actions', exact: true }).first());
    await press(page.getByRole('button', { name: 'History & exchange', exact: true }));
    await desk.locator('[data-cut-line]').first().waitFor();
  };
  const shot = async (tag) => {
    const dir = process.env.LEKALO_GRADING_SCREENSHOTS;
    if (dir)
      await page.screenshot({
        path: join(dir, 'grading-history-' + tag + '-' + (touch ? 'ipad' : 'desktop') + '.png'),
        animations: 'disabled',
      });
    assert(
      await desk.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      ),
    );
  };
  await open();
  if (source) {
    const replace = process.argv.includes('--replace-source');
    const sourceId = await page.evaluate(() => history.state.lekaloSourceId);
    const originalPair = [source, source.replace(/\.dxf$/i, '.rul')];
    if (replace) await dropPattern(page, desk, originalPair);
    else await desk.getByLabel('Supplier files').setInputFiles(originalPair);
    await desk.getByRole('status').waitFor({ timeout: 90000 });
    console.log('Original file check', await desk.getByRole('status').innerText());
    assert.equal(
      await desk.getByRole('button', { name: 'Preview selected', exact: true }).count(),
      0,
    );
    const sleeve = desk.getByRole('button', { name: /Right sleeve|SL_R/i }).first();
    await press(sleeve);
    await desk.locator('[data-pattern-preview="SL_R"]').waitFor();
    assert.equal(await desk.locator('[data-sewing-line]').count(), 1);
    assert.equal(await desk.getByRole('button', { name: /No changes/i }).count(), 9);
    assert.equal(await desk.locator('[data-cut-line]').count(), 1);
    await shot('source');
    if (process.argv.includes('--match-rules')) {
      // Work only on in-memory copies. Keep every other rule and the source files untouched.
      const dxf = readFileSync(source, 'latin1');
      const rules = readFileSync(source.replace(/\.dxf$/i, '.rul'), 'latin1');
      assert(!rules.includes('DELTA 8304'));
      const changed = rules.replace('RULE: DELTA 1848', 'RULE: DELTA 8304');
      const version = (move) => [
        {
          name: 'sleeve.dxf',
          mimeType: 'application/dxf',
          buffer: Buffer.from(dxf.replaceAll('# 1848\r\n', '# 8304\r\n'), 'latin1'),
        },
        {
          name: 'sleeve.rul',
          mimeType: 'text/plain',
          buffer: Buffer.from(
            move ? changed.replace('3.6842,4.4192', '3.9342,4.4192') : changed,
            'latin1',
          ),
        },
      ];
      const files = desk.getByLabel('Supplier files');
      const group = desk.getByRole('group', { name: 'Supplier rule assignment' });
      const preview = desk.getByRole('button', { name: 'Preview selected', exact: true });
      await files.setInputFiles(version(false));
      await group.waitFor({ timeout: 60000 });
      assert.match(await group.innerText(), /Original #1848/);
      assert.match(await group.innerText(), /File #8304/);
      assert.equal(await preview.count(), 0);
      await shot('renumber');
      await files.setInputFiles(version(true));
      await preview.waitFor({ timeout: 60000 });
      assert(await preview.isDisabled());
      assert.match(await group.innerText(), /L · 0.25 mm right/);
      await desk.locator('[data-rule-point]').waitFor();
      await click('Zoom to point');
      await shot('reassigned');
      if (touch) {
        await page.setViewportSize(tabletPortrait);
        await shot('assignment-portrait');
      }
      await click('Match highlighted point');
      assert(await preview.isEnabled());
      await click('Matched points · 1');
      await click('Undo match');
      assert(await preview.isDisabled());
      await click('Match highlighted point');
      await click('Preview selected');
      await shot('confirmed');
      await click('Back');
      assert(await preview.isEnabled());
      await click('Preview selected');
      const stored = () =>
        page.evaluate(() =>
          Object.fromEntries(
            Object.entries(localStorage).filter(([key]) =>
              key.includes('lekalo:shirt-workspace-pieces:1:'),
            ),
          ),
        );
      const initial = await stored();
      if (replace) {
        const marker = desk.locator('[data-revision-point]');
        const inset = desk.locator('[data-revision-location]');
        const local = desk.locator('[data-revision-local]');
        assert.match(await desk.locator('[data-revision-distance]').innerText(), /0\.25 mm right/);
        const readMark = (el) =>
          el.evaluate((circle) => {
            const box = circle.getBoundingClientRect();
            return {
              x: circle.cx.baseVal.value,
              y: circle.cy.baseVal.value,
              left: box.left,
              right: box.right,
              visible:
                box.left >= 0 &&
                box.top >= 0 &&
                box.right <= innerWidth &&
                box.bottom <= innerHeight,
            };
          });
        const a = await readMark(local);
        const b = await readMark(marker);
        const c = await readMark(inset);
        const chart = await marker.evaluate(
          (el) => el.ownerSVGElement.getBoundingClientRect().width,
        );
        assert(
          chart >= page.viewportSize().width * 0.9,
          'Single-piece preview must use the available width',
        );
        assert(a.visible && b.visible && c.visible && a.right < b.left);
        assert(Math.abs(b.x - a.x - 0.25) < 0.001 && Math.abs(a.y - b.y) < 0.001);
        assert.equal(c.x, b.x);
        assert.equal(c.y, b.y);
        await shot('point');
        if (touch) {
          await page.setViewportSize({ width: 1180, height: 820 });
          await shot('point-landscape');
          await page.setViewportSize(tabletPortrait);
        }
        await click('Whole piece');
        assert.equal(await inset.count(), 0);
        await click('Zoom to point');
        console.log(
          'The locator and zoom show the same point. Preview moved 0.25 mm right from the local cut',
        );
        assert(sourceId);
        await dropPattern(page, desk, originalPair);
        await desk
          .getByRole('alert')
          .filter({ hasText: /Preview kept/ })
          .waitFor({ timeout: 5000 });
        assert.equal(await page.evaluate(() => history.state.lekaloSourceId), sourceId);
        assert.deepEqual(await stored(), initial);
        await shot('protected');
      }
      await click('Apply update');
      await desk.waitFor({ state: 'detached' });
      if (replace) {
        const updated = await stored();
        assert.notDeepEqual(updated, initial);
        await page.keyboard.press('Control+z');
        assert.deepEqual(await stored(), initial);
        await page.keyboard.press('Control+Shift+z');
        assert.deepEqual(await stored(), updated);
        assert.equal(await page.evaluate(() => history.state.lekaloSourceId), sourceId);
        console.log(
          'Supplier drop, blocked replacement, update, undo and redo preserved the source',
        );
      }
      await open();
      await desk.getByLabel('Supplier files').setInputFiles(version(true));
      await desk.getByRole('status').waitFor({ timeout: 60000 });
      assert.match(await desk.getByRole('status').innerText(), /No cut updates/);
      assert.equal(await preview.count(), 0);
      console.log(
        'SL_R #1848 to #8304: renumber only, L +0.25 mm, match, undo match, preview, apply and repeat passed',
        touch ? 'ipad' : 'desktop',
      );
    }
    await click('Cancel');
    return;
  }
  const renamed = pair(false);
  renamed[0].buffer = Buffer.from(twoPieceDxf().replaceAll('B9000', 'B9001'));
  renamed[1].buffer = Buffer.from(
    SPEC_RUL.replace('B9000', 'B9001').replace('RULE: DELTA 1', 'BREAK: 40\r\nRULE: DELTA 1'),
  );
  await desk.getByLabel('Supplier files').setInputFiles(renamed);
  const table = desk.getByRole('table', { name: 'Rule changes' });
  await table.waitFor();
  assert.match(await table.innerText(), /B9001/);
  assert.match(await table.innerText(), /Break sizes/);
  assert.match(await desk.getByRole('status').innerText(), /No cut updates/);
  assert.equal(
    await desk.getByRole('button', { name: 'Preview selected', exact: true }).count(),
    0,
  );
  await shot('table');
  console.log('Detected a table rename and changed breaks with identical cuts');
  const marksOnly = pair(false);
  marksOnly[0].buffer = Buffer.from(twoPieceDxf().replaceAll(P('4', 100, 0), P('4', 120, 0)));
  await desk.getByLabel('Supplier files').setInputFiles(marksOnly);
  await desk.getByText('Marks differ · not applied').waitFor();
  assert.match(await desk.getByRole('status').innerText(), /No cut updates/);
  assert.match(await desk.locator('[data-grade-revision]').innerText(), /notches/);
  assert.equal(
    await desk.getByRole('button', { name: 'Preview selected', exact: true }).count(),
    0,
  );
  await press(desk.getByRole('button', { name: 'Compare marks 36', exact: true }));
  const marks = desk.getByRole('region', { name: 'Compare file marks' });
  await marks.waitFor();
  assert.equal(await marks.locator('[data-pattern-preview]').count(), 2);
  assert.equal(await marks.locator('[data-mark-focus]').count(), 2);
  assert.match(await marks.innerText(), /20 mm apart/);
  const spans = () =>
    marks
      .locator('figure > svg')
      .evaluateAll((nodes) => nodes.map((node) => node.viewBox.baseVal.width));
  const wide = await spans();
  assert.equal(wide[0], wide[1]);
  await shot('marks');
  await press(marks.getByRole('button', { name: 'Lens', exact: true }));
  const zoom = await spans();
  assert.equal(zoom[0], zoom[1]);
  assert(zoom[0] < wide[0]);
  assert.equal(await marks.locator('[data-mark-offset]').count(), 1);
  assert.match(await marks.innerText(), /original position/);
  const scales = await marks
    .locator('[data-pattern-preview]')
    .evaluateAll((nodes) => nodes.map((el) => el.getScreenCTM().a));
  assert(Math.abs(scales[0] - scales[1]) < 0.0001);
  await shot('marks-lens');
  await press(marks.getByRole('button', { name: 'Back to cuts', exact: true }));
  await marks.waitFor({ state: 'hidden' });
  console.log('Reported changed notches with no cut updates');
  if (process.argv.includes('--match-rules')) {
    const remapped = pair(true);
    remapped[0].buffer = Buffer.from(twoPieceDxf().replaceAll('# 3', '# 9'));
    remapped[1].buffer = Buffer.from(remapped[1].buffer.toString().replace('DELTA 3', 'DELTA 9'));
    await desk.getByLabel('Supplier files').setInputFiles(remapped);
    const status = desk.getByRole('status');
    const preview = desk.getByRole('button', { name: 'Preview selected', exact: true });
    await status.filter({ hasText: /2 to match/ }).waitFor();
    assert(await preview.isDisabled());
    await click('Match highlighted point');
    assert.match(await status.innerText(), /1 to match/);
    assert(await preview.isDisabled());
    await press(desk.getByRole('button', { name: /Match points/i }));
    await click('Exclude piece');
    assert(await preview.isEnabled());
    await click('Include piece');
    assert(await preview.isDisabled());
    await click('Match highlighted point');
    await click('Preview selected');
    const pieces = desk.getByRole('button', { name: /Selected/i });
    assert.equal(await pieces.count(), 2);
    for (const index of [0, 1]) {
      await press(pieces.nth(index));
      assert.equal(await pieces.nth(index).getAttribute('aria-pressed'), 'true');
      assert.equal(await pieces.nth(1 - index).getAttribute('aria-pressed'), 'false');
    }
    console.log('Both matched pieces selectable in preview');
    await shot('two-matched');
    await click('Back');
    await desk.getByLabel('Supplier files').setInputFiles(remapped);
    await status.filter({ hasText: /2 to match/ }).waitFor();
    assert(await preview.isDisabled());
    console.log('Independent matches, exclusion, re-inclusion and file reload passed');
  }
  await desk.getByLabel('Supplier files').setInputFiles(pair(true));
  await desk.getByLabel('Changed point').waitFor();
  await press(desk.getByText('RUL changes', { exact: true }));
  await table.getByText(/38 · moved 1.5 mm/).waitFor();
  await press(table.getByRole('button', { name: 'X/Y mm', exact: true }));
  assert.match(await table.innerText(), /38 · 4.5 \/ 0 mm/);
  await press(desk.getByText('RUL changes', { exact: true }));
  assert.match(await desk.getByRole('status').innerText(), /2 of 2/);
  await click('Zoom to point');
  await click('X/Y mm');
  await click('Whole piece');
  await click('X/Y mm');
  await click('Exclude piece');
  assert.match(await desk.getByRole('status').innerText(), /1 of 2/);
  await click('Include piece');
  await shot('rules');
  await click('Preview selected');
  await click('Back');
  await click('Preview selected');
  await click('Apply update');
  await desk.waitFor({ state: 'detached' });
  await open();
  assert.equal(await desk.getByRole('button', { name: /Updated · 38/ }).count(), 2);
  await desk.getByLabel('Supplier files').setInputFiles(pair(true));
  await desk
    .getByRole('status')
    .filter({ hasText: /No matching updates|No cut updates/ })
    .waitFor();
  assert.equal(
    await desk.getByRole('button', { name: 'Preview selected', exact: true }).count(),
    0,
  );
  await click('Cancel');
  await page.keyboard.press('Control+z');
  await open();
  assert.equal(await desk.getByRole('button', { name: /Updated · 38/ }).count(), 0);
  await desk
    .getByLabel('Supplier files')
    .setInputFiles([
      { name: '52.dxf', mimeType: 'application/dxf', buffer: Buffer.from(twoPieceDxf('52')) },
    ]);
  await desk.getByRole('status').waitFor();
  for (let i = 0; i < 2; i++) {
    if (i) await press(desk.getByRole('button', { name: /BACK.*Check/i }));
    await desk.getByLabel('Drawing units').selectOption('1');
    await desk.getByLabel('DXF position').selectOption('drawn');
    await click('Check cuts');
    await desk.getByText(/1 new sizes/).waitFor();
    await desk.getByText('File marks · not imported').waitFor();
  }
  await click('Preview selected');
  await shot('cuts');
  await click('Apply update');
  await desk.waitFor({ state: 'detached' });
  await open();
  assert.equal(await desk.getByRole('button', { name: /Updated · 52/ }).count(), 2);
  await click('Cancel');
  console.log(
    'Two pieces · preview, back, apply, reimport and grouped undo passed',
    touch ? 'touch' : 'desktop',
  );
}

async function inspectExport(menu, press, capture, piece, size, seam = false, openGrade = false) {
  const show = () => press(menu.getByRole('button', { name: /Inspect outlines/i }));
  await show();
  const box = menu.getByRole('region', { name: 'Outline inspection' });
  await box.waitFor();
  const pieceSelect = box.getByLabel('Checked piece');
  const sizeSelect = box.getByLabel('Checked size');
  if (piece) await pieceSelect.selectOption(piece);
  await sizeSelect.selectOption(size);
  if (seam) await press(box.getByRole('radio', { name: /^Sewing$/i }));
  const direction = box.getByRole('group', { name: 'Largest distance' });
  await direction.waitFor();
  assert.equal(await direction.getByRole('button').count(), 2);
  const svg = box.locator('svg[role=img]');
  assert.equal(await svg.locator('[data-cut-line]').count(), 1);
  if (seam) assert.equal(await svg.locator('[data-sewing-line]').count(), 1);
  const whole = await svg.getAttribute('viewBox');
  const verify = async () => {
    const overflow = await box.evaluate((el) => {
      const parent = el.closest('[data-popover-scroll]');
      return [parent.scrollWidth - parent.clientWidth, parent.scrollHeight - parent.clientHeight];
    });
    console.log('Outline inspector overflow', overflow);
    assert(overflow.every((v) => v <= 1));
  };
  await verify();
  await capture('outline');
  await press(box.getByRole('button', { name: /^Lens$/i }));
  assert.notEqual(await svg.getAttribute('viewBox'), whole);
  await press(direction.getByRole('button', { name: /Project → File/i }));
  await verify();
  await capture('outline-lens');
  await press(box.getByRole('button', { name: /Back to export/i }));
  await show();
  assert.equal(await sizeSelect.inputValue(), size);
  if (piece) assert.equal(await pieceSelect.inputValue(), piece);
  assert.equal(
    await direction.getByRole('button', { name: /Project → File/i }).getAttribute('aria-pressed'),
    'true',
  );
  if (openGrade) await press(box.getByRole('button', { name: /Open grading/i }));
  else await press(box.getByRole('button', { name: /Back to export/i }));
}
