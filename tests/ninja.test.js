import test from 'node:test'
import assert from 'node:assert/strict'
import {CustomBlending,FrontSide,NormalBlending,OneFactor,Raycaster,SrcAlphaFactor,Vector3} from 'three'
import {ninjaAsset} from '../src/assets.js'
import {separateCorners} from '../src/polygon.js'
import {projectReader} from '../src/projectFormat.js'
import {openProject,saveProject} from '../src/projects.js'
import {compactStage} from '../src/ninja/stage.js'
import {orientation} from '../src/ninja/motion.js'
import {plan} from '../src/ninja/batch.js'
import {Reader,decompress} from '../src/ninja/binary.js'
import {textureDirectory,pixels} from '../src/ninja/textures.js'
import {catalog,ofKind,defaults} from '../src/ninja/catalog.js'
import {buildScene,partFor} from '../src/ninja/scene.js'
import {gx,gj,njm,njStrips,weighted,stage,archive,prs,wrapper} from './ninjaFixtures.js'

const library=inputs=>catalog(Object.entries(inputs).map(([name,b])=>new File([b],name)))
const select=lib=>defaults(lib,ofKind(lib,'model')[0])
const build=(lib,patch={})=>buildScene(lib,{...select(lib),...patch},pixels)
const mesh=s=>s.root.getObjectByProperty('isMesh',true)

test('GX tile formats and CMPR quadrant/index ordering',()=>{
  const bytes=[0xa3,73,0xa3,17,248,53,5]
  const expected=[[170,170,170,170],[73,73,73,73],[51,51,51,170],[99,99,99,17],
    [255,0,0,255],[85,119,187,109],[7,11,13,5]]
  bytes.forEach((value,i)=>{
    const data=gx(i)
    data[16]=value;data[17]=[0,0,0,99,0,123,7][i]
    if(i===6){data[48]=11;data[49]=13}
    assert.deepEqual([...pixels(textureDirectory(new Reader(data))[0]).slice(0,4)],expected[i])
  })
  const data=gx(14)
  data.set([248,0,0,31,27],16)
  assert.deepEqual([...pixels(textureDirectory(new Reader(data))[0]).slice(0,16)],
    [255,0,0,255,0,0,255,255,159,0,95,255,95,0,159,255])
})
test('GVM names take precedence over archive ordering',async()=>{
  const table=new Uint8Array(24),v=new DataView(table.buffer)
  v.setUint32(0,8);v.setUint32(4,1);v.setUint32(8,20)
  table.set([66,0],20)
  const dir=new Uint8Array(64),d=new DataView(dir.buffer)
  d.setUint16(0,8);d.setUint16(2,2);dir[6]=65;dir[35]=1;dir[36]=98
  const lib=await library({'mesh.gj':new Uint8Array([...wrapper('GJTL',table),...gj()]),
    'mesh.gvm':new Uint8Array([...wrapper('GVMH',dir),...gx(0),...gx(6)])})
  const m=mesh(build(lib))
  assert.equal(m.material.map.name,'b')
  assert.deepEqual([...m.material.map.image.slice(0,4)],[80,160,230,255])
})
test('NJ and GJ light layers add to the backdrop and ordinary alpha keeps its own blend',async()=>{
  for(const [blend,src] of [[0x21,SrcAlphaFactor],[0x09,OneFactor],[0x25,null]]){
    const nj=njStrips(),v=new DataView(nj.buffer),p=8+224
    // Prepend a blend command and enable alpha on the strip.
    nj.copyWithin(p+2,p)
    v.setUint16(p,blend<<8|1)
    v.setUint16(p+2,0x0940)
    const gc=gj()
    gc[8+236]=4
    new DataView(gc.buffer).setUint32(8+240,0x4000|blend<<8)
    for(const input of [{'glow.nj':nj},{'glow.gj':gc}]){
      const {material:m}=mesh(build(await library(input)))
      assert.equal(m.transparent,true)
      assert.equal(m.depthWrite,false)
      assert.equal(m.depthTest,true)
      assert.equal(m.blending,src?CustomBlending:NormalBlending)
      if(src){
        assert.ok(m.isMeshBasicMaterial)
        assert.equal(m.blendSrc,src)
        assert.equal(m.blendDst,OneFactor)
      }
    }
  }
  const solid=mesh(build(await library({'solid.gj':gj()}))).material
  assert.equal(solid.transparent,false)
  assert.equal(solid.depthWrite,true)
})
test('BML discovers inline PRS textures and linked motion, preserving winding and UVs',async()=>{
  const lib=await library({'sample.bml':archive()})
  assert.deepEqual(lib.issues,[])
  const s=build(lib),m=mesh(s)
  assert.deepEqual(s.issues,[])
  assert.deepEqual([...m.geometry.index.array],[0,2,1])
  assert.equal(m.geometry.attributes.uv.getY(1),1)
  assert.equal(s.clips[0].duration,1)
  assert.equal(s.clips[0].tracks[0].values[3],2)
})
test('short and long PRS references overlap safely, malformed input fails',()=>{
  assert.equal(decompress(new Reader(Uint8Array.of(65,65,255,249,255,1,0,0))).size,6)
  assert.throws(()=>decompress(new Reader(prs(gj())),0,10),/limit/)
  assert.throws(()=>decompress(new Reader(Uint8Array.of(0,255))),/back-reference/)
  assert.throws(()=>decompress(new Reader(prs(gj()).slice(0,-1))),/Truncated/)
})
test('Euler spin, compact key, WXYZ quaternion and rate override',async()=>{
  for(const [data,size,n] of [[njm(2),16,65],[njm(2,true),8,17],[njm(8192),16,2]]){
    const lib=await library({'a.gj':gj(),'a.njm':data})
    const clip=build(lib,{fps:60,euler:size}).clips[0]
    assert.equal(clip.duration,0.5)
    assert.equal(clip.tracks[0].times.length,n)
    assert.equal(clip.tracks[0].name,'Node_0.quaternion')
  }
})
test('signed NJ strips face outwards on even and odd triangles with authored or generated normals',async()=>{
  for(const normals of [true,false]){
    const m=mesh(build(await library({'body.nj':njStrips(normals)})))
    assert.equal(m.material.side,FrontSide)
    const g=m.geometry
    assert.deepEqual([...g.index.array],[0,1,2,1,3,2,4,6,5,5,6,7])
    for(let i=0;i<g.attributes.normal.count;i++)assert.equal(g.attributes.normal.getZ(i),1)
    for(const x of [.25,.75]){
      const ray=z=>new Raycaster(new Vector3(x,.5,z),new Vector3(0,0,-z))
      assert.equal(ray(1).intersectObject(m).length,2)
      assert.equal(ray(-1).intersectObject(m).length,0)
    }
  }
})

