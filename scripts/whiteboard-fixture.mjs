// Mount the editor with browser-local storage. Never send test data to a backend.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {MemoryRouter,Routes,Route} from 'react-router-dom';
 import {ACCESS,accountsKeys} from 'components/managers/accounts/utils/hooks';
 import {SECTION} from 'constants/routes';
 import {TooltipProvider} from 'ui';
 import {WhiteboardEditor} from 'components/managers/whiteboards/whiteboard/page';
 import {whiteboardService} from 'components/managers/whiteboards/api/whiteboardService';
 const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
 qc.setQueryData(['admins'],{admins:Array.from({length:6},(_,i)=>({username:'person'+i}))});
 const root=createRoot(document.getElementById('root'));
 window.start=async (access,uuid)=>{
 const w=uuid?await whiteboardService.GetWhiteboard(uuid):await whiteboardService.AddWhiteboard({title:'Д'.repeat(120)});
 window.savedObjects=async ()=>(await whiteboardService.GetWhiteboardDocument(w.uuid)).objects;
 window.access=access=>qc.setQueryData(accountsKeys.current(),{account:{username:'qa',isSuper:false,permissions:[{section:SECTION.whiteboards,access:ACCESS[access]}]}});
 window.access(access);
 root.render(<TooltipProvider><MemoryRouter initialEntries={['/whiteboards/'+w.uuid]}><QueryClientProvider client={qc}><Routes>
 <Route path="/whiteboards/:id" element={<WhiteboardEditor/>}/>
 </Routes></QueryClientProvider></MemoryRouter></TooltipProvider>);
 return w.uuid;
 };
 `,
  },
  bundle: true,
  write: false,
  outfile: 'whiteboard-layout.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
});

export async function prepareBoard(page) {
  await page.route('**/*', (r) =>
    r.request().isNavigationRequest()
      ? r.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
        })
      : r.abort(),
  );
  const openBoard = async (id) => {
    await page.goto('https://workspace.test/');
    await page.addStyleTag({ content: css });
    for (const name of ['tool-dock', 'sticker-picker'])
      await page.addStyleTag({
        path: 'src/components/managers/whiteboards/editor/' + name + '.css',
      });
    await page.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith('.js')).text });
    return page.evaluate((uuid) => window.start('WRITE', uuid), id);
  };
  return openBoard;
}
