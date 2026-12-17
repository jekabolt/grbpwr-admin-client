import { Session } from '/src/lib/pattern-import/worker/session.ts';
import { unpack } from '/__wire-reader.js';
self.onmessage=async({data:{group,key,stage}})=>{try{globalThis.__moduleCalls=new Set();globalThis.__disabledStage=stage;
 const r=await fetch('/__control-input/'+group+'/'+key);
 if(!r.ok)throw Error('Input unavailable '+r.status);
 const snapshot=unpack(new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
 const s=Object.assign(Object.create(Session.prototype),snapshot.fields);
 for(const k of ['textSeeds','codeHeld','measureHeld','sizeFaces','faces','pieceSession','pieceKey'])s[k]=k==='pieceKey'?'':null;
 const result=await s.runStage('pieces',snapshot.input,{checkCancel(){},progress(){}});
 const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(b=>b.toString(16).padStart(2,'0')).join('');
 const summaries={},rows=[];for(const f of result.families){
 summaries[f.seed]=Object.fromEntries(await Promise.all(Object.entries(f).filter(([k,v])=>k!=='candidates' && v!==undefined).map(async ([k,v])=>[k,await hash(v)])));
 for(const c of f.candidates){
 const fields = Object.fromEntries(await Promise.all(Object.entries(c).filter(([k,v])=>k!=='outer' && v!==undefined).map(async ([k,v])=>[k,await hash(v)])));
 const outer=await hash(c.outer??null);
 const base=c.operatorSection??c.cornerBase;
 const review=base?{points:await hash(base.points),guard:await hash(base.guard)}:{points:outer,guard:fields.guard};
 rows.push({fields,review,seed:f.seed,rank:c.rank,status:c.guard?.status??c.outcome,source:c.contourSource??'fill',outer,candidate:await hash(c)});
 }}
 self.postMessage({rows,summaries,cornerEdits:(snapshot.input.edits??[]).filter(e=>e.kind==='corner').length,sites:[...globalThis.__moduleCalls],calls:[...new Set([...globalThis.__moduleCalls].map(k=>k.split('@')[0]))]});
}catch(e){self.postMessage({error:String(e.stack??e)})}};
