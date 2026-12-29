import {it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {prepareLekaloShirtFixture,shirtWorkspaceIdentity} from './fixture';
import {stitchStations} from './contour-stitch';
it("probe",async()=>{const file='allsizes-l-m-s-xl-xs.dxf';for(const size of ['M','L','XS']){
const f=await prepareLekaloShirtFixture(Uint8Array.from(await readFile('public/lekalo/sample/'+file)).buffer,file,size);
console.log(size,shirtWorkspaceIdentity(f),f.canonicalShirt,f.gradedShirt,f.seams.length,f.pieces.map(p=>[p.pieceId,p.contours[0].vertices.length,stitchStations(f,p)?.length,stitchStations(f,p)?.[0]?.vertexId]));}},90000)
