import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {unzipSync,strFromU8} from 'fflate'
import {snapshotPrintMesh,diagnosePrint,repairPrint,printDimensions,exportPrintStl,exportPrint3mf} from '../src/printMesh.js'

const tetra=()=>({parts:[{name:'Tetra & test',vertices:[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],
  faces:[[0,2,1,0],[0,1,3,0],[0,3,2,1],[1,2,3,1]]}],
  materials:[{name:'Red',color:'#FF0000'},{name:'Blue',color:'#0000FF'}]})
const settings={height:5,nozzle:.4,bed:256}

test('print snapshot uses world transforms without changing original mesh geometry',()=>{
  const root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(1,2,3),new T.MeshStandardMaterial({color:'#ba7834'}))
  mesh.name='Original box';mesh.position.set(4,-2,7);mesh.scale.set(-2,1,1);root.add(mesh)
  const original=mesh.geometry.attributes.position.array.slice()
  const asset={root,variants:[{list:[mesh]}]}
  const draft=snapshotPrintMesh(asset,0),d=printDimensions(draft,120)
  assert.equal(d.width,120);assert.equal(d.depth,180);assert.equal(d.height,120)
  assert.equal(diagnosePrint(draft,{height:120}).blocking,false)
  assert.equal(draft.materials[0].color.toLowerCase(),'#ba7834')
  const repaired=repairPrint(draft,{weld:true,clean:true,winding:true},settings)
  assert.deepEqual(mesh.geometry.attributes.position.array,original)
  assert.notEqual(repaired.parts[0],draft.parts[0])
  assert.ok(repaired.parts[0].vertices.length<draft.parts[0].vertices.length)
})

test('diagnoses a missing face and safely caps a small convex planar boundary',()=>{
  const draft=tetra();draft.parts[0].faces.pop()
  const before=diagnosePrint(draft,settings)
  assert.equal(before.counts.open,3)
  assert.equal(before.blocking,true)
  const after=repairPrint(draft,{holes:true,winding:true},settings)
  assert.equal(diagnosePrint(after,settings).counts.open,0)
  assert.equal(diagnosePrint(after,settings).blocking,false)
  assert.equal(draft.parts[0].faces.length,3)
  const big=repairPrint(draft,{holes:true},{...settings,height:100})
  assert.equal(diagnosePrint(big,{...settings,height:100}).counts.open,3)
})

test('duplicate faces, degeneracy and inconsistent/inward winding are diagnosed and repaired',()=>{
  const original=tetra(),part=original.parts[0]
  part.faces[0]=[0,1,2,0]
  part.faces.push([0,1,2,0],[0,0,2,1])
  const before=diagnosePrint(original,settings)
  assert.equal(before.counts.duplicate,1)
  assert.equal(before.counts.degenerate,1)
  assert.ok(before.counts.nonManifold>0)
  const fixed=repairPrint(original,{clean:true,winding:true},settings)
  assert.equal(diagnosePrint(fixed,settings).blocking,false)
  const inward=tetra()
  inward.parts[0].faces=inward.parts[0].faces.map(([a,b,c,m])=>[a,c,b,m])
  assert.equal(diagnosePrint(inward,settings).counts.inward,1)
  assert.equal(diagnosePrint(repairPrint(inward,{winding:true},settings),settings).blocking,false)
})

test('STL writes exact millimeter height, valid facets and a bed-aligned Z axis',()=>{
  const draft=tetra(),data=exportPrintStl(draft,120)
  assert.equal(data.byteLength,84+4*50)
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
  assert.equal(view.getUint32(80,true),4)
  const zs=[]
  for(let i=0;i<4;i++)for(let v=0;v<3;v++)zs.push(view.getFloat32(84+i*50+12+v*12+8,true))
  assert.equal(Math.min(...zs),0)
  assert.equal(Math.max(...zs),120)
})

test('3MF has the OPC entries, solid mesh, unit, material indices and escaped names',()=>{
  const data=unzipSync(exportPrint3mf(tetra(),120))
  assert.deepEqual(Object.keys(data).sort(),['3D/3dmodel.model','[Content_Types].xml','_rels/.rels'])
  const xml=strFromU8(data['3D/3dmodel.model'])
  assert.match(xml,/unit="millimeter"/)
  assert.match(xml,/Tetra &amp; test/)
  assert.match(xml,/displaycolor="#FF0000FF"/)
  assert.match(xml,/displaycolor="#0000FFFF"/)
  assert.equal((xml.match(/<triangle /g)||[]).length,4)
  assert.match(xml,/pid="1" p1="1"/)
  assert.match(xml,/z="120"/)
  assert.match(xml,/<item objectid="2"\/>/)
  assert.match(strFromU8(data['_rels/.rels']),/Target="\/3D\/3dmodel.model"/)
})
