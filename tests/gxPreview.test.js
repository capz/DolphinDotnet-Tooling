import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {gxPreview,textureBand,textureSize,lighting,townCamera} from '../src/gxPreview.js'

test('AnimalTown uses the game lens, outdoor colors and exact texture distance boundaries',()=>{
  assert.equal(townCamera.fov,53.54)
  assert.equal(Math.hypot(townCamera.height,townCamera.back),9)
  assert.deepEqual(lighting,{Morning:0xffac71,Noon:0xffffff,Sunset:0xff9860,Night:0x596c91})
  assert.deepEqual([-1,0,5.79,5.8,11.59,11.6,100].map(textureBand),[128,128,128,64,64,32,32])
})

test('Each GX image dimension rounds up independently within the selected limit',()=>{
  assert.deepEqual([1,4,5,50,128,129,257,4096].map(n=>textureSize(n,256)),[4,4,8,64,128,256,256,256])
})

function setup(material){
  const body=new T.Mesh(new T.BoxGeometry(),material)
  const preview=gxPreview({value:new T.Vector4()},{value:new T.Color()})
  const renderer={domElement:{width:640,height:480},setRenderTarget(t){this.target=t},render(){}}
  preview.bind(body)
  return {body,preview,renderer}
}

test('Only model materials change during a frame and exceptions restore all originals',()=>{
  const base=new T.MeshBasicMaterial(),lit=new T.MeshStandardMaterial({opacity:.7})
  const source=[base,lit,base]
  const {body,preview,renderer}=setup(source)
  const highlight=new T.Mesh(body.geometry,base)
  body.add(highlight)
  assert.throws(()=>preview.draw(renderer,false,256,()=>{
    const [a,b,c]=body.material
    assert.equal(a,c)
    assert.equal(a.uniforms.unlit.value,true)
    assert.equal(b.uniforms.unlit.value,false)
    assert.equal(b.uniforms.factor.value.w,.7)
    assert.equal(highlight.material,base)
    assert.equal(renderer.target.samples,0)
    throw Error('abort pass')
  }),/abort pass/)
  assert.equal(renderer.target,null)
  assert.equal(body.material,source)
  preview.dispose()
})

test('Live brush refreshes, separate limits, UV1 and disposal leave source texture untouched',t=>{
  let copies=0
  global.document={createElement:()=>({getContext:()=>({drawImage(){copies++}})})}
  t.after(()=>delete global.document)
  const map=new T.Texture({width:300,height:180})
  map.channel=1
  map.colorSpace=T.SRGBColorSpace
  map.offset.x=.2
  map.wrapS=T.MirroredRepeatWrapping
  const source=new T.MeshStandardMaterial({emissiveMap:map})
  const {body,preview,renderer}=setup(source)
  function draw(limit){
    let texture
    preview.draw(renderer,true,limit,()=>{
      const u=body.material.uniforms
      assert.equal(u.glowInfo.value.second,true)
      assert.equal(u.glowInfo.value.transform.elements[6],.2)
      texture=u.glowTex.value
      assert.equal(texture.colorSpace,T.NoColorSpace)
      assert.equal(texture.wrapS,map.wrapS)
      assert.equal(texture.image.width,limit)
      assert.equal(u.glowInfo.value.lastLevel,Math.log2(limit/32))
    })
    return texture
  }
  let disposed=0
  const first=draw(128)
  first.addEventListener('dispose',()=>disposed++)
  assert.equal(draw(128),first)
  assert.equal(copies,1)
  map.needsUpdate=true
  assert.equal(draw(128),first)
  assert.equal(copies,2)
  assert.notEqual(draw(32),first)
  assert.equal(disposed,1)
  assert.equal(body.material,source)
  assert.equal(map.colorSpace,T.SRGBColorSpace)
  assert.equal(map.image.width,300)
  assert.equal(map.matrix.elements[6],0)
  preview.dispose()
})
