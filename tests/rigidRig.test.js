import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {indexScene,exportGlb} from '../src/assets.js'
import {applyRig,motionPlayer} from '../src/rig.js'
import {separateCorners} from '../src/polygon.js'
import {autoRigid,driveRigid,paintRigid,reduceRigid,rigidAsset,rigidSlots,validateRigid} from '../src/rigidRig.js'

function model(){
  const root=new T.Group(),armature=new T.Group()
  armature.scale.setScalar(.01)
  armature.position.set(.5,.2,0)
  root.add(armature)
  function joint(name,parent,x,y){
    const b=new T.Bone()
    b.name='mixamorig'+name
    b.position.set(x,y,0)
    parent.add(b)
    return b
  }
  const hips=joint('Hips',armature,0,45)
  const spine=joint('Spine',hips,0,15)
  const head=joint('Head',joint('Neck',spine,0,15),0,5)
  joint('Jaw',head,0,-2)
  for(const [side,x] of [['Left',1],['Right',-1]]){
    const arm=joint(side+'Arm',spine,x*10,8)
    const fore=joint(side+'ForeArm',arm,x*10,0)
    joint(side+'Hand',fore,x*10,0)
    const thigh=joint(side+'UpLeg',hips,x*8,-5)
    joint(side+'Foot',joint(side+'Leg',thigh,0,-20),0,-20)
  }
  const bones=[]
  root.traverse(b=>{if(b.isBone)bones.push(b)})
  const jointIndex=name=>bones.findIndex(b=>b.name==='mixamorig'+name)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([
    0,40,0, 0,90,0, 10,68,0, 20,68,0, 20,50,5, 0,90,0
  ],3))
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0, 0,1, .1,.7, .2,.7, .2,.5, 1,1],2))
  g.setAttribute('color',new T.Float32BufferAttribute(Array(18).fill(.6),3))
  const owners=['Hips','Head','LeftArm','LeftForeArm','LeftHand','Head']
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(owners.flatMap(name=>[jointIndex(name),0,0,0]),4))
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(owners.flatMap(()=>[1,0,0,0]),4))
  g.setIndex([0,1,2,2,3,4,0,5,2])
  g.computeVertexNormals()
  const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial())
  mesh.name='Body'
  armature.add(mesh)
  root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  const clips=[new T.AnimationClip('Walk',1,[
    new T.QuaternionKeyframeTrack('mixamorigSpine.quaternion',[0,1],[0,0,0,1,0,0,1,0]),
    new T.VectorKeyframeTrack('mixamorigHips.position',[0,1],[0,45,0,0,53,0])
  ])]
  return indexScene(root,'Fox.glb',clips)
}

const world=(mesh,i)=>mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld)
function close(a,b){assert.ok(a.distanceTo(b)<1e-5,a.toArray()+' vs '+b.toArray())}

test('rebuilds the selected skin with canonical parentage, unit scale and full ownership at every LOD',()=>{
  const a=model(),cfg=autoRigid(a,0)
  const original=a.meshes[0].geometry
  assert.equal(cfg.mapping.mixamorigLeftHand,'LeftForeArm')
  assert.equal(cfg.mapping.mixamorigRightFoot,'RightLeg')
  assert.equal(cfg.mapping.mixamorigJaw,'Head')
  for(const n of [10,5,1]){
    const c=reduceRigid(cfg,n)
    const out=rigidAsset(a,0,c),mesh=out.meshes[0]
    const b=mesh.skeleton.bones,g=mesh.geometry
    assert.deepEqual(b.map(j=>j.name),rigidSlots(n))
    if(n===10)assert.deepEqual(b.map(j=>j.parent.name),['','Torso','Torso','LeftArm','Torso','RightArm','Torso','LeftUpLeg','Torso','RightUpLeg'])
    else assert.ok(b.slice(1).every(j=>j.parent===b[0]))
    for(const j of b)assert.deepEqual(j.scale.toArray(),[1,1,1])
    for(let i=0;i<6;i++){
      close(world(mesh,i),world(a.meshes[0],i))
      const owner=out.rigidStats.owners[0][i]
      assert.deepEqual([...g.attributes.skinIndex.array.slice(i*4,i*4+4)],[owner,0,0,0])
      assert.deepEqual([...g.attributes.skinWeight.array.slice(i*4,i*4+4)],[1,0,0,0])
    }
    assert.equal(b[g.attributes.skinIndex.getX(4)].name,n===10?'LeftForeArm':n===5?'LeftArm':'Torso')
    assert.deepEqual(g.attributes.uv.array,original.attributes.uv.array)
    assert.deepEqual(g.attributes.color.array,original.attributes.color.array)
    assert.equal(out.rigidStats.vertices,6)
    assert.equal(out.rigidStats.triangles,3)
    assert.equal(out.rigidStats.seams,0)
    assert.equal(out.rigidStats.mixedTriangles,n===1?0:n===5?2:3)
    assert.equal(out.clips[0].name,'Walk')
    assert.equal(out.clips[0].duration,1)
  }
  assert.equal(a.meshes[0].geometry,original)
  assert.equal(a.meshes[0].skeleton.bones.length,17)
  assert.equal(a.root.getObjectByName('Torso'),undefined)
})

