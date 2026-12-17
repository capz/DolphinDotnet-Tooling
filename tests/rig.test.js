import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {adjustment,applyRig,replaceEdit,motionPlayer,nameTargets,validateRig} from '../src/rig.js'
import {projectReader,projectWriter} from '../src/projectFormat.js'

function model(){
  const root=new T.Group(),arm=new T.Bone(),elbow=new T.Bone(),wrist=new T.Bone()
  arm.name='Arm';elbow.name='Elbow';wrist.name='Wrist'
  arm.position.set(1,2,-1)
  elbow.position.set(0,2,0)
  elbow.rotation.z=.38
  elbow.scale.set(.8,1.2,1.1)
  wrist.position.set(0,2,0)
  root.add(arm);arm.add(elbow);elbow.add(wrist)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([1,1,1,2,4,0,1,6,0],3))
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute([0,0,0,0,1,2,0,0,2,0,0,0],4))
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0,.7,.3,0,0,1,0,0,0],4))
  const mesh=new T.SkinnedMesh(geometry,new T.MeshStandardMaterial())
  root.add(mesh);root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton([arm,elbow,wrist]))
  const clips=['Walk','Run'].map(name=>new T.AnimationClip(name,1,[
    new T.QuaternionKeyframeTrack('Elbow.quaternion',[0,1],[0,0,0,1,0,0,1,0]),
    new T.VectorKeyframeTrack('Elbow.position',[0,1],[0,2,0,0,3,0])
  ]))
  return {root,clips,mesh,elbow,wrist}
}
function vertices(mesh){
  return [0,1,2].map(i=>mesh.getVertexPosition(i,new T.Vector3()))
}
function close(a,b){assert.ok(a.distanceTo(b)<1e-5,a.toArray()+' vs '+b.toArray())}
const edit=(scope,position,rotation=[0,0,0])=>({bone:'Elbow',scope,position,rotation})

test('Moving a pivot changes the bend center while preserving the skin, descendants and source at rest',()=>{
  const {root,mesh,clips,wrist,elbow}=model()
  const original=vertices(mesh),bind=mesh.skeleton.boneInverses[1].clone()
  const scene=clone(root)
  const corrected=applyRig(scene,clips,[edit('pivot',[.4,.1,0])])
  const copy=scene.children[1]
  assert.notDeepEqual(scene.getObjectByName('Elbow').position,elbow.position)
  close(scene.getObjectByName('Wrist').getWorldPosition(new T.Vector3()),wrist.getWorldPosition(new T.Vector3()))
  vertices(copy).forEach((v,i)=>close(v,original[i]))
  assert.ok(bind.equals(mesh.skeleton.boneInverses[1]))
  assert.ok(!bind.equals(copy.skeleton.boneInverses[1]))
  const a=motionPlayer(root,clips),b=motionPlayer(scene,corrected)
  a.seek(0,.5);b.seek(0,.5)
  assert.ok(vertices(copy)[2].distanceTo(vertices(mesh)[2])>.01)
  a.dispose();b.dispose()
})

test('Global and local offsets compose, seeking is absolute, and the original tracks stay untouched',()=>{
  const {root,clips}=model(),scene=clone(root)
  const edited=applyRig(scene,clips,[edit('all',[1,0,0],[0,0,10]),edit(0,[0,3,0],[0,0,20])])
  const player=motionPlayer(scene,edited),joint=scene.getObjectByName('Elbow')
  player.seek(0,1)
  close(joint.position,new T.Vector3(1,6,0))
  player.seek(0,0)
  close(joint.position,new T.Vector3(1,5,0))
  assert.ok(Math.abs(joint.rotation.z-Math.PI/6)<1e-5)
  player.seek(1,0)
  close(joint.position,new T.Vector3(1,2,0))
  assert.ok(Math.abs(joint.rotation.z-Math.PI/18)<1e-5)
  player.seek(-1,0)
  close(joint.position,new T.Vector3(1,2,0))
  assert.deepEqual([...clips[0].tracks[1].values],[0,2,0,0,3,0])
  player.dispose()
})

test('A local adjustment for a static joint adds only the missing keys for the chosen clip',()=>{
  const {root,clips}=model()
  const e={...edit(1,[0,0,2],[0,7,0]),bone:'Wrist'}
  const edited=applyRig(root,clips,[e])
  assert.equal(edited[0],clips[0])
  assert.equal(edited[1].tracks.length,4)
  const player=motionPlayer(root,edited)
  player.seek(1,.7)
  const wrist=root.getObjectByName('Wrist')
  close(wrist.position,new T.Vector3(0,2,2))
  player.seek(0,.7)
  close(wrist.position,new T.Vector3(0,2,0))
  player.dispose()
})

test('Cubic position offsets leave both tangent vectors unchanged',()=>{
  const {root,clips}=model()
  const track=new T.VectorKeyframeTrack('Elbow.position',[0],[1,2,3,4,5,6,7,8,9])
  track.createInterpolant=Object.assign(()=>{},{isInterpolantFactoryMethodGLTFCubicSpline:true})
  clips[0].tracks=[track]
  const [out]=applyRig(root,clips,[edit('all',[1,1,1])])
  assert.deepEqual([...out.tracks[0].values],[1,2,3,5,6,7,7,8,9])
})

test('Unnamed targets keep playing across a scene clone',()=>{
  const root=new T.Group(),bone=new T.Bone()
  root.add(bone)
  const clips=[new T.AnimationClip('Go',1,[new T.VectorKeyframeTrack(bone.uuid+'.position',[0,1],[0,0,0,4,0,0])])]
  nameTargets(root,clips)
  const copy=clone(root),player=motionPlayer(copy,clips)
  player.seek(0,.5)
  assert.equal(copy.children[0].position.x,2)
  assert.equal(bone.position.x,0)
  player.dispose()
})

test('Rig projects validate joint names, scopes, finite values and duplicate edits',async()=>{
  const asset=model(),e=edit(0,[1,2,3])
  const writer=projectWriter(),file=await writer.finish({rig:[e]},2)
  const restored=validateRig(asset,(await projectReader(file)).document.rig)
  assert.deepEqual(adjustment(restored,'Elbow',0),e)
  assert.deepEqual(replaceEdit(restored,edit(0,[0,0,0])),[])
  for(const list of [[e,e],[{...e,bone:'Unknown'}],[{...e,scope:2}],[{...e,rotation:[0,Infinity,0]}],[{...e,position:[1]}]]){
    assert.throws(()=>validateRig(asset,list))
  }
  asset.elbow.scale.x=0
  assert.throws(()=>validateRig(asset,[edit('pivot',[1,0,0])]))
})
