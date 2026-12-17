import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute} from 'three'
import {dilate,hitTest,topology,transform,IslandTransform,rotateByPointer} from '../src/uv.js'
function square(split){
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute([0,0,0,1,0,0,0,1,0, 0,1,0,1,0,0,1,1,0],3))
  g.setAttribute('uv',new Float32BufferAttribute([0,0,1,0,0,1, 0,1,1,split?.25:0,1,1],2))
  return [g,g.attributes.uv]
}
test('Duplicate FBX corners on a continuous edge move together',()=>{
  const [g,uv]=square(false)
  const t=topology(g,uv)
  assert.equal(t.groups.size,1)
  const {ids}=hitTest(t,uv,1,0,'Vertex',.01)
  assert.deepEqual([...ids],[1,4])
  transform(uv,uv.array.slice(),ids,.125,.25)
  assert.equal(uv.getY(1),uv.getY(4));assert.equal(uv.getX(4),1.125)
  assert.equal(uv.getX(0),0)
})
test('Geometric neighbours are paired in matching endpoint order across a split',()=>{
  const [g,uv]=square(true)
  const t=topology(g,uv)
  assert.equal(t.groups.size,2)
  assert.deepEqual(t.twin([1,2]),[4,3])
  assert.equal(t.twin([0,1]),null)
  uv.setXY(4,uv.getX(1),uv.getY(1))
  assert.equal(topology(g,uv).groups.size,1)
})
test('Padding respects other islands, transparent texels, image borders and radius',()=>{
  const colors=new Uint8ClampedArray(4*6*3)
  const mask=new Uint8Array(6*3)
  colors.set([255,0,0,255],6*4);colors.set([0,0,255,0],8*4)
  mask[6]=mask[8]=255
  dilate(colors,mask,6,3,1)
  assert.deepEqual([...colors.slice(0,4)],[255,0,0,255])
  assert.deepEqual([...colors.slice(8*4,9*4)],[0,0,255,0])
  assert.equal(mask[5],0);assert.equal(mask[10],0)
})

test('Island scaling and rotation share a fixed bounds center in texels, even on a flipped rectangular map',()=>{
  for (const flip of [false,true]) {
    const uv = new Float32BufferAttribute([.25,.25, .375,.25, .25,.75, .25,.25, .9,.4],2)
    const start = uv.array.slice()
    const island = new IslandTransform(uv,new Set([0,1,2,3]),2048,512,flip)
    assert.equal(island.u,.3125)
    assert.equal(island.v,.5)
    const before = island.pose
    const action = island.command(before,{...before,scale:.5,angle:90,du:.125,dv:-.125})
    action.redo()
    const edited = uv.array.slice()
    // A horizontal 256-texel edge becomes a vertical 128-texel edge.
    assert.equal(uv.getY(1)-uv.getY(0),flip?-.25:.25)
    assert.equal(uv.getX(1),uv.getX(0))
    assert.equal(uv.getX(2)-uv.getX(0),flip?.0625:-.0625)
    assert.equal((uv.getX(1)+uv.getX(2))/2,.4375)
    assert.equal((uv.getY(1)+uv.getY(2))/2,.375)
    assert.deepEqual(edited.slice(6,8),edited.slice(0,2))
    assert.deepEqual(edited.slice(8),start.slice(8))
    action.undo()
    assert.deepEqual(uv.array,start)
    action.redo()
    assert.deepEqual(uv.array,edited)
  }
})
test('Absolute inputs use the original selection, even after many previews',()=>{
  const [g,uv]=square(true)
  const ids=topology(g,uv).island(1)
  const island=new IslandTransform(uv,ids,1237,645)
  const start=uv.array.slice(), identity=island.pose
  for(let i=1;i<=200;i++)island.apply({...identity,scale:1/i,angle:i*2.7})
  assert.deepEqual(uv.array.slice(0,6),start.slice(0,6))
  const final={...identity,scale:1.75,angle:-46.3}
  island.apply(final)
  const edited=uv.array.slice()
  island.apply(identity)
  assert.deepEqual(uv.array,start)
  island.apply(final)
  assert.deepEqual(uv.array,edited)
  for(const scale of [0,-1,Infinity,NaN])assert.throws(()=>island.apply({...identity,scale}),RangeError)
  assert.throws(()=>island.apply({...identity,angle:NaN}),RangeError)
  assert.deepEqual(uv.array,edited)
})
test('Pointer rotation measures clockwise turns, including across angle wraps',()=>{
  assert.equal(rotateByPointer(0,0,-1,1,0),90)
  assert.equal(rotateByPointer(0,0,-1,-1,0),-90)
  assert.ok(Math.abs(rotateByPointer(0,-1,.01,-1,-.01)-1.14588)<.001)
  assert.equal(rotateByPointer(315,-1,-1,1,0),450)
})
