// @ts-nocheck
// Bundle this entry with esbuild using the repository tsconfig and node platform.
// Arguments: one Pieces snapshot and a JSON destination.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { serialize } from 'node:v8';
import { planScopes } from 'lib/pattern-import/fabrics/scope';
import { readRawDxf } from 'lib/pattern-import/gate/reader';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import { rankOfSize } from 'components/managers/tech-card/components/pattern-import/piece-focus';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { PATIMPORT } from 'lib/pattern-import/types';
import { apply, invert } from 'lib/pattern-import/adapters/raster/affine';
import { programAnswers, patchEmpty } from 'components/managers/tech-card/components/pattern-import/steps/details-read';
import { outlineByLayerWord } from 'components/managers/tech-card/components/pattern-import/autopilot/outline-word';
const [path, destination] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error('Expected one snapshot and one output path');
const shot = readSnapshot(readFileSync(path));
const session = Object.assign(Object.create(Session.prototype), shot.fields);
for (const k of ['textSeeds','codeHeld','measureHeld','sizeFaces','faces','pieceSession','pieceKey'])
  session[k] = k === 'pieceKey' ? '' : null;
const ctx = { progress() {}, checkCancel() {} };
const stage = (key, input) => session.runStage(key, input, ctx);
const pieces = await stage('pieces', shot.input);
const rows = pieces.families.flatMap(f => f.candidates.map(c => ({
  seed:f.seed, rank:c.rank, guard:c.operatorAccepted?.guard ?? (c.operatorCorner ? null : c.adjacentGrade ? c.adjacentGrade.guard ?? null : c.guard ?? null),
  outcome:c.outcome, outer:c.operatorCorner ?? c.adjacentGrade?.points ?? c.outer,
  source:c.operatorCorner ? 'operator' : c.adjacentGrade ? 'derived' : c.contourSource ?? 'fill',
})));
const input = {
  fileAllowance:{meaning:'seam',allowanceMm:PATIMPORT.defaultAllowanceMm,origin:'default',evidence:[]},
  pieceOverrides:{}, operatorGrain:{}, operatorFold:{}, foldHints:[],
};
let sem = await stage('semantics',input);
const seen = new Set();
while (true) {
  const word = outlineByLayerWord({semantics:sem});
  const sheetSaid = sem.pieces.some(p => ['text','measured'].includes(p.allowance.origin));
  const patch = programAnswers({sem, hinted:new Set(),changed:new Set(),
    outlineCut:sem.unproven?.some(q => q.kind === 'allowance') && !sheetSaid && input.fileAllowance.origin !== 'operator' && word?.kind === 'cut' ? word : null});
  const sig = JSON.stringify(patch);
  if (patchEmpty(patch) || seen.has(sig)) break;
  seen.add(sig);
  Object.assign(input.operatorGrain,patch.operatorGrain);
  Object.assign(input.operatorFold,patch.operatorFold);
  if (patch.fileAllowance) input.fileAllowance = patch.fileAllowance;
  sem = await stage('semantics',input);
}
const targets = ['MAIN','LINING','INTERFACING'].map((purpose,index) => ({
  scopeKey:'TECH_CARD_BOM_PURPOSE_'+purpose, fabricPurpose:'TECH_CARD_BOM_PURPOSE_'+purpose,
  bomLineKey:'L'+(index+1), label:['main','lining','interlining'][index],isInterlining:index===2,
  sections:['TECH_CARD_BOM_SECTION_'+['FABRIC','LINING','INTERLINING'][index]],
}));
const assignment = await stage('fabrics',{bom:targets});
const sizes = session.sizeMap.entries.flatMap(({source,card}) => card ? [{
  token:card.token, sizeId:card.sizeId, name:card.name, sourceLabel:source.label, rank:source.rank,
}] : []);
const plans = planScopes(sem.pieces, assignment, targets);
let result;
let writeStop;
try {
  result = await stage('write',{techCardId:0,scopes:targets,assignment,sizes,dialect:'r12',generator:'offline contour audit'});
} catch (error) {
  if (error.stage !== 'write' || error.code !== 'out-of-order' ||
      !plans.problems.some(problem => problem.message === error.message)) throw error;
  writeStop = {stage:'write', reason:error.message, problems:plans.problems};
  result = {scopes:[]};
}
function distanceToRing(point, ring) {
  let nearest = Infinity;
  for (let i=0; i<ring.length; i++) nearest = Math.min(nearest, segNearest(point,ring[i],ring[(i+1)%ring.length]).d);
  return Number.isFinite(nearest) ? nearest : null;
}
const scopes = result.scopes.map(s => {
  const plan = plans.scopes.find(p=>p.target.scopeKey===s.target.scopeKey);
  const raw = readRawDxf(s.dxfText);
  const blocks = s.manifest.blocks.map(b=>{
    const spec = plan.specs.find(p=>p.identity===b.identity);
    const rank = rankOfSize(s.manifest.sizes,b.sizeToken);
    const size = spec?.sizes.find(z=>z.sizeToken===b.sizeToken) ?? spec?.sizes.find(z=>z.rank===rank) ?? (spec?.ungraded ? spec.sizes[0] : null);
    return {...b,seed:size ? size.sourceSeed ?? spec.seed : null, rank:size?.rank ?? null};
  });
  const checks = result.gate[s.target.scopeKey].checks.map(check => ({
    ...check,places:check.places?.map(p => {
      const m = s.toWritten[p.block];
      const sheet = m ? apply(invert(m),...p.at) : null;
      const b = blocks.find(b=>b.block===p.block);
      const row = rows.find(row=>row.seed===b?.seed && row.rank===b?.rank);
      const lines = raw.blocks.get(p.block)?.filter(e=>e.layer==='1' && e.closed) ?? [];
      const written = {x:p.at[0],y:p.at[1]};
      const distances = lines.map(e=>distanceToRing(written,e.pts)).filter(d=>d!==null);
      return {...p,sheet,fromSelectedMm:sheet && row ? distanceToRing(sheet,row.outer) : null,
        fromWrittenCutMm:distances.length ? Math.min(...distances) : null};
    }),
  }));
  return {scope:s.target.scopeKey, blocks, checks};
});
const audit = {id:shot.id, writeStop, sizes, guardPages:session.guardPages.length, ink:session.chains.printedInk?.length,
  answers:[...seen].map(s=>JSON.parse(s)), blocked:sem.blocked, unproven:sem.unproven,
  pieces:sem.pieces.map(p=>({seed:p.seed,identity:p.identity,allowance:p.allowance})),
  rows:rows.map(({outer,...row})=>row), scopes};
writeFileSync(destination,gzipSync(JSON.stringify(audit)));
writeFileSync(destination.replace(/\.json\.gz$/,'')+'.v8',serialize({out:pieces,sheet:session.sheet,set:session.wallSet ?? session.chains,chains:session.chains,run:session.run,pages:session.guardPages ?? [],audit}));
console.log('DONE',shot.id,'scopes',scopes.length,'writeStop',writeStop?.reason ?? '-');
