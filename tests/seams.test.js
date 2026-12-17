import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Texture} from 'three'
import {correctSeams} from '../src/seams.js'

function image(width=16,height=8) {
  const data = new Uint8ClampedArray(width*height*4)
  for (let i=0;i<data.length;i+=4) data.set([96,121,160,255],i)
  const at=(x,y)=>data.subarray((y*width+x)*4,(y*width+x+1)*4)
  return {data,width,height,at}
}
function fixture(indexed=true) {
  const texture=new Texture()
  texture.flipY=false
  const geometry=new BufferGeometry()
  // The split is vertical in both charts, at x=6 and x=10 in a 16px map.
  geometry.setAttribute('position',new Float32BufferAttribute([
    0,0,0, 0,1,0, -1,0,0, 0,1,0, 0,0,0, 1,1,0
  ],3))
  geometry.setAttribute('uv',new Float32BufferAttribute([
    .375,0, .375,1, 0,0, .625,1, .625,0, 1,1
  ],2))
  if (indexed) geometry.setIndex([0,1,2,3,4,5])
  const mesh={geometry,material:{map:texture}}
  const src=image(32,16), dst=image()
  dst.at(10,2).set([136,139,145,255])
  return {texture,mesh,geometry,src,dst}
}

test('Resize balances only the matching border in linear light and leaves alpha, source and UVs intact',()=>{
  const {texture,mesh,geometry,src,dst}=fixture()
  const original=src.data.slice(), uv=geometry.attributes.uv.array.slice()
  const expected=dst.data.slice()
  for (const x of [5,10]) expected.set([118,130,153,255],4*(x+2*16))
  assert.equal(correctSeams(src,dst,[mesh],texture),1)
  assert.deepEqual(dst.data,expected)
  assert.deepEqual(src.data,original)
  assert.deepEqual(geometry.attributes.uv.array,uv)
  assert.equal(correctSeams(src,dst,[mesh],texture),0)
})

test('Unindexed FBX corners, flipped V, a rotated UV edge and a second UV set use aligned 3D endpoints',()=>{
  const {texture,mesh,geometry,src,dst}=fixture(false)
  texture.flipY=true
  texture.channel=1
  // Rotate the second border from vertical to horizontal and reverse its U.
  const uv=geometry.attributes.uv.clone()
  uv.setXY(3,.5,.5).setXY(4,1,.5).setXY(5,.5,0)
  geometry.setAttribute('uv1',uv)
  dst.at(10,2).set(dst.at(0,0))
  dst.at(13,4)[0]=136
  assert.equal(correctSeams(src,dst,[mesh],texture),1)
  assert.equal(dst.at(5,5)[0],118)
  assert.equal(dst.at(13,4)[0],118)
  assert.equal(dst.at(5,2)[0],96)
})

test('Authored contrasts, transparent pixels and large new mismatches are preserved',()=>{
  for (const setup of [
    ({src})=>src.at(20,5)[0]=160,
    ({src})=>src.at(11,5)[3]=170,
    ({dst})=>dst.at(10,2)[3]=254,
    ({dst})=>dst.at(5,2)[0]=0
  ]) {
    const f=fixture()
    setup(f)
    const before=f.dst.data.slice()
    assert.equal(correctSeams(f.src,f.dst,[f.mesh],f.texture),0)
    assert.deepEqual(f.dst.data,before)
  }
})

test('Continuous UVs, unrelated faces, non-manifold edges, material breaks and other maps are excluded',()=>{
  for (const setup of [
    ({geometry:g})=>g.attributes.uv.setX(4,.375).setX(3,.375),
    ({geometry:g})=>g.attributes.position.setZ(0,.01),
    ({geometry:g})=>g.setIndex([0,1,2,3,4,5,0,1,5]),
    ({geometry:g})=>g.setIndex([0,1,2,4,3,5]),
    ({geometry:g})=>g.attributes.uv.setX(2,.375),
    ({mesh,geometry:g,texture})=>{
      g.addGroup(0,3,0);g.addGroup(3,3,1)
      mesh.material=[mesh.material,{map:texture}]
    },
    ({mesh})=>mesh.material.map=new Texture()
  ]) {
    const f=fixture()
    setup(f)
    const before=f.dst.data.slice()
    assert.equal(correctSeams(f.src,f.dst,[f.mesh],f.texture),0)
    assert.deepEqual(f.dst.data,before)
  }
})

test('Shared meshes are sampled once per pass even when they request different border colors',()=>{
  const {texture,mesh,src,dst}=fixture()
  const other=fixture().mesh
  other.material.map=texture
  other.geometry.attributes.uv.setX(3,.75).setX(4,.75)
  const copy=image()
  dst.at(12,2)[0]=56
  copy.data.set(dst.data)
  assert.equal(correctSeams(src,dst,[mesh,other],texture),2)
  assert.equal(correctSeams(src,copy,[other,mesh],texture),2)
  assert.deepEqual(dst.data,copy.data)
  assert.equal(dst.at(10,2)[0],118)
  assert.equal(dst.at(12,2)[0],79)
})

test('Unsupported atlases skip the entire linked operation without partial writes',()=>{
  for (const setup of [
    ({texture})=>texture.offset.set(.125,0),
    ({geometry})=>geometry.attributes.uv.setX(3,2),
    ({geometry})=>geometry.deleteAttribute('uv')
  ]) {
    const f=fixture(), other=fixture().mesh
    other.material.map=f.texture
    setup(f)
    const before=f.dst.data.slice()
    assert.equal(correctSeams(f.src,f.dst,[other,f.mesh],f.texture),null)
    assert.deepEqual(f.dst.data,before)
  }
})
