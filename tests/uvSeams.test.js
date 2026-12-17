import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Texture} from 'three'
import {UVTransform,topology,transform} from '../src/uv.js'
import {canFix,blendBoundary} from '../src/uvSeams.js'

function panel(slot='emissiveMap',options={}) {
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute([
    0,0,0,1,0,0,1,1,0,0,1,0, 1,0,0,2,0,0,2,1,0,1,1,0
  ],3))
  geo.setIndex([0,1,2,0,2,3,4,5,6,4,6,7])
  geo.setAttribute('uv',new Float32BufferAttribute([8,8,48,8,48,56,8,56, 64,8,104,8,104,56,64,56],2))
  const uv=geo.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/128,uv.getY(i)/64)
  const texture=new Texture({width:128,height:64})
  texture.flipY=!!options.flip
  const mesh={geometry:geo,material:{[slot]:texture}}
  const pixels={width:128,height:64,data:new Uint8ClampedArray(128*64*4)}
  const at=(x,y)=>pixels.data.subarray(4*(y*128+x),4*(y*128+x+1))
  for(let y=0;y<64;y++)for(let x=0;x<128;x++)at(x,y).set([x>=68?124:100,145,151,255])
  const select=ids=>new UVTransform(mesh,uv,{ids:new Set(ids)},texture,slot)
  return {mesh,uv,texture,pixels,at,select}
}

for(const slot of ['map','emissiveMap']){
  test(slot+' corrects moved vertex and edge endpoints and restores exact UVs',()=>{
    for(const ids of [[4],[4,7]]){
      const {select,uv,pixels,at}=panel(slot)
      const basis=select(ids)
      const before=uv.array.slice()
      transform(uv,before,new Set(ids),16/128,0)
      const command=basis.coordinateCommand(before)
      const after=uv.array.slice()
      assert.equal(blendBoundary(pixels,basis),1)
      assert.ok(at(47,20)[0]>100)
      assert.deepEqual(at(40,20),new Uint8ClampedArray([100,145,151,255]))
      command.undo()
      assert.deepEqual(uv.array,before)
      command.redo()
      assert.deepEqual(uv.array,after)
      assert.equal(basis.version,uv.version)
    }
  })
  test(slot+' follows island translation, scaling and rotation on flipped UVs',()=>{
    for(const pose of [{du:16/128},{scale:.6},{angle:20}]){
      const {mesh,select,uv,pixels,at}=panel(slot,{flip:true})
      const basis=select(topology(mesh.geometry,uv).island(3))
      const command=basis.command(basis.pose,{...basis.pose,...pose})
      command.redo()
      assert.equal(command.basis,basis)
      assert.equal(blendBoundary(pixels,basis),1)
      assert.ok(at(47,20)[0]>100||at(47,44)[0]>100)
      command.undo()
      assert.equal(uv.getX(4),.5)
    }
  })
}

test('Moving only a third vertex keeps an unrelated color seam intact',()=>{
  const {pixels,select,at}=panel()
  for(let y=4;y<60;y++)at(64,y)[0]=120
  const untouched=pixels.data.slice()
  const basis=select([6])
  basis.apply({...basis.pose,du:.025})
  assert.equal(blendBoundary(pixels,basis),0)
  assert.deepEqual(pixels.data,untouched)
})

test('Validate the exact color slot and active UV set, even when maps share an image',()=>{
  const {mesh,uv,texture}=panel()
  assert.ok(canFix(texture,uv,mesh,'emissiveMap'))
  assert.ok(!canFix(texture,uv,mesh,'map'))
  mesh.material.map=texture
  assert.ok(canFix(texture,uv,mesh,'map'))
  mesh.material.normalMap=texture
  assert.ok(!canFix(texture,uv,mesh,'normalMap'))
  mesh.geometry.setAttribute('uv1',uv.clone())
  texture.channel=1
  assert.ok(!canFix(texture,uv,mesh,'emissiveMap'))
  assert.ok(canFix(texture,mesh.geometry.attributes.uv1,mesh,'emissiveMap'))
})
