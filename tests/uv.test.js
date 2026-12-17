import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute} from 'three'
import {dilate,hitTest,topology,transform} from '../src/uv.js'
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