test('baked drivers preserve omitted ancestors, pivot adjustments, global offsets and clip-specific edits',()=>{
  const a=model()
  a.rig=[{scope:'pivot',bone:'mixamorigLeftArm',position:[1,0,0],rotation:[0,0,0]},
    {scope:'all',bone:'mixamorigHead',position:[0,2,0],rotation:[0,15,0]},
    {scope:0,bone:'mixamorigLeftForeArm',position:[0,1,0],rotation:[0,0,10]}]
  const before=world(a.meshes[0],1)
  const out=rigidAsset(a,0,autoRigid(a,0))
  const source=clone(a.root),sourceClips=applyRig(source,a.clips,a.rig)
  const s=motionPlayer(source,sourceClips),p=motionPlayer(out.root,out.clips)
  for(const t of [0,.5,1,.2]){
    s.seek(0,t);p.seek(0,t)
    for(const i of [0,1,2,3,4,5])close(world(out.meshes[0],i),world(source.getObjectByName('Body'),i))
  }
  s.dispose();p.dispose()
  close(before,world(a.meshes[0],1))
  assert.equal(a.clips[0].tracks.length,2)
  assert.equal(out.rig,undefined)
})

test('collapses all authored weight sets before picking a winner and strips the original attributes',()=>{
  const a=model(),mesh=a.meshes[0],g=mesh.geometry
  const idx=name=>mesh.skeleton.bones.findIndex(b=>b.name==='mixamorig'+name)
  g.setAttribute('joints_0',g.attributes.skinIndex.clone())
  g.setAttribute('weights_0',g.attributes.skinWeight.clone())
  g.setAttribute('joints_1',new T.Uint16BufferAttribute(new Uint16Array(24),4))
  g.setAttribute('weights_1',new T.Float32BufferAttribute(new Float32Array(24),4))
  g.attributes.weights_0.setXYZW(0,.4,.3,0,0)
  g.attributes.joints_0.setXYZW(0,idx('Hips'),idx('Head'),0,0)
  g.attributes.weights_1.setX(0,.3)
  g.attributes.joints_1.setX(0,idx('Jaw'))
  const out=rigidAsset(a,0,autoRigid(a,0))
  assert.equal(out.rigidStats.owners[0][0],1)
  assert.ok(!Object.keys(out.meshes[0].geometry.attributes).some(k=>/^(weights|joints)_/.test(k)))
  assert.ok(g.attributes.weights_1)
  g.attributes.weights_1.setX(0,NaN)
  assert.throws(()=>rigidAsset(a,0,autoRigid(a,0)),/Invalid skin influence/)
})

test('painting overrides all corners, reports split seams, supports undo and follows coarser palettes',()=>{
  const a=model(),original=autoRigid(a,0)
  const painted=paintRigid(a,0,original,0,0,'LeftForeArm')
  assert.deepEqual(original.vertices,{})
  assert.deepEqual(painted.vertices[0],{0:'LeftForeArm',1:'LeftForeArm',2:'LeftForeArm'})
  const result=rigidAsset(a,0,painted)
  assert.equal(result.rigidStats.seams,1)
  assert.ok(result.rigidStats.warnings.some(w=>w.includes('crack')))
  const restored=paintRigid(a,0,painted,0,0,null)
  assert.deepEqual(restored,original)
  assert.equal(reduceRigid(painted,5).vertices[0][0],'LeftArm')
  assert.equal(reduceRigid(painted,1).vertices[0][0],'Torso')
  const reassigned=driveRigid(a,0,original,'Head','mixamorigNeck')
  assert.equal(reassigned.drivers.Head,'mixamorigNeck')
  assert.equal(reassigned.mapping.mixamorigNeck,'Head')
  assert.equal(reassigned.mapping.mixamorigJaw,'Head')
  assert.equal(original.mapping.mixamorigNeck,'Torso')
  assert.throws(()=>validateRigid(a,0,{...painted,vertices:{0:{6:'Torso'}}}),/no longer matches/)
  assert.throws(()=>paintRigid(a,0,painted,0,3,'Torso'),/triangle/)
  assert.throws(()=>rigidSlots(11),/palette/)
  assert.throws(()=>reduceRigid(reduceRigid(painted,5),10),/smaller/)
})

