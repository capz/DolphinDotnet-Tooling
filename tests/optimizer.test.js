import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {consolidate,packAtlas,sizes} from '../src/packing.js'
import {destination,optimizerSession,remember} from '../src/atlasBaker.js'
import {paintStroke,pickFaces} from '../src/priority.js'

const square=(priority,w,x=0)=>({priority,x,y:0,w,h:w})
function checkFit({size,pad,items}){
  const mask=new Uint8Array(size*size)
  for(const a of items){
    assert.ok(a.x>=pad&&a.y>=pad&&a.x+a.w+pad<=size&&a.y+a.h+pad<=size)
    for(let y=a.y-pad;y<a.y+a.h+pad;y++)for(let x=a.x-pad;x<a.x+a.w+pad;x++){
      const n=y*size+x
      assert.equal(mask[n],0)
      mask[n]=1
    }
  }
}

test('Critical regions keep native resolution when feasible, with a hard minimum and explicit overflow',()=>{
  const charts=[square(4,48),square(2,512)]
  const {items,retained}=packAtlas(charts,128)
  assert.equal(items[0].w,48)
  assert.equal(retained,1)
  const small=packAtlas(charts,32,12)
  assert.ok(small.items[0].w>=12)
  assert.ok(small.retained<1&&small.suggested===64)
  assert.throws(()=>packAtlas(charts,32,32),/cannot fit/)
  assert.throws(()=>packAtlas(charts,512))
})

test('All four sizes favor important areas, reserve gutters and pack deterministically',()=>{
  const groups=[0,1,2,3,4].map(p=>square(p,512))
  for(const size of sizes){
    const layout=packAtlas(groups,size)
    assert.equal(layout.pad,size>64?2:1)
    checkFit(layout)
    assert.deepEqual(layout,packAtlas(groups,size))
    const {items}=layout
    for(let i=1;i<items.length;i++)assert.ok(items[i].w>items[i-1].w)
    if(size===32)assert.ok(items[4].w/items[2].w>3)
  }
})

test('Compatible charts consolidate, preserving different priorities and identical solid samples',()=>{
  const charts=[square(1,8,0),square(1,8,8),square(3,8,16),square(0,8,24),square(1,8,32)]
  const groups=consolidate(charts,c=>c.x>=24?'same':null)
  assert.equal(groups.length,3)
  assert.equal(groups[0].w,16)
  assert.equal(groups[1].priority,3)
  assert.equal(groups[2].charts.length,2)
  assert.equal(packAtlas(groups,32).items[2].w,1)
})

test('Fragmented islands fit small atlases by merging lower-priority patches',()=>{
  const groups=consolidate(Array.from({length:400},(_,i)=>square(i%4,8,i*17)))
  const result=packAtlas(groups,32)
  assert.equal(result.items.reduce((n,i)=>n+i.group.charts.length,0),400)
  checkFit(result)
})

test('A 32 px atlas can keep one dense patch instead of paying 64 separate gutters',()=>{
  const charts=Array.from({length:64},(_,i)=>({...square(2,15,i%8*16),y:Math.floor(i/8)*16}))
  const layout=packAtlas(consolidate(charts),32)
  assert.equal(layout.items.length,1)
  assert.equal(layout.used,30*30)
  checkFit(layout)
})

function model(divisions=[1]){
  const root=new T.Group()
  const material=new T.MeshStandardMaterial({map:new T.Texture({width:1024,height:1024})})
  const meshes=divisions.map((n,i)=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(1,1,n,n),material)
    mesh.name='Body_LOD'+i
    root.add(mesh)
    return mesh
  })
  const variants=meshes.map((mesh,id)=>({id,label:'LOD '+id,list:[mesh]}))
  return {root,meshes,variants,clips:[],bounds:new T.Box3().setFromObject(root)}
}

test('One input makes independent texture levels, preserves the source and reuses a valid master',()=>{
  const asset=model(),session=optimizerSession(asset),out=destination(session)
  assert.deepEqual(session.config.sizes,sizes)
  assert.equal(out.variants.length,4)
  assert.equal(out.meshes.length,4)
  assert.equal(asset.meshes.length,1)
  assert.equal(session.before,4194304)
  assert.equal(new Set(out.meshes).size,4)
  out.meshes.forEach((m,i)=>{
    assert.equal(m.name.match(/lod(\d+)/i)[1],String(i))
    m.geometry=m.geometry.clone()
  })
  session.levels[1][0].weights.set([1,4])
  remember(out,session,session.config)
  assert.equal(optimizerSession(out).source,asset)
  out.meshes[0].geometry.attributes.uv.needsUpdate=true
  const edited=optimizerSession(out)
  assert.equal(edited.source,out)
  assert.deepEqual([...edited.levels[1][0].weights],[1,4])
  edited.levels[1][0].weights.fill(3)
  assert.deepEqual([...optimizerSession(out).levels[1][0].weights],[1,4])
})

test('World-space transfer covers a finer LOD but rejects reversed or distant surfaces',()=>{
  const asset=model([1,4,1,1])
  asset.meshes[2].rotation.y=Math.PI
  asset.meshes[3].position.z=1
  asset.root.updateMatrixWorld()
  const session=optimizerSession(asset)
  const [a,b,c,d]=session.levels.map(l=>l[0])
  const stroke=paintStroke(session,0,4,true)
  stroke.mark(a,[0,1])
  assert.ok(b.weights.every(p=>p===4))
  assert.ok(c.weights.every(p=>p===2))
  assert.ok(d.weights.every(p=>p===2))
  stroke.undo()
  assert.ok(b.weights.every(p=>p===2))
  stroke.redo()
  const local=paintStroke(session,1,0,false)
  local.mark(b,[0])
  assert.equal(b.weights[0],0)
  assert.equal(b.weights[1],4)
  assert.equal(a.weights[0],4)
})

test('Brush samples connected triangles and limits its extent, polygon and island picks differ',()=>{
  const asset=model([8]),part=optimizerSession(asset).levels[0][0]
  const hit={object:part.mesh,faceIndex:0,point:new T.Vector3(-.48,.46,0)}
  assert.deepEqual(pickFaces(part,hit,'Polygon'),[0])
  assert.equal(pickFaces(part,hit,'Island').length,128)
  const brush=pickFaces(part,hit,'Brush',.16)
  assert.ok(brush.length>1&&brush.length<20)
})
