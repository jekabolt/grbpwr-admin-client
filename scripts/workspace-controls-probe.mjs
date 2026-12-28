// Run after yarn build: node scripts/workspace-controls-probe.mjs
// Test the shipped components with a local form, no remote writes.
import assert from 'node:assert/strict';
import { readProbeStyles } from './probe-styles.mjs';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { build } from './probe-esbuild.mjs';

const css = readProbeStyles();
assert.ok(css, 'Run yarn build before testing the controls');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import {MemoryRouter,useLocation} from 'react-router-dom';
    import {LoginBlock} from 'components/login/login';
    import {DeliveryPanel} from 'components/managers/page/components/DeliveryPanel';
    import {TechCardTasksPanel} from 'components/managers/tech-card/components/tech-card-tasks-panel';
    import {SECTION} from 'constants/routes';
    import {ACCESS} from 'components/managers/accounts/utils/hooks';
    function TaskPanelProbe() {
      const location=useLocation();
      return <div data-search={location.search}>
        <TechCardTasksPanel techCardId={71} styleNumber={'J'.repeat(160)}/>
      </div>;
    }
    import {EntityPicker} from 'components/managers/tasks/components/entity-picker';
    import {OrdersList} from 'components/managers/orders-catalog/components/orders-list';
    import {DictionaryProvider} from 'lib/providers/dictionary-provider';
    import {FittingsReadonlyList} from 'components/managers/fittings/components/fittings-readonly-list';
    import {fittingKeys} from 'components/managers/fittings/components/useFittingQuery';
    import {BreakdownSizeChips} from 'components/managers/tech-card/components/nesting/dxf-piece-breakdown';
    import {CostEstimateField} from 'components/managers/tech-card/components/cost-estimate-field';
    import {DevExpensesField} from 'components/managers/tech-card/components/dev-expenses-field';
    import {devExpenseKeys,styleReadViewKeys} from 'components/managers/tech-card/components/useStyleReadViews';
    import {SewnLabelRow} from 'components/managers/tech-card/components/sewn-label-row';
    import {LabelFoldEditor} from 'components/managers/tech-card/components/label-fold-editor';
    function LabelPages(){
      const [label,setLabel]=useState({fold:'half',stitchLinesMm:'8,14'});
      return <div data-label-pages style={{maxWidth:650,padding:12}}>
        <LabelFoldEditor widthMm={35} heightMm={80} widthValue="35" heightValue="80" {...label}
          composition pages={12} disabled={false} onChange={patch=>{window.labelPatch=patch;setLabel(old=>({...old,...patch}))}}/>
      </div>
    }
    import {PackagingShelf} from 'components/managers/tech-card/components/packaging-shelf';
    function PackRows({editable}){
      const ids=Array.from({length:18},(_,i)=>i+1);
      const form=useForm({defaultValues:{
        packaging:{foldingMethod:'folded',packedSize:'',packedMediaIds:ids,packedMediaId:1},
        packagingItems:[{key:'tissue',pickedName:'Paper',materialId:4,bomLineKey:'paper',qtyPerGarment:1},
          {key:'tissue',pickedName:'X'.repeat(160),materialId:5,bomLineKey:'paper2',qtyPerGarment:2}],
        bomItems:[{lineKey:'paper',section:'TECH_CARD_BOM_SECTION_PACKAGING',materialId:4}],
        operations:[{historyKey:'op',bomLineKeys:['paper']}],
      }});
      window.readPack=()=>structuredClone(form.getValues());
      const media=ids.filter(id=>id!==2).map(id=>({media:{id,media:{thumbnail:{mediaUrl:'https://workspace.test/photo-'+id+'.png'}}}}));
      return <DictionaryProvider><FormProvider {...form}>
        <form data-pack onSubmit={e=>{e.preventDefault();window.packSubmitted=true}}>
          <fieldset className="min-w-0 p-3" disabled={!editable}>
            <PackagingShelf canEdit={editable} resolvedMedia={media}/>
          </fieldset>
        </form>
      </FormProvider></DictionaryProvider>
    }
    function LabelRows({editable}){
      const [expanded,setExpanded]=useState(null);
      const route=useLocation();
      const form=useForm({defaultValues:{
        garmentLabels:[
          {key:'brand',source:'stock',lineKey:'label-1',kind:'brand',heightMm:'18'},
          {key:'size',source:'stock',lineKey:'label-2',kind:'size',placement:'neck'},
        ],
        operations:[{operationNumber:20,work:'attach_label',labelKeys:['label-2']}],pieces:[],bomItems:[],
      }});
      window.readLabels=()=>form.getValues('garmentLabels');
      return <DictionaryProvider><FormProvider {...form}>
        <form data-label-form={route.search} onSubmit={e=>{e.preventDefault();window.labelsSubmitted=true}}>
          <fieldset className="min-w-0" disabled={!editable}>
            {['brand','size'].map(key=><SewnLabelRow key={key} labelKey={key} canEdit={editable} open={expanded===key} onOpenChange={open=>setExpanded(open?key:null)}
              title={key+' '+ 'Ю'.repeat(100)} material={{name:'Satin',hardwareAttrs:{dimensions:'35 x 20 mm'}}}/>)}
          </fieldset>
        </form>
      </FormProvider></DictionaryProvider>
    }
    function ReadOnlyCosts(){
      const [size,select]=useState(3);
      const [client]=useState(()=>{
        const cache=new QueryClient({defaultOptions:{queries:{enabled:false,staleTime:Infinity}}});
        cache.setQueryData(accountsKeys.current(),{account:{username:'qa',permissions:[{section:SECTION.costing,access:ACCESS.READ}]}});
        cache.setQueryData(styleReadViewKeys.costEstimate(71,8),{estimate:{unitCostBase:{value:'12'}}});
        cache.setQueryData(devExpenseKeys.list(71),{expenses:[1,2].map(id=>({
          id,sampleId:42,description:'item-'+id,amountBase:{value:String(id*10)},incurredAt:'2026-04-0'+id,
        }))});
        return cache;
      });
      const names=new Map(['XS','S','M','L','XL','XXL','XXXL','4XL','5XL'].map((name,i)=>[i+1,name]));
      return <QueryClientProvider client={client}><fieldset disabled className="min-w-0" data-costs>
        <BreakdownSizeChips sizeIds={[...names.keys()]} sizeId={size} sizeNameById={names} onChange={select}/>
        <CostEstimateField techCardId={71} techCard={{colorways:[{colorwayId:8,name:'navy'}]}} active/>
        <DevExpensesField techCardId={71} scopedSampleId={42}/>
      </fieldset></QueryClientProvider>
    }
    function NestedRows(){
      const location=useLocation();
      return <div data-route={location.pathname}>
        <DictionaryProvider>
          <OrdersList orders={[{id:14,uuid:'order-uuid-14',buyerFirstName:'Ю'.repeat(140),orderComment:'Z'.repeat(160),totalPrice:{value:'125000.00'},currency:'EUR'}]} isLoading={false} activeFilters={[]} onClearFilters={()=>{}}/>
        </DictionaryProvider>
        <FittingsReadonlyList modelId={21}/>
      </div>
    }
    function TestEntity(){
      const [value,setValue]=useState(0);
      const opts=Array.from({length:24},(_,i)=>({value:i+1,label:'Entity '+String(i+1).padStart(2,'0')}));
      return <form data-entity style={{width:270,marginTop:125}} onSubmit={e=>{e.preventDefault();window.entitySubmit=true}}>
        <EntityPicker value={value} onChange={v=>{window.entityPicked=v;setValue(v)}} config={{
          kind:'probe',empty:0,searchPlaceholder:'Find entity',emptyResult:'Missing entity',mode:'server',
          resolve:async v=>opts.find(x=>x.value===v),
          load:async q=>{await new Promise(r=>setTimeout(r,200));if(q==='bad'){if(!window.entityRetried){window.entityRetried=true;throw Error('offline')}return opts.slice(-1)}return opts.filter(x=>x.label.includes(q))}
        }}/>
      </form>;
    }
    import {AttachmentTiles} from 'components/managers/tasks/task-detail/attachment-tiles';
    function TestTiles(){
      const [ids,set]=useState(Array.from({length:12},(_,i)=>i+1));
      return <div data-attachments style={{width:'100%'}}><AttachmentTiles taskId={3} annotations={[]} files={[]} media={ids.map(id=>({id}))} onOpenMedia={i=>window.seen=i} onRemoveMedia={i=>{window.removed=i;set(ids.filter((v,j)=>i!==j))}}/></div>;
    }
    import {WorkspaceMenu} from 'components/shell/workspace-menu';
    function TestWorkspaceMenu(){return <WorkspaceMenu onLogOut={()=>{}} onSearch={()=>{}}/>}
    function TestChips(){
      const hit=k=>()=>window.chipHits=(window.chipHits||'')+k;
      return <form data-chips className="flex flex-col items-start gap-1" onClick={hit('p')} onSubmit={e=>{e.preventDefault();hit('s')()}}>
        <Chip onRemove={hit('a')}>Azure</Chip>
        <Chip onClick={hit('b')} onRemove={hit('c')} selected pressed>Blue</Chip>
        <Chip onRemove={hit('d')} disabled>Disabled</Chip>
        <fieldset disabled><Chip onClick={hit('e')} onRemove={hit('f')}>Frozen</Chip></fieldset>
        <Chip onRemove={hit('g')}><span>{'Ш'.repeat(140)}</span></Chip>
        <Chip nonForm onClick={hit('h')}>View</Chip>
      </form>;
    }
    import {MaterialPicker} from 'components/managers/materials/components/material-picker';
    function MovementFilters(){
      const [value,setValue]=useState(45);
      const [from,setDate]=useState('2026-09-10');
      return <div data-material={value} className="flex flex-col gap-2 p-4">
        <MaterialPicker placeholder="material" includeArchived value={value} onChange={setValue}/>
        <FilterDates from={from} onChange={setDate}/>
        <ChipRow scroll>{Array.from({length:18},(_,i)=>
          <Chip key={i} pressed={i===17} onClick={()=>window.lastType=i}>movement type {i}</Chip>)}</ChipRow>
      </div>
    }
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {FormProvider,useForm} from 'react-hook-form';
    import {EntryPage} from 'components/public-site/entry-page';
    import {useCamera} from 'components/managers/whiteboards/editor/use-camera';
    import {useRef} from 'react';
    import {Headline} from 'components/managers/library/browser/headline';
    import {ItemMenu} from 'components/managers/library/browser/folders';
    import {LibraryToolbar} from 'components/managers/library/browser/library-toolbar';
    import {EMPTY_FILTER} from 'components/managers/library/api/types';
    import {DueField} from 'components/managers/tasks/task-detail/inline-fields';
    import {DatePicker,DateRangePicker as FilterDates,Loader,Progress,Tiles,Tile} from 'ui';
    import {accountsKeys} from 'components/managers/accounts/utils/hooks';
    import {tasksKeys} from 'components/managers/tasks/hooks/useTasks';
    import {TaskRelations,BlockerMark} from 'components/managers/tasks/components/task-relations';
    import {TaskChecklist} from 'components/managers/tasks/components/task-checklist';
    import {AssigneesPicker} from 'components/managers/tasks/components/assignees-picker';
    import {emptyTaskInsert} from 'components/managers/tasks/api/types';
    import {MarkdownEditor} from 'components/shared/markdown-editor/markdown-editor';
    import {HorizontalPaging} from 'components/managers/tech-card/components/horizontal-paging';
    import {DataTable} from 'ui';
    function Paging({mode}){
      const [viewport, setViewport] = useState(null);
      return <div data-paging style={{width:'95vw'}}>
        <HorizontalPaging viewport={viewport} label={mode} frozenColumn={mode==='columns'}/>
        {mode==='columns'
          ? <DataTable scrollRef={setViewport}><tbody><tr>{Array.from({length:18},(_,i)=><td key={i}><div style={{width:80}}>XL</div></td>)}</tr></tbody></DataTable>
          : <div data-rail ref={setViewport} className='flex gap-2 overflow-x-auto'>{Array.from({length:7},(_,i)=><div key={i} style={{minWidth:230}}>picture</div>)}</div>}
      </div>
    }
    import {DateScrubber} from 'ui';
    const months=[{year:2026,month:12,count:12},{year:2026,month:11,count:10}];
    function MonthList(){
      const [list,setList]=useState(null);
      return <div data-month-list ref={setList} style={{width:'100%',height:350,overflowY:'auto'}}>
        <div style={{height:2200}}>library</div>
        <DateScrubber scrollEl={list} months={months} labelAt={(y)=>months[y>=1200?1:0]}
          offsetToScrollTop={(i)=>i*100}/>
      </div>
    }
    function NoteCase(){
      const [value,setValue]=useState('');
      return <div className='p-3'><MarkdownEditor value={value} onChange={setValue} library toolbar="always" ariaLabel="note"/><output data-markdown={value}/></div>
    }
    import {TaskComments} from 'components/managers/tasks/components/task-comments';
    import {TaskSearchField} from 'components/managers/tasks/components/task-search';
    import {BackLink,CopyToClipboard,ViewSwitch} from 'ui';
    import {ZoomControl as BoardZoom} from 'components/managers/whiteboards/editor/zoom-control';
    function BoardZoomTest(){
      const [zoom,setZoom]=useState(1);
      return <BoardZoom zoom={zoom} onStep={d=>setZoom(z=>z+d/4)} onReset={()=>setZoom(1)} onFit={()=>setZoom(0.5)}/>;
    }
    import {ViewerZoom} from 'components/shared/media-viewer/media-viewer-panels';
    import {CatalogStateBadge,CatalogCommerceTags} from 'components/managers/products-catalog/components/state-treatment';
    import {DartMenu} from 'components/managers/lekalo/dart-tool';
    import {ElasticMenu} from 'components/managers/lekalo/elastic-tool';
    import {FullnessMenu} from 'components/managers/lekalo/fullness-tool';
    import {SewMenu} from 'components/managers/lekalo/canvas-sewing';
    import {CutMenu} from 'components/managers/lekalo/cut-tool';
    import {DraftPointMenu} from 'components/managers/lekalo/draft-point-tool';
    import {ShirtColorwayMenu} from 'components/managers/lekalo/colorways';
    import {CadWorkbenchStudioRailsV1} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-studio-rails-v1';
    import {useCanvasSpecs} from 'components/managers/lekalo/canvas-specs';
    import {UnifiedTranslationFields} from 'components/shared/translation/unified-translation-fields';
    const productFields=[{name:'name',label:'Name'},{name:'description',type:'textarea',label:'Description',maxLength:2000}];
    import {useLayoutEffect, useRef} from 'react';
    import {SurfacePomMarks, positionSurfaceMarks, layoutPatternPomMarks, createSheetPomLayout, PatternPomMark} from 'components/managers/lekalo/pom-annotations';
    function PomTest(){
      const overlay=useRef(null);
      const [edge, place]=useState([1,1]);
      const marks=new Map(['callout:1','b','c','d'].map((id,i)=>[id,{
        pom:{id,name:'Ш'.repeat(100),code:'M'+i},
        reading:{mm:55,paths:[[[edge[0],edge[1],0]]]}
      }]));
      const endpoints=[{id:'a',label:'Start',world:[50,50,0]},{id:'b',label:'End',world:[edge[2]?55:79,50,0]}];
      useLayoutEffect(()=>{
        window.placePom=place;
        window.moved=[];
        const view=overlay.current.parentElement.getBoundingClientRect();
        positionSurfaceMarks(overlay.current,marks,([x,y])=>[x,y],view,'callout:1',undefined,undefined,endpoints);
      });
      // Separate local coordinate systems, one shared anchor on screen.
      const sheet = createSheetPomLayout([
        {pieceId:'front',transform:{toDisplay:p=>p,toSource:p=>p},
          entries:[{pom:{id:'front',code:'F'},points:[{x:80,y:40}]}]},
        {pieceId:'back',transform:{
          toDisplay:p=>({x:100-p.y,y:30+p.x}),
          toSource:p=>({x:p.y-30,y:100-p.x}),
        },entries:[{pom:{id:'back',code:'B'},points:[{x:10,y:20}]}]},
      ]);
      const labelledSheet = createSheetPomLayout([
        {pieceId:'front',transform:{toDisplay:p=>p,toSource:p=>p},
          entries:[{pom:{id:'front',code:'F'},points:[{x:80,y:40}]}],
          text:()=>[{at:{x:80,y:40},label:'FP_L'}]},
      ]);
      window.labelOffset = labelledSheet('front',1)[0].offset;
      window.sheetGap=[1,2,1].map(unit=>{
        const front=sheet('front',unit)[0].offset,back=sheet('back',unit)[0].offset;
        return Math.hypot(back.y-front.x,-back.x-front.y);
      });
      window.sheetEdges = [
        sheet('front',1,{x:0,y:-35,w:200,h:160})[0].offset.y,
        sheet('front',1,{x:0,y:-205,w:200,h:160})[0].offset.y,
        sheet('front',1)[0].offset.y,
      ];
      const entries=layoutPatternPomMarks(Array.from(marks.values(), ({pom})=>({
        pom,points:[{x:130,y:-90},{x:160,y:-110}]
      })),1);
      return <><div data-pom-test onPointerDownCapture={e=>window.capturedId=e.pointerId} style={{position:'relative',width:'min(100%, 300px)',height:300}}>
        <SurfacePomMarks overlayRef={overlay} marks={marks} selected="callout:1" onSelect={id=>window.picked=id}
          onMove={id=>window.move=id} endpoints={endpoints} display={mm=>String(mm)}
          onMoveEndpoint={(end,point,commit)=>window.moved.push({id:end.id,point,commit})}/>
      </div>
      <svg width="300" height="210">{entries.map(item=><PatternPomMark key={item.pom.id}
        {...item} layer="labels" unit={1} onSelect={()=>window.picked=item.pom.id} selected={false}/>)}</svg></>;
    }
    import {MannequinPoseToolbar} from 'components/managers/lekalo/stage-settings';
    function PoseTest(){
      const [degrees,setDegrees]=useState(0);
      window.poseValue=degrees;
      return <div style={{position:'relative',width:'100%'}}><MannequinPoseToolbar
        value={degrees} onChange={setDegrees} onReset={()=>setDegrees(0)}
        onFinish={ok=>window.poseAction=[ok,degrees]}/></div>;
    }
    import {useTaskMediaViewer} from 'components/managers/tasks/components/task-media-viewer';
    import {Section} from 'ui';
    function TaskViewerTest(){
      const picture="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
      const gallery=useTaskMediaViewer({
        media:[{id:1,fullSize:picture}],
        folderCount:1,
        files:[...Array.from({length:12},(_,i)=>({id:i+2,url:picture,fileName:i+'.png'})),
          ...Array.from({length:18},(_,i)=>({id:40+i,url:'drawing.dxf',fileName:i+'.dxf',contentType:'image/vnd.dxf'}))]
      });
      return <><Button onClick={()=>gallery.openFile(2)}>Open attachment</Button>
        <div style={{height:1220}}/>
        <Section id={gallery.sectionId} title="attachments · 32" defaultOpen={false} collapsible>
          <div style={{height:1350}}/>
          <div data-other-attachment=""><Button>First drawing</Button></div>
        </Section>{gallery.node}</>;
    }
    import {FileTile as TaskFileTile} from 'components/managers/files/components/file-tile';
    import {FileRow as LibraryFileRow} from 'components/managers/files/components/file-row';
    import {ItemPicture} from 'components/managers/library/components/item-thumb';
    function BrokenPreviewTest(){
      const [url,update]=useState('https://workspace.test/bad-thumb?rev=1');
      window.changePreview=update;
      const file={id:37,contentType:'application/pdf',sizeBytes:1000,fileName:'X'.repeat(100)+'-13.pdf',previewUrl:url,url:'file.pdf'};
      const props={file,onDetails:()=>window.openedFile=file.id,hideTopic:true,onPreviewError:()=>window.retries=(window.retries||0)+1};
      return <div style={{maxWidth:300}}>
        <div data-drawing style={{width:135}}><TaskFileTile {...props}/></div>
        <div data-drawing-row><LibraryFileRow {...props}/></div>
        <div data-library-thumb style={{width:130}}><ItemPicture item={{name:file.fileName,file}} load/></div>
      </div>
    }
    function TranslationTest(){
      const form=useForm({defaultValues:{translations:[]}});
      return <FormProvider {...form}><form style={{padding:10}} data-translations onSubmit={e=>e.preventDefault()}>
        <UnifiedTranslationFields fieldPrefix="translations" fields={productFields}/>
      </form></FormProvider>
    }
    function GrainTest(){
      const [saved,save]=useState(null);
      const vertices=[[0,0],[200,0],[200,200],[0,200]].map(([x,y])=>({pointMm:{x,y}}));
      const piece={pieceId:'Front',cameraMm:{minX:0,maxX:200,minY:0,maxY:200},contours:[{vertices}]};
      const controls=useCanvasSpecs({pieces:[piece]},save);
      return <div onPointerDown={controls.pick} onPointerMove={controls.moveGrainline}>
        <button onClick={()=>controls.begin('grainline')}>Start</button>
        <button aria-pressed={controls.snapGrainline} onClick={()=>controls.setSnapGrainline(!controls.snapGrainline)}>Snap</button>
        <svg data-grain width="200" height="200" style={{display:'block',touchAction:'none'}}>
          <g data-cad-zero-connect-piece="Front" transform="translate(0,200)">
            <rect y="-200" width="200" height="200"/>
            <path ref={controls.grainlinePreview} pointerEvents="none"/>
          </g>
        </svg>
        <output data-saved={JSON.stringify(saved?.points)}>{controls.error}</output>
      </div>
    }
    function RailTest(){
      const [finishing,setFinishing]=useState(false);
      const [covered,setCovered]=useState(false);
      window.setBottomPanel=setCovered;
      const [selectedPieceKeys,update]=useState([]);
      const pieces=['BP','FR','SL','Long'.repeat(32),'Locked'].map((label,i)=>({
        label,pieceId:String(i),focusable:i!==4,statusLabel:i===3?'Status'.repeat(8):'×1'
      }));
      const empty={options:[],value:null};
      const compact=innerWidth<768;
      return <CadWorkbenchStudioRailsV1 reviewOperations={<span/>} workspaceHeader={{
          compact,finishing,onModeChange:setFinishing,
          document:<PlacementActions desktop={!compact} part="file" fileTitle={'Shirt'.repeat(60)+' · M'}
            file={[{label:'Open',run:()=>window.fileAction='open'}]}/>,
          history:<PlacementActions desktop={!compact} part="history" undo={noop} redo={noop} file={[]}/>,
          actions:<Button size="xs" variant="secondary">Export</Button>,
        }}
        hideMannequinControls reviewOnly shellProps={{defaultViewMode:'desktop-only',hideWorkspaceDock:covered,desktop:null,mannequin:null,operationsPanel:null,workspaceControlsAtBottom:true,fixedWorkspaceControls:true,rulerInCanvasTools:true}}
        data={{designName:'Shirt',form:{pieces,selectedPieceKeys,mannequin:empty,mannequinVisible:false},specs:{size:empty,operations:null},seams:[]}}
        actions={{onSelectPiece:(key,{toggle})=>update(prev=>!toggle?[key]:prev.includes(key)?prev.filter(k=>k!==key):[...prev,key])}}/>;
    }
    function DisclosureCheck(){
      const [scale, setScale]=useState(1);
      return <div style={{maxWidth:'280px'}}>
        <details><summary>Choose a line from the list</summary><p>Selectable instructions</p><input aria-label="sample"/></details>
        <details><summary className="flex items-center">Long label that should wrap to another line on small touch screens</summary>Information</details>
        <CopyToClipboard text={'Q'.repeat(90)}/>
        <CopyToClipboard text="single" iconOnly/>
        <div className="bg-textColor text-bgColor"><ViewerZoom scale={scale} isZoomed={scale!==1} canZoomIn={scale<2} canZoomOut={scale>1}
          onZoomIn={()=>setScale(n=>n+0.5)} onZoomOut={()=>setScale(n=>n-0.5)} onReset={()=>setScale(1)}/></div>
      </div>
    }
    function SwitchTest() {
      const [value,setValue] = useState('a');
      const [count,increment] = useState(0);
      return <div data-changes={count} data-switch={value}>
        <button style={{position:'absolute',inset:0}} onClick={()=>increment(c=>c+100)}>Behind</button>
        <div style={{position:'relative',width:'fit-content',marginTop:value==='a'?0:170}}>
          <ViewSwitch label="Moving panel" options={[{label:'Overview',value:'a'},{label:'Callouts',value:'b'}]}
            value={value} onChange={v=>{increment(c=>c+1);setValue(v)}}/>
        </div>
      </div>
    }
    import {ImageCrop} from 'components/managers/whiteboards/editor/image-crop';
    function CropTest(){
      const [item,save]=useState({id:'i',kind:'image',imageSrc:mediaUrl,x:55,y:65,width:200,height:160,edits:0});
      return <svg width="300" height="300" style={{touchAction:'none'}} data-crop-edits={item.edits} data-crop-width={item.width}
        onPointerDownCapture={e=>window.cropPointer=e.pointerId}>
        <ImageCrop item={item} zoom={1} commit={next=>save(old=>({...old,...next,edits:old.edits+1}))}/>
      </svg>
    }
    import {ToolDock} from 'components/managers/whiteboards/editor/tool-dock';
    import {InsertMenu} from 'components/managers/whiteboards/editor/insert-menu';
    import {BoardMenu} from 'components/managers/whiteboards/editor/board-menu';
    import {ContextToolbar} from 'components/managers/whiteboards/editor/context-toolbar';
    import {SectionTitleEditor} from 'components/managers/whiteboards/editor/section-title';
    import {SectionView, BoardZoom as SectionZoom} from 'components/managers/whiteboards/objects/section';
    function SectionName(){
      const [editing,setEditing]=useState(true);
      const [title,save]=useState('Section');
      const [zoom,setZoom]=useState(1);
      const item={id:'a',kind:'section',text:title,x:(innerWidth-32)/zoom,y:112/zoom,width:168,height:400};
      const camera={x:0,y:0,zoom};
      window.editName=z=>{setZoom(z);setEditing(true)};
      const editor=editing&&<SectionTitleEditor item={item} camera={camera} save={save} close={()=>setEditing(false)}/>;
      return <div data-section-name={title} className="relative h-dvh overflow-hidden">
        <SectionZoom.Provider value={zoom}>
          <svg width="100%" height="100%"><g transform={'scale('+zoom+')'}>
            <SectionView item={item} editing={editing}/>
          </g></svg>
          {editor}
        </SectionZoom.Provider>
      </div>
    }
    import {BoardFind} from 'components/managers/whiteboards/editor/find';
    function FindTest({writable}){
      const [open,show]=useState(true);
      const [items,set]=useState(Array.from({length:40},(_,i)=>({id:String(i),text:(i===39?'A'.repeat(155):'')+'Tag '+i+(i===37||i===38?'-'+'Z'.repeat(110)+'-V'+i:''),locked:i===2})));
      return <div data-find-sample data-replaced={items.filter(i=>i.text.includes('New')).length} className='relative h-dvh'>
        {open&&<BoardFind items={items} writable={writable} close={()=>show(false)} commit={rows=>{set(rows);return true}} reveal={o=>window.revealed=o.id}/>}
      </div>
    }
    import {DrawingView} from 'components/managers/whiteboards/objects/drawing';
    import {useDrawing} from 'components/managers/whiteboards/editor/use-drawing';
    function StrokeControls(){
      const [ink,edit]=useState({id:'m',kind:'drawing',drawing:'marker',x:10,y:15,width:180,height:60,
        points:[{x:0,y:0},{x:1,y:1}]});
      const [selected,select]=useState(false);
      const drawing=useDrawing([ink], 'Editor', 1,
        () => { throw Error('tap added a stroke') },
        hit => select(hit.id === ink.id));
      return <div className="flex h-dvh flex-col items-center justify-center">
        <svg width="200" height="90"
          onPointerDown={e=>drawing.begin(e,{x:100,y:45},'marker')}
          onPointerUp={e=>drawing.update(e,{x:100,y:45},true)}>
          <DrawingView item={ink} selected={selected}/>
        </svg>
        {selected&&<ContextToolbar items={[ink]} single={ink} layoutCount={1} edit={edit}
          change={(_,patch)=>edit({...ink,...patch})}/>}
      </div>
    }
    function StickyControls(){
      const [note,edit]=useState({kind:'sticky',id:'note',width:240,height:240,color:'Blue',text:'Note'});
      return <div className="flex h-dvh items-center justify-center">
        <ContextToolbar items={[note]} single={note} layoutCount={1} edit={edit} sticky={noop}/>
      </div>
    }
    function BoardControls(){
      const [loadingGraded,setLoadingGraded]=useState(false);
      window.finishGrading=()=>setLoadingGraded(false);
      const image={kind:'image',id:'dxf',dxfSource:{name:'front-panel-with-a-very-long-production-filename.dxf',rul:{name:'front-panel-with-a-very-long-production-filename.rul'}}};
      const [tool,choose]=useState('select');
      const [stampPanel,onStampPanel]=useState(false);
      const [menu,open]=useState(null);
      const [style,update]=useState({marker:{stroke:'#000',strokeWidth:3},highlighter:{stroke:'#fff',strokeWidth:4},tape:'Fine grid',sticky:'Blue',shape:'Rectangle',shapeFill:'#fff',stamp:{id:'thumbs-up'}});
      // A real whiteboard takes focus on a canvas press. Radix can dismiss
      // via focusout before its deferred document pointer listener is ready.
      return <div tabIndex={0} aria-label="Whiteboard canvas" className='relative h-dvh'>
        <Button size="sm" onClick={e=>open(menu ? null : {x:innerWidth-24,y:innerHeight-32,trigger:e.currentTarget})}>Open board menu</Button>
        <div className='mx-2 flex justify-center'>
          <ContextToolbar items={[image]} single={image} layoutCount={1} openDxf={noop} openGraded={()=>setLoadingGraded(true)} loadingGraded={loadingGraded} replaceImage={noop} crop={noop}/>
        </div>
        {menu&&<BoardMenu label="Board" at={menu} close={()=>open(null)}
          items={[{label:'View',items:Array.from({length:10},(_,i)=>({label:'View command '+i,run:noop}))}]}/>}
        <ToolDock tool={tool} writable onTool={choose} style={style} setStyle={patch=>update({...style,...patch})} onActions={noop} stampPanel={stampPanel} onStampPanel={onStampPanel}>
          <InsertMenu writable mindmap={noop} code={noop} timer={noop} media={noop} library={noop} link={noop}/>
        </ToolDock>
      </div>
    }
    import {MentionPopup} from 'components/shared/markdown-editor/mention';
    function Mentions(){
      const [index,setIndex]=useState(0);
      window.lastMention=()=>setIndex(5);
      const items=Array.from({length:6},(_,i)=>({label:'Employee '+(i+1),handle:'person'+(i+1),role:'Designer'}));
      return <MentionPopup ui={{left:12,top:innerHeight-32,items,query:'Emp',index,pick:i=>{window.picked=i},dismiss:noop}}/>;
    }
    function TaskSearch(){
      const [query,setQuery]=useState('');
      return <TaskSearchField value={query} onChange={setQuery} onClear={()=>setQuery('')}/>;
    }
    import {RelatedTasks} from 'components/managers/tasks/components/related-tasks';
    import {moveItem} from 'components/managers/media/components/gallery-order';
    import {Chip, ChipRow, GenericPopover, GroupLabel, VoiceRecorder} from 'ui';
    function Dictation({align}) {
      const [phase,setPhase] = useState('idle');
      return <VoiceRecorder phase={phase} align={align} seconds={3} readLevel={()=>0}
        onStart={()=>setPhase('recording')} onCancel={()=>setPhase('idle')} onStop={()=>setPhase('idle')}/>;
    }
    import {FilePicker} from 'components/managers/tasks/components/file-attachments';
    import {BoardNameField} from 'components/managers/tasks/components/board-name-field';
    import {chestPomId} from 'components/managers/lekalo/chest-adjustment';
    import {ShirtPomTable} from 'components/managers/lekalo/pom-table';
    import {PhotoStage} from 'components/managers/fitting/components/photo-stage';
    import {EditRowItem} from 'components/managers/fitting/components/edit-row';
    import {FittingWorkspaceContext} from 'components/managers/fitting/components/workspace';
    import {ShirtMannequinSettingsMenu,defaultStageSettings} from 'components/managers/lekalo/stage-settings';
    import {PatternImportDxfPhaseECadWorkbenchSplitShellV1 as TechShell} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-split-shell-v1';
    import {PatternImportDxfPhaseECadWorkbenchSplitShellV1 as Shell} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-split-shell-v1';
    import {DateRangePicker} from 'components/managers/page/components/DateRangePicker';
    import {Swatch} from 'components/managers/tech-card/components/design/render/field-row';
    import {HelpMark} from 'components/managers/tech-card/components/costing-vocab';
    import {Slider} from 'components/managers/tech-card/components/design/playground/fields/slider';
    import {PantonePicker} from 'components/managers/tech-card/components/pantone-picker';
    import StatusFilter from 'components/managers/products-catalog/components/status-filter';
    import {Button,SectionHeader,ToggleSwitch,Input,Select,Textarea,CheckboxCommon} from 'ui';
    import {ShirtStageSettingsMenu} from 'components/managers/lekalo/stage-settings';
    import {CadWorkbenchFittingActionsV1 as PlacementActions} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-actions-v1';
    import {CadWorkbenchFittingToolbarV1 as FittingBar} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-fitting-toolbar-v1';
    import {SheetForm,SheetRow,SheetInput,SheetFoot,SheetSubmit,SheetLink,AgreeRow} from 'components/auth/sheet';
    import {AddressField} from 'components/auth/address';
    import {ConfirmationModal,TooltipProvider} from 'ui';
    import {ImportCsvModal} from 'components/managers/accounting/bank/components/import-csv-modal';
    import {BlockEditorDialog} from 'components/shared/block-editor-dialog';
    function DialogCase({mode}){
      const [open,setOpen]=useState(true);
      const [busy,setBusy]=useState(false);
      if(!open)return null;
      if(mode==='file-preview')return <ConfirmationModal
        open title={'LongFile'.repeat(60)+'.txt'} preview width="lg" fullScreen={innerWidth<768}
        onOpenChange={setOpen} onConfirm={noop} hideActions
        headerActions={<Button size="sm" aria-label="more">…</Button>}
        footerActions={<>
          <Button size="sm" variant="secondary" className="ui-menu-row">open</Button>
          <Button size="sm" variant="main" className="ui-menu-row" asChild><a href="#file">download</a></Button>
        </>}>
        <div data-preview style={{height:'100%',overflow:'auto'}}><div style={{height:1600}}/></div>
      </ConfirmationModal>;
      if(mode==='csv') return <ImportCsvModal onClose={()=>setOpen(false)}/>;
      if(mode==='block-draft')return <BlockEditorDialog editingUid="1" index={0} block={{type:'text',translations:[{body:'draft'}]}} typeLabel="text" isNew open onOpenChange={setOpen}>draft</BlockEditorDialog>;
      return <ConfirmationModal title={'X'.repeat(300)} footerHint={'Keep this reason visible. '.repeat(5)} open onOpenChange={setOpen}
        confirmLabel="save changes" confirmLoading={busy} closeOnConfirm={false} onConfirm={()=>{window.saves=(window.saves||0)+1;setBusy(true)}}>
        <div style={{height:1600}}>
          <Select native aria-label="native select" defaultValue="one" onChange={e=>window.nativeOption=e.target.value}>
            <option value="one">tech card</option><option value="">clear</option>
          </Select>
          <Select native aria-label="list box" size={5}><option>tech card</option></Select>
          scroll this form
        </div>
      </ConfirmationModal>;
    }
    const noop=()=>{};
    const mediaUrl='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="430" height="230"></svg>');
    const mediaById=new Map([1,2].map(id=>[id,{id,media:{fullSize:{mediaUrl}}}]));
    import {useNotchMarkTool} from 'components/managers/lekalo/notch-mark-tool';
    import {ShirtGradeLengthPanel} from 'components/managers/lekalo/grade-length-panel';
    import {CollarUnitPanel} from 'components/managers/lekalo/collar-unit-panel';
    import {DeleteDialog} from 'components/managers/library/browser/dialogs';
    function BatchCase({busy}){
      const files=Array.from({length:busy?12:1},(_,i)=>({file:{},ref:{id:i+1},name:'Shared-'+'w'.repeat(82)+'-'+(i+1)+'.jpg'}));
      return <DeleteDialog open items={files} busy={busy} processed={busy?6:0} incomplete={!busy}
        onOpenChange={noop} onDelete={items=>window.retry=items.map(x=>x.ref.id)}/>;
    }
    import {useFacingTool} from 'components/managers/lekalo/facing-tool';
    import {canvasToolPanelClass} from 'components/managers/lekalo/canvas-bottom-panel';
    import {CanvasSeamActions} from 'components/managers/lekalo/canvas-seam-review';
    function SeamActions(){
      const review={seam:{name:'Right sleeve '.repeat(14)},lengths:[200,208],ease:8,matches:false,
        sides:[[{pieceId:'SL_R'}],[{pieceId:'Right front upper armhole'}]]};
      return <div style={{margin:10}}>
        <CanvasSeamActions review={review} changeRatio={noop} edit={noop}
          measurements={{fixture:{pieceDisplayNames:new Map()},unit:'cm'}}
          walk={noop} trueCurves={noop} dismiss={()=>window.clearedSeam=true}/>
      </div>
    }
    function Facing(){
      const vertices=[[0,0],[200,0],[200,100],[0,100]].map(([x,y],i)=>({vertexId:String(i),pointMm:{x,y}}));
      const pieces=[{pieceId:'front',pieceLineKey:'1',contours:[{role:'cut-boundary',closed:true,vertices}]}];
      const fixture={pieces,tableProjection:{pieces},pieceFeatures:new Map(),unverifiedStitchContours:new Set(),seams:[]};
      const tool=useFacingTool({fixture,pieceLabels:new Map([['front','Front']]),onClose:noop,onFocusPiece:noop});
      return <div data-lekalo-local-shirt="" className="@container" style={{height:530,maxWidth:'calc(100vw - 20px)'}}>
        {tool.active ? <div className={canvasToolPanelClass}>{tool.controls}</div>
          : <Button onClick={()=>tool.begin()}>Facing</Button>}
      </div>
    }
    function Grades(){
      const edge={kind:'outline',key:'4',label:'Edge 4',mm:300};
      const rows=['34','36','38','40','42','44','46','48'].map((size,i)=>({size,mm:300+i}));
      return <div style={{height:730}}>
        <ShirtGradeLengthPanel baseSize="36" pieces={[{id:'front',label:'FRONT'}]} pieceId="front" edges={[edge]} edge={edge}
          rows={rows} color={()=>"black"} height={42} display="length" onHeight={noop} onPiece={noop} onEdge={noop}
          onPreview={size=>window.gradeAction=size} onDisplay={noop} onFit={()=>window.gradeAction='fit'} onClose={()=>window.gradeAction='close'} />
      </div>
    }
    import {useInternalDrawing} from 'components/managers/lekalo/internal-drawing';
    function Drawing(){
      const vertices=[[0,0],[100,0],[100,100],[0,100]].map(([x,y])=>({pointMm:{x,y}}));
      const piece={pieceId:'front',contours:[{vertices,closed:true,role:'cut-boundary'}],cameraMm:{minX:0,maxX:100,minY:0,maxY:100}};
      const [marks,save]=useState([]);
      const drawing=useInternalDrawing({pieces:[piece],seams:[]},mark=>save(all=>[...all,mark]),true);
      return <div>
        <Button onClick={()=>drawing.begin('ellipse')}>Ellipse</Button>
        <Button onClick={()=>drawing.begin('rectangle')}>Rectangle</Button>
        <div className='touch-none' onPointerDownCapture={drawing.pick} onPointerMoveCapture={drawing.move}
          onPointerUpCapture={e=>drawing.finishDrag(e)} onPointerCancelCapture={e=>drawing.finishDrag(e,true)}>
          <svg width="240" height="240" data-sheet-viewport="">
            <g data-cad-zero-connect-piece="front" transform="translate(30,210) scale(1.8)">
              <rect y="-100" width="100" height="100"/>
              <polyline ref={drawing.preview} pointerEvents="none"/>
            </g>
          </svg>
        </div>
        <output data-marks={JSON.stringify(marks)} data-points={drawing.draft?.points.length||0}>{drawing.error}</output>
      </div>
    }
    function Notch(){
      const [marks,setMarks]=useState([]);
      const vertices=[[0,0],[100,0],[100,100],[0,100]].map(([x,y],i)=>({pointMm:{x,y},vertexId:String(i),normalizedArc:i/4}));
      const piece={pieceId:'front',contours:[{vertices}],cameraMm:{minX:0,maxX:100,minY:0,maxY:100}};
      const tool=useNotchMarkTool({pieces:[piece],seams:[]},marks,setMarks,noop,noop,noop,()=>tool.begin('mark'));
      return <div>
        <button onClick={()=>tool.begin('notch')}>Start notch</button>
        <div onPointerDown={tool.pick}>
          <svg width="240" height="240" data-sheet-viewport="">
            <g data-cad-zero-connect-piece="front" transform="translate(60,160)"><rect y="-100" width="100" height="100"/></g>
          </svg>
        </div>
        <output data-notches={marks.length} data-top={String(tool.dockAtTop)} />
        {tool.controls}
      </div>
    }
    function Camera(){
      const viewport = useRef(null);
      const [x,setX]=useState(-5000);
      const {camera}=useCamera(viewport,{x,y:-3000,width:150,height:150},null,true);
      return <div id="camera" ref={viewport} style={{width:300,height:300}} data-x={camera.x} data-y={camera.y}
        data-zoom={camera.zoom} data-object={x} onClick={()=>setX(5000)} />;
    }
    function Photos({count}){
      const ids=Array.from({ length: count }, (_, i) => i + 1);
      const form=useForm({defaultValues:{mediaIds:ids,callouts:[{mediaId:1,kind:'pin',number:1,note:'Keep'}]}});
      const [currentMediaId,setCurrentMediaId]=useState(1);
      const [hotNumber,setHotNumber]=useState(null);
      const [pendingMark,setPendingMark]=useState(null);
      const [note,setNote]=useState('Edit');
      window.photoForm=form;
      window.pendingMark=pendingMark;
      return <FormProvider {...form}><FittingWorkspaceContext.Provider value={{
        mediaById,currentMediaId,setCurrentMediaId,changeRequests:[],hotNumber,setHotNumber,saveNow:noop,pendingMark,setPendingMark
      }}>
        <output data-photo={currentMediaId} data-pending={pendingMark?.kind||''} />
        <EditRowItem row={{number:1,note,target:'',status:'open'}} onNote={async value=>{setNote(value);return true}} onHover={noop} onResolved={noop} />
        <PhotoStage/>
      </FittingWorkspaceContext.Provider></FormProvider>
    }
    const root=createRoot(document.getElementById('root'));
    const qc=new QueryClient({defaultOptions:{queries:{enabled:false}}});
    qc.setQueryData(['materials','list','',true,'MATERIAL_PURPOSE_UNKNOWN'],{
      materials:Array.from({length:45},(_,i)=>({id:String(i+1),name:'Fabric '+(i+1),code:'CODE-'+(i+1)}))
    });
    qc.setQueryData([...fittingKeys.list({modelId:21}),'infinite',20],{
      pages:[{fittings:[{id:9,fitting:{modelId:21,productId:42}}],total:1}],pageParams:[0]
    });
    qc.setQueryData(['admins'],{admins:Array.from({length:10},(_,i)=>({username:'member-with-long-handle-'+i}))});
    import {Combobox} from 'ui';
    function ManyOptions(){
      return <div style={{width:240}}><Combobox name="names" size="sm" placeholder="select name"
        filter={query=>[{
          key:'A',label:'Name',
          options:Array.from({length:16},(_,i)=>({value:String(i),label:'Name '+i}))
            .filter(option=>option.label.toLowerCase().includes(query.toLowerCase()))
        }]}
        onSelect={value=>window.pickedName=value}/></div>
    }
    function People(){
      const [names,setNames]=useState([]);
      const [writes,record]=useState(0);
      return <div className='w-60 max-w-full' data-writes={writes} data-count={names.length}>
        <AssigneesPicker value={names} onChange={(v)=>{setNames(v);record(n=>n+1)}}/>
      </div>
    }
    const items=Array.from({length:80},(_,i)=>({id:i+1,content:'Check '+i+' '+('Я'.repeat(90)),isDone:[0,39,79].includes(i)}));
    const task=(i)=>({id:i,task:{...emptyTaskInsert(),title:'Same '+('З'.repeat(119))+' #'+i},boardId:1,ticker:'QA-'+i,
      status:'TASK_STATUS_TODO',parentTaskId:0,media:[],relations:[],archivedAt:'',checklist:[],statusSince:'',createdAt:'',updatedAt:''});
    const many={...task(1003),relations:Array.from({length:12},(_,i)=>({
      kind:'TASK_LINK_KIND_BLOCKED_BY',taskId:i+1,title:task(i+1).task.title,boardId:1,assignees:[],status:'TASK_STATUS_TODO'
    }))};
    qc.setQueryData(tasksKeys.list({parentTaskId:1003}),{tasks:Array.from({length:16},(_,i)=>task(101+i))});
    qc.setQueryData(tasksKeys.list({}),{tasks:[
      ...Array.from({length:16},(_,i)=>task(201+i)),
      {...task(217),relations:[{kind:'TASK_LINK_KIND_BLOCKED_BY',taskId:many.id}]},
    ]});
    qc.setQueryData(accountsKeys.current(),{account:{username:'qa',isSuper:false}});
    qc.setQueryData(tasksKeys.comments(1001),[]);
    qc.setQueryData(tasksKeys.comments(1002),Array.from({length:35},(_,i)=>({
      id:i+1,authorId:10,author:'qa',createdAt:'2026-01-01T10:00:00Z',
      body:'note '+(i+1)+' '+('Б'.repeat(i===34?1600:100))
    })));
    window.techTasks=(access,deep=false)=>{
      qc.setQueryData(accountsKeys.current(),{account:{username:'qa',isSuper:false,permissions:[{section:SECTION.tasks,access:ACCESS[access]}]}});
      qc.setQueryData(tasksKeys.boards(),[{id:1,name:'development',legacyBoard:'TASK_BOARD_DEVELOPMENT'}]);
      qc.setQueryData(tasksKeys.list({techCardId:71}),{tasks:Array.from({length:25},(_,i)=>({
        ...task(i+1),status:'TASK_STATUS_IN_PROGRESS',archivedAt:i===24?'2026-01-01':'',
        task:{...task(i+1).task,assignee:i===0?'':'Z'.repeat(90),
          assignees:i===0?[]:i===1?['Z'.repeat(90)]:['Z'.repeat(90),...Array.from({length:11},(_,n)=>'team'+n)],
          priority:'TASK_PRIORITY_URGENT',dueDate:'2025-01-01'},
      }))});
      root.render(<MemoryRouter key={access} initialEntries={['/tech-cards/71?tab=cost'+(deep?'&tasks=1':'')]}>
        <QueryClientProvider client={qc}><TaskPanelProbe/></QueryClientProvider>
      </MemoryRouter>);
    };
    window.show=mode=>root.render(<TooltipProvider><MemoryRouter key={mode==='nested-rows'?'rows':'workspace'}><QueryClientProvider client={qc}>
      {mode==='pack-edit'||mode==='pack-read'?<PackRows key={mode} editable={mode==='pack-edit'}/>:mode==='label-pages'?<LabelPages/>:mode==='labels-read'||mode==='labels-write'?<LabelRows key={mode} editable={mode==='labels-write'}/>:mode==='read-costs'?<ReadOnlyCosts/>:
       mode==='nested-rows'?<NestedRows/>:
       mode==='short-login'?<LoginBlock/>:
       mode==='delivery-warning'?<DeliveryPanel delivery={{shippedSample:20, deliveredSample:8, deliveredCoveragePct:40}}/>:
       mode==='view'?<div style={{height:'90vh'}}><Shell compactFittingLayout workspaceControlsAtBottom fixedWorkspaceControls defaultViewMode='mannequin-only'
        mannequin={<FittingBar clearBottomDock tool="select" settings={
          <ShirtStageSettingsMenu settings={defaultStageSettings} update={noop} showStage onShowStage={noop}/>
        } mannequin={<ShirtMannequinSettingsMenu settings={defaultStageSettings} update={noop} showBody onShowBody={noop}/>}>
          <Button variant="main" size="xs">Play</Button>
        </FittingBar>}
        workspaceStartAction={<ShirtColorwayMenu size="M" sizes={['M']} onChange={noop}
          value={{current:'one',choices:[{id:'one',name:'Ш'.repeat(64)}]}}/>}
        workspaceViewAction={<Button variant="secondary" size="xs">Techpack</Button>}
        /></div>:typeof mode==='number'?<Photos key={mode} count={mode}/>:
        ['csv','block-draft','busy-dialog','file-preview'].includes(mode)?<DialogCase key={mode} mode={mode}/>:
        mode==='voice-end'||mode==='voice-center'?<div data-voice-position={mode.slice(6)}><Dictation align={mode.slice(6)} key={mode}/></div>:
        mode==='layout'||mode==='layout-locked'?<fieldset data-layout-mode={mode} disabled={mode==='layout-locked'} style={{height:700,minWidth:0}}>
          <TechShell key={mode} editingLocked={mode==='layout-locked'} defaultOperationsMode='collapsed' desktop={<div>Pattern canvas</div>} mannequin={<div>Preview stage</div>} operationsPanel={<div>Steps</div>}/>
        </fieldset>:
        mode==='columns'||mode==='artifacts'?<Paging mode={mode}/>:
        mode==='months'?<MonthList/>:
        mode==='docked-pack'?<div style={{height:700}}>
          <Shell compactFittingLayout workspaceControlsAtBottom fixedWorkspaceControls defaultViewMode="desktop-only"
            desktop={<div>Pattern canvas</div>} mannequin={null} operationsPanel={null}
            dockWorkspaceOverlay resizableWorkspaceOverlay workspaceOverlay={<div>Measurements</div>}
            onCloseWorkspaceOverlay={()=>window.packClosed=true}/>
        </div>:
        mode==='pattern-options'?<div style={{height:700}}><Shell compactFittingLayout workspaceControlsAtBottom fixedWorkspaceControls defaultViewMode='desktop-only' desktop={<div>Pattern canvas</div>} mannequin={<div>Preview stage</div>} operationsPanel={<div>Steps</div>}/></div>:
        mode==='note'?<NoteCase/>:
        mode==='ranges'?<div className='grid gap-1 p-stack' data-ranges="">
          <Input type="range" min={0} max={100} defaultValue={50} aria-label="Width" className='w-full'/>
          <div className="bg-textColor p-stack">
            <Input type="range" min={0} max={100} defaultValue={50} aria-label="Exposure" className='w-full text-bgColor'/>
            <Input type="range" min={0} max={100} defaultValue={50} aria-label="Brush" className='h-40 w-8 [@media(pointer:coarse)]:w-11 text-bgColor [direction:rtl] [writing-mode:vertical-lr]'/>
          </div>
          <Input type="range" disabled aria-label="Disabled"/>
        </div>:
        mode==='delete-busy'||mode==='delete-retry'?<BatchCase busy={mode==='delete-busy'}/>:
        mode==='busy'?<div>
          <div data-loading=""><Loader/></div>
          <div className="w-40"><Loader label="loading tech card…"/></div>
          <Progress value={52}/>
          <div><Button variant="main" size="sm" done={false}>go</Button>
          <Button variant="main" size="sm" done={false} loading>go</Button>
          <Button variant="main" size="sm" done>go</Button></div>
          <div><Button variant="secondary" size="sm"><span>Long action</span></Button>
          <Button variant="secondary" size="sm" loading><span>Long action</span></Button></div>
          <div><Button variant="main" size="sm" loading loadingType="overlay">Apply</Button></div>
          <div style={{width:175}}><Tiles min={220}><Tile name="Board"/></Tiles></div>
        </div>:
        mode==='board-zoom'?<BoardZoomTest/>:
        mode==='pom-marks'?<PomTest/>:
        mode==='pose-test'?<PoseTest/>:
        mode==='task-media'?<TaskViewerTest/>:
        mode==='broken-preview'?<BrokenPreviewTest/>:
        mode==='translation'?<TranslationTest/>:
        mode==='grain'?<GrainTest/>:
        mode==='moving-tool'?<div data-moving-tool className="flex overflow-x-auto">
          <div className="shrink-0" style={{width:450}}/>
          <GenericPopover noTail className="w-60" openElement="Cut">
            <CutMenu onMode={noop}/>
          </GenericPopover>
        </div>:
        mode==='sequence'?<div data-sequence style={{width:266}}>
          <GroupLabel flush lead={<ChipRow>
            <ViewSwitch quiet label="sequence view" value="list" onChange={noop}
              options={[{label:'schematic',value:'schematic'},{label:'list',value:'list'}]}/>
            <Chip nonForm quiet onClick={noop}>fullscreen ⤢</Chip>
            <Chip nonForm quiet onClick={noop}>seams</Chip>
            <Chip nonForm quiet onClick={noop}>print ⎙</Chip>
          </ChipRow>}>sequence</GroupLabel>
        </div>:
        mode==='tool-help'?<div data-tool-help className="grid w-64 gap-2 p-2">
          <DartMenu mode="edge" width={10} profile="straight" style="straight" onMode={noop} onStyle={noop} onWidth={noop} onProfile={noop}/>
          <SewMenu onMode={noop}/>
          <ElasticMenu onMode={noop}/>
          <FullnessMenu shortcuts slashes="draw" onMode={noop} onSlashes={noop} onOpening={noop}/>
          <CutMenu onMode={noop}/>
          <DraftPointMenu onSheet={noop} onKind={noop} onGuidelines={noop}/>
        </div>:
        mode==='return-actions'?<div className="flex flex-col items-start">
          <BackLink to="/whiteboards">whiteboards</BackLink>
          <BackLink onClick={()=>window.backActivated=true}>back</BackLink>
          <BackLink to="/tasks">{'Ж'.repeat(160)}</BackLink>
        </div>:
        mode==='catalog-markers'?<div className="w-32">
          {['DRAFT','HIDDEN','ARCHIVED','ACTIVE'].map(status=><div key={status} data-catalog-status>
            <CatalogStateBadge status={'COLORWAY_LIFECYCLE_STATUS_'+status}/>
          </div>)}
          <div className="flex flex-wrap gap-1" data-commerce-tags>
            <CatalogCommerceTags product={{display:{merchandising:{salePercentage:{value:'25'},preorder:'2999-01-01'}},soldOut:true}}/>
          </div>
        </div>:
        mode==='rails'?<RailTest/>:
        mode==='disclosure'?<DisclosureCheck/>:
        mode==='moving-panel'?<SwitchTest/>:
        mode==='crop'?<CropTest/>:
        mode==='section-name'?<SectionName/>:
        mode==='find-test'||mode==='find-read'?<FindTest key={mode} writable={mode==='find-test'}/>:
        mode==='mentions'?<Mentions/>:
        mode==='stroke-controls'?<StrokeControls/>:
        mode==='sticky-controls'?<StickyControls/>:
        mode==='whiteboard'?<BoardControls/>:
        mode==='command-sizes'?<div className="p-stack">
          <div className="flex flex-wrap gap-1" data-compact="">
            {['main','secondary','underline','default'].map(v=><Button variant={v} size="xs" key={v}>A</Button>)}
            <Button variant="surface" className="size-4">B</Button>
            <Chip onClick={noop}>C</Chip>
          </div>
          <Button aria-label="image point" variant="surface" fixedGeometry className="size-4">D</Button>
          <PantonePicker name='probe' onPick={noop} />
          <fieldset disabled>
            <HelpMark title='Cost basis'>Cost explanation</HelpMark>
            <Swatch hex='#252525' size='inline' title='inline swatch'/>
            <Swatch hex='' size='inline' className='block h-8 w-full' title='wide swatch'/>
          </fieldset>
          <Slider steps={[{value:1,label:'one'},{value:2,label:'two'}]} label='steps' value={1} onChange={v=>window.step=v}/>
          <StatusFilter />
          <DateRangePicker period="custom" compareMode="previous" onPeriodChange={noop} onCompareModeChange={noop} />
        </div>:
        mode==='placement-actions'?<PlacementActions file={[]} part="history" undo={()=>window.undo=true} redo={()=>window.redo=true}/>:
        mode==='library-path'?<div data-library-path>
          <Headline loc={2} byId={new Map([[1,{id:1,name:'A'.repeat(120)}],[2,{id:2,parentId:1,name:'Б'.repeat(120)}]])}
            phone={innerWidth<960} renaming={false} onGo={v=>window.pathTarget=v}/>
          <Input aria-label="below path"/>
        </div>:
        mode==='grouped-options'?<ManyOptions/>:
        mode==='people'?<People/>:
        mode==='many'?<div className="p-3">
          <BlockerMark task={many} canWrite/>
          <TaskChecklist taskId={1003} items={items} canWrite/>
          <TaskRelations task={many} canWrite/>
        </div>:
        mode==='long-comments'?<TaskComments taskId={1002}/>:
        mode==='comments'?<TaskComments taskId={1001}/>:
        mode==='entity'?<TestEntity/>:
        mode==='task-tiles'?<TestTiles/>:
        mode==='small-nav'?<TestWorkspaceMenu/>:
        mode==='removable'?<TestChips/>:
        mode==='movements'?<MovementFilters/>:
        mode==='date-fields'?<div data-date-fields className="flex flex-col items-start gap-2">
          <DueField label="due" canWrite onChange={noop}/>
          <DueField label="start" row canWrite onChange={noop}/>
          <DueField label="static" canWrite={false} onChange={noop}/>
          <DueField label="due" overdue canWrite value="2025-01-20T12:00:00Z" onChange={v=>window.clearedDate=v===undefined}/>
          <DatePicker boxed onChange={noop}/>
          <FilterDates onChange={noop}/>
          <DatePicker value={new Date()} disabled onChange={noop}/>
        </div>:
        mode==='library-menu'?<ItemMenu bulk actions={{
          color:'', topics:[], assignedTopics:[{id:17,name:'Tag'.repeat(60)}],
          onLabels:delta=>window.menuChange=delta, onDelete:noop, onDownload:noop,
        }}/>:
        mode==='library-toolbar'?<div data-library-toolbar>
          <LibraryToolbar phone={innerWidth<640} filter={EMPTY_FILTER} onChange={noop} search="" onSearch={noop}
            sort="new" onSort={noop} view="grid" onView={noop} items={[]} onUpload={noop}
            folder={{onMove:noop,onRename:noop,onDelete:noop}}/>
        </div>:mode==='task-controls'?<div>
          <TaskSearch/>
          <RelatedTasks techCardId={7}/>
          <AttachmentTiles taskId={3} media={[101,102,103].map(id=>({id}))} files={[]} annotations={[]}
            onOpenMedia={()=>{}} onMoveMedia={(from,to)=>window.reordered=moveItem([101,102,103],from,to)}/>
          <Chip onClick={noop}>filter</Chip>
          <p>Copy this description</p>
          <div role="button" tabIndex={0} aria-label="choose sizes">S, M, L</div>
          <Input aria-label="editable" defaultValue="editable"/>
          <Textarea aria-label="comment" rows={3} autoGrow={false} defaultValue="Copy this comment"/>
          <label>Apply to size<CheckboxCommon onChange={next=>window.changed=next}/></label>
          <Select native aria-label="native size"><option>S</option><option>M</option></Select>
          {[undefined, 'sm', 'lg'].map(size => (
            <div key={size || 'default'} data-command-pair="" className="flex gap-2">
              <Button variant="secondary" size={size}>cancel</Button>
              <Button variant="main" size={size}>ok</Button>
              <Button variant="main" size={size} loading>ok</Button>
            </div>
          ))}
          <Select name="custom-size" placeholder="custom size" items={[{value:'S',label:'S'}]}/>
          <div className="relative">
            <Button variant="surface" className="absolute left-0 top-[700px] size-11" aria-label="place marker">+</Button>
          </div>
        </div>:
        mode==='attachments-save'?<FilePicker key={mode} selected={[1,2]} mediaIds={[90]}
          onDone={(next,base)=>new Promise(resolve=>{
            window.commits.push([next.fileIds, next.mediaIds, base.fileIds, base.mediaIds]);
            window.savePicker=resolve;
          })} onClose={()=>window.show('stack')}/>:
        mode.startsWith('attachments-mixed')?<FilePicker key={mode} selected={Array.from({length:64},(_,i)=>i+1)}
          fileName={id=>'Ш'.repeat(100)+'-'+id+'.dxf'} mediaIds={[90,91,92,93]}
          mediaName={id=>'Image-'+id} folderIds={[330]}
          onDone={async ({fileIds,mediaIds})=>{window.files=fileIds;window.media=mediaIds;return true}}
          onDoneFolders={async ids=>{window.folders=ids;return true}} onClose={()=>window.show('stack')}/>:
        mode==='attachments'?<FilePicker selected={Array.from({length:65},(_,i)=>i+1)}
          fileName={id=>'Ш'.repeat(100)+'-'+id+'.dxf'} mediaIds={[90,91,92,93]}
          onDone={async ({fileIds,mediaIds})=>{window.files=fileIds;window.media=mediaIds;return true}} onClose={noop}/>:
        mode==='blocked-collar'?<div style={{height:730}}>
          <CollarUnitPanel neckline={[{mm:200}]} linked={false} blocker='Stand (marks)' onClear={noop} onPreview={noop} onApply={noop} onClose={noop}/>
        </div>:
        mode==='seam-actions'?<SeamActions/>:
        mode==='facing'?<Facing/>:
        mode==='grades'?<Grades/>:
        mode==='drawing'?<Drawing/>:
        mode==='notch'?<Notch/>:
        mode==='camera'?<Camera/>:
        mode==='board'?<div id="testing-board" style={{width:270,maxWidth:'100%'}}>
          <BoardNameField name="rename" takenTickers={new Set(['ABC'])} initial="QA" initialTicker="QA" onSubmit={(value,ticker)=>window.renamed=[value,ticker]} onCancel={noop}/>
        </div>:
        mode==='pom'?<div className="@container" style={{width:351,maxWidth:'100%'}}>
          <ShirtPomTable onAdjustChest={noop} rows={[{pom:{id:chestPomId,code:'1',name:'Front panel length',parts:[],specMm:{M:718}},values:[718]}]}
            sizes={['M']} base='M' fitSize='M' unit='cm' grading={false} spec={{}} bodyRows={[]} demoRows={[]}
            measured3D={new Map()} onShow={noop} onChange={noop} onGradingChange={noop}/>
        </div>:
        mode==='stack'?<div className='flex flex-col gap-gutter' id='stack'>
          <SectionHeader className='mb-0' title='Tasks'/>
          <ToggleSwitch label='Show on canvas' onCheckedChange={()=>window.switchCount=(window.switchCount||0)+1}/>
        </div>:
        <div className="lk-site"><EntryPage mode="new" firstWorkspace={mode==='first'}>
          <SheetForm onSubmit={noop}>
            <SheetRow label='name' htmlFor='team'><SheetInput name='team' placeholder='ostra' /></SheetRow>
            <SheetRow label='address' htmlFor='address'>
              <AddressField check={{slug:'',word:mode==='invalid'?'taken':'',status:mode==='invalid'?'taken':'empty'}} onChange={noop}/>
            </SheetRow>
            <SheetFoot left={mode==='first'?<AgreeRow checked={false} onChange={noop}/>:<SheetLink onClick={noop}>cancel</SheetLink>}>
              <SheetSubmit disabled>continue</SheetSubmit>
            </SheetFoot>
          </SheetForm>
        </EntryPage></div>}
    </QueryClientProvider></MemoryRouter></TooltipProvider>);
    window.show('view');
  `,
  },
  bundle: true,
  write: false,
  // CSS modules imported by CAD controls produce a sibling stylesheet in memory.
  outfile: 'workspace-controls.js',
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
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    for (const [width, hasTouch] of [
      [1376, true],
      [1032, true],
      [375, true],
      [320, true],
      [1280, false],
    ]) {
      const p = await browser.newPage({
        viewport: { width, height: 900 },
        hasTouch,
        isMobile: hasTouch,
      });
      // Canvas hit areas and calendar cells retain the touch floor. A compact
      // command row and a drawing tool with a flyout have separate targets.
      const checkSize = hasTouch ? 44 : 32;
      const menuSize = width < 768 ? 32 : checkSize;
      const toolSize = width < 768 ? 36 : checkSize;
      const errors = [];
      p.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message.slice(0, 200));
      });
      p.setDefaultTimeout(15000);
      await p.route('**/*', (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: 'text/html',
              body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
            })
          : r.abort(),
      );
      await p.goto('https://workspace.test/');
      await p.addStyleTag({ content: css });
      await p.addStyleTag({ path: 'src/components/managers/whiteboards/editor/tool-dock.css' });
      await p.addStyleTag({ path: 'src/components/managers/whiteboards/editor/sticker-picker.css' });
      await p.addStyleTag({ path: 'src/components/managers/lekalo/canvas-seam-style.css' });
      for (const file of ['site', 'public-pages'])
        await p.addStyleTag({ path: 'src/components/public-site/' + file + '.css' });
      for (const file of outputFiles.filter((file) => file.path.endsWith('.css')))
        await p.addStyleTag({ content: file.text });
      await p.addScriptTag({ content: outputFiles.find((file) => file.path.endsWith('.js')).text });
      const group = p.locator('[aria-label="Workspace view"]');
      await group.waitFor();
      if (width === 1032) {
        await p.evaluate(() => window.show(14));
        await p.getByLabel('photo 14', { exact: true }).tap();
        const active = p.getByLabel('remove photo 14', { exact: true });
        await active.waitFor();
        for (const w of [390, 320, 1032]) {
          await p.setViewportSize({ width: w, height: 900 });
          // Don't use scrollIntoView or a Playwright action to reveal the active tile.
          await p.waitForFunction(() => {
            const tile = document.querySelector('[aria-label="photo 14"]');
            const bounds = tile.parentElement.parentElement.getBoundingClientRect();
            const box = tile.getBoundingClientRect();
            return box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
          });
        }
        await active.evaluate((node) => (node.parentElement.parentElement.scrollLeft = 0));
        await p.waitForTimeout(100);
        assert.equal(await active.evaluate((node) => node.parentElement.parentElement.scrollLeft), 0);
        console.log('fitting strip', engine.name(), '14 photos, rotation and manual scroll');
        await p.evaluate(() => window.show('view'));
        await group.waitFor();
      }
      const sizes = await group.locator(':scope > div > *').evaluateAll((nodes) =>
        nodes.map((e) => {
          const { height, width, x, right, y } = e.getBoundingClientRect(),
            s = getComputedStyle(e);
          return {
            height,
            width,
            x,
            right,
            y,
            style: [s.fontSize, s.lineHeight, s.textTransform, s.padding].join('/'),
          };
        }),
      );
      console.log(engine.name(), width, sizes.map((s) => s.width + 'x' + s.height).join(' '));
      assert.equal(sizes.length, 4);
      assert.equal(new Set(sizes.map((s) => s.style)).size, 1, JSON.stringify(sizes));
      assert.equal(new Set(sizes.map((s) => s.height)).size, 1);
      assert.equal(new Set(sizes.map((s) => s.y)).size, 1);
      for (const s of sizes) {
        assert.ok(s.x >= 0 && s.right <= width && s.height >= (hasTouch ? menuSize : 24));
        if (hasTouch) assert.ok(s.width >= 44);
      }
      const activate = (e) => (hasTouch ? e.tap() : e.click());
      await p.waitForFunction(() => {
        const bar = document.querySelector('[data-fixed-workspace-controls]');
        const shell = document.querySelector('[data-cad-workbench-split-shell-v1]');
        return parseFloat(shell.style.getPropertyValue('--cad-dock')) >= bar.offsetHeight + 16;
      });
      const stage = p.getByText('Stage', { exact: true });
      const playback = p.getByRole('group', {name: 'Fitting playback'});
      const settings = playback.getByRole('button', {name: 'Fitting settings'});
      const mannequin = playback.getByText('Mannequin', {exact: true});
      const fitting = await mannequin.boundingBox();
      assert.equal(await group.getByText('Mannequin', {exact: true}).count(), 0);
      assert.ok(await settings.isVisible());
      const dock = await group.boundingBox();
      const shade = p.getByRole('button', { name: /Ш+.*Size M/ });
      await shade.waitFor();
      const geometry = await shade.evaluate((n) => {
        const a = n.getBoundingClientRect();
        const size = n.lastElementChild.getBoundingClientRect();
        return [a.x, a.right, a.y, a.bottom, size.right <= a.right, n.contains(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2))];
      });
      assert.ok(geometry[0] >= 0 && geometry[1] <= width && geometry[4] && geometry[5], JSON.stringify(geometry));
      if (width < 768) {
        assert.ok(fitting.y + fitting.height <= geometry[2] - 4, JSON.stringify({ fitting, geometry }));
        assert.ok(geometry[3] <= dock.y - 4);
      }
      assert.ok(fitting.y + fitting.height <= dock.y - 4);
      if (hasTouch) assert.equal(fitting.height, width < 768 ? 32 : 44);
      await activate(settings);
      await activate(stage);
      await p.getByText('Background', { exact: true }).waitFor();
      await p.keyboard.press('Escape');
      await p.keyboard.press('Escape');
      await activate(mannequin);
      await p.getByText('Edit pose', { exact: true }).waitFor();
      await p.keyboard.press('Escape');
      {
        // Only the focused control may handle Enter/Space inside a clickable row.
        await p.evaluate(() => {
          window.rowCopies = [];
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: async value => { window.rowCopies.push(value); },
          } });
          window.show('nested-rows');
        });
        const route = () => p.locator('[data-route]').getAttribute('data-route');
        const copy = p.locator('button[title="copy order reference"]');
        const row = p.getByRole('link', {name:'order 14'});
        await copy.press('Enter');
        await copy.press('Space');
        assert.equal(await route(), '/');
        assert.deepEqual(await p.evaluate(() => window.rowCopies), ['order-uuid-14', 'order-uuid-14']);
        await p.evaluate(() => {
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
        });
        await activate(copy);
        assert.equal(await route(), '/');
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await p.evaluate(() => { delete navigator.clipboard; });
        await row.press('Enter');
        await p.waitForSelector('[data-route="/orders/order-uuid-14"]');
        if (width >= 1024) {
          await p.locator('a[href="/products/42"]').press('Enter');
          await p.waitForSelector('[data-route="/products/42"]');
        }
        const fittingRow = p.locator('[role="button"][tabindex="0"]:visible').filter({hasText:'#42'});
        await fittingRow.press('Space');
        await p.waitForSelector('[data-route="/fittings/9"]');
        console.log(engine.name(), width, 'nested rows OK');
      }
      {
        await p.route('**/photo-*.png',r=>r.fulfill({
          contentType:'image/svg+xml',
          body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="200"><rect width="160" height="200" fill="#ddd"/><text x="50" y="106" font-size="26">'+r.request().url().match(/photo-(\d+)/)[1]+'</text></svg>',
        }));
        await p.evaluate(()=>window.show('pack-edit'));
        const pack=p.locator('[data-pack]');
        const wide=pack.getByLabel('folded width cm');
        const high=pack.getByLabel('folded height cm');
        const button=name=>pack.getByRole('button',{name,exact:true});
        await high.fill('24');
        const first=await Promise.all([wide.inputValue(),high.inputValue()]);
        await wide.fill('36');
        await high.fill('25');
        await wide.fill('');
        const cleared=await Promise.all([wide.inputValue(),high.inputValue()]);
        await wide.fill('38');
        const rail=pack.locator('[data-packed-photos]');
        {
          await rail.waitFor();
          const size=await rail.evaluate(el=>[el.clientHeight,el.scrollHeight,el.clientWidth,el.scrollWidth]);
          assert.ok(size[0]===size[1] && size[0] < 210 && size[3]>size[2],JSON.stringify(size));
          await button('remove photo 18').scrollIntoViewIfNeeded();
          assert.ok(await rail.evaluate(el=>el.scrollLeft>0));
          await button('remove photo 1').scrollIntoViewIfNeeded();
        }
        const undo=pack.getByRole('button',{name:/^undo$/i});
        await activate(button('remove Paper'));
        await pack.getByLabel('per garment',{exact:true}).fill('7');
        const target=await undo.boundingBox();
        await activate(undo);
        const snapshot=await p.evaluate(()=>window.readPack());
        console.log(engine.name(),width,'packing',JSON.stringify({first,cleared,quantity:snapshot.packagingItems[1].qtyPerGarment,refs:snapshot.operations[0].bomLineKeys,undo:target.height}));
        assert.deepEqual(first,['','24']);
        assert.deepEqual(cleared,['','25']);
        assert.equal(snapshot.packaging.packedSize,'38 × 25');
        assert.equal(snapshot.packagingItems[1].qtyPerGarment,7);
        assert.deepEqual(snapshot.operations[0].bomLineKeys,['paper']);
        assert.ok(target.height>=(hasTouch?menuSize:24));
        await activate(button('remove photo 1'));
        assert.equal(await p.evaluate(()=>window.readPack().packaging.packedMediaId),2);
        await activate(undo);
        assert.deepEqual(await p.evaluate(()=>window.readPack().packaging.packedMediaIds),Array.from({length:18},(_,i)=>i+1));
        for (const index of [18, 9]) {
          const remove = button('remove photo ' + index);
          await remove.scrollIntoViewIfNeeded();
          await activate(remove);
          await rail.evaluate(node => { node.scrollLeft = 0; });
          await activate(undo);
          // Read the bounds before interacting with the restored tile. A tap
          // from Playwright would scroll it into view even on a broken build.
          assert.ok(await rail.evaluate((node, at) => {
            const b = node.getBoundingClientRect();
            const r = node.children[at].getBoundingClientRect();
            return r.left >= b.left - 1 && r.right <= b.right + 1;
          }, index - 1), 'restored package photo ' + index + ' in view');
          assert.deepEqual(await p.evaluate(()=>window.readPack().packaging.packedMediaIds),Array.from({length:18},(_,i)=>i+1));
          await rail.evaluate(node => { node.scrollLeft = 0; });
          await wide.fill('36');
          assert.equal(await rail.evaluate(node => node.scrollLeft), 0);
          await wide.fill('38');
        }
        assert.equal(await p.evaluate(()=>!!window.packSubmitted),false);
        await p.evaluate(()=>window.show('pack-read'));
        await pack.locator('fieldset[disabled]').waitFor();
        const preview=button('view packed photo 3');
        await preview.waitFor();
        const saved=await p.evaluate(()=>window.readPack());
        assert.equal(await button('view packed photo 2').count(),0);
        assert.equal(await pack.locator('input:enabled,button:enabled').count(),0);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await preview.scrollIntoViewIfNeeded();
        const photo=pack.getByRole('img',{name:'packed photo 3',exact:true});
        await photo.scrollIntoViewIfNeeded();
        const bounds=await photo.boundingBox();
        const center=[bounds.x+bounds.width/2,bounds.y+bounds.height/2];
        if(hasTouch) await p.touchscreen.tap(...center);
        else await p.mouse.click(...center);
        const viewer=p.getByRole('dialog',{name:'Media viewer'});
        await viewer.waitFor();
        await viewer.locator('img[src*="/photo-3."]').first().waitFor({state:'attached'});
        await p.keyboard.press('Escape');
        await viewer.waitFor({state:'hidden'});
        assert.deepEqual(await p.evaluate(()=>window.readPack()),saved);
        await p.unroute('**/photo-*.png');
        console.log(engine.name(),width,'packaging OK');
      }
      {
        await p.evaluate(()=>window.show('labels-read'));
        const labels=p.locator('[data-label-form]');
        const brand=labels.locator('[data-sewn-label="brand"]');
        const size=labels.locator('[data-sewn-label="size"]');
        const toggle=row=>row.locator('[aria-expanded]').first();
        await brand.waitFor();
        await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        const values=await p.evaluate(()=>window.readLabels());
        console.log(engine.name(),width,'label read',await toggle(brand).isEnabled(),values[0].widthMm);
        assert.equal(values[0].widthMm,undefined,'viewing a released label must preserve missing dimensions');
        assert.equal(await toggle(brand).isEnabled(),true);
        // The entire row opens, including its trailing caret outside the title.
        const header=await brand.boundingBox();
        const point=[header.x+header.width-8,header.y+header.height/2];
        if(hasTouch) await p.touchscreen.tap(...point);
        else await p.mouse.click(...point);
        await brand.locator('[data-label-artwork]').waitFor();
        assert.equal(await brand.locator('input:enabled').count(),0);
        assert.equal(await brand.locator('[data-placement-select] button:enabled').count(),0);
        assert.equal(await brand.locator('[data-label-grip]').count(),0);
        await toggle(brand).press('Space');
        assert.equal(await toggle(brand).getAttribute('aria-expanded'),'false');
        await toggle(size).press('Enter');
        await size.locator('[data-label-artwork]').waitFor();
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await activate(size.getByRole('button',{name:/^20 /}));
        await p.waitForSelector('[data-label-form*="tab=construction"][data-label-form*="op=20"]');
        assert.deepEqual(await p.evaluate(()=>window.readLabels()),values);
        await p.evaluate(()=>window.show('labels-write'));
        await p.waitForFunction(()=>window.readLabels()[0].widthMm==='35');
        assert.equal(await p.evaluate(()=>window.readLabels()[0].heightMm),'18');
        assert.equal(await brand.locator('[role="button"] button,button [role="button"]').count(),0);
        const place=brand.getByRole('button',{name:'no location',exact:true});
        await place.waitFor();
        const r=await place.boundingBox();
        assert.ok(r.width >= (hasTouch ? 44 : 24) && r.height >= (hasTouch ? menuSize : 24), JSON.stringify(r));
        await activate(place);
        await p.getByRole('option',{name:'new step',exact:true}).waitFor();
        await p.keyboard.press('Escape');
        await p.getByRole('listbox').waitFor({state:'hidden'});
        assert.equal(await toggle(brand).getAttribute('aria-expanded'),'true');
        await toggle(brand).press('Space');
        await toggle(brand).press('Enter');
        assert.equal(await p.getByRole('listbox').count(),0,'reopening must not replay last shortcut');
        assert.equal(await p.evaluate(()=>!!window.labelsSubmitted),false);
        await p.evaluate(()=>window.show('label-pages'));
        const pages=p.locator('[data-label-pages]');
        const page12=pages.getByRole('button',{name:'12',exact:true});
        await page12.waitFor();
        const canvas=pages.locator('[data-label-fold-editor]');
        const metrics=await pages.evaluate(el=>{
          const box=q=>el.querySelector(q).getBoundingClientRect();
          const chips=[...el.querySelectorAll('[aria-pressed]')];
          const chart=box('[data-label-fold-editor]');
          return [
            chart.top-Math.max(...chips.slice(0,12).map(c=>c.getBoundingClientRect().bottom)),
            Math.min(...chips.slice(12).map(c=>c.getBoundingClientRect().top))-chart.bottom,
            box('[aria-label="pages"]').top-box('[aria-label="width mm"]').bottom,
            box('[aria-label="fold at"]').top-box('[aria-label="pages"]').bottom,
            box('[aria-label="stitch at"]').top-box('[aria-label="fold at"]').bottom,
            el.scrollWidth-el.clientWidth,
          ];
        });
        console.log(engine.name(),width,'label gaps',metrics.join(','));
        assert.ok(metrics.slice(0,5).every(gap=>gap>=6) && metrics[5]===0);
        await activate(page12);
        assert.equal(await page12.getAttribute('aria-pressed'),'true');
        assert.equal(await canvas.evaluate(el=>getComputedStyle(el).touchAction),'auto');
        const dragMark=async (mark,offset,delta)=>{
          const {x,y,width:w,height:h}=await mark.boundingBox();
          const start={x:x+w/2,y:y+h/2+offset};
          const end={...start,y:start.y+delta};
          assert.equal(await mark.evaluate((node,pos)=>document.elementFromPoint(pos.x,pos.y)===node,start),true);
          if(engine===chromium && hasTouch){
            const cdp=await p.context().newCDPSession(p);
            await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
            for(let step=1;step<=5;step++)
              await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...start,y:start.y+delta*step/5}]});
            await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            await cdp.detach();
          }else{
            await p.mouse.move(start.x,start.y);
            await p.mouse.down();
            await p.mouse.move(end.x,end.y,{steps:5});
            await p.mouse.up();
          }
        };
        const setMarks=async value=>{
          const input=pages.getByLabel('stitch at',{exact:true});
          await input.fill(value);
          await input.blur();
        };
        const marks=()=>pages.getByLabel('stitch at',{exact:true}).inputValue();
        const fold=canvas.locator('[data-label-grip="fold"]');
        assert.equal(await fold.evaluate(el=>getComputedStyle(el).touchAction),'none');
        await dragMark(fold,15,18);
        await p.waitForFunction(()=>window.labelPatch?.foldLinesMm);
        const changed=await p.evaluate(()=>Number(window.labelPatch.foldLinesMm));
        assert.ok(changed>40 && changed<57,'offset preserved '+changed);
        const stitches=canvas.locator('[data-label-grip="stitch"]');
        assert.equal(await stitches.count(),2);
        // Both strokes overlap here. Start close to the first, under the second hit box.
        await dragMark(stitches.last(),-10,-5);
        assert.equal(await p.evaluate(()=>window.labelPatch.stitchLinesMm?.endsWith('14')),true);
        await setMarks('12,14,30');
        await dragMark(stitches.nth(1),-10,-5);
        assert.ok((await marks()).endsWith(',14,30'),'custom loop stitches kept');
        await setMarks('8,72');
        await dragMark(stitches.first(),0,6);
        const pair=(await marks()).split(',').map(Number);
        assert.ok(pair[0]>8 && pair[0]+pair[1]===80,'paired loop still mirrors');
        await activate(pages.getByRole('button',{name:'half',exact:true}));
        await setMarks('8,14');
        await dragMark(stitches.last(),-10,24);
        assert.ok((await marks()).startsWith('14,'),'crossing preserves adjacent stitch');
        console.log(engine.name(),width,'label grip',changed,await marks());
        console.log(engine.name(),width,'sewn labels OK');
      }
      {
        await p.evaluate(() => window.show('read-costs'));
        const costs = p.locator('[data-costs]');
        const sizes = costs.getByRole('radio');
        const details = costs.locator('[aria-label^="breakdown"]');
        const sort = costs.locator('th [role=button]');
        await sizes.first().waitFor();
        assert.equal(await sizes.count(), 9);
        assert.equal(await details.count(), 1);
        assert.equal(await sort.count(), 2);
        const metrics = await costs.locator('[role=radio],th [role=button],[aria-label^="breakdown"]').evaluateAll(
          nodes => nodes.map(n => [n.offsetWidth,n.offsetHeight])
        );
        console.log(engine.name(),width,'read-only controls',JSON.stringify(metrics));
        assert.ok(metrics.every(([w,h]) => w >= (hasTouch ? 44 : 24) && h >= (hasTouch ? menuSize : 24)));
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await activate(sizes.last());
        assert.equal(await sizes.last().getAttribute('aria-checked'), 'true');
        await sizes.last().press('Home');
        await sizes.first().press('ArrowRight');
        assert.equal(await sizes.nth(1).getAttribute('aria-checked'), 'true');
        const disclosure = await details.boundingBox();
        assert.ok(disclosure.x >= 0 && disclosure.x + disclosure.width <= width, 'breakdown visible before scroll');
        await activate(details);
        assert.equal(await details.getAttribute('aria-expanded'), 'true');
        assert.equal(await costs.locator('td[colspan="6"]').first().isVisible(), true);
        await details.press('Space');
        assert.equal(await details.getAttribute('aria-expanded'), 'false');
        await sort.last().press('Enter');
        assert.equal(await costs.locator('th[aria-sort]').getAttribute('aria-sort'), 'descending');
        await activate(sort.last());
        assert.equal(await costs.locator('th[aria-sort]').getAttribute('aria-sort'), 'ascending');
        console.log(engine.name(), width, 'read-only costs OK');
      }
      await p.evaluate(() => window.show('disclosure'));
      const disclosure = p.locator('summary').first();
      await disclosure.waitFor();
      for (const field of await p.locator('summary,button[aria-label="Copy to clipboard"]').all()) {
        const r = await field.boundingBox();
        const minHeight = await field.evaluate((n) => n.tagName === 'SUMMARY') ? checkSize : menuSize;
        assert.ok(r.width >= checkSize && r.height >= minHeight, JSON.stringify(r));
      }
      assert.equal(await p.getByRole('button', { name: 'Copy to clipboard' }).count(), 2);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      assert.equal(
        await disclosure.evaluate(
          (el) => getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect,
        ),
        'none',
      );
      await activate(disclosure);
      const paragraph = p.getByText('Selectable instructions');
      await paragraph.waitFor();
      assert.notEqual(
        await paragraph.evaluate(
          (el) => getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect,
        ),
        'none',
      );
      await p.getByLabel('sample').fill('keep this');
      await disclosure.focus();
      await p.keyboard.press('Enter');
      await paragraph.waitFor({ state: 'hidden' });
      await p.keyboard.press('Space');
      await paragraph.waitFor();
      assert.equal(await p.getByLabel('sample').inputValue(), 'keep this');
      const zoomIn = p.getByRole('button', { name: 'Zoom in' });
      const zoomOut = p.getByRole('button', { name: 'Zoom out' });
      const zoomReset = p.getByRole('button', { name: 'Reset zoom' });
      for (const control of [zoomIn, zoomOut, zoomReset]) {
        const rect = await control.boundingBox();
        assert.equal(rect.height, menuSize);
        assert.ok(rect.width >= checkSize);
        assert.equal(await control.evaluate((el) => getComputedStyle(el).borderRadius), '0px');
      }
      assert.ok(await zoomOut.isDisabled());
      assert.ok(await zoomReset.isDisabled());
      await activate(zoomIn);
      assert.equal(await zoomReset.textContent(), '150%');
      await activate(zoomIn);
      assert.ok(await zoomIn.isDisabled());
      await activate(zoomOut);
      assert.equal(await zoomReset.textContent(), '150%');
      await activate(zoomReset);
      assert.equal(await zoomReset.textContent(), '100%');
      await p.evaluate(() => window.show('board-zoom'));
      const boardZoom = p.getByRole('group', { name: 'Zoom', exact: true });
      await boardZoom.waitFor();
      const zoomButtons = await boardZoom.locator('button').evaluateAll((buttons) =>
        buttons.map((b) => [b.offsetWidth, b.offsetHeight, getComputedStyle(b).borderRadius]),
      );
      assert.equal(zoomButtons.length, 4);
      for (const [w, h, radius] of zoomButtons) {
        assert.ok(w >= menuSize && h === menuSize && radius === '0px', JSON.stringify(zoomButtons));
      }
      await activate(zoomOut);
      await boardZoom.getByText('75%').waitFor();
      await activate(zoomIn);
      await boardZoom.getByText('100%').waitFor();
      await activate(boardZoom.getByRole('button', { name: /fit/i }));
      await activate(boardZoom.getByText('50%'));
      await boardZoom.getByText('100%').waitFor();
      {
        await p.evaluate(() => window.show('return-actions'));
        await p.getByRole('link', { name: 'whiteboards' }).waitFor();
        const actions = await p.locator('a,button').evaluateAll(nodes => nodes.map(n => {
          const r = n.getBoundingClientRect();
          const css = getComputedStyle(n);
          return [r.height, r.right <= innerWidth, css.userSelect || css.webkitUserSelect, css.borderRadius];
        }));
        assert.equal(actions.length, 3);
        for (const [height, inside, selection, radius] of actions) {
          assert.ok(height >= menuSize && inside && selection === 'none' && radius === '0px', JSON.stringify(actions));
        }
        await activate(p.getByRole('button', { name: 'back' }));
        assert.equal(await p.evaluate(() => window.backActivated), true);
        await p.evaluate(() => window.show('catalog-markers'));
        const markers = p.locator('[data-catalog-status]');
        await markers.first().waitFor();
        const states = await markers.evaluateAll((nodes) =>
          nodes.map((node) => {
            const badge = node.firstElementChild;
            if (!badge) return null;
            const style = getComputedStyle(badge);
            return [
              badge.textContent.trim(), badge.querySelectorAll('svg').length,
              badge.offsetHeight, style.borderRadius, style.backgroundColor, style.color,
              node.scrollWidth - node.clientWidth,
            ];
          }),
        );
        assert.equal(states.length, 4);
        assert.equal(states[3], null);
        const visible = states.slice(0, 3);
        assert.deepEqual(visible.map(([text]) => text), ['draft', 'hidden', 'archived']);
        assert.equal(new Set(visible.map((row) => row[4])).size, 3);
        for (const [, icons, height, radius, bg, fg, spill] of visible) {
          assert.equal(icons, 1);
          assert.equal(height, visible[0][2]);
          assert.equal(radius, '0px');
          assert.notEqual(bg, fg);
          assert.equal(spill, 0);
        }
        const trade = p.locator('[data-commerce-tags] > span');
        assert.deepEqual(await trade.allTextContents(), ['-25%', 'preorder', 'sold out']);
        assert.ok(await trade.evaluateAll((tags) =>
          tags.every((tag) => tag.offsetHeight === tags[0].offsetHeight && getComputedStyle(tag).borderRadius === '0px'),
        ));
        if (width >= 1200) {
          await p.evaluate(() => window.show('docked-pack'));
          const pack = p.getByRole('separator', { name: 'Resize Tech Pack panel' });
          await pack.waitFor();
          const box = await pack.boundingBox();
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          if (hasTouch) {
            assert.ok(await pack.evaluate((n) => {
              const r = n.getBoundingClientRect();
              return [-21, 21].every((dx) =>
                n.contains(document.elementFromPoint(r.x + r.width / 2 + dx, r.y + r.height / 2)),
              );
            }));
          }
          await p.mouse.move(x, y);
          await p.mouse.down();
          await p.mouse.move(width - 100, y, { steps: 6 });
          await p.mouse.up();
          assert.equal(await p.evaluate(() => window.packClosed), true);
        }
        await p.evaluate(() => window.show('rails'));
        await p.locator('[data-cad-studio-rails]').waitFor();
        const studioHeader = p.locator('header[aria-label="Workbench document"]');
        await studioHeader.waitFor({ timeout: 3500 });
        const file = studioHeader.getByRole('button', { name: 'File actions' });
        const title = 'Shirt'.repeat(60) + ' · M';
        const heading = studioHeader.getByRole('heading', { name: title });
        if (width >= 960) {
          const row = await studioHeader.locator('button').evaluateAll((buttons) =>
            buttons.map((button) => {
              const { x, right, y, height } = button.getBoundingClientRect();
              return [x, right, y, height, button.textContent || button.ariaLabel];
            }),
          );
          assert.deepEqual(row.map((r) => r[4]), [
            title, 'Undo', 'Redo', 'Pattern', 'Finishing', 'Tools', 'Summary', 'Assembly Order', 'Export',
          ]);
          assert.ok(row.every((r) => r[2] === row[0][2] && r[3] === (hasTouch ? 44 : 32)), JSON.stringify(row));
          assert.ok(Math.abs(row[1][0] - row[0][1] - 4) < 0.1);
          assert.ok(Math.abs(row[2][0] - row[1][1] - 4) < 0.1);
          assert.ok(Math.abs(row[8][0] - row[7][1] - 25) < 0.1);
          assert.ok(row[3][0] >= row[2][1] + 11 && row[5][0] >= row[4][1] + 11);
          if (width >= 1200) assert.ok(Math.abs((row[3][0] + row[4][1]) / 2 - width / 2) < 1);
          const controls = await studioHeader.locator('button').evaluateAll(nodes =>
            nodes.slice(3).map(n => getComputedStyle(n).textTransform),
          );
          assert.ok(controls.every(value => value === 'uppercase'), JSON.stringify(controls));
          const modes = studioHeader.getByRole('group', { name: 'Editing workspace' });
          for (const name of ['Finishing', 'Pattern']) {
            const tab = modes.getByRole('button', { name });
            if (hasTouch) await tab.tap();
            else await tab.click();
            assert.equal(await tab.getAttribute('aria-pressed'), 'true');
            assert.equal(await modes.locator('[aria-pressed=true]').count(), 1);
            await p.waitForFunction((el) => {
              const css = getComputedStyle(el);
              return css.borderBottomColor === css.color;
            }, await tab.elementHandle(), { timeout: 2500 });
            assert.deepEqual(await tab.evaluate((el) => {
              const css = getComputedStyle(el);
              return [css.borderTopWidth, css.borderLeftWidth, css.borderRightWidth,
                css.borderBottomWidth, css.borderBottomColor === css.color];
            }), ['0px', '0px', '0px', '2px', true]);
          }
          for (const name of ['Undo', 'Redo']) {
            const control = studioHeader.getByRole('button', { name, exact: true });
            assert.equal(await control.locator('[data-glyph=' + name.toLowerCase() + ']').count(), 1);
            assert.equal(await control.innerText(), '');
          }
          assert.equal((await studioHeader.boundingBox()).height, row[0][3] + 9);
        }
        assert.equal(await file.textContent(), title);
        assert.equal(await file.locator('button,a').count(), 0);
        const area = await file.boundingBox();
        assert.equal(area.width, (await heading.boundingBox()).width);
        assert.ok(area.width >= 44 && area.height >= (width < 768 ? 32 : hasTouch ? 44 : 24));
        const docMenu = p.getByRole('dialog').filter({ hasText: title });
        for (const x of [3, area.width / 2, area.width - 3]) {
          const position = { x, y: area.height / 2 };
          if (hasTouch) await file.tap({position});
          else await file.click({position});
          await docMenu.waitFor();
          assert.ok(await docMenu.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          await p.keyboard.press('Escape');
          await docMenu.waitFor({state:'hidden'});
        }
        await file.press('Enter');
        await activate(docMenu.getByRole('button', { name: 'Open', exact: true }));
        await docMenu.waitFor({ state: 'hidden' });
        assert.equal(await p.evaluate(() => window.fileAction), 'open');
        const viewSwitch = width < 768
          ? studioHeader.getByRole('button', { name: 'View and size' })
          : p.locator('[data-fixed-workspace-controls]');
        await viewSwitch.waitFor();
        await p.evaluate(() => window.setBottomPanel(true));
        await viewSwitch.waitFor({ state: 'hidden' });
        await p.waitForFunction(() =>
          document.querySelector('[data-cad-workbench-split-shell-v1]').style.getPropertyValue('--cad-dock') === '0px',
        );
        await p.evaluate(() => window.setBottomPanel(false));
        await viewSwitch.waitFor();
        if (width < 768) {
          const viewMenu = studioHeader.getByRole('button', { name: 'View and size' });
          await viewMenu.waitFor();
          assert.equal(await p.locator('[data-fixed-workspace-controls],[data-cad-layout-menu]').count(), 0);
          const commands = await studioHeader.locator('button').evaluateAll((buttons) =>
            buttons.map((b) => {
              const r = b.getBoundingClientRect();
              return [r.y, r.height, b.scrollWidth <= b.clientWidth + 1];
            }),
          );
          assert.equal(commands.length, 5);
          assert.equal(new Set(commands.map(([y]) => y)).size, 1, JSON.stringify(commands));
          assert.ok(commands.every(([,height,fits]) => height === 32 && fits), JSON.stringify(commands));
          await activate(viewMenu);
          const views = p.getByRole('group', { name: 'Workspace view' });
          await views.waitFor();
          assert.equal(await views.getByRole('button', {name:'Both'}).count(), 0);
          await activate(views.getByRole('button', {name:'Fitting'}));
          await views.waitFor({state:'hidden'});
          assert.equal((await viewMenu.innerText()).trim(),'3D');
        }
        const missed = await studioHeader.locator('button').evaluateAll((buttons) =>
          buttons.flatMap((button) => {
            const b = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) &&
              b.left >= 0 && b.right <= innerWidth && button.scrollWidth <= button.clientWidth + 1
              ? [] : [[button.textContent, b.x, b.y, b.width, b.height]];
          }),
        );
        assert.deepEqual(missed, []);
        if (width >= 1200) {
          const divider = p.getByRole('separator', { name: 'Resize Design tools' });
          const bounds = await divider.boundingBox();
          const x = bounds.x + bounds.width / 2;
          const y = bounds.y + bounds.height / 2;
          if (hasTouch) {
            assert.ok(await divider.evaluate((n) => {
              const r = n.getBoundingClientRect();
              return [-21, 21].every((dx) =>
                n.contains(document.elementFromPoint(r.x + dx, r.y + r.height / 2)),
              );
            }));
          }
          await p.mouse.move(x, y);
          await p.mouse.down();
          await p.mouse.move(x + 60, y, { steps: 4 });
          await p.mouse.up();
          assert.equal(await divider.getAttribute('aria-valuenow'), '240');
          await divider.press('ArrowLeft');
          assert.equal(await divider.getAttribute('aria-valuenow'), '216');
          await p.mouse.move(x + 36, y);
          await p.mouse.down();
          await p.mouse.move(x - 85, y, { steps: 5 });
          await p.mouse.up();
          await divider.waitFor({ state: 'hidden' });
          await activate(studioHeader.getByRole('button', { name: 'Design tools' }));
          await divider.waitFor();
          assert.equal(await divider.getAttribute('aria-valuenow'), '216');
          await divider.press('Home');
        }
      }
      const patterns = p.getByRole('list', { name: 'Patterns' });
      const panels = p.getByRole('button', { name: 'Pattern tools and panels' });
      if (width < 768) await activate(panels);
      if (width < 1200) await activate(p.getByRole('button', { name: 'Design tools', exact: true }));
      await patterns.waitFor();
      const checks = patterns.getByRole('checkbox');
      const pieceLabels = patterns.getByRole('button');
      assert.equal(await checks.count(), 4);
      assert.equal(await pieceLabels.count(), 4);
      assert.equal(await patterns.getByText('Locked').count(), 1);
      const invalid = await patterns.evaluate((list, min) =>
        [...list.querySelectorAll('button')].filter(el => el.offsetHeight < min ||
          el.offsetWidth < min || el.scrollWidth > el.clientWidth + 1 ||
          el.getBoundingClientRect().right > list.getBoundingClientRect().right + 1
        ).map(el => [el.textContent, el.offsetWidth, el.offsetHeight]), checkSize);
      assert.deepEqual(invalid, []);
      const chosen = () => patterns.locator('button[aria-pressed=true]').count();
      await activate(pieceLabels.first());
      assert.equal(await chosen(), 1);
      assert.ok(await checks.first().isChecked());
      await activate(checks.nth(1));
      assert.equal(await chosen(), 2);
      await activate(checks.first());
      assert.equal(await chosen(), 1);
      assert.ok(await checks.nth(1).isChecked());
      await activate(pieceLabels.nth(2));
      assert.ok(await checks.nth(2).isChecked());
      assert.equal(await chosen(), 1);
      await checks.first().focus();
      await p.keyboard.press('Space');
      assert.equal(await chosen(), 2);
      if (!hasTouch) {
        await pieceLabels.nth(1).click({ modifiers: ['Shift'] });
        assert.equal(await chosen(), 3);
        await pieceLabels.nth(1).click({ modifiers: ['Control'] });
        assert.equal(await chosen(), 2);
      }
      await p.evaluate(() => window.show('grain'));
      const grain = p.locator('[data-grain]');
      const startGrain = p.getByRole('button', { name: 'Start', exact: true });
      const snap = p.getByRole('button', { name: 'Snap', exact: true });
      const pickPoint = (x, y) => hasTouch
        ? grain.tap({ position: { x, y } })
        : grain.click({ position: { x, y } });
      for (const constrained of [true, false]) {
        await activate(startGrain);
        await pickPoint(40, 80);
        if (constrained) await activate(snap);
        await pickPoint(160, 100);
        const saved = JSON.parse(await p.locator('output').getAttribute('data-saved'));
        assert.equal(await snap.getAttribute('aria-pressed'), 'false');
        assert.ok(Math.abs(saved[1].y - saved[0].y - (constrained ? 0 : -0.1)) < 0.01);
      }
      if (!hasTouch) {
        await activate(startGrain);
        await pickPoint(40, 80);
        await grain.click({ position: { x: 160, y: 100 }, modifiers: ['Shift'] });
        const saved = JSON.parse(await p.locator('output').getAttribute('data-saved'));
        assert.equal(saved[1].y, saved[0].y);
      }
      {
        await p.evaluate(() => window.show('moving-tool'));
        const bar = p.locator('[data-moving-tool]');
        const trigger = bar.getByRole('button', { name: 'Cut' });
        await trigger.waitFor();
        await bar.evaluate(n => { n.style.width = '280px'; n.scrollLeft = n.scrollWidth; });
        await activate(trigger);
        const help = p.getByRole('button', { name: 'Help for Cut', exact: true });
        await help.waitFor();
        await bar.evaluate(n => { n.scrollLeft = 0; });
        await p.waitForFunction(() => {
          const menu = document.querySelector('[aria-label="Cut options"]');
          const rect = menu?.closest('[data-radix-popper-content-wrapper]')?.getBoundingClientRect();
          return rect && rect.left >= 7 && rect.right <= innerWidth - 7;
        });
        const cut = p.getByRole('group', {name:'Cut options'});
        const inside = await cut.evaluate(n => {
          const box = n.closest('[data-radix-popper-content-wrapper]').getBoundingClientRect();
          return [box.left, box.right, innerWidth];
        });
        assert.ok(inside[0] >= 7 && inside[1] <= inside[2] - 7, JSON.stringify(inside));
        await activate(help);
        assert.equal(await help.getAttribute('aria-expanded'), 'true');
        await p.keyboard.press('Escape');
      }
      {
        await p.evaluate(() => window.show('sequence'));
        const strip = p.locator('[data-sequence]');
        await strip.waitFor();
        const actions = strip.locator('[role=radio],[role=button]');
        assert.equal(await actions.count(), 5);
        for (const available of [266, 321, 470]) {
          await strip.evaluate((node, px) => { node.style.width = px + 'px'; }, Math.min(available, width));
          const metrics = await strip.evaluate(node => {
            const frame = node.getBoundingClientRect();
            const buttons = [...node.querySelectorAll('[role=radio],[role=button]')];
            return buttons.map(button => {
              const b = button.getBoundingClientRect();
              return [b.width, b.height, b.left >= frame.left && b.right <= frame.right + 1,
                button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))];
            });
          });
          assert.ok(metrics.every(([w,h,inside,hit]) => w >= (hasTouch ? 44 : 24) && h >= (hasTouch ? menuSize : 24) && inside && hit), JSON.stringify(metrics));
        }
      }
      {
        await p.evaluate(() => window.show('tool-help'));
        const help = p.locator('[data-tool-help] button[aria-label^="Help for "]');
        await help.first().waitFor();
        const layout = await help.evaluateAll(nodes => nodes.map(n => {
          const box = n.getBoundingClientRect();
          const key = n.parentElement.querySelector('kbd')?.getBoundingClientRect();
          const row = n.parentElement.parentElement;
          return [n.ariaLabel, box.width, box.height, key ? key.left - box.right : null, row.scrollWidth - row.clientWidth];
        }));
        assert.ok(layout.length >= 9);
        for (const [, w, h, gap, overflow] of layout) {
          assert.ok(w === checkSize && h === menuSize && (gap === null || gap === 4) && overflow <= 1, JSON.stringify(layout));
        }
        const dart = p.getByRole('button', { name: 'Help for Fish-eye dart', exact: true });
        await activate(dart);
        assert.equal(await dart.getAttribute('aria-expanded'), 'true');
        await activate(dart);
        assert.equal(await dart.getAttribute('aria-expanded'), 'false');
      }
      await p.evaluate(() => window.show('pom-marks'));
      await p.waitForSelector('[data-pom-in-3d]');
      const badges = await p.locator('[data-pom-in-3d] > span, [data-pom-on-piece] [role=button] > rect:last-of-type').evaluateAll(nodes =>
        nodes.map(node => {
          const ink = node.getBoundingClientRect();
          const hit = node.parentElement.getBoundingClientRect();
          return [ink.height, hit.height, ink.width <= hit.width];
        }),
      );
      assert.ok(badges.length > 4 && badges.every(([height, hit, fits]) =>
        height >= 19 && height <= 20 && hit >= checkSize && fits), JSON.stringify(badges));
      const {x, y} = await p.evaluate(() => window.labelOffset);
      assert.ok(Math.abs(x) >= 25 || Math.abs(y) >= 18, 'Badge covers the piece name');
      const separation = await p.evaluate(() => window.sheetGap);
      const [belowTools, aboveDock, withoutBounds] = await p.evaluate(() => window.sheetEdges);
      assert.ok(belowTools >= checkSize / 2 + 5 && aboveDock <= -checkSize / 2 - 5 && withoutBounds === 0);
      assert.ok(separation.every((gap) => gap >= checkSize + 4), JSON.stringify(separation));
      for (const edge of [[1,1],[99,1],[99,99],[1,99],[50,50]]) {
        const targets=await p.evaluate(async edge=>{
          window.placePom(edge);
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          return [...document.querySelectorAll('[data-pom-test] button, [data-pom-on-piece] [role=button]')].map(b=>{
            const r=b.getBoundingClientRect();
            const top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            const view=b.closest('[data-pom-test],svg').getBoundingClientRect();
            return [r.x,r.y,r.width,r.height,b.contains(top),
              r.x>=view.x-.1 && r.y>=view.y-.1 && r.right<=view.right+.1 && r.bottom<=view.bottom+.1,
              b.tagName==='BUTTON'?getComputedStyle(b).borderRadius==='0px':!b.querySelector('rect[rx]'),
              !!b.closest('[data-pom-caption]')];
          });
        },edge);
        assert.equal(targets.length,11);
        assert.ok(targets.every(([, ,w,h,hit,inside,square,caption])=>
          w>=checkSize-.1 && h>=(caption ? menuSize : checkSize)-.1 && hit && inside && square), JSON.stringify({edge,targets}));
        for (const [i,[x,y,w,h]] of targets.entries()) for(const [a,b,c,d] of targets.slice(i+1)){
          assert.ok(x+w<=a+.1 || a+c<=x+.1 || y+h<=b+.1 || b+d<=y+.1, JSON.stringify({edge,targets}));
        }
        for(const [i,mark] of (await p.locator('[data-pom-in-3d]').all()).entries()){
          await activate(mark);
          assert.equal(await p.evaluate(()=>window.picked),['callout:1','b','c','d'][i]);
        }
      }
      await activate(p.getByLabel('Move callout M0'));
      assert.equal(await p.evaluate(()=>window.move),'callout:1');
      const endpoint=await p.locator('[data-pom-surface-endpoint="a"]').boundingBox();
      const pomCx=endpoint.x+endpoint.width/2, pomCy=endpoint.y+endpoint.height/2;
      await p.mouse.move(pomCx-10,pomCy+6);
      await p.mouse.down();
      await p.mouse.move(pomCx+4,pomCy+9);
      await p.mouse.up();
      const pomLast=await p.evaluate(()=>window.moved.at(-1));
      assert.ok(pomLast?.commit && pomLast.id==='a' && Math.abs(pomLast.point[0]-pomCx-14)<1 &&
        Math.abs(pomLast.point[1]-pomCy-3)<1,JSON.stringify({pomLast,pomCx,pomCy}));

      await p.mouse.move(pomCx,pomCy);
      await p.mouse.down();
      await p.mouse.move(pomCx+12,pomCy);
      await p.locator('[data-pom-surface-endpoint="a"]').evaluate(b=>{
        const cancel = id => b.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:id}));
        cancel(window.capturedId+1);
        cancel(window.capturedId);
      });
      await p.mouse.up();
      const pomCanceled=await p.evaluate(()=>window.moved.at(-1));
      assert.ok(pomCanceled?.id==='a' && !pomCanceled.commit && !pomCanceled.point,JSON.stringify(pomCanceled));
      const pomClose=await p.evaluate(async ()=>{
        window.placePom([20,80,true]);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return [...document.querySelectorAll('[data-pom-surface-endpoint]')].map(b=>{
          const r=b.firstElementChild.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        });
      });
      assert.deepEqual(pomClose,[true,true]);
      // Keep the synthetic mouse away from keyboard-only picker tests.
      await p.mouse.move(width-1,899);

      await p.evaluate(() => window.show('pose-test'));
      const posePanel = p.getByRole('toolbar', { name: 'Mannequin pose' });
      await posePanel.waitFor();
      const poseInput = posePanel.getByLabel('Torso twist', {exact:true});
      const poseDown = posePanel.getByLabel('Decrease Torso twist');
      const poseUp = posePanel.getByLabel('Increase Torso twist');
      const poseDone = posePanel.getByText('Done', {exact:true});
      const poseReset = posePanel.getByText('Reset pose', {exact:true});
      const poseCancel = posePanel.getByText('Cancel', {exact:true});
      const poseResult = () => p.evaluate(()=>window.poseValue);
      const poseBoxes=await posePanel.locator('input,button').evaluateAll(nodes=>nodes.map(b=>{
        const r=b.getBoundingClientRect();
        return [r.width,r.height,r.left,r.right,b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
      }));
      assert.equal(poseBoxes.length,6);
      assert.ok(poseBoxes.every(([w,h,l,r,t])=>w>=checkSize && h===menuSize && l>=0 && r<=width && t), JSON.stringify(poseBoxes));
      await activate(poseDown);
      assert.equal(await poseInput.inputValue(),'-1');
      await activate(poseUp);
      assert.equal(await poseResult(),0);
      await poseInput.fill('');
      assert.ok(await poseDone.isDisabled());
      await poseInput.pressSequentially('-12');
      assert.equal(await poseInput.inputValue(),'-12');
      assert.equal(await poseResult(),-12);
      await poseInput.fill('-15');
      assert.ok(await poseDown.isDisabled());
      await poseInput.fill('15');
      assert.ok(await poseUp.isDisabled());
      for(const invalid of ['-16','16','2.1']){
        await poseInput.fill(invalid);
        assert.equal(await poseInput.getAttribute('aria-invalid'),'true');
        assert.equal(await poseResult(),15);
        assert.ok(await poseDone.isDisabled());
        assert.ok(await posePanel.getByRole('alert').isVisible());
        assert.ok(await posePanel.evaluate(b=>b.scrollWidth<=b.clientWidth));
      }
      await activate(poseReset);
      assert.equal(await poseInput.inputValue(),'0');
      assert.ok(await poseDone.isEnabled());
      await activate(poseDown);
      await activate(poseDone);
      assert.deepEqual(await p.evaluate(()=>window.poseAction),[true,-1]);
      await activate(poseCancel);
      assert.deepEqual(await p.evaluate(()=>window.poseAction),[false,-1]);

      await p.evaluate(() => window.show('task-media'));
      const openMedia=p.getByText('Open attachment',{exact:true});
      await openMedia.focus();
      await p.keyboard.press('Enter');
      const mediaScreen=p.locator('[data-media-viewer]');
      const otherFiles=mediaScreen.getByRole('button',{name:'Show other attachments (19)'});
      await otherFiles.waitFor();
      const mixedBox=await otherFiles.boundingBox();
      assert.ok(mixedBox.height>=menuSize && mixedBox.x+mixedBox.width<=width);
      const counter=mediaScreen.getByText('media 2 / 13',{exact:true}).filter({visible:true});
      await counter.waitFor();
      assert.ok(await counter.evaluate(n=>n.scrollWidth<=n.clientWidth));
      await p.keyboard.press('ArrowRight');
      await mediaScreen.getByText('media 3 / 13',{exact:true}).filter({visible:true}).waitFor();
      await p.keyboard.press('Escape');
      await mediaScreen.waitFor({state:'detached'});
      await p.waitForFunction(()=>document.activeElement?.textContent==='Open attachment');
      assert.equal(await p.locator('[data-section-collapsed]').count(),1);
      await p.keyboard.press('Enter');
      await counter.waitFor();
      await activate(otherFiles);
      await mediaScreen.waitFor({state:'detached'});
      await p.waitForFunction(()=>document.activeElement?.textContent==='First drawing');
      const firstDoc=await p.getByText('First drawing',{exact:true}).boundingBox();
      assert.ok(firstDoc.y>=0 && firstDoc.y+firstDoc.height<=900);
      await p.evaluate(()=>window.scrollTo(0,0));
      await p.route('https://workspace.test/bad-thumb*',r=>r.request().url().endsWith('rev=1')
        ? r.abort('failed') : r.fulfill({contentType:'image/png',body:'broken image bytes'}));
      await p.evaluate(()=>{window.retries=0;window.show('broken-preview')});
      const previewRoot=p.locator('[data-drawing]');
      const fallbackText=previewRoot.getByText('preview unavailable',{exact:true});
      const previewImgs=p.locator('[data-drawing] img,[data-drawing-row] img,[data-library-thumb] img');
      const waitFallback=async()=>{
        await fallbackText.waitFor();
        await p.waitForFunction(()=>!document.querySelector('[data-drawing] img,[data-drawing-row] img,[data-library-thumb] img'));
        assert.ok(await previewRoot.evaluate(b=>b.scrollWidth<=b.clientWidth && b.innerText.toLowerCase().includes('pdf')));
        assert.ok(await p.locator('[data-library-thumb]').evaluate(b=>b.innerText.toLowerCase().includes('pdf')));
        await activate(previewRoot.getByRole('button').first());
        assert.equal(await p.evaluate(()=>window.openedFile),37);
      };
      await waitFallback();
      assert.equal(await p.evaluate(()=>window.retries),2);
      await Promise.all([
        p.waitForResponse(r=>r.url().endsWith('bad-thumb?rev=2') && r.status()===200),
        p.evaluate(()=>window.changePreview('https://workspace.test/bad-thumb?rev=2'))
      ]);
      await waitFallback();
      assert.equal(await p.evaluate(()=>window.retries),2);
      await p.evaluate(()=>window.changePreview('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='));
      await p.waitForFunction(()=>[...document.querySelectorAll('[data-drawing] img,[data-drawing-row] img,[data-library-thumb] img')]
        .filter(img=>img.naturalWidth===1).length===3);
      assert.equal(await fallbackText.count(),0);
      assert.equal(await previewImgs.count(),3);
      await Promise.all([
        p.waitForResponse(r=>r.url().endsWith('bad-thumb?rev=3') && r.status()===200),
        p.evaluate(()=>window.changePreview('https://workspace.test/bad-thumb?rev=3'))
      ]);
      await waitFallback();
      assert.equal(await p.evaluate(()=>window.retries),4);
      await p.evaluate(() => window.show('translation'));
      const translation = p.locator('[data-translations]');
      const description = translation.getByLabel('description *', { exact: true });
      await description.waitFor();
      const names = translation.locator('button[aria-pressed]');
      assert.ok(await names.count() > 1);
      const positions = () => names.evaluateAll((els) =>
        els.map((el) => [el.offsetWidth, el.offsetHeight, el.offsetLeft, el.offsetTop]),
      );
      const start = await positions();
      // The seven language chips use the compact command strip on phones.
      assert.ok(start.every(([w,h]) => w >= menuSize && h >= menuSize), JSON.stringify(start));
      const chipsFit = () => names.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1));
      assert.ok(await chipsFit());
      const empty = await description.boundingBox();
      const longName = 'Ж'.repeat(156);
      const productName = translation.getByLabel('name *', { exact: true });
      await productName.fill(longName);
      const paragraphText = 'Длинное описание '.repeat(53);
      await description.fill(paragraphText);
      const grown = await description.boundingBox();
      assert.ok(grown.height > empty.height && grown.height <= 480);
      assert.deepEqual(await positions(), start);
      assert.ok(await chipsFit(), 'Completion marks must fit beside language codes');
      await activate(names.nth(1));
      await p.waitForFunction(() => document.querySelector('[data-translations] textarea').value === '');
      await activate(names.first());
      await p.waitForFunction(() => document.querySelector('[data-translations] textarea').value !== '');
      assert.equal(await description.inputValue(), paragraphText);
      assert.equal(await productName.inputValue(), longName);
      await description.fill(paragraphText.repeat(12));
      assert.equal(await description.getAttribute('aria-invalid'), 'true');
      const scrollable = await description.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return [el.offsetHeight, el.scrollTop, el.scrollWidth - el.clientWidth];
      });
      assert.equal(scrollable[0],480);
      assert.ok(scrollable[1] > 0 && scrollable[2] <= 1);
      await description.fill('');
      assert.equal((await description.boundingBox()).height, empty.height);
      assert.equal(await description.getAttribute('aria-invalid'), 'false');
      assert.ok(await translation.evaluate(el => el.scrollWidth <= el.clientWidth));
      await p.evaluate(() => window.show('moving-panel'));
      const callouts = p.getByRole('radio', { name: 'Callouts' });
      const panelChanges = p.locator('[data-switch]');
      await activate(callouts);
      await p.waitForTimeout(100);
      assert.equal(await panelChanges.getAttribute('data-switch'), 'b');
      assert.equal(await panelChanges.getAttribute('data-changes'), '1');
      await callouts.focus();
      await p.keyboard.press('ArrowLeft');
      assert.equal(await panelChanges.getAttribute('data-switch'), 'a');
      assert.equal(await panelChanges.getAttribute('data-changes'), '2');
      if (hasTouch) {
        const pointer = {
          pointerType: 'touch',
          pointerId: 6,
          isPrimary: true,
          clientX: 10,
          clientY: 20,
        };
        await callouts.dispatchEvent('pointerdown', pointer);
        await callouts.dispatchEvent('pointermove', { ...pointer, clientY: 65 });
        await callouts.dispatchEvent('pointerup', pointer);
        await callouts.dispatchEvent('click', { detail: 1 });
        assert.equal(await panelChanges.getAttribute('data-changes'), '2');
        await activate(callouts);
        assert.equal(await panelChanges.getAttribute('data-changes'), '3');
      }
      await p.evaluate(() => window.show('crop'));
      const crop = p.locator('[data-crop-edits]');
      await crop.waitFor();
      const grips = crop.getByRole('button');
      assert.equal(await grips.count(), 8);
      for (const handle of await grips.all()) {
        const { x, y, width: w, height: h } = await handle.boundingBox();
        assert.equal(w, 44);
        assert.equal(h, 44);
        assert.equal(
          await handle.evaluate(
            (el, { x, y }) => document.elementFromPoint(x + 22, y + 22)?.parentElement === el,
            { x, y },
          ),
          true,
        );
      }
      const topLeft = crop.getByRole('button', { name: 'Crop nw' });
      const { x: cx, y: cy } = await topLeft.boundingBox();
      const begin = { x: cx + 4, y: cy + 4 };
      const end = { x: begin.x + 30, y: begin.y + 20 };
      const dragCrop = async (cancel) => {
        if (hasTouch && engine === chromium) {
          const c = await p.context().newCDPSession(p);
          const send = (type, touchPoints) =>
            c.send('Input.dispatchTouchEvent', { type, touchPoints });
          await send('touchStart', [begin]);
          await send('touchMove', [end]);
          await send(cancel ? 'touchCancel' : 'touchEnd', []);
          await c.detach();
        } else {
          await p.mouse.move(begin.x, begin.y);
          await p.mouse.down();
          await p.mouse.move(end.x, end.y, { steps: 4 });
          if (cancel) await topLeft.evaluate((el) => el.releasePointerCapture(window.cropPointer));
          await p.mouse.up();
        }
      };
      await dragCrop(true);
      assert.equal(await crop.getAttribute('data-crop-edits'), '0');
      await activate(topLeft);
      assert.equal(await crop.getAttribute('data-crop-edits'), '0');
      await dragCrop(false);
      await p.locator('[data-crop-edits="1"]').waitFor({ timeout: 3000 });
      assert.equal(await crop.getAttribute('data-crop-width'), '170');
      if (hasTouch) {
        await p.evaluate(() => window.show('months'));
        const list = p.locator('[data-month-list]');
        const month = p.getByRole('button', { name: 'jump to month' });
        await month.waitFor();
        assert.equal(await month.getAttribute('tabindex'), '-1');
        await list.evaluate((n) => {
          n.scrollTop = n.scrollHeight;
        });
        await p.waitForFunction(
          () => document.querySelector('[aria-label="jump to month"]')?.style.opacity === '1',
        );
        await month.getByText('nov 2026').waitFor();
        const b = await month.boundingBox();
        const area = await list.boundingBox();
        assert.ok(b.height >= 44 && b.width >= 44 && b.y + b.height <= area.y + area.height);
        await month.evaluate((n) => {
          const init = { pointerId: 7, isPrimary: true, clientY: 165, bubbles: true };
          n.dispatchEvent(new PointerEvent('pointerdown', init));
          n.dispatchEvent(new PointerEvent('pointercancel', init));
        });
        assert.equal(await p.getByRole('dialog').count(), 0);
        await activate(month);
        const drawer = p.getByRole('dialog');
        await drawer.waitFor();
        const december = drawer.getByRole('button', { name: /^dec/i });
        assert.ok((await december.boundingBox()).height >= 44);
        await activate(december);
        await drawer.waitFor({ state: 'hidden' });
        assert.equal(await list.evaluate((n) => n.scrollTop), 0);
      }
      for (const mode of ['columns', 'artifacts']) {
        await p.evaluate((mode) => window.show(mode), mode);
        const box = p.locator('[data-paging]');
        await box.waitFor();
        const previous = box.getByRole('button', { name: /Previous/ });
        const more = box.getByRole('button', { name: /Show more/ });
        const rail = box.locator('[data-rail],div:has(> table)').first();
        const at = () => rail.evaluate((n) => [n.scrollLeft, n.clientWidth, n.scrollWidth]);
        assert.equal(await previous.isDisabled(), true);
        await more.waitFor();
        const rect = await more.boundingBox();
        if (hasTouch) assert.ok(rect.width >= 44 && rect.height >= menuSize);
        assert.equal(await more.evaluate((n) => getComputedStyle(n).borderRadius), '0px');
        await activate(more);
        await p.waitForFunction(() => !document.querySelector('[data-paging] button').disabled);
        assert.ok((await at())[0] > 0);
        await rail.evaluate((n) => {
          n.scrollLeft = n.scrollWidth;
        });
        await p.waitForFunction(
          () => document.querySelectorAll('[data-paging] button')[1].disabled,
        );
        await activate(previous);
        await p.waitForFunction(
          () => !document.querySelectorAll('[data-paging] button')[1].disabled,
        );
        await box.evaluate((n) => {
          n.style.width = '2000px';
        });
        await previous.waitFor({ state: 'hidden' });
        await box.evaluate((n) => {
          n.style.width = '';
        });
        await more.waitFor();
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      }
      for (const mode of ['pattern-options', 'layout', 'layout-locked']) {
        await p.evaluate((mode) => window.show(mode), mode);
        const compact = mode === 'pattern-options';
        if (!compact) await p.locator('[data-layout-mode=' + mode + ']').waitFor();
        const title = compact ? 'Options' : 'Layout';
        const trigger = p.getByRole('button', { name: title, exact: true });
        await trigger.waitFor();
        assert.ok((await trigger.boundingBox()).height >= menuSize);
        const dlg = p.getByRole('dialog', { name: title, exact: true });
        if (mode === 'layout-locked') await trigger.press('Enter');
        else await activate(trigger);
        await dlg.waitFor();
        assert.ok(
          await dlg.evaluate((n) => {
            const b = n.getBoundingClientRect();
            return (
              b.left >= 0 &&
              b.top >= 0 &&
              b.right <= innerWidth &&
              b.bottom <= innerHeight &&
              n.scrollWidth <= n.clientWidth + 1
            );
          }),
        );
        if (compact) {
          const cm = dlg.getByRole('button', { name: 'cm', exact: true });
          await activate(cm);
          assert.equal(await cm.getAttribute('aria-pressed'), 'true');
          await p.keyboard.press('Escape');
        } else {
          await activate(dlg.getByRole('button', { name: '2D table', exact: true }));
          await p.getByText('Pattern canvas', { exact: true }).waitFor();
          await p.getByText('Preview stage', { exact: true }).waitFor({ state: 'hidden' });
          if (width >= 1032 && mode === 'layout') {
            await activate(trigger);
            await activate(dlg.getByRole('button', { name: '2D table + mannequin', exact: true }));
            const divider = p.getByRole('separator', { name: 'Resize 2D and mannequin zones' });
            await divider.waitFor();
            if (hasTouch)
              assert.ok(
                await divider.evaluate((n) => {
                  const b = n.getBoundingClientRect();
                  return [b.left - 21, b.left + 21].every((x) =>
                    n.contains(document.elementFromPoint(x, b.top + b.height / 2)),
                  );
                }),
              );
          }
        }
        await dlg.waitFor({ state: 'hidden' });
      }
      {
        await p.evaluate(() => window.show('note'));
        const tableTool = p.getByRole('button', { name: 'table', exact: true });
        await tableTool.waitFor();
        const format = p.getByRole('group', { name: 'Formatting' });
        if (hasTouch)
          assert.deepEqual(
            await format
              .locator('button:visible')
              .evaluateAll((ns, min) =>
                ns
                  .filter((n) => n.offsetWidth < min || n.offsetHeight < min)
                  .map((n) => [n.ariaLabel, n.offsetWidth, n.offsetHeight]),
                menuSize,
              ),
            [],
          );
        await activate(tableTool);
        const grid = p.getByRole('group', { name: 'Table size' });
        await grid.waitFor();
        const cells = grid.getByRole('button');
        assert.equal(await cells.count(), 36);
        const cellMin = hasTouch ? 44 : 24;
        assert.ok(
          await cells.evaluateAll(
            (ns, min) => ns.every((n) => n.offsetHeight >= min && n.offsetWidth >= min),
            cellMin,
          ),
        );
        assert.ok(
          await grid.evaluate(
            (n) =>
              n.getBoundingClientRect().right <= innerWidth && n.getBoundingClientRect().left >= 0,
          ),
        );
        await activate(grid.getByRole('button', { name: '4 × 1' }));
        const rows = p.locator('.md-table tr');
        await rows.first().waitFor();
        assert.equal(await rows.count(), 1);
        assert.equal(await rows.first().locator('th').count(), 4);
        const menu = p.getByRole('button', { name: 'table actions' });
        await activate(menu);
        const addRow = p.getByRole('button', { name: '+ row', exact: true });
        if (hasTouch) assert.equal((await addRow.boundingBox()).height, menuSize);
        await activate(addRow);
        await p.locator('.md-table tr:nth-child(2)').waitFor();
        await activate(menu);
        await activate(p.getByRole('button', { name: '+ col', exact: true }));
        await p.locator('.md-table tr:nth-child(2) td:nth-child(5)').waitFor();
        await activate(menu);
        await activate(p.getByRole('button', { name: 'delete table' }));
        await rows.first().waitFor({ state: 'detached' });
        await activate(tableTool);
        await cells.first().focus();
        await p.keyboard.press('ArrowDown');
        await p.keyboard.press('ArrowRight');
        await p.keyboard.press('Enter');
        await rows.nth(1).waitFor();
        assert.equal(await rows.first().locator('th').count(), 2);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        await p.evaluate(() => window.show('delete-busy'));
        const deletion = p.getByRole('dialog').last();
        const progress = deletion.getByRole('progressbar', { name: 'Items processed · 6 of 12' });
        await progress.waitFor();
        assert.equal(await progress.getAttribute('aria-valuenow'), '50');
        assert.equal(await progress.evaluate((n) => getComputedStyle(n).borderRadius), '0px');
        assert.ok(await deletion.getByRole('button', { name: /deleting/i }).isDisabled());
        await p.keyboard.press('Escape');
        assert.equal(await progress.count(), 1);
        await p.evaluate(() => window.show('delete-retry'));
        await deletion.getByRole('alert').waitFor();
        const retry = deletion.getByRole('button', { name: 'retry delete 1', exact: true });
        await retry.waitFor();
        assert.ok(await deletion.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await activate(retry);
        assert.deepEqual(await p.evaluate(() => window.retry), [1]);
        await p.evaluate(() => window.show('ranges'));
        const range = p.getByRole('slider', { name: 'Width' });
        await range.waitFor();
        const rangeSizes = await p.getByRole('slider').evaluateAll((nodes) =>
          nodes.map((node) => {
            const style = getComputedStyle(node);
            return [node.offsetWidth, node.offsetHeight, style.appearance, style.color];
          }),
        );
        assert.equal(rangeSizes.length, 4);
        for (const [w, h, appearance] of rangeSizes) {
          assert.equal(appearance, 'none');
          assert.ok(Math.min(w, h) >= (hasTouch ? 44 : 32));
        }
        assert.notEqual(rangeSizes[0][3], rangeSizes[1][3]);
        await range.focus();
        await p.keyboard.press('ArrowRight');
        assert.equal(await range.inputValue(), '51');
        const brush = p.getByRole('slider', { name: 'Brush' });
        for (const control of [range, brush]) {
          const box = await control.boundingBox();
          const x = box.x + box.width * (control === range ? 0.8 : 0.5);
          const y = box.y + box.height * (control === range ? 0.5 : 0.2);
          if (hasTouch) await p.touchscreen.tap(x, y);
          else await p.mouse.click(x, y);
          assert.ok(Number(await control.inputValue()) > 65, control.toString());
        }
        await p.evaluate(() => window.show('busy'));
        const region = p.locator('[data-loading]');
        await region.waitFor();
        const loadingState = () =>
          region.evaluate((el) => ({
            active: el.getAnimations({ subtree: true }).length,
            track: el.querySelector('[role=progressbar]')?.getBoundingClientRect().height || 0,
            motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
          }));
        const loading = await loadingState();
        const sizes = await p
          .locator('button')
          .evaluateAll((nodes) => nodes.map((el) => [el.offsetWidth, el.offsetHeight]));
        const tileWidth = await p
          .getByText('Board', { exact: true })
          .evaluate((el) => el.parentElement.offsetWidth);
        console.log('loader', engine.name(), width, JSON.stringify({ loading, sizes, tileWidth }));
        assert.ok(loading.active > 0 && loading.track >= 2);
        assert.equal(await p.getByRole('progressbar', { name: 'Loading', exact: true }).count(), 1);
        const waiting = p.getByRole('progressbar', { name: 'loading tech card…' });
        assert.equal(await waiting.count(), 1);
        assert.equal(await waiting.getAttribute('aria-valuenow'), null);
        assert.equal((await waiting.boundingBox()).height, 2);
        assert.equal(await p.getByText('loading tech card…', { exact: true }).count(), 1);
        assert.equal(await p.locator('[role="progressbar"][aria-valuenow="52"]').count(), 1);
        assert.deepEqual(sizes[0], sizes[1]);
        assert.deepEqual(sizes[1], sizes[2]);
        assert.deepEqual(sizes[3], sizes[4]);
        assert.equal(tileWidth, 175);
        assert.equal(await p.locator('button[aria-busy=true]:disabled').count(), 3);
        assert.equal(await p.getByRole('button', { name: 'Long action', exact: true }).count(), 2);
        await p.emulateMedia({ reducedMotion: 'reduce' });
        await p.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
        assert.equal((await loadingState()).active, 0);
        await p.emulateMedia({ reducedMotion: 'no-preference' });
        await p.evaluate(() => window.show('stroke-controls'));
        const stroke = p.locator('[data-object="m"]');
        await activate(stroke);
        await stroke.locator('rect').waitFor();
        const strokeBar = p.getByRole('toolbar', { name: 'Object properties' });
        await activate(strokeBar.getByRole('button', { name: 'Stroke width' }));
        await activate(p.getByRole('button', { name: /^thick$/i }));
        await activate(strokeBar.getByRole('button', { name: 'Stroke color' }));
        await activate(p.getByRole('button', { name: 'Blue', exact: true }));
        assert.equal(await stroke.locator('path[stroke="#3dadff"][stroke-width="8"]').count(), 1);
        await p.evaluate(() => window.show('sticky-controls'));
        const stickyBar = p.getByRole('toolbar', { name: 'Object properties' });
        await stickyBar.getByRole('button', { name: 'Sticky color' }).waitFor();
        assert.deepEqual(
          await stickyBar.getByRole('button').evaluateAll(nodes => nodes.map(n => n.ariaLabel)),
          ['Sticky color', 'Text size'],
        );
        const sizeButton = stickyBar.getByRole('button', { name: 'Text size' });
        await activate(sizeButton);
        const sizePopover = p.getByRole('dialog', { name: 'Text size' });
        const presets = sizePopover.locator('[data-popover-scroll] button');
        await presets.first().waitFor();
        assert.deepEqual(await presets.allTextContents(), ['XS', 'S', 'M', 'L', 'XL', 'XXL']);
        assert.ok(await sizePopover.locator('[data-popover-scroll]').evaluate(el => {
          const controls = [...el.querySelectorAll('button,input')];
          return controls.length === 7 && el.scrollWidth <= el.clientWidth &&
            controls.every(n => n.offsetTop === controls[0].offsetTop &&
              n.offsetHeight === controls[0].offsetHeight && n.offsetWidth >= 32);
        }), 'Presets and custom size must fit on one row');
        await activate(presets.first());
        await sizePopover.waitFor({state:'hidden'});
        assert.equal(await sizeButton.textContent(), 'XS');
        await activate(sizeButton);
        const customSize = sizePopover.getByLabel('Custom text size');
        await customSize.fill('401');
        await customSize.press('Enter');
        assert.equal(await sizeButton.textContent(), 'XS');
        await customSize.fill('27');
        await customSize.press('Enter');
        await sizePopover.waitFor({state:'hidden'});
        assert.equal(await sizeButton.textContent(), '27');
        await p.evaluate(() => window.show('whiteboard'));
        const tools = p.getByRole('toolbar', { name: 'Tools', exact: true });
        await tools.waitFor();
        const checkButtons = async (container, minWidth = checkSize, minHeight = menuSize) => {
          const misses = await container.locator('button:visible').evaluateAll((nodes, [w, h]) =>
            nodes.flatMap((node) => {
              const b = node.getBoundingClientRect();
              const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
              return getComputedStyle(node).borderRadius === '0px' &&
                b.width >= (node.ariaLabel === "close" ? h : w) && b.height >= h &&
                b.left >= 0 &&
                b.right <= innerWidth + 1 &&
                node.contains(top)
                ? []
                : [[node.getAttribute('aria-label'), b.width, b.height, b.x, b.y]];
            }), [minWidth, minHeight],
          );
          assert.deepEqual(misses, []);
        };
        const properties = p.getByRole('toolbar', { name: 'Object properties' });
        await properties.waitFor();
        await checkButtons(properties);
        assert.equal(await properties.locator('button').count(), 6);
        assert.ok(
          await properties.evaluate((el) => {
            const panel = el.getBoundingClientRect();
            return (
              el.scrollWidth <= el.clientWidth &&
              [...el.querySelectorAll('button')].every((button) => {
                const b = button.getBoundingClientRect();
                return (
                  b.left >= panel.left &&
                  b.right <= panel.right &&
                  b.top >= panel.top &&
                  b.bottom <= panel.bottom
                );
              })
            );
          }),
          'DXF and RUL commands must stay inside the properties bar',
        );
        const sizesButton = properties.getByRole('button', { name: /sizes.*RUL/i });
        const commandBoxes = () => properties.locator('button').evaluateAll(nodes => nodes.map(n => {
          const b = n.getBoundingClientRect();
          return [b.x, b.y, b.width, b.height, getComputedStyle(n).borderRadius];
        }));
        const idleBoxes = await commandBoxes();
        await activate(sizesButton);
        await properties.locator('button[aria-busy=true]').waitFor();
        assert.equal(await sizesButton.isDisabled(), true);
        assert.equal(await sizesButton.locator('[role=progressbar]').count(), 1);
        assert.deepEqual(await commandBoxes(), idleBoxes);
        await p.evaluate(() => window.finishGrading());
        await properties.locator('button[aria-busy=true]').waitFor({ state: 'hidden' });
        assert.equal(await sizesButton.isEnabled(), true);
        assert.deepEqual(await commandBoxes(), idleBoxes);
        await checkButtons(tools, toolSize, toolSize);
        const overlapping = await tools.locator('button').evaluateAll((nodes) => {
          const boxes = nodes.map((node) => node.getBoundingClientRect());
          return boxes.some((a, i) =>
            boxes
              .slice(i + 1)
              .some(
                (b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
              ),
          );
        });
        assert.equal(overlapping, false, 'dock buttons must not overlap');
        const icons = await tools
          .locator('button')
          .evaluateAll((nodes) => nodes.map((node) => [node.offsetWidth, node.offsetHeight]));
        assert.equal(icons.length, 12);
        assert.ok(icons[3][0] > icons[2][0], 'the sticky stack needs more room than the marker');
        for (const selector of ['.dock-paper', '.dock-pen']) {
          const top = await tools.locator(selector).evaluate(node => {
            const rect = node.getBoundingClientRect();
            const btn = node.closest('button');
            return rect.y < btn.closest('[role=toolbar]').getBoundingClientRect().y &&
              btn.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + 4));
          });
          assert.ok(top, selector + ' must protrude and be clickable above the dock');
        }
        assert.equal(await tools.evaluate((node) => getComputedStyle(node).borderRadius), '0px');
        for (const [label, name] of [
          ['Table', 'table'],
          ['More', 'plus'],
        ]) {
          const icon = tools.getByRole('button', { name: label, exact: true }).locator('svg');
          assert.equal(await icon.getAttribute('data-glyph'), name);
          assert.equal(await icon.count(), 1);
        }
        const marker = tools.getByRole('button', { name: 'Marker', exact: true });
        assert.equal(await marker.locator('svg.dock-pen .dock-nib').count(), 1);
        await activate(tools.getByRole('button', { name: 'Stickers', exact: true }));
        const stamps = p.getByRole('menu', { name: 'Stickers' });
        await stamps.waitFor();
        await checkButtons(stamps, checkSize, menuSize);
        assert.equal(await stamps.getByRole('menuitem').count(), 18);
        const reaction = stamps.getByRole('menuitem', { name: 'Question' });
        await activate(reaction);
        await stamps.waitFor({ state: 'hidden' });
        await activate(tools.getByRole('button', { name: 'Stickers', exact: true }));
        await reaction.waitFor();
        assert.equal(await reaction.getAttribute('aria-pressed'), 'true');
        assert.equal(await reaction.getAttribute('data-highlight'), 'true');
        assert.match(await reaction.locator('svg').evaluate(n => getComputedStyle(n).filter), /-active/);
        for (const name of ['Seen', 'Fire', 'OK', 'Please']) assert.equal(await stamps.getByRole('menuitem', { name, exact: true }).count(), 1);
        await activate(stamps.getByRole('button', { name: 'Shuffle stickers' }));
        await stamps.locator('.sticker-former').first().waitFor({ state: 'detached' });
        assert.equal(await stamps.locator('button svg[role=img]').count(), 18);
        await activate(stamps.getByRole('menuitem', { name: 'Star', exact: true }));
        await stamps.waitFor({ state: 'hidden' });
        const stickers = tools.getByRole('button', { name: 'Stickers', exact: true });
        assert.equal(await stickers.locator('svg').getAttribute('aria-label'), 'star monster');
        for (const target of ['Marker', 'Sticky note']) {
          const trigger = tools.locator(':scope > button[aria-label="' + target + '"]');
          const tray = tools.locator('[role=toolbar]');
          await activate(trigger);
          await tray.waitFor();
          await checkButtons(tools, toolSize, toolSize);
          await activate(trigger);
          await tray.waitFor({ state: 'hidden' });
          assert.equal(await trigger.getAttribute('aria-pressed'), 'true');
          assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
          await activate(trigger);
          await tray.waitFor();
          assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
        }
        const dockButton = (name) => tools.getByRole('button', { name, exact: true });
        const panel = async (name, bar = tools) => {
          const anchor = await bar.boundingBox();
          const popover = p.getByRole('dialog', { name, exact: true });
          await popover.waitFor();
          await p.waitForFunction(
            ({ label, anchor }) => {
              const el = Array.from(document.querySelectorAll('[role=dialog]')).find(
                (n) => n.getAttribute('aria-label') === label,
              );
              if (!el) return false;
              const { top, bottom } = el.getBoundingClientRect();
              return top >= 0 && (bottom <= anchor.y || top >= anchor.y + anchor.height);
            },
            { label: name, anchor },
          );
          const box = await popover.boundingBox();
          assert.ok(
            box.y + box.height <= anchor.y || box.y >= anchor.y + anchor.height,
            JSON.stringify({ name, box, anchor }),
          );
          assert.ok(box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 900);
          const bad = await popover.evaluate((el) =>
            [el, ...el.querySelectorAll('button,input')]
              .filter((n) => {
                const rect = n.getBoundingClientRect();
                return (
                  getComputedStyle(n).borderRadius !== '0px' ||
                  (matchMedia('(pointer:coarse)').matches &&
                    (rect.width < (n.matches('.ui-menu-row[aria-label="close"]') && innerWidth < 768 ? 32 : 44) ||
                      rect.height < (n.classList.contains('ui-menu-row') && innerWidth < 768 ? 32 : 44))) ||
                  (n.scrollWidth > n.clientWidth + 1 && n.tagName !== 'INPUT')
                );
              })
              .map((n) => [
                n.tagName,
                n.getAttribute('aria-label'),
                n.offsetWidth,
                n.offsetHeight,
                n.scrollWidth,
                n.clientWidth,
              ]),
          );
          assert.deepEqual(bad, [], name + ' controls ' + JSON.stringify(bad));
          return popover;
        };
        const shapeTrigger = dockButton('Shapes and connectors');
        await activate(shapeTrigger);
        const library = await panel('Shapes');
        assert.equal(await tools.getByRole('toolbar').count(), 0);
        assert.equal(await library.locator('input').count(), 0);
        assert.equal(await p.getByRole('button', { name: 'More shapes' }).count(), 0);
        const tiles = library.locator('[data-popover-scroll] button');
        const names = await tiles.evaluateAll((nodes) => nodes.map((n) => n.ariaLabel));
        assert.deepEqual(names, [
          'Color',
          'Bent connector',
          'Curved connector',
          'Connector',
          'Connector, no endpoints',
          'Mind map',
          'Square',
          'Ellipse',
          'Diamond',
          'Triangle',
          'Right arrow',
          'Speech bubble',
        ]);
        await library.getByRole('button', { name: 'Square', exact: true }).waitFor();
        await activate(library.getByRole('button', { name: 'Color', exact: true }));
        const palette = await panel('Color');
        await activate(palette.getByRole('button', { name: 'Custom color', exact: true }));
        const hex = palette.getByLabel('Custom color HEX');
        await hex.waitFor();
        await panel('Color');
        const square = palette.getByLabel('Saturation and brightness');
        const apply = palette.getByRole('button', { name: 'Apply HEX color' });
        assert.ok(
          await square.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return [rect.top + 2, rect.bottom - 2].every((y) =>
              el.contains(document.elementFromPoint(rect.x + rect.width / 2, y)),
            );
          }),
          'The full color square should be immediately reachable',
        );
        await hex.fill('not a color');
        await activate(apply);
        await palette.getByRole('alert').waitFor();
        assert.equal(await hex.getAttribute('aria-invalid'), 'true');
        await hex.fill('#abC');
        await activate(apply);
        assert.equal(await hex.inputValue(), '#AABBCC');
        assert.equal(await palette.getByRole('alert').count(), 0);
        await hex.fill('0077bb');
        await hex.press('Enter');
        assert.equal(await hex.inputValue(), '#0077BB');
        await activate(square);
        assert.notEqual(await hex.inputValue(), '#0077BB');
        await activate(palette.getByRole('button', { name: 'Back to colors' }));
        await palette.getByRole('button', { name: 'Custom color', exact: true }).waitFor();
        await activate(palette.getByRole('button', { name: 'back to shapes', exact: true }));
        await library.waitFor();
        const lastShape = library.getByRole('button', { name: 'Speech bubble', exact: true });
        await activate(lastShape);
        await library.waitFor({ state: 'hidden' });
        await activate(shapeTrigger);
        await library.waitFor();
        assert.equal(await lastShape.getAttribute('aria-pressed'), 'true');
        assert.ok(await library.evaluate(el => !el.contains(document.elementFromPoint(24, 242))));
        if (hasTouch) await p.touchscreen.tap(24, 242);
        else await p.mouse.click(24, 242);
        await library.waitFor({ state: 'hidden' });
        await activate(shapeTrigger);
        await library.waitFor();
        await lastShape.focus();
        await p.keyboard.press('Escape');
        await library.waitFor({ state: 'hidden' });
        await activate(dockButton('Select'));
        await activate(dockButton('More'));
        const more = await panel('More');
        await checkButtons(more);
        assert.deepEqual(
          await more
            .locator('button [data-glyph]')
            .evaluateAll((nodes) =>
              nodes.map((n) => n.dataset.glyph).filter((name) => name !== 'close'),
            ),
          ['mind-map', 'code', 'photo', 'folder', 'link'],
        );
        await activate(dockButton('Marker'));
        await more.waitFor({ state: 'hidden' });
        await activate(dockButton('Custom'));
        const colors = await panel(
          'Custom color',
          tools.getByRole('toolbar', { name: 'Drawing tools' }),
        );
        await p.keyboard.press('Escape');
        await colors.waitFor({ state: 'hidden' });
        await activate(dockButton('Select'));
        await activate(properties.getByRole('button', { name: 'Add image description' }));
        const alt = await panel('Add image description', properties);
        await p.keyboard.press('Escape');
        await alt.waitFor({ state: 'hidden' });
        const opener = p.getByText('Open board menu');
        const main = p.getByRole('menu', { name: 'Board', exact: true });
        const view = p.getByRole('menuitem', { name: /^view$/i });
        const child = p.getByRole('menu', { name: 'View', exact: true });
        await activate(opener);
        await main.waitFor();
        await activate(opener);
        await main.waitFor({ state: 'hidden', timeout: 2000 });
        const initial = p.viewportSize();
        for (const height of [initial.height, 320]) {
          await p.setViewportSize({ width, height });
          await activate(opener);
          await view.focus();
          await p.keyboard.press('ArrowRight');
          await child.waitFor({ timeout: 2300 });
          await p.waitForFunction(
            () =>
              document.activeElement?.closest('[role=menu]')?.getAttribute('aria-label') === 'View',
            null,
            { timeout: 2100 },
          );
          const rect = await child.boundingBox();
          assert.ok(
            rect.x >= 7 &&
              rect.y >= 7 &&
              rect.x + rect.width <= width - 7 &&
              rect.y + rect.height <= height - 7,
            JSON.stringify(rect),
          );
          const last = child.getByRole('menuitem').last();
          await last.scrollIntoViewIfNeeded();
          assert.equal((await last.boundingBox()).height, height < 480 ? 32 : menuSize);
          await last.click({ trial: true, timeout: 2500 });
          await p.keyboard.press('ArrowLeft');
          await view.waitFor({ timeout: 3000 });
          assert.ok(await view.evaluate((e) => document.activeElement === e));
          await p.keyboard.press('Escape');
          await main.waitFor({ state: 'hidden', timeout: 2000 });
        }
        await p.setViewportSize(initial);
      }
      {
        await p.evaluate(() => window.show('section-name'));
        const field = p.getByLabel('Section name', { exact: true });
        const saved = p.locator('[data-section-name]');
        await saved.waitFor();
        for (const zoom of [1, 0.1, 4]) {
          await p.evaluate(z => window.editName(z), zoom);
          await field.waitFor();
          const rect = await field.boundingBox();
          assert.equal(rect.width, 224);
          assert.equal(rect.height, menuSize);
          assert.ok(rect.x >= 8 && rect.x + rect.width <= width - 8);
          assert.ok(await field.evaluate(node => {
            const b = node.getBoundingClientRect();
            return document.activeElement === node && [0.05, 0.5, 0.95].every(
              r => node.contains(document.elementFromPoint(b.x + b.width * r, b.y + b.height / 2))
            );
          }));
          const original = await saved.getAttribute('data-section-name');
          await field.fill('Discard-' + zoom);
          await field.press('Escape');
          await field.waitFor({state:'hidden'});
          assert.equal(await saved.getAttribute('data-section-name'), original);
          await p.evaluate(z => window.editName(z), zoom);
          const title = 'Q'.repeat(122) + zoom;
          await field.fill(title);
          if (zoom === 4) await field.blur();
          else await field.press('Enter');
          await field.waitFor({state:'hidden'});
          assert.equal(await saved.getAttribute('data-section-name'), title);
        }
      }
      {
        const panel = p.getByRole('dialog',{ name: 'Find on board' });
        const query = panel.getByLabel('Find text');
        const replacement = panel.getByLabel('Replace with');
        const apply = panel.getByRole('button',{name:'Replace all',exact:true});
        const dismiss = panel.getByRole('button',{name:'close',exact:true});
        const last = panel.getByRole('button',{name:/Tag 39$/i});
        await p.evaluate(()=>window.show('find-test'));
        await panel.waitFor();
        await p.waitForFunction(()=>document.activeElement?.name==='find-text');
        await query.fill('not found');
        await panel.getByText('No results').waitFor();
        assert.ok(await apply.isDisabled());
        await query.fill('tag');
        await last.waitFor();
        const problems = await panel.evaluate(root=>{
          const required = matchMedia('(pointer:coarse) and (min-width:768px) and (min-height:480px)').matches ? 44 : 32;
          return [...root.querySelectorAll('button,input,div')].filter(el=>
            el.scrollWidth>el.clientWidth+1 || (el.matches('button,input') &&
            (el.offsetHeight<required || getComputedStyle(el).borderRadius!=='0px'))
          ).map(el=>[el.tagName,el.offsetHeight,el.scrollWidth-el.clientWidth]);
        });
        assert.deepEqual(problems,[]);
        assert.ok((await last.textContent()).includes('…'));
        for (const ending of ['-V37','-V38']) {
          const result = panel.getByRole('button',{name:new RegExp(ending+'$')});
          const suffix = result.locator('span').last();
          assert.ok((await suffix.textContent()).endsWith(ending));
          assert.ok(await suffix.evaluate(n => n.clientWidth >= n.scrollWidth));
        }
        await last.scrollIntoViewIfNeeded();
        await dismiss.click({trial:true,timeout:2400});
        await replacement.fill('New');
        await query.fill('Tag');
        await activate(apply);
        await p.locator('[data-replaced="39"]').waitFor({timeout:2600});
        assert.ok(await apply.isDisabled());
        await activate(dismiss);
        await panel.waitFor({state:'hidden'});
        await p.evaluate(()=>window.show('find-read'));
        await panel.waitFor();
        assert.equal(await replacement.count(),0);
        await query.fill('Tag');
        await activate(last);
        await panel.waitFor({state:'hidden'});
        assert.equal(await p.evaluate(()=>window.revealed),'39');
      }
      await p.evaluate(() => window.show('command-sizes'));
      const compact = p.locator('[data-compact] button');
      await compact.first().waitFor();
      const boundsCompact = await compact.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return {
            width,
            height,
            hit: node.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
          };
        }),
      );
      assert.equal(boundsCompact.length, 6);
      for (const rect of boundsCompact) {
        const min = hasTouch ? 44 : 24;
        assert.ok(rect.width >= min && rect.height >= min && rect.hit, JSON.stringify(rect));
      }
      assert.equal((await p.getByLabel('image point').boundingBox()).width, 16);
      const help = p.getByRole('button', { name: /what is .*Cost basis/ });
      const helpSize = await help.boundingBox();
      const minimum = hasTouch ? 44 : 24;
      assert.ok(helpSize.width >= minimum && helpSize.height >= minimum);
      await activate(help);
      await p.getByText('Cost explanation', { exact: true }).waitFor();
      await p.keyboard.press('Escape');
      await help.press('Enter');
      await p.getByText('Cost explanation', { exact: true }).waitFor();
      await p.keyboard.press('Escape');
      // Wait for the popover to unmount and restore focus before testing a different control.
      await p.getByText('Cost explanation', { exact: true }).waitFor({ state: 'hidden' });
      await p.waitForFunction(() =>
        document.activeElement?.getAttribute('aria-label')?.includes('Cost basis'),
      );
      const slider = p.getByRole('slider', { name: 'steps' });
      assert.ok((await slider.boundingBox()).height >= minimum);
      await slider.press('ArrowRight');
      assert.equal(await p.evaluate(() => window.step), 2);
      assert.equal((await p.getByTitle('inline swatch').boundingBox()).height, 12);
      assert.equal((await p.getByTitle('wide swatch').boundingBox()).height, 32);
      const palette = p.locator('[data-pantone-picker=probe]');
      const target = await palette.boundingBox();
      assert.ok(target.height >= (hasTouch ? 44 : 32) && target.width >= (hasTouch ? 44 : 24));
      await activate(palette);
      const shades = p.locator('[data-pantone-shade]');
      await shades.first().waitFor();
      assert.equal(await shades.count(), 13);
      const minSide = await shades.evaluateAll((items) =>
        Math.min(...items.map((e) => Math.min(e.offsetHeight, e.offsetWidth))),
      );
      assert.ok(minSide >= (hasTouch ? 44 : 24));
      await activate(shades.last());
      assert.equal(await shades.last().getAttribute('aria-pressed'), 'true');
      await activate(shades.first());
      assert.equal(await shades.first().getAttribute('aria-pressed'), 'true');
      await p.keyboard.press('Escape');
      await shades.first().waitFor({ state: 'hidden' });
      const statuses = p.getByRole('radiogroup', { name: 'status' });
      await activate(statuses.getByRole('radio', { name: 'archived' }));
      await statuses.getByRole('radio', { name: 'archived', checked: true }).waitFor();
      await statuses.getByRole('radio', { name: 'archived' }).press('Home');
      await statuses.getByRole('radio', { name: 'all', checked: true }).waitFor();
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await activate(p.getByRole('button', { name: /select range/i }));
      const month = p.locator('.rdp-root');
      await month.waitFor();
      await p.waitForTimeout(100);
      const calendar = await month.evaluate((e) => {
        const panel = e.closest('[role=dialog]');
        const b = panel.getBoundingClientRect();
        return [
          b.left >= 0,
          b.right <= innerWidth + 1,
          b.bottom <= innerHeight + 1,
          e.parentElement.scrollWidth - e.parentElement.clientWidth,
        ];
      });
      assert.deepEqual(calendar, [true, true, true, 0]);
      await p.keyboard.press('Escape');
      await p.evaluate(() => window.show('placement-actions'));
      for (const action of ['Undo', 'Redo']) {
        const control = p.getByTitle(action + ' placement edit');
        await control.waitFor();
        const rect = await control.boundingBox();
        const target = hasTouch ? 44 : 24;
        assert.ok(rect.height >= (hasTouch ? menuSize : target) && rect.width >= target, JSON.stringify(rect));
        await activate(control);
        assert.equal(await p.evaluate((key) => window[key], action.toLowerCase()), true);
      }
      await p.evaluate(() => window.show('existing'));
      await p.locator('#lk-entry-title').waitFor();
      assert.equal(await p.locator('main a[href="/"]').count(), 0);
      const layout = await p.evaluate(() => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        const address = rect('.lk-address-field');
        return [
          rect('#team').height,
          address.height,
          rect('.lk-sheet-foot > button').height,
          rect('button[type=submit]').height,
          rect('#address-status').height,
          rect('.lk-sheet-foot').top - address.bottom,
          document.documentElement.scrollWidth,
        ];
      });
      assert.deepEqual(layout, [45, 45, 45, 45, 0, 12, width]);
      await p.evaluate(() => window.show('invalid'));
      await p.getByText('taken', { exact: true }).waitFor();
      await p.evaluate(() => window.show('first'));
      await p.locator('main a[href="/me"]').waitFor();
      assert.equal(await p.locator('#address-status').evaluate((e) => e.offsetHeight), 0);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await p.evaluate(() => window.show('stack'));
      await p.locator('#stack').waitFor();
      const [distance, rowHeight] = await p.locator('#stack').evaluate((e) => {
        const [head, toggle] = [...e.children].map((c) => c.getBoundingClientRect());
        return [toggle.top - head.bottom, toggle.height];
      });
      assert.equal(distance, 24);
      const switchButton = p.getByRole('switch', {name:'Show on canvas'});
      const switchBox = await switchButton.boundingBox();
      const side = hasTouch ? 44 : 32;
      assert.deepEqual([switchBox.width, switchBox.height, rowHeight], [side, menuSize, menuSize]);
      assert.deepEqual(await switchButton.locator(':scope > span').evaluate(n=>[n.offsetWidth,n.offsetHeight]), [24,12]);
      if (hasTouch) await switchButton.tap({position:{x:3,y:3}});
      else await switchButton.click({position:{x:3,y:3}});
      await p.waitForFunction(() => window.switchCount === 1);
      await activate(p.getByText('Show on canvas',{exact:true}));
      await p.waitForFunction(() => window.switchCount === 2);
      await switchButton.press('Space');
      await p.waitForFunction(() => window.switchCount === 3);
      await p.evaluate(() => window.show('camera'));
      const camera = p.locator('#camera');
      await camera.waitFor();
      const position = await camera.evaluate((e) => [+e.dataset.x, +e.dataset.y, +e.dataset.zoom]);
      assert.ok(
        Math.abs(position[0] + 150 / position[2] + 4925) < 1 &&
          Math.abs(position[1] + 150 / position[2] + 2925) < 1,
        JSON.stringify(position),
      );
      await activate(camera);
      await p.locator('#camera[data-object="5000"]').waitFor();
      assert.equal(Number(await camera.getAttribute('data-x')), position[0]);
      await p.evaluate(() => window.show('board'));
      const boardName = p.getByLabel('board name', { exact: true });
      await boardName.fill('Ш'.repeat(64));
      const key = p.getByLabel('board key', { exact: true });
      await key.fill('ABC');
      await key.press('Enter');
      assert.equal(await p.evaluate(() => window.renamed), undefined);
      await key.fill('XYZ');
      const boardControls = await p
        .locator('#testing-board input,#testing-board button')
        .evaluateAll((nodes) => nodes.map((e) => {
          const {width, height, top} = e.getBoundingClientRect();
          return [width, height, top];
        }));
      assert.equal(boardControls.length, 4);
      assert.ok(boardControls.every(([w, h]) => w >= checkSize && h === menuSize), JSON.stringify(boardControls));
      // Both inline actions stay within the name field, clear of the board key below.
      assert.ok(boardControls.slice(1, 3).every(([, , top]) => top === boardControls[0][2]));
      await activate(p.getByLabel('save name', { exact: true }));
      assert.deepEqual(await p.evaluate(() => window.renamed), ['Ш'.repeat(64), 'XYZ']);
      await p.evaluate(() => window.show('blocked-collar'));
      await p.getByRole('alert').filter({ hasText: 'Stand (marks)' }).waitFor();
      assert.ok(await p.getByRole('spinbutton').isDisabled());
      assert.ok(await p.getByRole('button', { name: 'Preview changes' }).isDisabled());
      assert.ok(await p.getByRole('button', { name: 'Close collar unit' }).isEnabled());
      await p.evaluate(() => window.show('facing'));
      await activate(p.getByRole('button', { name: 'Facing', exact: true }));
      const facing = p.getByRole('form', { name: 'Facing from edge' });
      const sourceEdge = facing.getByRole('combobox', { name: 'Source edge' });
      await sourceEdge.selectOption({ index: 1 });
      const fieldHeights = await facing.locator('select,input[type="number"]').evaluateAll((fields) =>
        fields.map((el) => el.getBoundingClientRect().height));
      const panelFieldHeight = width < 768 ? 36 : hasTouch ? 44 : 32;
      assert.deepEqual(fieldHeights, Array(4).fill(panelFieldHeight), 'match number and select heights');
      console.log(engine.name(), width, 'Facing', fieldHeights);
      // A focused field changes its own border, without drawing a second box.
      for (const field of [sourceEdge, facing.getByRole('spinbutton', { name: 'Width (mm)' })]) {
        await field.focus();
        await field.evaluate(async (el) => {
          void getComputedStyle(el).borderTopColor;
          await Promise.all(el.getAnimations().map((anim) => anim.finished));
        });
        const frame = await field.evaluate((el) => {
          const style = getComputedStyle(el);
          return [el === document.activeElement, style.outlineStyle, style.boxShadow, style.borderTopColor === style.color];
        });
        assert.deepEqual(frame, [true, 'none', 'none', true], 'single focused field frame');
      }
      const edgeOptions = await sourceEdge.evaluate((el) => ({
        labels: Array.from(el.options).slice(1).map((option) => option.text),
        overflow: getComputedStyle(el).textOverflow,
      }));
      assert.equal(edgeOptions.overflow, 'ellipsis');
      assert.equal(edgeOptions.labels.length, 4);
      edgeOptions.labels.forEach((text, i) => {
        assert.ok(text.startsWith('#' + (i + 1) + ' · ') && text.endsWith(' mm'), text);
      });
      const samples = facing.locator('[data-facing-lengths]');
      await samples.waitFor();
      const spacing = await samples.evaluate((row) => {
        const top = row.previousElementSibling.getBoundingClientRect().bottom;
        const bottom = row.nextElementSibling.getBoundingClientRect().top;
        return [...row.querySelectorAll('svg')].map((icon) => {
          const box = icon.getBoundingClientRect();
          return [box.top - top, bottom - box.bottom];
        });
      });
      assert.deepEqual(spacing, [[16, 16], [16, 16]], 'Facing comparison spacing');
      assert.ok(await facing.evaluate((form) => form.scrollWidth <= form.clientWidth));
      if (width === 1032) {
        await p.setViewportSize({ width: 667, height: 320 });
        const footer = facing.locator('footer');
        await footer.scrollIntoViewIfNeeded();
        const actions = await footer.getByRole('button').evaluateAll((buttons) =>
          buttons.map((el) => {
            const box = el.getBoundingClientRect();
            const top = box.y + box.height / 2;
            return [box.height, el.contains(document.elementFromPoint(box.x + box.width / 2, top))];
          }));
        assert.deepEqual(actions, Array(5).fill([32, true]), 'landscape Facing actions');
        await p.setViewportSize({ width, height: 900 });
      }
      await activate(facing.getByRole('button', { name: 'Cancel' }));
      await p.evaluate(() => window.show('seam-actions'));
      const seamActions = p.getByRole('toolbar', { name: 'Selected seam actions' });
      await seamActions.waitFor();
      const seamLengths = p.locator('[aria-label="Selected seam lengths"]');
      const valueTops = await seamLengths.locator('dd').evaluateAll((values) =>
        values.map((value) => value.getBoundingClientRect().top));
      assert.equal(valueTops.length, 3);
      assert.ok(Math.max(...valueTops) - Math.min(...valueTops) < 1, 'Align lengths under wrapped labels');
      assert.ok(await seamLengths.evaluate((row) => row.scrollWidth <= row.clientWidth));
      await p.waitForFunction(() => {
        const bar = document.querySelector('[aria-label="Selected seam actions"]');
        return !!bar.querySelector('[data-true-selected-seam]') === (bar.parentElement.clientWidth >= 480);
      });
      const seamTargets = await seamActions.evaluate((bar) => {
        const buttons = [...bar.querySelectorAll('button')];
        const misses = buttons.filter((button) => {
          const r = button.getBoundingClientRect();
          return [r.left + 2, r.right - 2].some((x) =>
            !button.contains(document.elementFromPoint(x, r.top + r.height / 2)));
        });
        const close = buttons.at(-1);
        return [bar.scrollWidth - bar.clientWidth, misses.length, close.offsetWidth, close.offsetHeight];
      });
      console.log(engine.name(), width, 'seam targets', JSON.stringify(seamTargets));
      assert.deepEqual(seamTargets.slice(0, 2), [0, 0]);
      assert.ok(Math.min(...seamTargets.slice(2)) >= (hasTouch ? toolSize : 28));
      await activate(seamActions.getByRole('button', { name: 'Clear focus' }));
      assert.equal(await p.evaluate(() => window.clearedSeam), true);
      await p.evaluate(() => window.show('grades'));
      const fit = p.getByRole('button', { name: 'Fit piece' });
      await fit.waitFor();
      const fitBounds = await fit.boundingBox();
      if (hasTouch) {
        const panelAction = width < 768 ? 32 : 44;
        assert.deepEqual([fitBounds.width, fitBounds.height], [panelAction, panelAction]);
        await fit.tap({ position: { x: fitBounds.width - 3, y: fitBounds.height / 2 } });
      } else {
        await fit.click({ position: { x: fitBounds.width - 3, y: fitBounds.height / 2 } });
      }
      assert.equal(await p.evaluate(() => window.gradeAction), 'fit');
      await activate(p.getByRole('button', { name: 'Preview 48 on pattern' }));
      assert.equal(await p.evaluate(() => window.gradeAction), '48');
      await activate(p.getByRole('button', { name: 'Close graded lengths' }));
      assert.equal(await p.evaluate(() => window.gradeAction), 'close');
      if (!hasTouch || engine === chromium || width === 1032) {
        await p.evaluate(() => window.show('drawing'));
        const board = p.locator('svg[data-sheet-viewport]');
        await board.waitFor();
        const result = p.locator('[data-marks]');
        const drag = async (x, y, cancel = false) => {
          const box = await board.boundingBox();
          const sx = box.x + 66,
            sy = box.y + 66;
          if (hasTouch && engine === chromium) {
            const c = await p.context().newCDPSession(p);
            const send = (type, touchPoints) =>
              c.send('Input.dispatchTouchEvent', { type, touchPoints });
            await send('touchStart', [{ x: sx, y: sy }]);
            await send('touchMove', [{ x: box.x + x, y: box.y + y }]);
            await send(cancel ? 'touchCancel' : 'touchEnd', []);
            await c.detach();
          } else {
            await p.mouse.move(sx, sy);
            await p.mouse.down();
            await p.mouse.move(box.x + x, box.y + y, { steps: 4 });
            await p.mouse.up();
          }
        };
        for (const name of ['Rectangle', 'Ellipse']) {
          await activate(p.getByText(name, { exact: true }));
          await drag(156, 156);
          const count = name === 'Rectangle' ? 1 : 3;
          const values = async () => JSON.parse(await result.getAttribute('data-marks'));
          assert.equal((await values()).length, count, await result.innerText());
          for (const d of [66, 156]) {
            const box = await board.boundingBox();
            if (hasTouch) await p.touchscreen.tap(box.x + d, box.y + d);
            else await p.mouse.click(box.x + d, box.y + d);
          }
          const marks = await values();
          assert.equal(marks.length, count + 1);
          assert.deepEqual(marks[count].points, marks[count - 1].points);
          assert.equal(marks[count].mode, name.toLowerCase());
        }
        if (hasTouch && engine === chromium) {
          await drag(155, 155, true);
          assert.equal(await result.getAttribute('data-points'), '0');
        }
        await drag(230, 223);
        assert.equal(JSON.parse(await result.getAttribute('data-marks')).length, 4);
        assert.match(await result.innerText(), /same pattern piece/);
      }
      await p.evaluate(() => window.show('notch'));
      await activate(p.getByText('Start notch'));
      await activate(p.getByRole('button', { name: 'Mark', exact: true }));
      await p.locator('[aria-label="Mark placement"]').waitFor();
      await activate(p.getByText('Start notch'));
      const sheet = p.locator('svg[data-sheet-viewport]');
      const hitEdge = (gap) => {
        const position = { x: 60 - gap, y: 101 };
        return hasTouch ? sheet.tap({ position }) : sheet.click({ position });
      };
      await hitEdge(20);
      await p.locator('[data-notches="0"]').waitFor({ state: 'attached' });
      await hitEdge(12);
      if (!hasTouch) {
        assert.equal(await p.locator('[data-notches]').getAttribute('data-notches'), '0');
        await hitEdge(6);
      }
      await p.locator('[data-notches="1"]').waitFor({ state: 'attached' });
      await activate(p.getByText('Move panel down'));
      await p.locator('[data-top="false"][data-notches="1"]').waitFor({ state: 'attached' });
      await activate(p.getByText('Move panel up'));
      await p.locator('[data-top="true"][data-notches="1"]').waitFor({ state: 'attached' });
      await p.evaluate(() => window.show('pom'));
      const minus = p.locator('td[data-measurement-column="@minus"]');
      await minus.waitFor();
      const columns = () =>
        p
          .locator('td[data-measurement-column]')
          .evaluateAll((nodes) => nodes.map((e) => e.offsetWidth));
      const before = await columns();
      const minusButton = minus.locator('button');
      await minusButton.evaluate((e) => e.scrollIntoView({ block: 'nearest', inline: 'end' }));
      await activate(minusButton);
      await minus.locator('input').waitFor();
      const field = await minus.locator('input').boundingBox();
      if (hasTouch) assert.ok(field.width >= 44 && field.height >= 44);
      assert.deepEqual(await columns(), before);
      await p.keyboard.press('Escape');
      await minusButton.waitFor();
      assert.deepEqual(await columns(), before);
      const actionsOverlap = await p
        .locator('[aria-label="Points of measure"] th[scope="row"] button')
        .evaluateAll((ns) => {
          const boxes = ns.map((el) => el.getBoundingClientRect());
          return (
            boxes.length !== 5 ||
            boxes.some((r, i) =>
              boxes
                .slice(i + 1)
                .some(
                  (b) =>
                    b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top,
                ),
            )
          );
        });
      assert.equal(actionsOverlap, false);
      const removePom = p.getByRole('button', { name: 'Delete measurement Front panel length' });
      if (hasTouch) {
        const removeBounds = await removePom.boundingBox();
        assert.ok(removeBounds.width >= 44 && removeBounds.height >= 44);
      }
      await p.locator('[aria-label="Points of measure"]').evaluate((n) => {
        n.parentElement.style.width = '980px';
        n.parentElement.style.maxWidth = '100%';
      });
      const relativeX = (node) =>
        node.evaluate(
          (el) => el.getBoundingClientRect().x - el.closest('td').getBoundingClientRect().x,
        );
      const initialX = await relativeX(minusButton);
      await activate(minusButton);
      await minus.locator('input').waitFor();
      assert.ok(Math.abs((await relativeX(minus.locator('input'))) - initialX) < 1);
      await p.keyboard.press('Escape');
      await minusButton.waitFor();
      await activate(p.getByRole('button', { name: /Add measurement/i }).first());
      await activate(p.getByText('Enter spec', { exact: true }));
      const spec = p.locator('form[aria-label="New measurement specification"]');
      await spec.waitFor();
      const bounds = await spec.evaluate((e) => ({
        overflow: e.scrollWidth - e.clientWidth,
        controls: Array.from(e.querySelectorAll('input,button')).map((c) => [
          c.offsetWidth,
          c.offsetHeight,
          c.tagName,
        ]),
      }));
      assert.ok(bounds.overflow <= 1, JSON.stringify(bounds));
      if (hasTouch)
        for (const [w, h] of bounds.controls)
          assert.ok(w >= checkSize && h === menuSize, JSON.stringify(bounds));
      await p.evaluate(() => window.show(2));
      const modes = p.locator('[aria-label="drawing tool"] [role=radio]');
      await modes.first().waitFor();
      {
        const remove=p.getByLabel('remove photo 1',{exact:true});
        await remove.evaluate(n=>n.scrollIntoView({block:'center',inline:'nearest'}));
        const hits=await remove.evaluate(n=>{
          const rect=n.getBoundingClientRect(),photo=n.parentElement.querySelector('button');
          const door=[...n.parentElement.parentElement.querySelectorAll('button')].find(e=>/^\+ photo$/i.test(e.textContent.trim()));
          const a=photo.getBoundingClientRect();
          let misses=0;
          for(let x=0;x<rect.width;x++)for(let y=0;y<rect.height;y++)
            if(!n.contains(document.elementFromPoint(rect.x+x+.5,rect.y+y+.5)))misses++;
          return [rect.width,rect.height,misses,photo.contains(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)),a.width,a.height,door?.offsetWidth,door?.offsetHeight,n.parentElement.parentElement.clientWidth];
        });
        console.log('photo-controls',engine.name(),width,hits.join(','));
        assert.deepEqual(hits.slice(0,4), [menuSize,menuSize,0,true]);
        // Four tiles, three 8px gaps and 2px padding at each end on narrow phones.
        const tile = width < 376 ? (hits[8] - 28) / 4 : 72;
        assert.ok(Math.abs(hits[4] - tile) < 0.5 && Math.abs(hits[5] - tile * 4 / 3) < 0.5);
        assert.deepEqual(hits.slice(6,8), [Math.round(hits[4]), Math.round(hits[5])]);
      }
      if (hasTouch) {
        const boxes = await p
          .locator('[data-edit-row] button,[aria-label="drawing tool"] [role=radio]')
          .evaluateAll((nodes) => nodes.map((e) => [
            e.offsetWidth, e.offsetHeight, e.matches('[role=checkbox]'), e.ariaLabel === 'delete edit',
          ]));
        assert.ok(
          boxes.every(([w, h, checkbox, close]) => w >= (close ? menuSize : checkSize) && h === (checkbox ? checkSize : menuSize)),
          JSON.stringify(boxes),
        );
      }
      if (width === 1376) {
        const row = p.locator('[data-edit-row]');
        await activate(row.getByText('Edit note', { exact: true }));
        await row.locator('textarea').fill('Adjusted');
        await activate(row.getByText('Save', { exact: true }));
        await row.getByText('Adjusted', { exact: true }).waitFor();
        await activate(p.getByLabel('Select mark', { exact: true }));
        await activate(p.getByRole('option').filter({ hasText: 'Keep' }));
        await activate(p.getByRole('button', { name: /^move pin$/i }));
        await activate(p.locator('img[alt="fitting photo"]'));
        const marks = await p.evaluate(() => window.photoForm.getValues('callouts'));
        assert.equal(marks.length, 1);
        assert.ok(
          Math.abs(Number(marks[0].posX) - 0.5) < 0.02 &&
            Math.abs(Number(marks[0].posY) - 0.5) < 0.02,
          JSON.stringify(marks),
        );
      }
      for (const n of [1, 2, 3, 4, 5, 0]) {
        const mode = modes.nth(n);
        await activate(mode);
        assert.equal(await mode.getAttribute('aria-checked'), 'true');
        await activate(mode);
        assert.equal(await mode.getAttribute('aria-checked'), 'false');
      }
      await activate(modes.first());
      if (hasTouch && width === 1376 && engine === chromium) {
        const session = await p.context().newCDPSession(p);
        const touch = (type, ...touchPoints) =>
          session.send('Input.dispatchTouchEvent', { type, touchPoints });
        const activePhoto = p.locator('img[alt="fitting photo"]');
        const photoRect = await activePhoto.boundingBox();
        const pointAt = (x, y) => ({
          x: photoRect.x + photoRect.width * x,
          y: photoRect.y + photoRect.height * y,
        });
        const shapes = ['pin', 'label', 'dim', 'arc', 'polygon', 'ink'];
        for (const [index, shape] of shapes.entries()) {
          if (index) await activate(modes.nth(index));
          assert.equal(await modes.nth(index).getAttribute('aria-checked'), 'true');
          // Start the curve directly over the pin that was just moved.
          const start=index===3?0.5:0.2;
          await touch('touchStart', pointAt(start, start));
          if (index) {
            for (const [x, y] of [
              [0.27, 0.25],
              [0.52, 0.27],
              [0.72, 0.38],
              [0.74, 0.51],
              [0.64, 0.72],
              [0.41, 0.7],
              [0.25, 0.62],
            ]) {
              await touch('touchMove', pointAt(x, y));
            }
          }
          await touch('touchEnd');
          await p.locator('output[data-pending="' + shape + '"]').waitFor({ state: 'attached' });
          const mark = await p.evaluate(() => window.pendingMark);
          assert.equal(mark.mediaId, 1);
          assert.ok(
            Math.abs(Number(mark.posX) - (index === 1 ? 0.25 : start)) < 0.025,
            JSON.stringify(mark),
          );
          if (index === 1) assert.equal(mark.points.length, 1);
          if (index === 2) assert.equal(mark.points.length, 2);
          if (index >= 3) assert.ok(mark.points.length >= 3, JSON.stringify(mark));
          assert.equal(await p.evaluate(() => getSelection().toString()), '');
        }
        await p.evaluate(() => window.show('comments'));
        await p.locator('output[data-pending]').waitFor({ state: 'detached' });
        await p.evaluate(() => window.show(2));
        await modes.first().waitFor();
        if ((await modes.first().getAttribute('aria-checked')) !== 'true')
          await activate(modes.first());
        for (const count of [2, 1]) {
          if (count === 1) {
            await p.evaluate(() => window.show(1));
            await p.locator('[aria-label="remove photo 2"]').waitFor({ state: 'detached' });
          }
          const photo = p.locator('img[alt="fitting photo"]');
          const b = await photo.boundingBox();
          const start = { x: b.x + b.width * 0.8, y: b.y + b.height / 2 };
          for (const delay of [680, 0]) {
            await touch('touchStart', start);
            await touch('touchMove', { x: start.x - 130, y: start.y });
            if (delay) await p.waitForTimeout(delay);
            await touch('touchEnd');
            await p
              .locator(
                'output[data-photo="' + (!delay && count === 2 ? 2 : 1) + '"][data-pending=""]',
              )
              .waitFor({ state: 'attached' });
          }
          await photo.tap();
          await p.locator('output[data-pending=pin]').waitFor({ state: 'attached' });
        }
        await p.locator('[aria-label="remove photo 1"]').tap();
        await p.getByText(/One note will stay/).waitFor();
      }
      if (width === 1032 || width === 375) {
        await activate(p.getByLabel('remove photo 1', { exact: true }));
        const dialog = p.getByRole('dialog').last();
        await dialog.getByText(/One note will stay/).waitFor();
        await activate(dialog.getByRole('button', { name: 'Remove photo', exact: true }));
        await dialog.waitFor({ state: 'hidden' });
        await p.locator('output[data-photo="2"]').waitFor({ state: 'attached' });
        const saved = () => p.evaluate(() => window.photoForm.getValues('callouts'));
        const cleared = await saved();
        assert.equal(cleared.length, 1);
        assert.equal(cleared[0].mediaId, 0);
        assert.equal(cleared[0].note, 'Keep');
        await activate(p.getByLabel('Select mark', { exact: true }));
        await activate(p.getByRole('option').filter({ hasText: 'No photo' }));
        const place = p.getByRole('button', { name: 'place pin', exact: true });
        await activate(place);
        await activate(p.getByRole('button', { name: 'cancel move', exact: true }));
        assert.deepEqual(await saved(), cleared);
        await activate(place);
        await activate(p.locator('img[alt="fitting photo"]'));
        const restored = await saved();
        assert.equal(restored.length, 1);
        assert.equal(restored[0].mediaId, 2);
        assert.equal(restored[0].number, 1);
        assert.equal(restored[0].note, 'Keep');
        assert.ok(Math.abs(Number(restored[0].posX) - 0.5) < 0.02);
        assert.ok(Math.abs(Number(restored[0].posY) - 0.5) < 0.02);
        await p.getByRole('button', { name: 'move pin', exact: true }).waitFor();
        assert.ok(await p.evaluate(() => !window.pendingMark));
      }
      for (const align of ['end', 'center']) {
        await p.evaluate((a) => window.show('voice-' + a), align);
        const mic = p
          .locator('[data-voice-position=' + align + ']')
          .getByRole('button', { name: 'dictate', exact: true });
        const side = hasTouch ? 44 : 32;
        await mic.waitFor();
        const rect = await mic.boundingBox();
        assert.equal(rect.width, side);
        assert.equal(rect.height, side);
        assert.ok(Math.abs(rect.x - (align === 'end' ? width - side : (width - side) / 2)) <= 1);
        assert.ok(
          await mic.evaluate((n) => {
            const r = n.getBoundingClientRect();
            return [r.left + 2, r.right - 2].every((x) =>
              n.contains(document.elementFromPoint(x, r.top + 3)),
            );
          }),
        );
        await activate(mic);
        const cancel = p.getByRole('button', { name: 'cancel dictation' });
        await cancel.waitFor();
        assert.equal((await cancel.boundingBox()).height, side);
        assert.equal((await cancel.boundingBox()).width, side);
        await activate(cancel);
        await mic.waitFor();
      }
      {
        await p.evaluate(()=>window.show('attachments-mixed-filter'));
        const filterButton=p.getByRole('button',{name:/^filter\b/i}).first();
        await activate(filterButton);
        await activate(p.getByText('more',{exact:true}).filter({visible:true}).last());
        const publicRow=p.getByRole('button',{name:/^public\b/i}).last();
        const privateRow=p.getByRole('button',{name:/^private\b/i}).last();
        await activate(publicRow);await p.waitForTimeout(380);
        assert.equal(await publicRow.getAttribute('aria-pressed'),'true');
        await activate(privateRow);
        assert.equal(await publicRow.getAttribute('aria-pressed'),'false');
        assert.equal(await privateRow.getAttribute('aria-pressed'),'true');
        const rows = await Promise.all([privateRow.boundingBox(), publicRow.boundingBox()]);
        assert.deepEqual(rows.map((rect) => rect.height), [menuSize, menuSize]);
        await p.keyboard.press('Escape');
        await p.getByRole('button',{name:'review selected (69)',exact:true}).waitFor();
      }
      if ([1032, 375, 320].includes(width)) {
        await p.evaluate(() => window.show('attachments'));
        const review = p.getByRole('button', { name: 'review selected (69)', exact: true });
        await activate(review);
        const remove = p.getByRole('button', { name: /Deselect /i });
        assert.equal(await remove.count(), 69);
        await remove.last().scrollIntoViewIfNeeded();
        const searchBar = await p.getByLabel('search selected attachments').evaluate((field) => {
          const bar = field.closest('.sticky');
          let body = bar.parentElement;
          while (body && getComputedStyle(body).overflowY !== 'auto') body = body.parentElement;
          const frame = body.getBoundingClientRect();
          const rect = bar.getBoundingClientRect();
          return [Math.round(rect.top - frame.top), body.scrollTop > 0,
            bar.contains(document.elementFromPoint(frame.x + frame.width / 2, frame.top + 2))];
        });
        assert.deepEqual(searchBar, [0, true, true], 'Rows must not peek above the sticky search');
        await activate(remove.last());
        assert.equal(await remove.count(), 68);
        const dialog = p.getByRole('dialog').last();
        const dialogBounds = await dialog.evaluate((el) => ({
          width: el.clientWidth,
          scroll: el.scrollWidth,
          excess: [...el.querySelectorAll('*')]
            .filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
            .slice(0, 4)
            .map((c) => [
              c.tagName,
              c.className?.toString()?.slice(0, 120),
              c.getBoundingClientRect().right,
            ]),
        }));
        assert.ok(dialogBounds.scroll <= dialogBounds.width + 1, JSON.stringify(dialogBounds));
        await activate(p.getByRole('button', { name: 'back to library', exact: true }));
        await activate(p.getByRole('button', { name: 'review selected (68)', exact: true }));
        await activate(p.getByRole('button', { name: 'update 68', exact: true }));
        assert.deepEqual(
          await p.evaluate(() => window.files),
          Array.from({ length: 64 }, (_, i) => i + 1),
        );
        assert.deepEqual(await p.evaluate(() => window.media), [90, 91, 92, 93]);
        await p.evaluate(() => window.show('attachments-mixed'));
        await activate(review);
        const searchSelected = p.getByLabel('search selected attachments');
        const clearSelected = p.getByRole('button', { name: 'clear selection (69)' });
        await searchSelected.fill('ш-61.DXF');
        assert.equal(await remove.count(), 1);
        assert.equal(await clearSelected.count(), 0);
        await searchSelected.fill('image-92');
        assert.equal(await remove.count(), 1);
        await searchSelected.fill('330');
        assert.equal(await remove.count(), 1);
        await searchSelected.fill('nothing-selected-like-this');
        await p.getByText('No matching attachments.').waitFor();
        await p.keyboard.press('Escape');
        await clearSelected.waitFor();
        assert.equal(await remove.count(), 69);
        await activate(clearSelected);
        const detach = p.getByRole('button', { name: 'detach all', exact: true });
        await detach.waitFor();
        assert.equal(await remove.count(), 0);
        await activate(p.getByRole('button', { name: 'undo', exact: true }));
        assert.equal(await remove.count(), 69);
        await activate(clearSelected);
        await activate(p.getByRole('button', { name: 'cancel', exact: true }));
        await dialog.waitFor({ state: 'hidden' });
        assert.deepEqual(
          await p.evaluate(() => [window.files.length, window.media.length, window.folders]),
          [64, 4, undefined],
        );
        await p.evaluate(() => { window.commits=[];window.show('attachments-save'); });
        await activate(p.getByRole('button', { name: 'review selected (3)', exact: true }));
        await activate(remove.last());
        const update = p.getByRole('button', {name:'update 2',exact:true});
        await activate(update);
        await dialog.locator('[aria-busy="true"]:disabled').first().waitFor();
        await p.keyboard.press('Escape');
        assert.ok(await dialog.isVisible());
        await p.evaluate(() => window.savePicker(false));
        await update.waitFor();
        assert.equal(await remove.count(), 2);
        await activate(update);
        await p.waitForFunction(() => window.commits.length === 2);
        const snapshot = [[1], [90], [1,2], [90]];
        assert.deepEqual(await p.evaluate(() => window.commits), [snapshot, snapshot]);
        await p.evaluate(() => window.savePicker(true));
        await dialog.waitFor({state:'hidden'});
        await p.evaluate(() => window.show('attachments-mixed-reopen'));
        await activate(review);
        await activate(clearSelected);
        await activate(detach);
        assert.deepEqual(await p.evaluate(() => [window.files, window.media, window.folders]), [
          [],
          [],
          [],
        ]);
      }
      await p.setViewportSize({ width, height: 315 });
      await p.evaluate(() => window.show('mentions'));
      const peopleList = p.getByRole('listbox', { name: 'people' });
      await peopleList.waitFor();
      const lastMention = peopleList.getByRole('option').last();
      await p.evaluate(() => window.lastMention());
      await p.waitForFunction(() => {
        const last = document.querySelector('[aria-label="people"] [role=option]:last-child');
        if (last?.getAttribute('aria-selected') !== 'true') return false;
        const r = last.getBoundingClientRect();
        return last.contains(document.elementFromPoint(r.left + 32, r.top + r.height / 2));
      });
      assert.equal(await lastMention.evaluate((n) => getComputedStyle(n).userSelect || getComputedStyle(n).webkitUserSelect), 'none');
      assert.ok((await lastMention.boundingBox()).height >= 32);
      await activate(lastMention);
      assert.equal(await p.evaluate(() => window.picked), 5);
      await p.setViewportSize({ width, height: 900 });
      await p.evaluate(() => window.show('library-path'));
      const pathRoot = p.locator('[data-library-path]');
      const currentFolder = pathRoot.locator('h1');
      await currentFolder.waitFor();
      const pathBox = await currentFolder.boundingBox();
      const below = await pathRoot.locator('input').boundingBox();
      assert.ok(
        pathBox.x >= 0 && pathBox.x < width / 2 && pathBox.y + pathBox.height <= below.y,
        JSON.stringify(pathBox),
      );
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      const parentFolder = pathRoot.locator('button').last();
      assert.ok((await parentFolder.boundingBox()).height >= (hasTouch ? 44 : 24));
      await activate(parentFolder);
      assert.equal(await p.evaluate(() => window.pathTarget), 1);
      await p.evaluate(() => window.show('comments'));
      const commentField = p.getByRole('textbox', { name: 'new comment' });
      await commentField.waitFor({ timeout: 3800 });
      const commentBox = await commentField.boundingBox();
      const sendBox = await p.getByRole('button', { name: 'send', exact: true }).boundingBox();
      assert.equal(commentBox.height, menuSize, JSON.stringify({ commentBox, sendBox }));
      assert.ok(
        Math.abs(commentBox.y - sendBox.y) < 1 && commentBox.height === sendBox.height,
        JSON.stringify({ commentBox, sendBox }),
      );
      await activate(commentField);
      await commentField.fill('a'.repeat(3600));
      await p.waitForFunction(
        () => document.querySelector('[aria-label="new comment"]').parentElement.scrollHeight > 200,
      );
      const commentScroll = await commentField.evaluate((n) => {
        const el = n.parentElement;
        el.scrollTop = 5000;
        return [el.clientHeight, el.scrollTop, document.documentElement.scrollWidth];
      });
      assert.ok(
        commentScroll[0] <= 160 && commentScroll[1] > 0 && commentScroll[2] === width,
        JSON.stringify(commentScroll),
      );
      const checkActive = async (input, option) => {
        await p.waitForFunction(([control, node]) => {
          const rect = node.getBoundingClientRect();
          const list = node.closest('[role="listbox"]').getBoundingClientRect();
          return control?.getAttribute('aria-activedescendant') === node.id &&
            rect.top >= list.top - 1 && rect.bottom <= list.bottom + 1 &&
            node.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2));
        }, [await input.elementHandle(), await option.elementHandle()]);
        assert.ok(await input.evaluate((node) => document.activeElement === node));
      };
      {
        await p.evaluate(() => window.show('grouped-options'));
        const trigger = p.locator('[data-combobox-trigger]');
        await activate(trigger);
        const search = p.locator('[data-combobox-input]');
        const options = p.getByRole('option');
        for (const element of [trigger, search]) {
          assert.equal((await element.boundingBox()).height, menuSize);
        }
        assert.equal((await options.first().boundingBox()).height, menuSize);
        await search.press('ArrowUp');
        await checkActive(search, options.last());
        await search.fill('no-matching-option');
        assert.equal(await options.count(), 0);
        await search.press('Escape');
        await search.waitFor({ state: 'detached' });
        assert.ok(await trigger.evaluate((node) => document.activeElement === node));
        await trigger.press('Enter');
        assert.equal(await search.inputValue(), '');
        await search.fill('Name');
        await checkActive(search, options.first());
        await search.press('Enter');
        assert.equal(await p.evaluate(() => window.pickedName), '0');
      }
      {
        await p.evaluate(() => window.show('people'));
        const picker = p.locator('[data-assignees-trigger]');
        await activate(picker);
        const search = p.locator('[data-assignees-search]');
        const people = p.locator('[data-assignee-option]');
        await people.last().waitFor();
        assert.equal(await people.count(), 10);
        if (hasTouch) {
          assert.equal((await search.boundingBox()).height, menuSize);
          assert.ok((await people.first().boundingBox()).height >= menuSize);
        }
        await search.press('ArrowUp');
        await checkActive(search, people.last());
        const rowInView = await people.last().evaluate((el) => {
          const r = el.getBoundingClientRect();
          const scroller = el.closest('[data-popover-scroll]');
          const search = scroller.querySelector('[data-assignees-search]').getBoundingClientRect();
          return r.top >= search.bottom - 1 && r.bottom <= scroller.getBoundingClientRect().bottom + 1;
        });
        assert.ok(rowInView);
        await search.fill('member');
        await checkActive(search, people.first());
        await search.fill('');
        for (let i = 0; i < 10; i++) {
          await activate(people.nth(i));
          assert.ok((await picker.boundingBox()).width <= 240);
        }
        await search.fill('x'.repeat(200));
        assert.equal(await people.count(), 0);
        assert.ok(
          await p.getByRole('listbox').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        await search.fill('');
        assert.equal(await p.getByRole('option', { selected: true }).count(), 10);
        assert.equal(await p.locator('[data-writes]').getAttribute('data-writes'), '0');
        await activate(picker);
        await p.locator('[data-writes="1"][data-count="10"]').waitFor();
        await activate(picker);
        await search.press('Escape');
        await p.locator('[data-assignees-popup]').waitFor({ state: 'hidden' });
        assert.equal(await p.locator('[data-writes]').getAttribute('data-writes'), '1');
      }
      {
        await p.evaluate(() => window.show('many'));
        const block = p.locator('#task-blockers');
        await block.waitFor();
        assert.equal(await p.getByRole('checkbox').count(), 80);
        assert.equal(await p.getByRole('checkbox', { checked: true }).count(), 3);
        assert.equal(await p.getByRole('link').count(), 28);
        assert.equal(await p.getByRole('button', { name: /^remove Same/ }).count(), 12);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        for (const prefix of ['detach subtask ', 'remove Same', 'remove "']) {
          const action=p.locator('button[aria-label^='+JSON.stringify(prefix)+']').first();
          const rect=await action.evaluate(n=>{
            const b=n.getBoundingClientRect(),card=n.closest('[role=link],li').getBoundingClientRect();
            return [b.width,b.height,b.right<=card.right&&b.top>=card.top];
          });
          assert.deepEqual(rect, [menuSize, menuSize, true], prefix);
        }
        const labels = p.getByText(/^Same З+/);
        assert.equal(await labels.count(), 28);
        assert.ok(
          await labels.evaluateAll((els) => els.every((e) => e.scrollHeight <= e.clientHeight + 1)),
        );
        for (let i = 0; i < 3; i++) await activate(p.locator('[data-section-toggle]').first());
        assert.equal(await p.getByRole('checkbox').count(), 0);
        assert.equal(await p.getByRole('link').count(), 0);
        await activate(p.getByRole('button', { name: /blocked by.*12.*open/i }));
        await block.getByRole('link').first().waitFor();
        assert.equal(await p.getByRole('link').count(), 12);
        await activate(block.getByText('+ blocker', { exact: true }));
        await p.getByLabel('find blocker').fill('same');
        assert.equal(await block.getByRole('option').count(), 8);
        await activate(block.getByText(/Show more.*8 of 16/i));
        assert.equal(await block.getByRole('option').count(), 16);
        assert.equal(await block.getByRole('option').filter({ hasText: 'QA-217' }).count(), 0);
        const search = p.getByLabel('find blocker');
        await search.press('ArrowUp');
        await checkActive(search, block.getByRole('option').last());
        await search.press('ArrowDown');
        await checkActive(search, block.getByRole('option').first());
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      }
      await p.evaluate(() => window.show('long-comments'));
      const latestComment = p.locator('#comment-35');
      await latestComment.waitFor();
      await activate(p.getByRole('button', { name: 'latest', exact: true }));
      await p.waitForFunction(
        () => document.getElementById('comment-35').getBoundingClientRect().top < innerHeight,
      );
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      const removeLast=p.getByRole('button', { name: 'delete comment 35' });
      const inside=await removeLast.evaluate(n=>{
        const b=n.getBoundingClientRect(),row=n.closest('#comment-35').getBoundingClientRect();
        return [b.width,b.height,b.top>=row.top&&b.right<=row.right&&b.bottom<=row.bottom];
      });
      assert.deepEqual(inside,[menuSize,menuSize,true]);
      await activate(removeLast);
      const confirmation = p.getByRole('dialog');
      await confirmation.waitFor();
      const confirmationText = await confirmation.textContent();
      assert.ok(confirmationText.includes('note 35') && confirmationText.includes('#35'));
      assert.ok(await confirmation.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await activate(confirmation.getByRole('button', { name: 'cancel', exact: true }));
      await confirmation.waitFor({ state: 'hidden' });
      assert.equal(await p.locator('[id^="comment-"]').count(), 35);
      {
        const originalViewport = p.viewportSize();
        await p.evaluate(() => window.show('entity'));
        const search = p.getByRole('combobox', { name: 'Find entity' });
        await search.waitFor();
        assert.equal((await search.boundingBox()).height, menuSize);
        await p.setViewportSize({ width, height: 320 });
        await activate(search);
        const results = p.getByRole('listbox', { name: 'Find entity' });
        const lastOption = results.getByRole('option', { name: 'Entity 24' });
        await lastOption.waitFor({ state: 'attached' });
        const panel = p.getByRole('dialog').filter({ has: results });
        const bounds = await panel.boundingBox();
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 321, JSON.stringify(bounds));
        assert.equal((await search.boundingBox()).height, 32);
        assert.ok((await lastOption.boundingBox()).height >= 32);
        await search.press('ArrowUp');
        await p.waitForFunction(() => {
          const selected = document.getElementById(document.activeElement.getAttribute('aria-activedescendant'));
          if (!selected) return false;
          const r = selected.getBoundingClientRect();
          return selected.contains(document.elementFromPoint(r.x + 5, r.y + r.height / 2));
        });
        await search.press('Enter');
        await panel.waitFor({ state: 'hidden' });
        assert.equal(await p.evaluate(() => window.entityPicked), 24);
        await activate(p.getByRole('button', { name: 'clear link' }));
        await search.fill('bad');
        await search.press('Enter');
        const retry = p.getByRole('button', { name: 'Retry' });
        await retry.waitFor();
        assert.equal(await p.getByText('Missing entity').count(), 0);
        await activate(retry);
        await results.getByRole('option', { name: 'Entity 24' }).waitFor();
        await search.fill('absent');
        await p.getByText('Missing entity').waitFor();
        await search.fill('03');
        const match = results.getByRole('option', { name: 'Entity 03' });
        await match.waitFor();
        await activate(match);
        assert.deepEqual(await p.evaluate(() => [window.entityPicked, !!window.entitySubmit]), [3, false]);
        await p.setViewportSize(originalViewport);
      }
      {
        await p.evaluate(() => window.show('movements'));
        const filters = p.locator('[data-material]');
        const trigger = filters.locator('[aria-haspopup=listbox]');
        const range = filters.getByRole('button', { name: 'dates', exact: true });
        const clearDates = filters.getByRole('button', { name: 'clear dates' });
        await trigger.waitFor();
        for (const field of [trigger, range, clearDates]) {
          assert.equal((await field.boundingBox()).height, menuSize);
        }
        const types = filters.getByRole('button', { name: /^movement type/i });
        assert.ok(await types.evaluateAll(els => els.length === 18 && els.every(el => el.scrollWidth <= el.clientWidth + 1)));
        assert.ok(await types.last().evaluate(el => {
          const row = el.parentElement.getBoundingClientRect();
          const item = el.getBoundingClientRect();
          return item.left >= row.left - 1 && item.right <= row.right + 1;
        }), 'restored filter visible without scrolling');
        // A late count can widen a preceding chip without resizing the strip itself.
        await types.first().evaluate(el => { el.append(' 000000000'); });
        await p.waitForFunction(() => {
          const el = document.querySelector('[data-material] [aria-pressed=true]');
          return el && el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 1;
        }, null, { timeout: 2000 });
        const manual = await types.first().evaluate(async el => {
          const row = el.parentElement;
          row.scrollLeft = 0;
          el.lastChild.remove();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return row.scrollLeft;
        });
        assert.equal(manual, 0, 'count changes respect manual scrolling');
        await activate(types.last());
        assert.equal(await p.evaluate(() => window.lastType), 17);
        await activate(clearDates);
        assert.equal(await clearDates.count(), 0);
        assert.equal(await p.locator('.rdp-root').count(), 0);
        const before = p.viewportSize();
        await p.setViewportSize({ width, height: 320 });
        await activate(trigger);
        const search = p.getByRole('combobox', { name: 'search materials' });
        const options = p.getByRole('option');
        await checkActive(search, options.last());
        await search.fill('nothing-here');
        assert.equal(await options.count(), 0);
        await search.press('Enter');
        assert.equal(await filters.getAttribute('data-material'), '45');
        await search.fill('code-27');
        await search.press('Enter');
        await search.waitFor({state:'hidden'});
        assert.equal(await filters.getAttribute('data-material'), '27');
        await activate(trigger);
        await search.fill('missing');
        await activate(p.getByRole('button',{name:'clear material selection'}));
        assert.equal(await filters.getAttribute('data-material'), '0');
        await p.setViewportSize(before);
      }
      await p.evaluate(() => window.show('date-fields'));
      const dates = p.locator('[data-date-fields]');
      const due = dates.getByRole('button', { name: 'due · none', exact: true });
      await due.waitFor();
      const dateRects = await dates.locator('button').evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, y, width, height } = n.getBoundingClientRect();
          const edge = (dy) => n.contains(document.elementFromPoint(x + width / 2, y + dy));
          return { width, height, top: edge(1), bottom: edge(height - 2) };
        }),
      );
      assert.equal(dateRects.length, 8, 'No interactive date on a read-only task');
      assert.ok(
        dateRects.every((r, i) => (i === 4 || i === 5 ? r.height === menuSize : r.height >= checkSize) && r.top && r.bottom),
        JSON.stringify(dateRects),
      );
      assert.equal((await dates.locator('label').first().boundingBox()).height, hasTouch ? 44 : 32);
      await activate(dates.getByText('due', { exact: true }));
      await p.locator('.rdp-root').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('.rdp-root').waitFor({ state: 'hidden' });
      const overdue = dates.getByRole('button', { name: /overdue ·/ });
      const clearDates = dates.getByRole('button', { name: 'clear date', exact: true });
      assert.equal(await clearDates.count(), 2);
      assert.ok(await clearDates.last().isDisabled());
      const clearDate = clearDates.first();
      const deadline = await overdue.boundingBox();
      const clearBox = await clearDate.boundingBox();
      assert.ok(clearBox.width >= checkSize && clearBox.x >= deadline.x + deadline.width);
      const nearEdge = deadline.x + deadline.width - 2;
      const middle = deadline.y + deadline.height / 2;
      if (hasTouch) await p.touchscreen.tap(nearEdge, middle);
      else await p.mouse.click(nearEdge, middle);
      await p.locator('.rdp-root').waitFor();
      assert.equal(await p.evaluate(() => window.clearedDate), undefined);
      await p.keyboard.press('Escape');
      await p.locator('.rdp-root').waitFor({ state: 'hidden' });
      // Radix restores focus asynchronously after the portal unmounts.
      await p.waitForFunction((trigger) => document.activeElement === trigger, await overdue.elementHandle());
      await p.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab');
      assert.ok(await clearDate.evaluate((el) => el === document.activeElement));
      await p.keyboard.press('Enter');
      assert.equal(await p.evaluate(() => window.clearedDate), true);
      assert.ok(await overdue.evaluate((el) => el === document.activeElement));
      await p.evaluate(() => { window.clearedDate = false; });
      await activate(clearDate);
      assert.equal(await p.evaluate(() => window.clearedDate), true);
      assert.equal(await p.locator('.rdp-root').count(), 0);
      const normalViewport = p.viewportSize();
      await p.setViewportSize({ width, height: 320 });
      for (const trigger of [due, dates.getByRole('button', { name: 'dates', exact: true })]) {
        await activate(trigger);
        const picker = p.locator('.rdp-root');
        await picker.waitFor();
        const dialog = p.getByRole('dialog').filter({ has: picker });
        const rect = await dialog.boundingBox();
        assert.ok(rect.y >= 0 && rect.y + rect.height <= 321, JSON.stringify(rect));
        const day = picker.locator('.rdp-day_button').last();
        await day.scrollIntoViewIfNeeded();
        const cell = await day.boundingBox();
        assert.equal(cell.height, hasTouch ? 44 : 32);
        assert.ok(cell.width >= (hasTouch ? Math.min(44, (width - 40) / 7) - 1 : 32));
        await activate(day);
        if (await picker.isVisible()) await p.keyboard.press('Escape');
        await picker.waitFor({ state: 'hidden' });
      }
      await p.setViewportSize(normalViewport);
      {
        await p.evaluate(() => window.show('library-menu'));
        await activate(p.getByRole('button', { name: 'labels', exact: true }));
        const palette = p.getByRole('group', { name: 'colour' });
        await palette.waitFor();
        const colors = palette.getByRole('button');
        assert.equal(await colors.count(), 8);
        const swatches = await colors.evaluateAll((nodes) =>
          nodes.map((node) => {
            const b = node.getBoundingClientRect();
            return [
              b.width, b.height, getComputedStyle(node.firstElementChild).borderRadius,
              node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)),
            ];
          }),
        );
        for (const [w, h, radius, hit] of swatches) {
          assert.ok(w >= (hasTouch ? 44 : 24) && h >= menuSize && radius === '0px' && hit, JSON.stringify(swatches));
        }
        const colourNames = ['no colour', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey'];
        for (const name of colourNames) {
          await activate(palette.getByRole('button', { name, exact: true }));
          assert.deepEqual(await p.evaluate(() => window.menuChange), {
            setColor: true, color: name === 'no colour' ? '' : name,
          });
        }
        const tagRemove = p.getByRole('button', { name: 'remove', exact: true });
        await activate(tagRemove);
        assert.deepEqual(await p.evaluate(() => window.menuChange), { removeTopicIds: [17] });
        await activate(p.getByRole('button', { name: 'add tag' }));
        const tagSearch = p.getByRole('textbox', { name: 'topic search' });
        await tagSearch.fill('x'.repeat(160));
        assert.equal((await tagSearch.boundingBox()).height, menuSize);
        const spill = await palette.evaluate((row) => {
          let max = 0;
          for (let node = row; node; node = node.parentElement) {
            max = Math.max(max, node.scrollWidth - node.clientWidth);
            if (node.getAttribute('role') === 'dialog') break;
          }
          return max;
        });
        assert.equal(spill, 0);
        await p.keyboard.press('Escape');
        if (await palette.isVisible()) await p.keyboard.press('Escape');
      }
      await p.evaluate(() => window.show('library-toolbar'));
      const libraryBar = p.locator('[data-library-toolbar]');
      await libraryBar.getByRole('button', { name: 'add', exact: true }).waitFor();
      const peers = await libraryBar.locator('input,button').evaluateAll((els) =>
        els.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
      assert.equal(peers.length, 5);
      assert.ok(
        peers.every(
          (r) => r.height === (hasTouch ? 44 : 32) && r.x >= 0 && r.x + r.width <= width + 1,
        ),
        JSON.stringify(peers),
      );
      assert.ok(peers[0].width >= 96, JSON.stringify(peers));
      const actions = peers.slice(1);
      assert.ok(
        actions.every((r) => r.y === actions[0].y),
        JSON.stringify(peers),
      );
      if (width === 320) {
        assert.ok(
          peers[0].y + peers[0].height < actions[0].y,
          'narrow folder search gets its own row',
        );
      } else {
        assert.equal(peers[0].y, actions[0].y);
      }
      await p.evaluate(() => window.show('task-tiles'));
      const removals = p.getByRole('button', { name: /^remove media/ });
      await removals.first().waitFor();
      assert.equal(await removals.count(), 12);
      const targetSize = menuSize;
      for (const index of [0, 1, 11]) {
        const remove = removals.nth(index);
        await remove.scrollIntoViewIfNeeded();
        const hits = await remove.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const t = el.parentElement.getBoundingClientRect();
          const inside = r.top >= t.top && r.right <= t.right && r.bottom <= t.bottom && r.left >= t.left;
          return [r.width, r.height, inside, ...[r.left + 2, r.right - 2].flatMap(x =>
            [r.top + 2, r.bottom - 2].map(y => el.contains(document.elementFromPoint(x, y))))];
        });
        assert.deepEqual(hits, [targetSize, targetSize, true, true, true, true, true]);
      }
      await activate(removals.nth(1));
      await p.waitForFunction(() => window.removed === 1);
      assert.equal(await removals.count(), 11);
      await p.evaluate(() => window.show('task-controls'));
      const linked = p.getByLabel('linked tasks', { exact: true });
      const arrow = p.getByLabel('move attachment 2 earlier');
      await linked.waitFor();
      const search = p.getByLabel('search tasks', { exact: true });
      await search.fill('Ш'.repeat(160));
      const clearSearch = p.getByRole('button', { name: 'clear', exact: true });
      await clearSearch.waitFor();
      assert.equal(await search.getAttribute('inputmode'), 'search');
      const searchRect = await search.boundingBox();
      const clearRect = await clearSearch.boundingBox();
      assert.equal(searchRect.height, menuSize);
      assert.equal(searchRect.height, clearRect.height);
      assert.ok(
        searchRect.x + searchRect.width <= clearRect.x &&
          clearRect.x + clearRect.width <= width + 1,
      );
      await search.press('Escape');
      assert.equal(await search.inputValue(), '');
      await search.fill('query');
      await activate(clearSearch);
      assert.equal(await search.inputValue(), '');

      assert.ok(await linked.evaluate((e) => e.offsetWidth <= e.firstElementChild.offsetWidth + 2));
      const chooseSizes = p.getByRole('button', { name: 'choose sizes' });
      for (const control of [linked, arrow, chooseSizes, p.getByRole('button', { name: 'filter' })]) {
        const {
          width: w,
          height: h,
          selection,
        } = await control.evaluate((e) => ({
          width: e.offsetWidth,
          height: e.offsetHeight,
          selection: getComputedStyle(e).userSelect || getComputedStyle(e).webkitUserSelect,
        }));
        assert.equal(selection, 'none');
        if (!hasTouch && control === arrow) assert.ok(w >= 24 && h >= 24);
        if (hasTouch && (control === linked || control === arrow)) {
          assert.ok(w >= 44 && h >= 44, JSON.stringify({ width, w, h }));
        }
      }
      for (const field of [p.getByText('Copy this description'), p.getByLabel('editable')]) {
        assert.notEqual(
          await field.evaluate(
            (e) => getComputedStyle(e).userSelect || getComputedStyle(e).webkitUserSelect,
          ),
          'none',
        );
      }
      for (const [label, expected] of [
        ['editable', 'editable'],
        ['comment', 'Copy this comment'],
      ]) {
        const input = p.getByLabel(label, { exact: true });
        await input.selectText();
        assert.equal(
          await input.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)),
          expected,
        );
      }
      const fields = p.locator(
        '[aria-label="editable"],[aria-label="native size"],button[aria-label="custom size"]',
      );
      const frames = await fields.evaluateAll((nodes) =>
        nodes.map((e) => {
          const c = getComputedStyle(e);
          return [e.offsetHeight, c.borderTopWidth, c.paddingInlineStart, c.fontSize];
        }),
      );
      assert.equal(frames.length, 3);
      assert.equal(new Set(frames.map((f) => JSON.stringify(f))).size, 1, JSON.stringify(frames));
      assert.equal(frames[0][0], menuSize);
      const flag = p.getByRole('checkbox', { name: 'Apply to size' });
      await activate(flag);
      assert.equal(await p.evaluate(() => window.changed), true);
      await activate(flag);
      assert.equal(await p.evaluate(() => window.changed), false);
      const commands = await p
        .locator('[data-command-pair]')
        .evaluateAll((groups) =>
          groups.map((group) =>
            [...group.querySelectorAll('button')].map((button) => [
              button.offsetWidth,
              button.offsetHeight,
              button.disabled,
            ]),
          ),
        );
      assert.equal(commands.length, 3);
      for (const [cancel, apply, loading] of commands) {
        assert.equal(cancel[1], apply[1]);
        if (hasTouch) assert.ok(cancel[0] >= 44 && apply[0] >= 44, JSON.stringify(commands));
        assert.ok(apply[1] >= menuSize);
        assert.deepEqual(loading, [apply[0], apply[1], true]);
      }
      const marker = p.getByRole('button', { name: 'place marker' });
      assert.deepEqual(
        await marker.evaluate((e) => [e.offsetLeft, e.offsetTop, e.offsetHeight, e.offsetWidth]),
        [0, 700, 44, 44],
      );
      for (const ctrl of [flag, marker])
        assert.equal(
          await ctrl.evaluate(
            (e) => getComputedStyle(e).userSelect || getComputedStyle(e).webkitUserSelect,
          ),
          'none',
        );
      await activate(arrow);
      assert.deepEqual(await p.evaluate(() => window.reordered), [102, 101, 103]);
      await activate(linked);
      const openBoard = p.getByRole('link', { name: 'open board' });
      await openBoard.waitFor();
      if (hasTouch) assert.equal((await openBoard.boundingBox()).height, menuSize);
      await p.evaluate(() => window.show('csv'));
      const modal = p.getByRole('dialog');
      const submit = modal.getByRole('button', { name: /^import$/i });
      await submit.waitFor();
      const close = modal.getByRole('button', { name: 'close', exact: true });
      const cancel = modal.getByRole('button', { name: /^cancel$/i });
      const source = modal.getByRole('combobox');
      for (const field of [close, source, submit, cancel]) {
        const box = await field.boundingBox();
        assert.ok(
          box.height >= menuSize && box.width >= (field === close ? menuSize : checkSize),
          JSON.stringify({ width, box }),
        );
      }
      await activate(source);
      await activate(p.getByRole('option', { name: 'Revolut' }));
      await activate(submit);
      await modal.getByText('paste the CSV export').waitFor();
      const csv = modal.getByLabel('csv export');
      await csv.fill('long,' + 'z'.repeat(3200));
      await p.mouse.click(2, 2);
      assert.equal((await csv.inputValue()).length, 3205);
      assert.ok(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      await activate(cancel);
      await modal.waitFor({ state: 'hidden' });

      await p.evaluate(() => window.show('block-draft'));
      await modal.waitFor();
      await p.keyboard.press('Escape');
      await p.mouse.click(2, 2);
      assert.ok(await modal.isVisible());
      await activate(cancel);
      await modal.waitFor({ state: 'hidden' });

      // A file preview scrolls inside its own frame. Width editing must not cover the actions.
      await p.setViewportSize({ width, height: width < 768 ? 320 : 720 });
      await p.evaluate(() => window.show('file-preview'));
      const preview = modal.locator('[data-preview]');
      await preview.waitFor();
      const checkPreview = async () => {
        const report = await modal.evaluate((dialog) => {
          const preview = dialog.querySelector('[data-preview]');
          const actions = [...dialog.querySelectorAll('button,a')].filter((el) =>
            /^(open|download)$/i.test(el.textContent.trim()),
          );
          return {
            overflow: dialog.scrollWidth - dialog.clientWidth,
            scroll: preview.parentElement.scrollHeight - preview.parentElement.clientHeight,
            height: preview.clientHeight,
            actions: actions.map((el) => {
              const r = el.getBoundingClientRect();
              return [r.width, r.height, el.contains(document.elementFromPoint(r.x + r.width/2, r.bottom-2))];
            }),
          };
        });
        assert.ok(report.height >= 100 && report.overflow <= 1 && report.scroll <= 1, JSON.stringify(report));
        assert.equal(report.actions.length, 2);
        for (const [,height,hit] of report.actions) {
          assert.equal(height, menuSize);
          assert.ok(hit, JSON.stringify(report));
        }
        if(width < 768)assert.ok(report.actions.every(([w]) => w > width * 0.4));
      };
      await checkPreview();
      if(width >= 768){
        await activate(modal.getByRole('button',{name:/^width$/i}));
        const slider = modal.getByRole('slider');
        await slider.press('Home');
        await checkPreview();
        await slider.press('End');
        await checkPreview();
      }
      await activate(close);
      await modal.waitFor({state:'hidden'});
      await p.setViewportSize(normalViewport);

      await p.evaluate(() => window.show('busy-dialog'));
      const save = modal.getByRole('button', { name: /^save changes$/i });
      await save.waitFor();
      const nativeSelect = modal.getByLabel('native select');
      assert.equal((await nativeSelect.boundingBox()).height, menuSize);
      await p.setViewportSize({ width, height: 360 });
      await nativeSelect.selectOption({ value: '' });
      assert.equal(await p.evaluate(() => window.nativeOption), '');
      const selectHeight = (await nativeSelect.boundingBox()).height;
      assert.equal(selectHeight, 32);
      assert.ok((await modal.getByLabel('list box').boundingBox()).height > selectHeight);
      const rect = await save.boundingBox();
      const outside = await modal.evaluate(
        (e) =>
          e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().bottom > innerHeight + 1,
      );
      assert.ok(!outside);
      const body = modal.locator('[data-modal-body]');
      assert.ok(
        await body.evaluate((e) => {
          e.scrollTop = e.scrollHeight;
          return e.scrollTop > 0 && e.clientHeight >= 44;
        }),
      );
      await activate(save);
      await modal.locator('button[aria-busy=true]').waitFor();
      assert.ok(await save.isDisabled());
      assert.deepEqual(await save.boundingBox(), rect);
      await save.evaluate((e) => e.click());
      assert.equal(await p.evaluate(() => window.saves), 1);
      await activate(close);
      await modal.waitFor({ state: 'hidden' });
      {
        await p.evaluate(()=>{window.chipHits='';window.show('removable')});
        const chipForm = p.locator('[data-chips]');
        await chipForm.waitFor();
        const removes = chipForm.locator('[aria-label="remove"]');
        const hitReport = await chipForm.evaluate(el=>[document.documentElement.scrollWidth-innerWidth,el.querySelectorAll('button [role=button],button button').length,...Array.from(el.querySelectorAll('[aria-label=remove]'),n=>[n.tagName,n.offsetWidth,n.offsetHeight,n.tabIndex,n.matches(':disabled')])]);
        console.log('removals',JSON.stringify(hitReport));
        assert.ok(hitReport[0]<=0);assert.equal(hitReport[1],0);
        assert.equal(await removes.count(),5);
        for (const [i,row] of hitReport.slice(2).entries()){
          // The preceding short dialog leaves the viewport at 360px high.
          assert.deepEqual(row, ['BUTTON', 32, 32, 0, i === 2 || i === 3]);
        }
        await p.setViewportSize(normalViewport);
        assert.deepEqual(
          await removes.evaluateAll((buttons) => buttons.map((b) => [b.offsetWidth, b.offsetHeight])),
          Array.from({ length: 5 }, () => [menuSize, menuSize]),
        );
        await removes.nth(0).focus();await p.keyboard.press('Enter');
        await p.keyboard.press(engine===webkit?'Alt+Tab':'Tab');assert.equal(await chipForm.getByRole('button',{name:'Blue'}).evaluate(el=>document.activeElement===el),true);
        await p.keyboard.press(engine===webkit?'Alt+Tab':'Tab');assert.equal(await removes.nth(1).evaluate(el=>document.activeElement===el),true);
        await p.keyboard.press('Space');await p.waitForTimeout(120);
        assert.equal(await p.evaluate(()=>window.chipHits),'ac');
        await activate(removes.nth(0));await activate(removes.nth(1));assert.equal(await p.evaluate(()=>window.chipHits),'acac');
        await activate(chipForm.getByText('Blue'));assert.equal(await p.evaluate(()=>window.chipHits),'acacbp');
        await activate(removes.last());assert.equal(await p.evaluate(()=>window.chipHits),'acacbpg');
        await chipForm.getByText('View').press('Enter');assert.equal(await p.evaluate(()=>window.chipHits),'acacbpgh');
      }
      if (width === 320) {
        await p.addStyleTag({path:'src/components/shell/workspace-menu.css'});
        await p.evaluate(()=>window.show('small-nav'));
        const nav=p.locator('nav.workspace-menu');
        await nav.locator('.workspace-toggle').tap();
        await p.waitForTimeout(730);
        for (const [w,h] of [[320,720],[740,320],[568,280],[690,240]]) {
          await p.setViewportSize({width:w,height:h});
          await p.waitForTimeout(580);
          assert.equal((await nav.locator('.workspace-row').first().boundingBox()).height, 32);
          const misses=await nav.evaluate(el=>['.workspace-portrait','.workspace-name','.workspace-navigation .workspace-row','.workspace-toggle','.workspace-tools button'].filter(selector=>{
            const n=el.querySelector(selector);
            const r=n.getBoundingClientRect();
            return r.width<44||r.height<(n.matches('.workspace-row')?32:44)||[r.top+2,r.top+r.height/2,r.bottom-2].some(y=>!n.contains(document.elementFromPoint(r.left+r.width/2,y)));
          }));
          console.log('workspace',w,h,misses);
          assert.deepEqual(misses, []);
        }
        await p.keyboard.press('Escape');
        await p.setViewportSize({width,height:900});
      }
      // Tech cards have a 280px drawer even when the viewport is very wide.
      {
        await p.evaluate(() => window.techTasks('WRITE'));
        const taskBadge = p.getByRole('button', { name: 'linked tasks', exact: true });
        await taskBadge.waitFor();
        assert.equal(await taskBadge.innerText().then(s => s.toLowerCase()), 'tasks · 24');
        await activate(taskBadge);
        const taskDrawer = p.getByRole('dialog', { name: 'tasks', exact: true });
        await taskDrawer.waitFor();
        const taskLinks = taskDrawer.locator('a[href*="/tasks/"]');
        assert.equal(await taskLinks.count(), 24);
        assert.equal(await p.locator('[data-search]').getAttribute('data-search'), '?tab=cost&tasks=1');
        assert.ok(await taskLinks.evaluateAll(links => links.every(el =>
          el.clientWidth >= 200 && el.scrollWidth <= el.clientWidth + 1 &&
          el.offsetLeft === links[0].offsetLeft)));
        await taskLinks.last().scrollIntoViewIfNeeded();
        assert.ok(await taskDrawer.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await taskDrawer.getByRole('link', {name:'open board'}).waitFor();
        const addLinked = taskDrawer.getByRole('button', { name: '+ task', exact:true });
        const openBoard = taskDrawer.getByRole('link', {name:'open board'});
        const actions = await Promise.all([openBoard,addLinked].map(el=>el.boundingBox()));
        const taskByNumber = n => taskDrawer.locator('a[href$="/tasks/QA-'+n+'"]');
        const count = await taskByNumber(3).getByText('+11',{exact:true}).count();
        console.log(engine.name(),width,'extra assignees',count,'actions',JSON.stringify(actions));
        assert.equal(count,1);
        assert.ok(await taskByNumber(3).locator('[title*="team10"]').count());
        assert.ok((await taskByNumber(2).innerText()).includes('@'+'Z'.repeat(90)));
        assert.ok(!(await taskByNumber(2).innerText()).includes('+1'));
        assert.ok((await taskByNumber(1).innerText()).includes('unassigned'));
        const pageHeight = p.viewportSize().height;
        assert.ok(actions.every(r=>r.y>=0 && r.y+r.height<=pageHeight && r.height===menuSize));
        assert.ok(Math.abs(actions[0].y-actions[1].y)<1 && Math.abs(actions[0].width-actions[1].width)<1);
        await activate(addLinked);
        await p.getByLabel('task title', {exact:true}).waitFor();
        await p.keyboard.press('Escape');
        await p.getByLabel('task title', {exact:true}).waitFor({state:'hidden'});
        await p.keyboard.press('Escape');
        await taskDrawer.waitFor({state:'hidden'});
        await p.waitForFunction(() => document.activeElement?.ariaLabel === 'linked tasks');
        assert.equal(await p.locator('[data-search]').getAttribute('data-search'), '?tab=cost');
        await p.evaluate(() => window.techTasks('READ', true));
        await taskDrawer.waitFor();
        assert.equal(await addLinked.count(), 0);
        assert.ok((await openBoard.boundingBox()).width >= 250);
        assert.equal(await taskLinks.count(), 24);
        await p.evaluate(() => window.techTasks('NONE', true));
        await taskDrawer.waitFor({state:'hidden'});
        assert.equal(await taskBadge.count(), 0);
      }
      if (width === 320) {
        await p.setViewportSize({width:320,height:190});
        await p.evaluate(() => window.show('short-login'));
        const username = p.getByLabel('username', {exact:true});
        await username.waitFor();
        await p.evaluate(() => window.scrollTo(0,0));
        assert.ok((await username.boundingBox()).y >= 0);
        const submit = p.getByRole('button',{name:'LOGIN',exact:true});
        await submit.scrollIntoViewIfNeeded();
        const rect = await submit.boundingBox();
        assert.ok(rect.y >= 0 && rect.y + rect.height <= 190);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
        await p.setViewportSize({width,height:900});
      }
      await p.evaluate(() => window.show('delivery-warning'));
      const warning = p.getByText(/Only 40% of shipped orders/);
      await warning.waitFor();
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      console.log(engine.name(), width, 'layout OK');
      console.log(engine.name(), width, 'linked tasks OK');
      assert.deepEqual(errors, []);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
