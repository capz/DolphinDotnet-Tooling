import * as T from 'three'
import {eyeTriangles,opening} from './eyeGeometry.js'
import {activeTint,tintCover} from './tints.js'
import {bonesOf} from './rig.js'

// Share the Eyes tab's bind frame across LODs. A coarser silhouette or a
// smaller atlas must not change the unit used for the saved placement.
export function createEyeMesh(asset,environmentRGB={value:new T.Color(0xffffff)}){
  const box=new T.Box3()
  for(const mesh of asset.meshes){
    const g=mesh.geometry
    if(!g.boundingBox)g.computeBoundingBox()
    // AnimalTown.Tools.Prepare already applies the joint palette to skinned
    // positions. Only rigid geometry needs its node transform here.
    box.union(mesh.isSkinnedMesh?g.boundingBox:g.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
  }
  const center=box.getCenter(new T.Vector3()),unit=(box.max.y-box.min.y)/1000||.001
  const toModel=new T.Matrix4().makeScale(unit,unit,unit).setPosition(center.x,box.min.y,center.z)
  const geometry=new T.BufferGeometry(),color=new T.Color(),v=new T.Vector3()
  const positions=new T.Float32BufferAttribute(new Float32Array(384*3),3)
  const colors=new T.Float32BufferAttribute(new Float32Array(384*3),3)
  geometry.setAttribute('position',positions)
  geometry.setAttribute('color',colors)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  // The town environment affects eyes, the body palette never does.
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.environmentRGB=environmentRGB
    shader.fragmentShader='uniform vec3 environmentRGB;\n'+shader.fragmentShader.replace(
      '#include <colorspace_fragment>',
      'gl_FragColor=sRGBTransferEOTF(sRGBTransferOETF(gl_FragColor)*vec4(environmentRGB,1.));\n#include <colorspace_fragment>')
  }
  mesh.frustumCulled=false
  mesh.raycast=()=>{} // Keep priority painting on the underlying villager.

  // LOD previews use the game's fallback in its resting expression. The
  // interactive Eyes tab supplies the current pose, gaze and blink instead.
  function update(p,look=p.approved[0],gaze=0,open=opening(look,0,gaze),local=toModel){
    let n=0
    function add([x,y,z,rgb]){
      v.set(x,y,z).applyMatrix4(local)
      positions.setXYZ(n,v.x,v.y,v.z)
      color.setRGB(rgb[0]/255,rgb[1]/255,rgb[2]/255,T.SRGBColorSpace)
      colors.setXYZ(n++,color.r,color.g,color.b)
    }
    eyeTriangles(p,look,0,gaze,open,add)
    eyeTriangles(p,look,1,gaze,open,add)
    geometry.setDrawRange(0,n)
    positions.needsUpdate=colors.needsUpdate=true
  }
  function dispose(){
    mesh.removeFromParent()
    geometry.dispose()
    mesh.material.dispose()
  }
  return {mesh,unit,toModel,update,dispose}
}

// Bind once in the unedited rest pose. Both previews use the same head/jaw
// weights and the same pivot compensation as the skinned mesh.
export function createRigEyes(asset,stage,root){
  const eyes=createEyeMesh(asset,stage.userData.environmentRGB)
  stage.updateMatrixWorld(true)
  const toWorld=stage.matrixWorld.clone().multiply(eyes.toModel)
  const inverse=stage.matrixWorld.clone().invert()
  const bones=new Map(bonesOf(root).map(node=>[node.name,{node,bind:node.matrixWorld.clone().invert().multiply(toWorld)}]))
  const pivots=new Map(),transform=new T.Matrix4(),other=new T.Matrix4(),local=new T.Matrix4()
  stage.add(eyes.mesh)
  function pose(matrix,{node,bind}){
    matrix.copy(node.matrixWorld)
    if(pivots.has(node))matrix.multiply(pivots.get(node))
    matrix.multiply(bind)
  }
  function update(p,look,gaze,open){
    const primary=bones.get(p?.joint),second=bones.get(p?.other)
    eyes.mesh.visible=!!primary
    if(!primary)return
    pose(transform,primary)
    if(second&&p.blend){
      pose(other,second)
      const a=transform.elements,b=other.elements
      for(let i=0;i<16;i++)a[i]+=(b[i]-a[i])*p.blend*.01
    }
    eyes.update(tintCover(p,activeTint(asset)),look,gaze,open,local.multiplyMatrices(inverse,transform))
  }
  return {...eyes,toWorld,transform,pivots,update}
}
