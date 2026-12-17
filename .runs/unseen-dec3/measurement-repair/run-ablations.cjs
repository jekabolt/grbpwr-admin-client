const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const lab=path.dirname(__dirname),out=path.join(__dirname,'ablations-audited');fs.mkdirSync(out,{recursive:true});
const selectedKeys=process.env.ABLATION_KEYS ? new Set(process.env.ABLATION_KEYS.split(',')) : null;
const stages=['bracketedRowRepair','interiorFoldEdges','pairedGlyphCorner','printedTurnRestorer','repairPrintedMitres','replayCornerChoices','restoreCrossingMarks','restoreNativeTurns','restoreOrderedStroke','restoreRetracedCorner','splicePrintedSpans'];
async function replay(browser,group,key,stage){
 const page=await browser.newPage();
 try{await page.goto('http://127.0.0.1:55438/worker-host.html');
 return await page.evaluate(input=>new Promise((resolve,reject)=>{
  const w=new Worker('/__replay-control.js',{type:'module'});
  w.onerror=e=>reject(Error(e.message));w.onmessage=e=>{w.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data)};w.postMessage(input);
 }),{group,key,stage});
 }finally{await page.close();}
}
(async()=>{for(const group of (process.env.ABLATION_GROUP==='work32'?['work32']:process.env.ABLATION_SMALL_A==='1'?['A']:['work32','A'])){
 const folder=path.join(lab,'snap-'+group);for(const key of fs.readdirSync(folder).sort()){
 if(selectedKeys && !selectedKeys.has(key))continue;
 if(!fs.existsSync(path.join(folder,key,'browser-input.json')))continue;
 if(process.env.ABLATION_SMALL_A==='1'){
   const mb=fs.statSync(path.join(folder,key,'browser.wire.gz')).size/1024/1024;
   if(mb<=Number(process.env.ABLATION_MIN_MB??0)||mb>Number(process.env.ABLATION_MAX_MB??2))continue;
 }
 const dir=path.join(out,group,key);fs.mkdirSync(dir,{recursive:true});const write=(name,v)=>{const f=path.join(dir,name+'.json');const tmp=f+'.'+process.pid+'.partial';fs.writeFileSync(tmp,JSON.stringify(v));fs.renameSync(tmp,f)};
 if(stages.every(s=>fs.existsSync(path.join(dir,s+'.json'))))continue;
 const browser=await chromium.launch(fs.existsSync(chromium.executablePath()) ? {} : {channel:'chrome'});
 try{const refFile=path.join(dir,'reference.json');const ref=fs.existsSync(refFile)?JSON.parse(fs.readFileSync(refFile)):await replay(browser,group,key,null);if(!fs.existsSync(refFile))write('reference',ref);
 const tasks=stages.filter(s=>!fs.existsSync(path.join(dir,s+'.json')));
 async function one(s){if(!ref.calls.includes(s)){write(s,{called:false,changes:[]});return;}
 const trial=await replay(browser,group,key,s);
 const before=new Map(ref.rows.map(r=>[r.seed+'|'+r.rank,r])),changes=[];if(before.size!==ref.rows.length || new Set(trial.rows.map(r=>r.seed+'|'+r.rank)).size!==trial.rows.length)throw Error('Duplicate key '+key);
 for(const a of trial.rows){const id=a.seed+'|'+a.rank,b=before.get(id);before.delete(id);if(b?.candidate!==a.candidate||b?.status!==a.status||b?.outer!==a.outer||b?.source!==a.source)changes.push({before:b,after:a});}
 for(const b of before.values())changes.push({before:b});const familyChanges={};
 for(const seed of new Set([...Object.keys(ref.summaries),...Object.keys(trial.summaries)])){
   const a=ref.summaries[seed]??{},b=trial.summaries[seed]??{};
   const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]);
   if(keys.length)familyChanges[seed]=keys;
 }
 write(s,{called:true,changes,familyChanges});}
 const width=selectedKeys || process.env.ABLATION_SMALL_A==='1'?1:fs.statSync(path.join(folder,key,'browser.wire.gz')).size>=30*1024*1024?1:2;
 for(let i=0;i<tasks.length;i+=width){
   const batch=tasks.slice(i,i+width),done=await Promise.allSettled(batch.map(one));
   for(const [j,result] of done.entries()){
     if(result.status==='fulfilled')continue;
     if(!/closed|crash|timeout|navigation/i.test(String(result.reason)))throw result.reason;
     console.warn(group,key,batch[j],'browser retry:',String(result.reason));
     await one(batch[j]);
   }
 }
 require('node:child_process').execFileSync('python3',[path.join(__dirname,'ablation-report.py')]);
 console.log(group,key,ref.rows.length,'complete');} finally{await browser.close();}
 }}
})().catch(e=>{console.error(e);process.exitCode=1;});
