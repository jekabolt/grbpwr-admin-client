import {useEffect,useState} from 'react';
import {pathOf} from 'lib/grade-map/geom';
import {Command} from './contour-controls';
import {coords,mm,type reviewContour} from './contour-review';
import type {DeskState} from './contour-session';
import type {GradeReader} from './hand-grades';
import type {Watch} from './desk-measures';
import {inspectGrade,type GradeRow} from './desk-grading';
const length=(pts:GradeRow['shapes'][number]['base'])=>mm(pathOf(pts,true)?.total??0);
function Preview({shape:s}:{shape:GradeRow['shapes'][number]}){
 const all=[...s.base,...s.overlay];
 const xs=all.map(p=>p.x),ys=all.map(p=>-p.y);
 const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
 const m=Math.max(w,h)/14;
 return <svg className="h-28 w-full" aria-label={s.name} viewBox={[x-m,y-m,w+2*m,h+2*m].join(' ')} fill="none">
 <polygon points={coords(s.base)} stroke="currentColor" vectorEffect="non-scaling-stroke" fill="var(--color-pageBg)"/>
 <polygon points={coords(s.overlay)} stroke="var(--color-highlightColor)" vectorEffect="non-scaling-stroke" strokeWidth="1.5" strokeDasharray="4 2"/>
 </svg>;
}
export type RangeSelection={plan:DeskState['plan'];rows:GradeRow[];scale:boolean;overlay?:GradeRow};
export function Sizes({state,review,active,sizes,pins,load,previous,display,done,close}:{
 state:DeskState;review:ReturnType<typeof reviewContour>;active:string;sizes:string[];pins:Watch[];load?:GradeReader;
 previous?:RangeSelection;display:(row?:GradeRow)=>void;done:(selection:RangeSelection)=>void;close:()=>void;
}){
 const [rows,set]=useState<GradeRow[]>([]);
 const [scale,mode]=useState(previous?.scale??false);
 const [focus,show]=useState(previous?.overlay?.size??sizes[0]);
 const [selected,choose]=useState(previous?.rows.map(r=>r.size)??[]);
 const row=rows.find(v=>v.size===focus),chosen=rows.filter(v=>!v.blocked&&selected.includes(v.size));
 useEffect(()=>{
 let stop=false;
 set([]);
 void (async()=>{
 for(const size of sizes){
 if(stop)return;
 const result=await inspectGrade(size,state,review,active,load,pins,scale).catch((e):GradeRow=>({size,shapes:[],warnings:[],notes:[],blocked:String(e)}));
 if(!stop)set(old=>[...old,result]);
 }
 })();
 return ()=>{stop=true;};
 },[state.plan,scale]);
 useEffect(()=>display(row),[row]);
 const pick=(which:boolean)=>{choose([]);mode(which);};
 return <>
 <div className="flex items-center justify-between border-b border-borderColor pl-2">Size range · {review.size} draft<Command label="Close sizes" onClick={close}>×</Command></div>
 {!!review.changedIds.size&&<div className="flex border-b border-borderColor">
 <Command pressed={!scale} onClick={()=>pick(false)}>Same mm</Command>
 <Command pressed={scale} onClick={()=>pick(true)}>Proportional</Command></div>}
 <div className="flex flex-wrap gap-1 py-1">{sizes.map(size=><Command key={size} label={'Inspect '+size} pressed={size===focus} onClick={()=>show(size)}><span className="normal-case">{size}{chosen.some(r=>r.size===size)?' ✓':''}</span></Command>)}</div>
 {row?<div data-size-preview={row.size} className="space-y-2 px-2">
 <div>Solid · {review.size} <span className="text-highlightColor">Dashed · {row.size} {row.blocked?'saved':'preview'}</span></div>
 {row.shapes.map(s=><div key={s.id} className="grid grid-cols-2 items-center gap-1 border-t border-borderColor"><Preview shape={s}/><div>{s.name}<br/>{s.sewing?'Stitch':'Cut'} perimeter<br/>{length(s.before)}{s.after&&<> → {length(s.after)}</>}</div></div>)}
 {row.notes.map((v,i)=><div key={i}>{v}</div>)}
 {row.warnings.map((v,i)=><div key={i} className="border-l border-highlightColor pl-2">Check · {v}</div>)}
 {row.blocked?<div className="text-labelColor">{row.blocked}</div>:
 <Command pressed={selected.includes(row.size)} onClick={()=>choose(selected.includes(row.size)?selected.filter(v=>v!==row.size):[...selected,row.size])}>{selected.includes(row.size)?'Exclude':'Include'} {row.size}</Command>}
 </div>:<div role="status">Checking {focus}…</div>}
 <div className="sticky bottom-0 flex items-center justify-between gap-1 border-t border-borderColor bg-bgColor pl-2">
 <span>{[review.size,...chosen.map(r=>r.size)].join(' + ')}</span>
 <Command onClick={()=>{display();done({plan:state.plan,rows:chosen,scale});}}>Hide overlay</Command>
 <Command main disabled={!row?.shapes.length} onClick={()=>done({plan:state.plan,rows:chosen,scale,overlay:row})}>On table</Command>
 </div>
 </>;
}
