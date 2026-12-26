import test from 'node:test'
import assert from 'node:assert/strict'
import {addSources,previewSelection,recipe,sessionFor,sourceGroups} from '../src/ninja/library.js'
import {ofKind} from '../src/ninja/catalog.js'
import {plan} from '../src/ninja/batch.js'
import {buildScene} from '../src/ninja/scene.js'
import {pixels} from '../src/ninja/textures.js'
import {archive,gj,gx,njm,stage,weighted,wrapper} from './ninjaFixtures.js'

const file=(name,bytes)=>new File([bytes],name,{lastModified:1})
const build=(lib,config)=>({...buildScene(lib,config,pixels),ninja:{lib,config}})
const start=files=>addSources(null,files,build)
const select=(s,c)=>previewSelection(s,c,build)

test('a complete named bank beats the extracted folder bank in either load order',async()=>{
  const table=new Uint8Array(24),v=new DataView(table.buffer)
  v.setUint32(0,8);v.setUint32(4,1);v.setUint32(8,20)
  table[20]=65
  const model=file('piece.gj',new Uint8Array([...wrapper('GJTL',table),...gj()]))
  Object.defineProperty(model,'webkitRelativePath',{value:'BML/objects/piece.gj'})
  function bank(name,letter){
    const dir=new Uint8Array(34)
    dir[1]=8;dir[3]=1;dir[6]=letter
    return file(name+'.gvm',new Uint8Array([...wrapper('GVMH',dir),...gx()]))
  }
  const owner=bank('objects',66),exact=bank('piece',97),other=bank('other',97)
  for(const [first,last] of [[owner,exact],[exact,owner]]){
    const s=await addSources(await start([model,first]),[last,other],build)
    assert.equal(s.lib.items[s.preview.ninja.config.texture].name,'piece.gvm')
    assert.equal(s.preview.root.getObjectByProperty('isMesh',true).material.map?.name,'a')
    assert.deepEqual(s.preview.issues,[])
  }
  const renamed=await start([model,owner,other])
  assert.equal(renamed.preview.ninja.config.texture,'2')
  const tied=await start([model,other,bank('copy',97)])
  assert.equal(tied.preview.ninja.config.texture,'')
})

test('add sources in any order, retain recipes and distinct preview and editor scenes',async()=>{
  let s=await start([file('idle.njm',njm())])
  assert.equal(s.preview,null)
  s=await addSources(s,[file('hero.gj',gj())],build)
  assert.equal(s.preview.clips.length,1)
  const editor=s.preview
  assert.equal(sessionFor(editor).preview,editor)
  const file2=file('hat.gj',gj())
  s=await addSources(s,[file2,file('hero.gvm',gx())],build)
  const head=s.preview.ninja.config
  assert.equal(head.texture,'3')
  assert.equal(editor.ninja.config.texture,'')
  const parts=[{model:'2',texture:'3',visible:true,joint:'Node_0'}]
  s=select(s,{...head,fps:60,parts})
  assert.equal(s.preview.clips[0].duration,.5)
  s=select(s,recipe(s,'2'))
  assert.equal(s.preview.name,'hat.gj')
  s=select(s,recipe(s,'1'))
  assert.deepEqual(s.preview.ninja.config.parts,parts)
  assert.equal(s.preview.ninja.config.fps,60)
  await assert.rejects(addSources(s,[file2],build),/already loaded/)
  assert.throws(()=>select(s,{...head,parts:[{...parts[0],joint:'missing'}]}),/attachment/)
  assert.equal(s.preview.ninja.config.parts[0].joint,'Node_0')
})

test('archive branches retain IDs, even with repeated member names',async()=>{
  const s=await start([file('first.bml',archive()),file('second.bml',archive())])
  const groups=sourceGroups(s.lib)
  assert.deepEqual(groups.map(([key,x])=>[key,x.length]),[['first.bml',3],['second.bml',3]])
  assert.equal(recipe(s,'3').texture,'4')
  assert.deepEqual(recipe(s,'3').motions,['5'])
  assert.equal(previewSelection(s,recipe(s,'0'),build,s.preview).preview,s.preview)
})

test('adding a member rebinds synthetic GVR bank IDs without changing the saved part',async()=>{
  let s=await start([file('a.gj',gj()),file('layer.gvr',gx()),file('other.gvr',gx())])
  const c=s.preview.ninja.config
  assert.equal(c.texture,'3')
  s=await addSources(s,[file('b.nj',weighted())],build)
  assert.equal(s.preview.ninja.config.texture,'4')
  assert.equal(s.lib.items[4].textures.length,2)
  assert.equal(s.lib.items[3].kind,'model')
  const bank=select(s,{model:'',texture:'4',image:1,mip:0})
  assert.equal(bank.preview.root.children.length,1)
  assert.equal(bank.preview.root.children[0].name,'Texture_1')
  assert.throws(()=>select(s,{model:'',texture:'4',image:1,mip:9}),/mip level/)
})

test('only stage scenes split in grouped mode and unsupported source errors stay visible',async()=>{
  const s=await start([file('level.rel',stage()),file('hero.gj',gj()),file('hat.gj',gj()),file('bad.gj',new Uint8Array(4))])
  assert.ok(s.lib.issues[0].includes('bad.gj'))
  const [level,hero,hat]=ofKind(s.lib,'model').map(m=>recipe(s,m.id))
  const config={...hero,parts:[{...hat,joint:'root',visible:true}]}
  const jobs=plan(s.lib,[level,config],'dndmodel','groups')
  assert.equal(jobs.length,2)
  assert.equal(jobs[1].config,config)
  assert.equal(plan(s.lib,[config],'glb',true).length,2)
})

test('loose motions with identical names bind to the model in their own folder',async()=>{
  const entry=(dir,name,bytes)=>Object.defineProperty(file(name,bytes),'webkitRelativePath',{value:dir+'/'+name})
  const s=await start(['normal','alternate'].flatMap(dir=>[
    entry(dir,'hero.gj',gj()),entry(dir,'hero_walk.njm',njm()),entry(dir,'hero_run.njm',njm())
  ]))
  assert.deepEqual(recipe(s,'0').motions,['1','2'])
  assert.deepEqual(recipe(s,'3').motions,['4','5'])
})
