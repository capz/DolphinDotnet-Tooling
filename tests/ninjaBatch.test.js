import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {archive,gj} from './ninjaFixtures.js'
import {projectReader} from '../src/projectFormat.js'

test('batch tool lists archive selections, saves recipes and never overwrites',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ninja-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('../tools/ninja.mjs',import.meta.url))
  const run=(...args)=>execFileSync(process.execPath,[script,...args,'demo.bml','extra.gj'],
    {cwd:dir,encoding:'utf8',stdio:'pipe'})
  await writeFile(join(dir,'demo.bml'),archive())
  await writeFile(join(dir,'extra.gj'),gj())
  const items=JSON.parse(run('--list'))
  const models=items.filter(item=>item.kind==='model')
  assert.equal(models.length,2)
  const config={...models[0].config,fps:60,parts:[{
    model:models[1].id,joint:'Node_0',texture:items.find(i=>i.kind==='texture').id,visible:true
  }]}
  await writeFile(join(dir,'scene.json'),JSON.stringify([config]))
  const args=['--out','result','--recipe','scene.json']
  run(...args)
  const [name]=await readdir(join(dir,'result'))
  assert.match(name,/\.tdproj$/)
  const project=await projectReader(new Blob([await readFile(join(dir,'result',name))]))
  assert.deepEqual(project.document.ninja,config)
  assert.equal(project.document.stages[0].meshes.length,2)
  assert.throws(()=>run(...args),/EEXIST/)
  run(...args,'--format','glb')
  const glb=await readFile(join(dir,'result',name.replace('.tdproj','.glb')))
  assert.equal(glb.toString('ascii',0,4),'glTF')
  const meta=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
  assert.equal(meta.animations.length,1)
  assert.ok(meta.images.length)
})
