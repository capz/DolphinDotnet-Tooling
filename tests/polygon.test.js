import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,InterleavedBuffer,InterleavedBufferAttribute,
  Uint16BufferAttribute,Texture} from 'three'
import {topology,hitTest} from '../src/uv.js'
import {polygonSelection,PolygonTransform,separateCorners} from '../src/polygon.js'
import {blendBoundary,canFix} from '../src/polygonSeams.js'

function panel({loose=false,flip=false,channel=0}={}) {
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute([0,0,0, 1,0,0, 1,1,0, 0,1,0],3))
  geo.setAttribute('uv',new Float32BufferAttribute([.25,.25, .75,.25, .75,.75, .25,.75],2))
  geo.setIndex([0,1,2,0,2,3])
  geo.addGroup(0,6,0)
  geo.morphAttributes.position=[geo.attributes.position.clone()]
  geo.morphTargetsRelative=true
  geo.setAttribute('skinIndex',new Uint16BufferAttribute([0,2,3,7,2,0,1,7,3,6,2,1,4,0,2,4],4))
  const colors=new InterleavedBuffer(new Uint8Array([0,10,20,30, 0,40,50,60, 0,70,80,90, 0,100,110,120]),4)
  geo.setAttribute('color',new InterleavedBufferAttribute(colors,3,1,true))
  geo.setAttribute('uv1',geo.attributes.uv.clone())
  const texture=new Texture({width:64,height:64})
  texture.channel=channel
  texture.flipY=flip
  const mesh={geometry:loose?geo.toNonIndexed():geo,material:{map:texture}}
  const uv=mesh.geometry.attributes[channel?'uv1':'uv']
  const graph=topology(mesh.geometry,uv)
  const select=(...faces)=>new PolygonTransform(mesh,uv,polygonSelection(graph,new Set(faces)),texture)
  const pixels={width:64,height:64,data:new Uint8ClampedArray(64*64*4)}
  const at=(x,y)=>pixels.data.subarray(4*(64*y+x),4*(64*y+x+1))
  for(let i=0;i<64*64;i++)pixels.data.set([100,140,170,255],4*i)
  return {mesh,uv,graph,select,pixels,at,texture}
}

test('Polygon hit testing identifies the exact triangle, even on a shared edge',()=>{
  const {graph,uv}=panel()
  const pick=(u,v)=>hitTest(graph,uv,u,v,'Polygon',.1)
  assert.deepEqual(pick(.6,.4).polygons,new Set([0]))
  assert.deepEqual(pick(.4,.6).polygons,new Set([1]))
  assert.equal(pick(.5,.5).polygons.size,1)
  assert.equal(pick(.1,.4).ids.size,0)
  assert.equal(hitTest(graph,uv,.6,.4,'Island',.1).ids.size,4)
  assert.equal(polygonSelection(graph,new Set([0,1])).ids.size,4)
})

test('Isolate shared corners only, keeping groups, skin, normalized colors, morphs and the other UV channel',()=>{
  const {mesh,select}=panel({channel:1})
  const original=mesh.geometry
  const edit=select(0)
  assert.equal(original,mesh.geometry)
  const command=edit.command(edit.pose,{...edit.pose,du:.125,angle:15,scale:.8})
  command.redo()
  const split=mesh.geometry
  assert.equal(split.attributes.position.count,6)
  assert.deepEqual([...split.index.array],[0,1,2,4,5,3])
  assert.deepEqual(split.groups,original.groups)
  assert.equal(split.morphTargetsRelative,true)
  assert.deepEqual([...split.morphAttributes.position[0].array],[...split.attributes.position.array])
  assert.equal(split.attributes.color.normalized,true)
  assert.deepEqual([...split.attributes.color.array.slice(12)],[10,20,30,70,80,90])
  assert.deepEqual([...split.attributes.skinIndex.array.slice(16)],[0,2,3,7,3,6,2,1])
  for(let corner=0;corner<6;corner++){
    const a=original.index.getX(corner),b=split.index.getX(corner)
    for(const key of ['uv','uv1']){
      const old=original.attributes[key],next=split.attributes[key]
      const changed=old.getX(a)!==next.getX(b)||old.getY(a)!==next.getY(b)
      assert.equal(changed,corner<3&&key==='uv1')
    }
  }
  command.undo()
  assert.equal(mesh.geometry,original)
  command.redo()
  assert.equal(mesh.geometry,split)
  assert.equal(separateCorners(split,new Set([0]),new Set([0,1,2])),split)
})