test('baked reflections reverse NJ faces once and preserve v5 corner order',async()=>{
  for(const normals of [true,false]){
    const m=mesh(build(await library({'mirror.nj':njStrips(normals,true)})))
    assert.deepEqual([...m.geometry.index.array],[0,2,1,1,2,3,4,5,6,5,7,6])
    assert.equal(m.geometry.attributes.normal.getZ(0),1)
    const ray=new Raycaster(new Vector3(-.25,.5,1),new Vector3(0,0,-1))
    assert.equal(ray.intersectObject(m).length,2)
  }
})

test('v5 projects keep the original NJ corner order on disk and restore edited UV splits alongside GJ parts',async t=>{
  // The writer checks for edited canvas textures even on an untextured mesh.
  globalThis.HTMLCanvasElement=class {}
  t.after(()=>delete globalThis.HTMLCanvasElement)
  const lib=await library({'body.nj':njStrips(),'hat.gj':gj(),'mirror.nj':njStrips(true,true)})
  const asset=ninjaAsset(lib,{...select(lib),parts:lib.items.slice(1).map(m=>partFor(lib,m))})
  const body=asset.meshes.find(m=>m.isSkinnedMesh)
  body.geometry=separateCorners(body.geometry,new Set([0]),new Set([2]))
  body.geometry.attributes.uv.setXY(8,.25,.5)
  const file=await saveProject(asset,null,{tab:7,index:0,left:0})
  const reader=await projectReader(file)
  const saved=reader.document.stages[0].meshes
  const indices=s=>[...new Uint32Array(reader.get(s.index).slice().buffer)]
  assert.deepEqual(indices(saved.find(s=>s.vertices===9)),[0,2,1,1,8,3,4,5,6,5,7,6])
  assert.deepEqual(indices(saved.find(s=>s.vertices===8)),[0,2,1,1,2,3,4,5,6,5,7,6])
  assert.deepEqual(indices(saved.find(s=>s.count===1)),[0,2,1])
  const restored=(await openProject(file)).asset
  for(const a of [asset,restored]){
    const g=a.meshes.find(m=>m.isSkinnedMesh).geometry
    assert.deepEqual([...g.index.array],[0,1,2,1,3,8,4,6,5,5,6,7])
    assert.equal(g.attributes.uv.getX(8),.25)
    assert.equal(g.attributes.position.getY(8),1)
    assert.deepEqual([...a.meshes.find(m=>!m.isSkinnedMesh).geometry.index.array],[0,2,1])
  }
})

