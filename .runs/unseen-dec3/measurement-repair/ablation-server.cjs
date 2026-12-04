const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = process.cwd();
const mode = process.argv[2];
const counter = process.env.MEASURE_COUNTER === '1';
const port = Number(process.env.MEASURE_PORT ?? (mode === 'baseline' ? 55424 : 55423));
const replace = (s, a, b) => { if (s.split(a).length !== 2) throw Error('Version mismatch: ' + a); return s.replace(a,b); };
const lab = path.join(root,'native-polygon.tsx');
const plugin = {
  name: 'unseen-observer', enforce:'pre',
  resolveId(id) { if(id==='virtual:packed-session')return '\0packed-session';if (id === '/native-polygon.tsx') return lab; },
  load(id) { if(id==='\0packed-session')return fs.readFileSync(path.join(__dirname,'pack-session.js'),'utf8');if (id === lab) return fs.readFileSync(path.join(__dirname,'../harness/harness.tsx'),'utf8'); },
  transform(s,id) {
    id=id.split('?')[0];
    if (id.endsWith('/import-wizard.tsx')) return replace(s,'const apiRef = useRef(api);','window.bridgeApi = api; const apiRef = useRef(api);');
    if (id.endsWith('/outline-details.tsx')) return replace(s,'function reviewRows(', 'export function reviewRows(');
    if(process.env.SEALED_INPUT==='1' && id.endsWith('/worker/session.ts')){
      return replace(s,'    this.invalidateAfter(stage);',"    if(stage==='pieces') throw Error('Sealed B: computation forbidden');\n    this.invalidateAfter(stage);");
    }
    if(id.endsWith('/pattern-import.worker.ts')){
      const at='const out = await s.runStage';
      return 'import {uploadSession} from "virtual:packed-session";\n'+replace(s,at,`if(msg.stage==='pieces'){
        await uploadSession(s,msg.input,msg.__captureKey);
        self.postMessage({type:'__inputSaved',key:msg.__captureKey});return;
      } const out = await s.runStage`);
    }
  },
  configureServer(server) {
    server.middlewares.use((req,res,next)=>{
      if(req.url==='/worker-host.html'){res.setHeader('content-type','text/html');res.end('<!doctype html><title>Worker</title>');return;}
      if(req.url==='/__replay-control.js'){
        res.setHeader('content-type','application/javascript');res.end(fs.readFileSync(path.join(__dirname,'ablation-worker.js')));return;
      }
      if(req.url==='/__wire-reader.js'){res.setHeader('content-type','application/javascript');res.end(fs.readFileSync(path.join(__dirname,'wire-reader.js')));return;}
      if(req.url.startsWith('/__control-input/')){
        const [group,key]=req.url.slice('/__control-input/'.length).split('/');
        if(!['A','work32'].includes(group)){res.statusCode=404;res.end();return;}
        if(!Object.hasOwn(JSON.parse(fs.readFileSync(path.join(__dirname,group==='A'?'../files-A.json':'../../queue-b2f075536/files.json'))),key)){res.statusCode=404;res.end();return;}
        const file=path.join(__dirname,'..','snap-'+group,key,'browser.wire.gz');
        if(!fs.existsSync(file)){res.statusCode=404;res.end();return;}fs.createReadStream(file).pipe(res);return;
      }
      if(req.url==='/__pack-snapshot.js'){res.setHeader('content-type','application/javascript');res.end(fs.readFileSync(path.join(__dirname,'pack-session.js')));return;}
      if(req.method==='POST' && req.url.startsWith('/__save-snapshot/')){
        const key=decodeURIComponent(req.url.slice('/__save-snapshot/'.length));
        const dir=process.env.SNAPSHOT_ROOT;
        if(!/^[a-zA-Z0-9_-]+$/.test(key)||!dir||(process.env.SNAPSHOT_MANIFEST&&!Object.hasOwn(JSON.parse(fs.readFileSync(process.env.SNAPSHOT_MANIFEST,'utf8')),key))){res.statusCode=400;res.end();return;}
        const folder=path.join(dir,key),file=path.join(folder,'browser.wire.gz');fs.mkdirSync(folder,{recursive:true});
        const tmp=file+'.partial',dst=fs.createWriteStream(tmp);
        require('node:stream').pipeline(req,dst,(err)=>{if(err){res.statusCode=500;res.end();return;}fs.renameSync(tmp,file);res.end('ok');});return;
      }
      if(req.url?.split('?')[0]!=='/native-polygon.html')return next();
      res.setHeader('content-type','text/html');
      server.transformIndexHtml('/native-polygon.html','<div id="root"></div><script type="module" src="/native-polygon.tsx"></script>').then(html=>res.end(html));
    });
  },
};
(async()=>{
  const {createServer}=await import(pathToFileURL(require.resolve('vite',{paths:[root]})).href);
  const plugins=[plugin,require('./ablation-plugin.cjs')];
  if(counter && mode==='A') plugins.push(require('../harness/counter-plugin.cjs')());
  const server=await createServer({cacheDir:path.join(__dirname,'../harness/vite-'+port),plugins,server:{host:'127.0.0.1',port,strictPort:true,hmr:false},optimizeDeps:{include:['pdfjs-dist/build/pdf.worker.min.mjs']}});
  await server.listen();
  const close=()=>server.close().finally(()=>process.exit());
  process.on('SIGTERM',close);process.on('SIGINT',close);
})().catch(e=>{console.error(e);process.exitCode=1;});