test('Non-indexed and whole-mesh edits never need to add vertices',()=>{
  for(const loose of [false,true]){
    const {mesh,select,uv}=panel({loose})
    const original=mesh.geometry,initial=uv.array.slice()
    const edit=loose?select(0):select(0,1)
    const home=edit.pose
    edit.apply({...home,du:.1})
    assert.equal(mesh.geometry,original)
    if(loose)assert.deepEqual(uv.array.slice(6),initial.slice(6))
    edit.apply(home)
    assert.deepEqual(uv.array,initial)
  }
})

// Move one side of a previously continuous diagonal. The original boundary
// has no color step. The new one lands in a slightly darker painted patch.
function diagonal(options={}){
  const f=panel(options)
  const edit=f.select(0)
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    if(x-(options.flip?63-y:y)>=6)f.at(x,y)[0]=124
  }
  edit.apply({...edit.pose,du:.125})
  return {...f,edit}
}

test('A newly split edge gets a local linear-light feather on indexed and flipped, loose faces',()=>{
  for(const options of [{},{flip:true,loose:true,channel:1}]){
    const {edit,pixels,at}=diagonal(options)
    const initial=edit.uv.array.slice()
    assert.equal(blendBoundary(pixels,edit),1)
    const y=options.flip?31:32
    assert.ok(at(31,y)[0]>100)
    assert.ok(at(41,y)[0]<124)
    assert.ok(at(30,y)[0]>100&&at(30,y)[0]<at(31,y)[0])
    assert.equal(at(24,y)[0],100)
    assert.equal(at(48,y)[0],124)
    assert.deepEqual(edit.uv.array,initial)
  }
})

test('Skip untouched seams, internal selection edges, material breaks, overlap and unsupported maps',()=>{
  for(const scenario of ['neither','both','other material','overlap','transform']){
    const {mesh,edit,pixels,texture}=diagonal()
    if(scenario==='neither')edit.polygons=new Set([2])
    if(scenario==='both')edit.polygons=new Set([0,1])
    if(scenario==='other material'){
      mesh.geometry.clearGroups()
      mesh.geometry.addGroup(0,3,0)
      mesh.geometry.addGroup(3,3,1)
      edit.sourceMaterial=[{map:texture},{map:texture}]
    }
    if(scenario==='overlap'){
      // A third, unrelated triangle owns the exact same painted texels.
      const positions=mesh.geometry.attributes.position
      mesh.geometry.setAttribute('position',new Float32BufferAttribute([...positions.array,0,0,2,1,0,2,1,1,2],3))
      edit.uv=new Float32BufferAttribute([...edit.uv.array,...edit.uv.array.slice(0,6)],2)
      mesh.geometry.setAttribute('uv',edit.uv)
      mesh.geometry.setIndex([0,1,2,4,5,3,6,7,8])
    }
    if(scenario==='transform')texture.offset.x=.2
    const before=pixels.data.slice()
    assert.equal(blendBoundary(pixels,edit),scenario==='transform'?null:0,scenario)
    assert.deepEqual(pixels.data,before)
  }
  const {mesh,uv,texture}=panel()
  assert.ok(canFix(texture,uv,mesh))
  assert.ok(!canFix(texture,mesh.geometry.attributes.uv1,mesh))
  texture.image.width=300000
  assert.ok(!canFix(texture,uv,mesh))
})

test('Transparent pixels and intentional high contrast are protected',()=>{
  for(const mode of ['transparent','contrast','original artwork']){
    const {pixels,at,edit}=diagonal()
    for(let y=0;y<64;y++)for(let x=0;x<64;x++){
      if(mode==='transparent'&&x-y>=6)at(x,y)[3]=128
      if(mode==='contrast'&&x-y>=6)at(x,y)[0]=250
      if(mode==='original artwork'&&x-y>0&&x-y<6)at(x,y)[0]=250
    }
    const before=pixels.data.slice()
    assert.equal(blendBoundary(pixels,edit),0)
    assert.deepEqual(pixels.data,before)
  }
})