test('face painting survives a later UV corner split, project serialization and coarser palette reduction',()=>{
  const a=model(),mesh=a.meshes[0]
  const painted=paintRigid(a,0,autoRigid(a,0),0,0,'RightForeArm')
  const config=JSON.parse(JSON.stringify(painted))
  mesh.geometry=separateCorners(mesh.geometry,new Set([0]),new Set([0,1,2]))
  const g=mesh.geometry
  assert.ok(g.attributes.position.count>6)
  const out=rigidAsset(a,0,reduceRigid(config,5))
  const owners=out.rigidStats.owners[0]
  for(const corner of [0,1,2,3,6,8])assert.equal(owners[g.index.getX(corner)],2)
  const bad={...config,corners:{0:{0:[1e5]}}}
  assert.throws(()=>validateRigid(a,0,bad),/corner/)
})

test('unnamed T-pose rigs use symmetric branch inference and ambiguous rigs require manual choices',()=>{
  const a=model(),bones=a.meshes[0].skeleton.bones
  a.clips=[]
  const names=new Map()
  for(const [i,b] of bones.entries()){
    const name='Bone_'+String(i).padStart(3,'0')
    names.set(b.name.slice(9),name)
    b.name=name
  }
  const guessed=autoRigid(a,0)
  for(const slot of rigidSlots(10))assert.equal(guessed.drivers[slot],names.get(slot==='Torso'?'Hips':slot))
  const reduced=rigidAsset(a,0,guessed)
  assert.equal(reduced.clips.length,0)
  assert.ok(reduced.rigidStats.warnings.some(w=>w.includes('numbered bones')))
  a.root.getObjectByName(names.get('LeftArm')).position.set(0,0,0)
  a.root.updateMatrixWorld(true)
  assert.equal(autoRigid(a,0).drivers.LeftArm,'')
})

test('rejects duplicate or missing drivers, stale edits, bad rates and animated non-rigid scale',()=>{
  const a=model(),cfg=autoRigid(a,0)
  const withHead=Head=>({...cfg,drivers:{...cfg.drivers,Head}})
  assert.throws(()=>rigidAsset(a,0,withHead('')),/Head/)
  assert.throws(()=>rigidAsset(a,0,withHead('mixamorigHips')),/different source/)
  assert.throws(()=>validateRigid(a,0,withHead('absent')),/skeleton/)
  assert.throws(()=>validateRigid(a,0,{...cfg,fps:0}),/samples/)
  a.clips[0].tracks.push(new T.VectorKeyframeTrack('mixamorigHead.scale',[0,1],[1,1,1,1,2,1]))
  assert.throws(()=>rigidAsset(a,0,cfg),/animated scale/)
})

function fileReader(t){
  // Node has Blob but lacks the browser FileReader used by GLTFExporter.
  const reader=globalThis.FileReader
  globalThis.FileReader=class {
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
  }
  t.after(()=>{if(reader)globalThis.FileReader=reader;else delete globalThis.FileReader})
}

test('multi-mesh GLB round trip retains one common skin, eyes, tints and corrected motion',async t=>{
  const a=model(),extra=clone(a.root).getObjectByName('Body')
  extra.skeleton=a.meshes[0].skeleton
  extra.name='Outfit'
  a.meshes[0].parent.add(extra)
  a.meshes.push(extra)
  a.variants[0].list.push(extra)
  a.tints=[{name:'Red',color:'#ff0000',strength:80,slot:1}]
  a.eyes={host:0,approved:[0],mirror:true,joint:'mixamorigHead',other:'mixamorigJaw',blend:10,
    eyes:[{x:100,y:500,depth:25,size:40},{x:100,y:500,depth:25,size:40}],
    width:15,height:20,outer:0,top:123,bottom:0,inward:1,down:1,curve:0}
  const out=rigidAsset(a,0,autoRigid(a,0))
  assert.equal(out.eyes.joint,'Head')
  assert.equal(out.eyes.blend,0)
  assert.equal(a.eyes.joint,'mixamorigHead')
  assert.deepEqual(out.tints,a.tints)
  assert.equal(out.meshes[0].skeleton,out.meshes[1].skeleton)
  fileReader(t)
  const bytes=await exportGlb(out,0,true)
  const exported=await new GLTFLoader().parseAsync(bytes.buffer,'')
  const gltf=exported.parser.json
  assert.equal(gltf.skins.length,1)
  assert.deepEqual(gltf.nodes.filter(n=>n.mesh!=null).map(n=>n.skin),[0,0])
  assert.deepEqual(gltf.skins[0].joints.map(j=>gltf.nodes[j].name),rigidSlots(10))
  assert.equal(gltf.asset.extras.animalTownEyes.length,128)
  assert.equal(gltf.asset.extras.dndTints.length,172)
  assert.equal(exported.animations[0].name,'Walk')
  const p=motionPlayer(exported.scene,exported.animations),s=motionPlayer(out.root,out.clips)
  p.seek(0,.5);s.seek(0,.5)
  close(world(exported.scene.getObjectByName('RigidMesh_0'),1),world(out.meshes[0],1))
  p.dispose();s.dispose()
})

