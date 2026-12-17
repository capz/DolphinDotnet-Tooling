import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Mesh,Raycaster,Vector3} from 'three'
import {topology,IslandTransform} from '../src/uv.js'
import {surfaceDrag} from '../src/surface.js'

function panel({split=false,fold=false,flip=false,mirror=false}={}) {
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute([
    0,0,0, 1,0,0, 0,1,0, 0,1,0, 1,0,0, 1,1,fold?.5:0
  ],3))
  const uv=new Float32BufferAttribute([
    0,0, 1,0, 0,1, 0,1, 1,split?.25:0, 1,1
  ],2)
  if(mirror)for(let i=0;i<uv.count;i++)uv.setX(i,1-uv.getX(i))
  geo.setAttribute('uv',uv)
  const mesh=new Mesh(geo)
  mesh.position.set(1,-2,3)
  mesh.rotation.set(.2,.6,-.3)
  mesh.scale.set(2,1.5,.9)
  mesh.updateMatrixWorld()
  function ray(x,y) {
    const origin=new Vector3(x,y,3).applyMatrix4(mesh.matrixWorld)
    const direction=new Vector3(0,0,-1).transformDirection(mesh.matrixWorld)
    return new Raycaster(origin,direction)
  }
  const graph=topology(geo,uv)
  const island=new IslandTransform(uv,graph.island(0),256,128,flip)
  const start=(snap=false)=>surfaceDrag(ray(.25,.25).intersectObject(mesh)[0],graph,island,snap)
  return {mesh,uv,island,start,ray}
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} vs ${b}`)

test('Dragging keeps the grabbed texel under the pointer across faces and through existing transforms',()=>{
  for (const flip of [true,false])for(const mirror of [true,false]) {
    const {mesh,island,uv,ray,start}=panel({flip,mirror,fold:true})
    island.apply({...island.pose,angle:37,scale:.72,du:-.1})
    const before=uv.array.slice()
    const anchor=ray(.25,.25).intersectObject(mesh)[0].uv
    const gesture=start()
    for (const [x,y] of [[.85,.61],[.12,.61],[.64,.52]]) {
      gesture.move(ray(x,y))
      const here=ray(x,y).intersectObject(mesh)[0].uv
      close(here.x,anchor.x)
      close(here.y,anchor.y)
    }
    const after=uv.array.slice()
    assert.notDeepEqual(before,after)
    const command=gesture.finish(false)
    command.undo()
    assert.deepEqual(uv.array,before)
    command.redo()
    assert.deepEqual(uv.array,after)
    assert.equal(island.pose.scale,.72)
    assert.equal(island.pose.angle,37)
  }
})

test('Surface dragging extrapolates past the silhouette without picking up neighboring islands',()=>{
  const {start,ray,uv,island}=panel({split:true})
  const original=uv.array.slice()
  const gesture=start()
  for (const [x,y] of [[.8,.7],[1.2,.9],[-.2,.1]]) {
    gesture.move(ray(x,y))
    close(island.pose.du,.25-x)
    close(island.pose.dv,.25-y)
    assert.deepEqual(uv.array.slice(6),original.slice(6))
  }
  assert.equal(gesture.finish(true),undefined)
  assert.deepEqual(uv.array,original)
})

test('Clicking or staying within a snapped pixel creates no undo command',()=>{
  const {start,ray,uv,island}=panel({flip:true})
  const original=uv.array.slice()
  assert.equal(start().finish(false),undefined)
  const gesture=start(true)
  gesture.move(ray(.251,.252))
  assert.equal(gesture.finish(false),undefined)
  assert.deepEqual(uv.array,original)
  const next=start(true)
  next.move(ray(.283,.172))
  assert.equal(island.pose.du,-8/256)
  assert.equal(island.pose.dv,10/128)
  next.finish(true)
  assert.deepEqual(uv.array,original)
})
