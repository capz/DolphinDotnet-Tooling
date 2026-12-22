import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {copyCorners} from '../src/polygon.js'
import {reduceWeights,preserveSkinWeights,previewSkin,exportSkin} from '../src/skinWeights.js'

const four=(...values)=>new T.Float32BufferAttribute(values,4)
function close(actual,expected){
  assert.ok(Math.abs(actual-expected)<1e-6,`${actual} vs ${expected}`)
}

test('Merge repeated bones before ranking and break ties in source order across all sets',()=>{
  const {indices,weights,maxDropped}=reduceWeights({
    joints_0:four(7,6,5,4),weights_0:four(2,2,2,2),
    joints_1:four(3,2,1,0),weights_1:four(1,1,1,0),
    joints_2:four(3,2,1,0),weights_2:four(3,2,0,0)
  },1,8)
  assert.deepEqual([...indices.array],[3,2,7,6])
  close(weights.getX(0),4/11)
  close(weights.getY(0),3/11)
  close(weights.array.reduce((a,b)=>a+b),1)
  close(maxDropped,5/16)
})

test('Read normalized interleaved weights, ignore unused slots and pad short lists with joint zero',()=>{
  const raw=new T.InterleavedBuffer(new Uint8Array([0,0,0,0,0,0,0,0, 0,0,0,0,110,145,0,0]),8)
  const {indices,weights,maxDropped}=reduceWeights({
    joints_0:four(0,0,0,0,0,0,0,0),weights_0:new T.InterleavedBufferAttribute(raw,4,0,true),
    joints_1:four(300,4,999,999,3,7,0,0),
    weights_1:new T.Uint16BufferAttribute([43690,21845,0,0,0,0,0,0],4,true),
    joints_2:four(1,1,1,1,3,7,0,0),weights_2:new T.InterleavedBufferAttribute(raw,4,4,true)
  },2,301)
  assert.deepEqual([...indices.array],[300,4,0,0,7,3,0,0])
  close(weights.getX(0),2/3)
  close(weights.getX(1),145/255)
  assert.equal(maxDropped,0)
})

test('Reject missing sets, invalid weights, count mismatch and invalid joint references',()=>{
  const base={joints_0:four(1,2,3,4),weights_0:four(0,0,0,0),joints_1:four(5,6,7,8)}
  const run=patch=>reduceWeights({...base,...patch},1,9)
  assert.throws(()=>run({}),/WEIGHTS_1/)
  assert.throws(()=>run({weights_1:four(0,0,0,0)}),/no positive/)
  for(const n of [NaN,-.1,Infinity])assert.throws(()=>run({weights_1:four(1,n,0,0)}),/Invalid weight/)
  assert.throws(()=>run({weights_1:four(1,0,0,0,1,0,0,0)}),/shape/)
  assert.throws(()=>run({weights_1:four(1,0,0,0),joints_1:four(10,0,0,0)}),/Invalid joint/)
})

// Small embedded GLB. The first four weights sum to 128/255. Normalizing
// them in isolation would incorrectly promote joint 0 ahead of joint 4.
function fixture(){
  const nodes=[{mesh:0,skin:0},...Array.from({length:8},(_,i)=>({name:'Bone'+i}))]
  const joints=Array.from({length:8},(_,i)=>i+1)
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,...joints]}],nodes,skins:[{joints}],
    meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:1,WEIGHTS_0:2,JOINTS_1:3,WEIGHTS_1:4}}]}],
    buffers:[{byteLength:84}],bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:48,byteStride:16}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},
      ...[0,4,8,12].map(byteOffset=>({bufferView:1,byteOffset,componentType:5121,count:3,type:'VEC4',normalized:byteOffset%8===4}))]}
  const json=JSON.stringify(doc)
  const text=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
  const header=new Uint32Array([0x46546c67,2,28+text.length+84,text.length,0x4e4f534a])
  const data=new Uint8Array(84)
  new Float32Array(data.buffer,0,9).set([0,0,0,1,0,0,0,1,0])
  for(let i=0;i<3;i++)data.set([0,1,2,3,60,30,22,16,4,5,6,7,70,35,16,6],36+16*i)
  return Uint8Array.from(Buffer.concat([Buffer.from(header.buffer),text,
    Buffer.from(new Uint32Array([84,0x004e4942]).buffer),data])).buffer
}

test('Real loader, split UV corners, game export and full GLB copies use consistent independent rigs',async()=>{
  const {scene}=await new GLTFLoader().register(preserveSkinWeights).parseAsync(fixture(),'')
  const mesh=scene.children[0]
  mesh.geometry=mesh.geometry.clone()
  previewSkin(mesh)
  const g=mesh.geometry
  assert.deepEqual([...g.attributes.skinIndex.array.slice(0,4)],[4,0,5,1])
  close(g.attributes.skinWeight.getX(0),70/195)
  const split=copyCorners(g,[1],[0,2,3])
  const game={geometry:split},source={geometry:split.clone()}
  close(exportSkin(game,true),60/255)
  assert.deepEqual(Object.keys(game.geometry.attributes).sort(),['position','skinIndex','skinWeight'])
  assert.deepEqual([...game.geometry.attributes.skinIndex.array.slice(-4)],[4,0,5,1])
  exportSkin(source,false)
  assert.deepEqual([...source.geometry.attributes.skinWeight.array.slice(-4)],[60,30,22,16])
  assert.deepEqual([...source.geometry.attributes.weights_1.array.slice(-4)],[70,35,16,6])
  assert.equal(source.geometry.attributes.skinWeight.normalized,true)
  assert.equal(source.geometry.hasAttribute('weights_0'),false)
  assert.equal(split.hasAttribute('weights_0'),true)
  assert.equal(JSON.stringify(game.geometry.userData),'{}')
})

test('One-set geometry passes through and a malformed extra set fails only its own game export',async()=>{
  const plain={geometry:new T.BufferGeometry()}
  const original=plain.geometry
  exportSkin(plain,true)
  assert.equal(plain.geometry,original)
  const {scene}=await new GLTFLoader().register(preserveSkinWeights).parseAsync(fixture(),'')
  const mesh=scene.children[0]
  mesh.geometry.deleteAttribute('weights_1')
  previewSkin(mesh)
  assert.throws(()=>exportSkin(mesh,true),/WEIGHTS_1/)
  assert.doesNotThrow(()=>exportSkin(mesh,false))
})