test('source levels and per-palette edits survive project roundtrip without touching the imported skin',async t=>{
  fileReader(t)
  globalThis.HTMLCanvasElement=class {}
  t.after(()=>delete globalThis.HTMLCanvasElement)
  const {checkGxLevels,newGxLevels,gxConfig,editGx,gxAsset,gxOutputs}=await import('../src/gxLevels.js')
  const {saveProject,openProject}=await import('../src/projects.js')
  const {readAsset}=await import('../src/assets.js')
  const original=model()
  const file=new File([await exportGlb(original,0)],'Fox.glb')
  const a=await readAsset([file])
  const base=newGxLevels(a)
  assert.deepEqual(base.sources,[0,0,0])
  assert.deepEqual(newGxLevels({variants:[0,1,2]},1).sources,[1,2,2])
  const ten=paintRigid(a,0,gxConfig(a,base,10).config,0,1,'RightLeg')
  let levels=editGx(base,10,ten)
  const five=gxConfig(a,levels,5).config
  assert.equal(five.vertices[0][2],'RightUpLeg')
  levels=editGx(levels,5,paintRigid(a,0,five,0,1,'LeftArm'))
  assert.equal(gxConfig(a,levels,1).config.vertices[0][2],'Torso')
  assert.deepEqual(gxConfig(a,editGx(levels,5,null),5).config,five)
  assert.throws(()=>checkGxLevels(a,{...levels,sources:[0,0,-1]}),/Invalid GX/)
  assert.throws(()=>checkGxLevels(a,{...levels,edits:{'0/1':five}}),/Invalid GX/)
  a.gx=levels
  const project=await saveProject(a,null,{tab:4,index:0,left:0})
  assert.equal(new DataView(await project.arrayBuffer()).getUint32(8,true),6)
  const {asset}=await openProject(project)
  assert.deepEqual(asset.gx,levels)
  assert.deepEqual(gxOutputs(asset,[10,5,1],'glb').map(x=>x.name),['Fox_GX10.glb','Fox_GX5.glb','Fox_GX1.glb'])
  const mid=gxAsset(asset,asset.gx,5)
  assert.equal(mid.gxJoints,5)
  assert.equal(mid.rigidStats.owners[0][2],rigidSlots(5).indexOf('LeftArm'))
  assert.equal(asset.meshes[0].skeleton.bones.length,original.meshes[0].skeleton.bones.length)
})

test('brush recipes and ownership previews keep the authored mesh and materials intact',async()=>{
  const {paintGx,newGxLevels,gxAsset,inspectGx}=await import('../src/gxLevels.js')
  const a=model(),base=newGxLevels(a)
  const stroke={level:10,mesh:0,faces:[0,1],slot:'Head'}
  const levels=paintGx(a,base,[stroke])
  assert.deepEqual(base.edits,{})
  const rigid=gxAsset(a,levels,10)
  const {asset,lookup}=inspectGx(rigid)
  assert.equal(lookup.slots[lookup.vertices[0][2]],'Head')
  assert.notEqual(asset.meshes[0].geometry,rigid.meshes[0].geometry)
  assert.equal(asset.meshes[0].material.isMeshBasicMaterial,true)
  assert.equal(rigid.meshes[0].material.isMeshStandardMaterial,true)
  assert.equal(rigid.meshes[0].geometry.attributes.color.getX(0),Math.fround(.6))
  assert.equal(paintGx(a,levels,[{...stroke,slot:null}]).edits['0/10'].vertices[0],undefined)
  assert.throws(()=>paintGx(a,levels,[{...stroke,faces:[-1]}]))
})