test('Ninja weighted strips retain both joint influences',async()=>{
  const lib=await library({'mesh.nj':weighted()})
  const m=mesh(build(lib))
  assert.deepEqual([...m.geometry.index.array],[0,1,2])
  assert.equal(m.skeleton.bones.length,2)
  assert.ok(Math.abs(m.geometry.attributes.skinWeight.getX(0)-128/255)<1e-6)
  assert.equal(m.geometry.attributes.skinIndex.getY(0),1)
})
test('section transforms, object visibility and embedded stage motions',async()=>{
  const data=stage()
  const lib=await library({'map.rel':data})
  const scene=build(lib)
  assert.equal(scene.root.children[0].position.x,10)
  assert.equal(scene.clips[0].tracks[0].name,'S1_Node_0.position')
  assert.equal(scene.joints.length,2)
  new DataView(data.buffer).setUint32(412,512)
  const hidden=await library({'map.rel':data})
  assert.equal(build(hidden).joints.length,1)
  assert.equal(build(hidden,{hidden:true}).joints.length,2)
  assert.throws(()=>build(lib,{skip:[0]}),/visible/)
})
test('shared skeleton and rigid attachment do not alter motion target order',async()=>{
  const lib=await library({'body.gj':gj(),'part.gj':gj(),'body.njm':njm()})
  const part=partFor(lib,lib.items[1])
  const s=build(lib,{parts:[{...part,joint:'shared'},{...part,joint:'Node_0'},{...part,visible:false}]})
  assert.equal(s.root.children[0].children.length,3)
  assert.equal(s.clips[0].tracks.length,1)
  assert.throws(()=>build(lib,{parts:[{...part,joint:'absent'}]}),/attachment/)
})
test('bad member, hierarchy cycle, bad index and invalid stage do not pass silently',async()=>{
  const data=gj()
  new DataView(data.buffer).setUint32(8+44,44)
  new DataView(data.buffer).setUint32(8+44+44,44)
  const lib=await library({'bad.gj':data,'bad.gvr':gx().slice(0,-1)})
  assert.match(lib.issues[0],/Truncated/)
  assert.throws(()=>build(lib),/Cyclic/)
  const invalid=gj()
  invalid[8+247]=255
  const bad=await library({'bad.gj':invalid})
  assert.throws(()=>build(bad),/index/)
  await assert.rejects(library({'bad.rel':stage().slice(0,-30)}))
})

