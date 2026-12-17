import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog,identify,faceFit,encodeFit,decodeFit,checkFit} from '../src/eyeProfile.js'
import {eyeTriangles,opening} from '../src/eyeGeometry.js'
import {place} from '../src/eyeView.js'

test('all AnimalTown face fits round-trip with the game’s eye IDs and joints',()=>{
  assert.equal(catalog.length,22)
  for(const [host,{key,name,stem,joints}] of catalog.entries()){
    for(const n of [key,name,stem,stem+'_edited_LOD2'])assert.equal(identify(n),host,n)
    const p=faceFit(host,joints)
    const data=encodeFit(p,joints)
    assert.equal(data.length,96)
    assert.deepEqual([...data.slice(0,9)],[65,84,69,89,1,host,1,1,host])
    assert.deepEqual(decodeFit(data,[...joints].reverse()),p)
  }
  assert.equal(identify('arbitrary-model'),-1)
})

test('placement preserves independent sides, approved order and canonical joint names',()=>{
  const base=faceFit(5,catalog[5].joints)
  const both=place(base,1,{depth:-20,y:720})
  assert.deepEqual(both.eyes[0],both.eyes[1])
  const p=place({...both,mirror:false,approved:[6,20,5]},0,{x:211,size:48})
  assert.deepEqual(p.eyes[1],both.eyes[1])
  assert.notDeepEqual(p.eyes[0],p.eyes[1])
  const bytes=encodeFit(p,['Torso','Bone_022','Bone_021'])
  assert.deepEqual([...bytes.slice(8,11)],[6,20,5])
  assert.deepEqual([...bytes.slice(30,35)],[0,1,0,2,38])
  assert.deepEqual(decodeFit(bytes,['Bone021','Bone022']),{...p,joint:'Bone022',other:'Bone021'})
  assert.throws(()=>decodeFit(bytes,['Bone022']),/unique/)
  assert.throws(()=>decodeFit(bytes,['Bone022','Bone_022','Bone021']),/unique/)
  assert.throws(()=>checkFit({...p,mirror:true}),/Invalid/)
})

test('reject corrupt metadata, impossible placements and unusable approved lists',()=>{
  const p=faceFit(20,['Jaw'])
  for(const approved of [[],[6,6],[22],[1.2],[-1]])assert.throws(()=>encodeFit({...p,approved},['Jaw']))
  for(const fields of [{size:0},{y:1001},{depth:Infinity},{x:-1}])
    assert.throws(()=>encodeFit(place(p,0,fields),['Jaw']))
  const data=encodeFit(p,['Jaw'])
  assert.throws(()=>decodeFit(data.slice(0,95),['Jaw']),/Damaged/)
  data[41]^=1
  assert.throws(()=>decodeFit(data,['Jaw']),/Damaged/)
})

test('polygon count and Penguin highlight agree with the AnimalTown renderer',()=>{
  let vertices=0
  for(const [host,{joints}] of catalog.entries()){
    const p=faceFit(host,joints)
    for(let look=0;look<22;look++)for(const side of [0,1])for(const open of [1,.6,0]){
      let n=0
      eyeTriangles(p,look,side,.35,open,([x,y,z,c])=>{
        assert.ok(Number.isFinite(x+y+z))
        if(host===0&&look===6&&side===0&&open===1&&n===132){
          assert.ok(Math.abs(y-637.383484)<.001)
          assert.deepEqual(c,[255,255,255])
        }
        n++;vertices++
      })
      assert.ok(n>0&&n%3===0)
    }
  }
  assert.equal(vertices,401016)
  assert.equal(opening(6,3950,0),0)
  assert.equal(opening(6,4100,0),opening(6,0,0))
  assert.equal(opening(13,0,0),0)
  assert.ok(opening(13,0,1)>0)
})
