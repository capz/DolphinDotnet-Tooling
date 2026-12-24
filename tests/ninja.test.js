import test from 'node:test'
import assert from 'node:assert/strict'
import {Reader,decompress} from '../src/ninja/binary.js'
import {textureDirectory,pixels} from '../src/ninja/textures.js'
import {catalog,ofKind,defaults} from '../src/ninja/catalog.js'
import {buildScene,partFor} from '../src/ninja/scene.js'
import {gx,gj,njm,weighted,stage,archive,prs,wrapper} from './ninjaFixtures.js'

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
test('BML discovers inline PRS textures and linked motion, preserving winding and UVs',async()=>{
  const lib=await library({'sample.bml':archive()})
  assert.deepEqual(lib.issues,[])
  const s=build(lib),m=mesh(s)
  assert.deepEqual(s.issues,[])
  assert.deepEqual([...m.geometry.index.array],[0,2,1])
  assert.equal(m.geometry.attributes.uv.getY(1),0)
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
test('Ninja weighted strips retain both joint influences',async()=>{
  const lib=await library({'mesh.nj':weighted()})
  const m=mesh(build(lib))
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