test('REL model roots, relocation checks and absolute motion library entries',async()=>{
  const nj=weighted().slice(8)
  const rel=new Uint8Array(640),v=new DataView(rel.buffer)
  rel.set(nj);rel.copyWithin(400,0,52)
  v.setUint32(476,400);v.setUint32(608,488);v.setUint32(612,1);v.setUint32(616,1)
  v.setUint16(488,119);v.setUint32(624,476)
  const clips=new Uint8Array(144),c=new DataView(clips.buffer)
  for(const [p,n] of [[32,60],[36,2],[48,32],[52,30],[76,30],[96,10],[100,48],[104,11],[108,48],[112,96],[128,112]])c.setUint32(p,n)
  c.setUint16(56,1);c.setUint16(58,1)
  const lib=await library({'mesh.rel':rel,'motion.rel':clips})
  const scene=build(lib)
  assert.equal(scene.clips.length,2)
  assert.deepEqual([...mesh(scene).geometry.index.array],[0,1,2])
  assert.equal(mesh(scene).skeleton.bones.length,2)
  v.setUint16(488,65535)
  await assert.rejects(library({'bad.rel':rel}),/offset/)
})
test('directory batches are drained, split plans are unique and path safe',async()=>{
  const {plan,droppedFiles}=await import('../src/ninja/batch.js')
  const batches=['model.gj','extra.gj'].map(name=>[{isFile:true,file:ok=>ok(new File([gj()],name))}])
  const dir={isDirectory:true,name:'Input',createReader:()=>({readEntries:ok=>ok(batches.shift()||[])})}
  const files=await droppedFiles({items:[{webkitGetAsEntry:()=>dir}]})
  assert.deepEqual(files.map(f=>f.webkitRelativePath),['Input/model.gj','Input/extra.gj'])
  const lib=await catalog(files),config=select(lib),extra=partFor(lib,lib.items[1])
  config.parts=[extra,extra,{...extra,visible:false}]
  const jobs=plan(lib,[config],'dndmodel',true)
  assert.equal(new Set(jobs.map(x=>x.name)).size,3)
  assert.ok(jobs.every(x=>/^[\w-]+\.dndmodel$/.test(x.name)))
  assert.equal(plan(lib,[config],'glb').length,1)
})
test('bad binding cannot attach a motion to an unrelated hierarchy',async()=>{
  const lib=await library({'weighted.nj':weighted(),'single.njm':njm()})
  const s=build(lib)
  assert.equal(s.clips.length,0)
  assert.match(s.issues.join(' '),/skipped/)
})

test('Euler order follows the node flag, with automatic compact and full key widths',async()=>{
  const rotate=flags=>new Vector3(0,1,0).applyQuaternion(orientation([16384,0,16384],flags))
  assert.ok(rotate(0).distanceTo(new Vector3(0,0,1))<1e-6)
  assert.ok(rotate(32).distanceTo(new Vector3(-1,0,0))<1e-6)
  const lib=await library({'a.gj':gj(),'short.njm':njm(2,true),'long.njm':njm(2)})
  assert.deepEqual(build(lib).clips.map(c=>c.tracks[0].times.length),[17,65])
})

test('different joint-local rest positions are combined in model space',async()=>{
  const bytes=weighted(),v=new DataView(bytes.buffer)
  v.setUint32(8+56,6)
  v.setFloat32(8+56+8,2)
  const scene=build(await library({'body.nj':bytes}))
  const g=mesh(scene).geometry
  assert.ok(Math.abs(g.attributes.position.getX(0)-254/255)<1e-6)
  assert.ok(scene.issues.some(s=>s.includes('bind pose')))
  v.setUint32(8+160+8+24,0)
  v.setUint32(8+260+8+24,255<<16)
  const single=mesh(build(await library({'body.nj':bytes}))).geometry
  assert.equal(single.attributes.position.getX(0),2)
  assert.equal(single.attributes.skinWeight.getX(0),1)
})

test('loose GVR banks use explicit slot order or texture list names',async()=>{
  const images={'0132_skin.gvr':gx(6),'0000_shirt.gvr':gx(0)}
  const lib=await library({'body.gj':gj(),...images})
  assert.equal(mesh(build(lib)).material.map.name,'skin')
  const table=new Uint8Array(28),v=new DataView(table.buffer)
  v.setUint32(0,8,true);v.setUint32(4,1,true);v.setUint32(8,20,true)
  table.set(new TextEncoder().encode('shirt'),20)
  const named=await library({'body.gj':new Uint8Array([...wrapper('GJTL',table),...gj()]),...images})
  assert.equal(mesh(build(named)).material.map.name,'shirt')
  const exact=await library({'body.gj':gj(),'body.gvm':gx(6),'body_alt.gvm':gx(0)})
  assert.equal(select(exact).texture,'1')
})

