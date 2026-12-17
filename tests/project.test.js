import test from 'node:test'
import assert from 'node:assert/strict'
import {projectReader,projectWriter,restoreRegions,storeRegions} from '../src/projectFormat.js'

function session(){
  const variants=[0,2].map(id=>({id,list:[{name:'Strap'},{name:'Body_LOD'+id}]}))
  const levels=variants.map(v=>v.list.map(mesh=>({mesh,weights:new Uint8Array([2,2,2])})))
  return {levels,display:{variants}}
}

const config={sizes:[256,32],minimum:4,fix:true}
const view={index:1,tool:'Brush',mode:'All LODs',priority:3,radius:16,overlay:true,linked:false}
async function project(){
  const writer=projectWriter(),original=session()
  original.levels[0][0].weights.set([3,1,1])
  original.levels[1][1].weights.set([4,0,2])
  const regions=storeRegions(writer,original,config,view)
  original.levels[1][1].weights.fill(2)
  const model=writer.add(new Blob([new Uint8Array([0,5,255])]))
  return writer.finish({regions,model,name:'Hélice.glb'})
}

test('Project captures binary data and independent per-level priorities at save time',async()=>{
  const reader=await projectReader(await project()),target=session()
  assert.equal(reader.document.name,'Hélice.glb')
  assert.deepEqual([...reader.get(reader.document.model)],[0,5,255])
  restoreRegions(reader,target,reader.document.regions)
  assert.deepEqual(target.config,config)
  assert.deepEqual(target.view,view)
  assert.deepEqual(target.levels.map(parts=>parts.map(p=>[...p.weights])),[
    [[3,1,1],[2,2,2]],[[2,2,2],[4,0,2]]
  ])
  target.levels[0][0].weights.fill(4)
  assert.equal(reader.get(0)[0],3)
})

test('Unrecognized, truncated, corrupted and future project versions are rejected',async()=>{
  const file=await project()
  await assert.rejects(projectReader(file.slice(0,35)),/not a TexelDolphin/)
  await assert.rejects(projectReader(file.slice(0,-1)),/damaged/)
  for(const [offset,message] of [[0,/not a TexelDolphin/],[8,/version/],[48,/damaged/],[file.size-1,/damaged/]]){
    const bytes=new Uint8Array(await file.arrayBuffer())
    bytes[offset]^=1
    await assert.rejects(projectReader(new Blob([bytes])),message)
  }
})

test('Invalid controls, atlas settings and unreadable blocks cannot replace a draft',async()=>{
  const reader=await projectReader(await project())
  for(const i of [-1,0.5,999,'0'])assert.throws(()=>reader.get(i),/damaged/)
  const saved=reader.document.regions
  for(const settings of [{sizes:[256]},{minimum:0},{sizes:[256,16]},{fix:1}]){
    assert.throws(()=>restoreRegions(reader,session(),{...saved,config:{...config,...settings}}),/settings/)
  }
  for(const options of [{index:2},{priority:-1},{linked:0},{radius:6},{tool:'Move'},{mode:'Unknown'}]){
    assert.throws(()=>restoreRegions(reader,session(),{...saved,view:{...view,...options}}),/controls/)
  }
})

test('A mismatch in the last mesh never partially overwrites earlier priorities',async()=>{
  const file=await project()
  for(const change of [
    (s,r)=>r.levels.pop(),
    (s,r)=>r.levels[1].id++,
    s=>s.display.variants[1].list.reverse(),
    (s,r)=>r.levels[1].parts[1].name='Other',
    s=>s.levels[1][1].weights=new Uint8Array(4).fill(2),
    (s,r,reader)=>reader.get(r.levels[1].parts[1].weights)[2]=5
  ]){
    const reader=await projectReader(file),target=session(),saved=reader.document.regions
    change(target,saved,reader)
    assert.throws(()=>restoreRegions(reader,target,saved),/do not match/)
    assert.equal(target.config,undefined)
    assert.equal(target.view,undefined)
    assert.ok(target.levels.flat().every(p=>p.weights.every(v=>v===2)))
  }
})
