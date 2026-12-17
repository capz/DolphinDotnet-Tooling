import test from 'node:test'
import assert from 'node:assert/strict'
import {exportBatch} from '../src/exportBatch.js'

const levels=[0,1,3,7].map(n=>({label:'LOD '+n,name:'Radio_LOD'+n+'.dndmodel'}))

test('Preserve LOD numbers when preparation and compilation fail on different levels',async()=>{
  const result=await exportBatch(levels,async i=>{
    if(i===1)throw Error('Too many vertices')
    return 'data'+i
  },async(files,issues)=>{
    assert.deepEqual(files,{'Radio_LOD0.dndmodel':'data0','Radio_LOD3.dndmodel':'data2','Radio_LOD7.dndmodel':'data3'})
    assert.deepEqual(issues,{'Radio_LOD1.dndmodel':'Too many vertices'})
    return {folder:'Models',saved:[levels[0].name,levels[3].name],failed:{[levels[2].name]:'Invalid UV set'}}
  })
  assert.equal(result.folder,'Models')
  assert.deepEqual(result.rows.map(row=>row.label),levels.map(row=>row.label))
  assert.deepEqual(result.rows.map(row=>row.error),[null,'Too many vertices','Invalid UV set',null])
})

test('All preparation failures skip the picker and keep individual causes',async()=>{
  let called=false
  const result=await exportBatch(levels,i=>{throw Error('Error '+i)},()=>{called=true})
  assert.equal(called,false)
  assert.deepEqual(result.rows.map(row=>row.error),['Error 0','Error 1','Error 2','Error 3'])
})

test('Folder cancellation produces no success or failure claims',async()=>{
  const cancel={message:'Export cancelled'}
  assert.equal(await exportBatch(levels,()=>1,()=>cancel),cancel)
})

test('A destination error cannot report a level as saved or hide a preparation error',async()=>{
  const result=await exportBatch(levels,i=>{
    if(!i)throw Error('Invalid mesh')
    return i
  },()=>{throw Error('Access denied')})
  assert.deepEqual(result.rows.map(r=>r.error),['Invalid mesh','Access denied','Access denied','Access denied'])
})

test('GLB batches include successful levels after an error and require an explicit success list',async()=>{
  const glbs=levels.map(l=>({...l,name:l.name.replace('.dndmodel','.glb')}))
  const result=await exportBatch(glbs,i=>{
    if(i===1)throw Error('Bad texture')
    return i
  },files=>({download:'Radio.zip',saved:Object.keys(files).slice(1)}))
  assert.equal(result.rows[0].error,'No output was confirmed for this level.')
  assert.equal(result.rows[1].error,'Bad texture')
  assert.equal(result.rows[2].error,null)
  assert.equal(result.rows[3].error,null)
})