test('sector-aligned and little-endian BML, including raw members and large directories',async()=>{
  const data=new Uint8Array(8192),v=new DataView(data.buffer)
  v.setUint32(4,2,true)
  for(const [i,name] of ['mesh.gj','mesh.njm'].entries())data.set(new TextEncoder().encode(name),64*(i+1))
  for(const [p,at,raw] of [[2048,96,gj()],[4096,108,gx()],[6144,160,njm()]]){
    v.setUint32(at,raw.length,true)
    data.set(raw,p)
  }
  const lib=await library({'sector.bml':data})
  assert.deepEqual(lib.issues,[])
  assert.equal(build(lib).clips.length,1)
  assert.ok(mesh(build(lib)).material.map)
  const multi=new Uint8Array(4096+32*288),view=new DataView(multi.buffer)
  view.setUint32(4,32)
  for(let i=0;i<32;i++){
    multi.set(new TextEncoder().encode('m'+i+'.gj'),64+i*64)
    view.setUint32(96+i*64,gj().length)
    multi.set(gj(),4096+i*288)
  }
  assert.equal(ofKind(await library({'many.bml':multi}),'model').length,32)
})

test('stage export bakes only static geometry and preserves animation targets',async()=>{
  const data=stage()
  data.set(new TextEncoder().encode('fmt1'),300)
  const lib=await library({'map.rel':data})
  assert.equal(lib.items[0].format,'fmt1')
  const s=build(lib)
  compactStage(s.root,s.clips)
  const g=s.root.getObjectByName('Static_0').geometry
  assert.equal(g.attributes.position.getX(0),10)
  assert.equal(s.root.getObjectByName('S1_Node_0').parent.position.x,10)
  assert.equal(s.clips[0].tracks[0].name,'S1_Node_0.position')
  assert.equal(s.root.getObjectByName('S0_Node_0'),undefined)
})

test('grouped stage plans cover every selected section exactly once',async()=>{
  const lib=await library({'map.rel':stage()}),source=lib.items[0]
  source.sections=Array.from({length:230},(_,id)=>({...source.sections[0],id}))
  const config={...select(lib),skip:[2,17]}
  const jobs=plan(lib,[config],'tdproj','groups')
  assert.ok(jobs.length>1&&jobs.length<=128)
  for(const {id} of source.sections)
    assert.equal(jobs.filter(j=>!j.config.skip.includes(id)).length,config.skip.includes(id)?0:1)
})

test('standalone GVRs open as editable surfaces with upright textures',async()=>{
  const lib=await library({'a.gvr':gx(6),'b.gvr':gx(4)})
  const config={model:'',texture:lib.items.find(x=>x.bank).id}
  const view=buildScene(lib,config,pixels)
  assert.equal(view.root.children.length,2)
  assert.deepEqual(view.root.children.map(m=>m.material.map.name),['a','b'])
  assert.equal(view.root.children[0].geometry.attributes.uv.getY(0),0)
  assert.throws(()=>buildScene(lib,{model:'',texture:'missing'},pixels),/Missing texture/)
})

test('external GVMs bind to the owning object archive or extracted folder',async()=>{
  const pack=archive(),v=new DataView(pack.buffer)
  v.setUint32(4,1);v.setUint32(108,0);v.setUint32(112,0)
  for(const [name,bytes] of [['bm_obj_demo.bml',pack],['root/bm_obj_demo__area/mesh.gj',gj()]]){
    const lib=await library({[name]:bytes,'obj_demo.gvm':gx(6),'other.gvm':gx(0)})
    assert.equal(select(lib).texture,'1')
  }
  const sizes=await library({'root/beam_4m/beam_6m.gj':gj(),'beam.gvm':gx(6),'beam_2.gvm':gx(0)})
  assert.equal(select(sizes).texture,'1')
})

test('one loose GVR can supply a later named material slot',async()=>{
  const table=new Uint8Array(48),v=new DataView(table.buffer)
  v.setUint32(0,8);v.setUint32(4,2);v.setUint32(8,32);v.setUint32(20,40)
  table.set(new TextEncoder().encode('missing'),32)
  table.set(new TextEncoder().encode('shirt'),40)
  const data=gj()
  new DataView(data.buffer).setUint32(8+240,1)
  const lib=await library({'mesh.gj':new Uint8Array([...wrapper('GJTL',table),...data]),'0012_shirt.gvr':gx(6)})
  const scene=build(lib)
  assert.ok(mesh(scene).material.map)
  assert.deepEqual(scene.issues,[])
})
