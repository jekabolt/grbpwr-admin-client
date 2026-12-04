const ts = require('typescript');

// Substitute at the call site so argument preparation inside the call is skipped too.
const select = {
  bracketedRowRepair: 'undefined',
  interiorFoldEdges: 'new Map()',
  pairedGlyphCorner: 'undefined',
  printedTurnRestorer: '(points => points)',
  restoreTurn: 'c.outer',
  repairPrintedMitres: 'undefined',
  replayCornerChoices: 'c',
  restoreCrossingMarks: 'ring.points',
  restoreNativeTurns: 'ring.points',
  restoreOrderedStroke: 'undefined',
  restoreRetracedCorner: 'undefined',
  splicePrintedSpans: '({points:outline.points,spans:[]})',
};
const helpers = {
  printedFoldGuides: ['interiorFoldEdges','[]'],
  orderedRuns: ['restoreOrderedStroke','new Map()'],
  printedCrossings: ['restoreCrossingMarks','[]'],
  mitreSources: ['repairPrintedMitres','(() => [])'],
  regionSpans: ['splicePrintedSpans','[]'],
};
const sites = {
  'select.ts': {...select,...Object.fromEntries(Object.entries(helpers).map(([k,v])=>[k,v[1]]))},
  'corner.ts': {regionSpans:'[]',splicePrintedSpans:'({points:ring,spans:[]})'},
  'paired-glyph-corner.ts': {splicePrintedSpans:'({points:ring,spans:[]})'},
};
function transform(code,id){
  const file=id.split('?')[0].split('/').pop();
  if(!id.includes('/pieces/ink-contour/') || !file.endsWith('.ts')) return;
  const ast=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true);
  const edits=[];
  function visit(n){
    if(ts.isFunctionDeclaration(n) && n.body && n.name && Object.hasOwn(select,n.name.text)){
      const stage = n.name.text;
      const at = n.body.getStart(ast)+1;
      edits.push({start:at,end:at,code:'if(globalThis.__disabledStage === '+JSON.stringify(stage)+') throw Error("Disabled implementation entered: '+stage+'");'});
    }
    if(sites[file] && ts.isCallExpression(n)){
      const fn=n.expression.getText(ast);
      if(Object.hasOwn(sites[file],fn)){
        const helper=helpers[fn],stage=helper?.[0] ?? (fn==='restoreTurn'?'printedTurnRestorer':fn);
        const line=ast.getLineAndCharacterOfPosition(n.getStart(ast)).line+1;
        const mark=helper ? '' : 'globalThis.__moduleCalls.add('+JSON.stringify(stage+'@'+file+':'+line)+'), ';
        edits.push({fn,start:n.getStart(ast),end:n.end,code:'('+mark+'globalThis.__disabledStage==='+JSON.stringify(stage)+' ? '+sites[file][fn]+' : '+n.getText(ast)+')'});
      }
    }
    ts.forEachChild(n,visit);
  }
  visit(ast);
  for(const fn of Object.keys(sites[file] ?? {})) if(edits.filter(e=>e.fn===fn).length!==1)throw Error('Missing or duplicated call '+file+' '+fn);
  if(!edits.length)return;
  for(const e of edits.sort((a,b)=>b.start-a.start))code=code.slice(0,e.start)+e.code+code.slice(e.end);
  return code;
}
module.exports={name:'measurement-only-ablation',enforce:'pre',transform};
