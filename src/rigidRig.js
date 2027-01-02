import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {applyRig,motionPlayer} from './rig.js'

// The skin's joint order is part of the GX palette contract. Each smaller
// palette keeps a subset of the drivers, in the same relative order.
const parent={
  Torso:null,Head:'Torso',
  LeftArm:'Torso',LeftForeArm:'LeftArm',RightArm:'Torso',RightForeArm:'RightArm',
  LeftUpLeg:'Torso',LeftLeg:'LeftUpLeg',RightUpLeg:'Torso',RightLeg:'RightUpLeg'
}
export function rigidSlots(count){
  if(count===10)return Object.keys(parent)
  if(count===5)return ['Torso','LeftArm','RightArm','LeftUpLeg','RightUpLeg']
  if(count===1)return ['Torso']
  throw Error('Choose a palette with 10, 5 or 1 joints.')
}

function slotFor(slots,slot){
  while(slot&&!slots.includes(slot))slot=parent[slot]
  return slot||'Torso'
}

function sourceBones(asset,index){
  const found=new Set()
  function collect(node){
    for(let b=node;b;b=b.parent)if(b.isBone)found.add(b)
  }
  for(const mesh of asset.variants[index].list){
    for(const bone of mesh.skeleton?.bones||[])collect(bone)
    collect(mesh)
  }
  // The animation editor uses nameTargets() to give every joint a unique name.
  const bones=[]
  asset.root.traverse(node=>{if(found.has(node))bones.push(node)})
  return bones
}

const aliases={
  Torso:['torso','hips','pelvis','spine','root'],
  Head:['head','skull','neck']
}
for(const side of ['Left','Right']){
  const s=side.toLowerCase(),short=s[0]
  for(const [suffix,parts] of Object.entries({
    Arm:['arm','upperarm','uparm','shoulder'],
    ForeArm:['forearm','lowerarm','elbow','hand'],
    UpLeg:['upleg','upperleg','thigh','hip'],
    Leg:['leg','lowerleg','shin','calf','knee']
  })){
    aliases[side+suffix]=parts.flatMap(part=>[s+part,short+part,part+short,part+s])
  }
}

function inherited(node,lookup){
  for(let b=node;b;b=b.parent)if(lookup.has(b))return lookup.get(b)
  return 'Torso'
}

// Some exporters number the whole skeleton. Only infer a Y-up T-pose
// when there is one clear hip fork, spine, shoulder fork and neck.
// The front-facing villager convention puts the left limb on +X.
function numberedBiped(bones){
  const points=new Map(bones.map(b=>[b,new T.Vector3().setFromMatrixPosition(b.matrixWorld)]))
  function branch(b,accept){
    const matches=b.children.filter(c=>{
      if(!points.has(c))return false
      const {x,y,z}=points.get(c).clone().sub(points.get(b))
      return accept(x,y,z)
    })
    if(matches.length===1)return matches[0]
  }
  const up=b=>branch(b,(x,y,z)=>y>Math.max(Math.abs(x),Math.abs(z)))
  const down=b=>branch(b,(x,y,z)=>-y>Math.max(Math.abs(x),Math.abs(z)))
  const out=(b,sign)=>branch(b,(x,y,z)=>sign*x>Math.max(Math.abs(y),Math.abs(z)*.5))
  const pairs=[['Left',1],['Right',-1]]
  const candidates=[]
  for(const Torso of bones){
    const rig={Torso}
    for(const [side,sign] of pairs){
      const thigh=branch(Torso,(x,y,z)=>y<0&&sign*x>Math.abs(z))
      if(thigh&&down(thigh)){
        rig[side+'UpLeg']=thigh
        rig[side+'Leg']=down(thigh)
      }
    }
    if(!rig.LeftLeg||!rig.RightLeg)continue
    for(let chest=up(Torso);chest;chest=up(chest)){
      const neck=up(chest)
      if(!neck)continue
      const arms={}
      for(const [side,sign] of pairs){
        const chain=[]
        for(let child=out(chest,sign);child;child=out(child,sign))chain.push(child)
        // A four-link chain starts with a clavicle before the upper arm.
        if(chain.length>=4)chain.shift()
        if(chain.length>=2){
          arms[side+'Arm']=chain[0]
          arms[side+'ForeArm']=chain[1]
        }
      }
      if(arms.LeftArm&&arms.RightArm)candidates.push({...rig,...arms,Head:up(neck)||neck})
    }
  }
  return candidates.length===1?candidates[0]:{}
}

const numbered=b=>/^bone_?\d+$/i.test(b.name)
export function autoRigid(asset,index,count=10){
  const bones=sourceBones(asset,index)
  const names=new Map()
  for(const b of bones){
    const key=b.name.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^mixamorig\d*/,'')
    if(!names.has(key))names.set(key,b)
  }
  const guessed=bones.every(numbered)?numberedBiped(bones):{}
  const drivers={},selected=new Map()
  for(const slot of rigidSlots(count)){
    const bone=guessed[slot]||aliases[slot].map(key=>names.get(key)).find(Boolean)||(slot==='Torso'&&bones[0])
    drivers[slot]=bone?.name||''
    if(bone)selected.set(bone,slot)
  }
  const mapping=Object.fromEntries(bones.map(b=>[b.name,inherited(b,selected)]))
  return {count,drivers,mapping,vertices:{},fps:30}
}

// A manual driver takes its descendants with it until another driver is
// reached. Per-bone corrections elsewhere and individual vertex edits survive.
export function driveRigid(asset,index,config,slot,boneName){
  const bones=sourceBones(asset,index)
  if(!rigidSlots(config.count).includes(slot)||boneName&&!bones.some(b=>b.name===boneName))
    throw Error('Choose a driver from this skeleton.')
  const drivers={...config.drivers,[slot]:boneName}
  const other=new Set(Object.values(drivers))
  const mapping={...config.mapping}
  for(const b of bones){
    for(let p=b;p;p=p.parent){
      if(!p.isBone)continue
      if(p.name===boneName)mapping[b.name]=slot
      if(other.has(p.name))break
    }
  }
  return {...config,drivers,mapping}
}

export function reduceRigid(config,count){
  if(count>config.count)throw Error('Choose a smaller palette or start from the original rig.')
  const slots=rigidSlots(count)
  const collapse=map=>Object.fromEntries(Object.entries(map).map(([id,slot])=>[id,slotFor(slots,slot)]))
  return {...config,count,drivers:Object.fromEntries(slots.map(slot=>[slot,config.drivers[slot]])),
    mapping:collapse(config.mapping),
    vertices:Object.fromEntries(Object.entries(config.vertices).map(([i,v])=>[i,collapse(v)]))}
}

function triangle(g,face){
  const at=3*face
  if(!Number.isInteger(face)||face<0||at+2>=(g.index||g.attributes.position).count)
    throw Error('Select a triangle on this level.')
  return [0,1,2].map(c=>g.index?g.index.getX(at+c):at+c)
}

// UV editing can split a vertex after it was painted. The editor preserves
// triangle order, so replay each assignment on its original face corners.
// Plain vertex numbers also work for hand-written recipes without anchors.
function assignments(config,meshIndex,g){
  const saved=config.vertices[meshIndex],anchors=config.corners?.[meshIndex]
  if(!saved||!anchors)return saved
  const current={}
  for(const [v,slot] of Object.entries(saved)){
    if(!anchors[v]){current[v]=slot;continue}
    for(const corner of anchors[v]){
      const target=g.index.getX(corner)
      if(current[target]&&current[target]!==slot)throw Error('Two painted joints merged at vertex '+target+'.')
      current[target]=slot
    }
  }
  return current
}

export function paintRigid(asset,index,config,meshIndex,faceIndex,slot){
  const mesh=asset.variants[index].list[meshIndex]
  if(!mesh||slot!==null&&!rigidSlots(config.count).includes(slot))throw Error('Invalid mesh or joint.')
  const vertices={...config.vertices},edits={...assignments(config,meshIndex,mesh.geometry)}
  for(const v of triangle(mesh.geometry,faceIndex)){
    if(slot===null)delete edits[v]
    else edits[v]=slot
  }
  if(Object.keys(edits).length)vertices[meshIndex]=edits
  else delete vertices[meshIndex]
  const corners={...config.corners},ix=mesh.geometry.index
  delete corners[meshIndex]
  if(ix&&vertices[meshIndex]){
    const anchors=corners[meshIndex]={}
    for(let i=0;i<ix.count;i++){
      const v=ix.getX(i)
      if(edits[v]) (anchors[v]??=[]).push(i)
    }
  }
  const next={...config,vertices,corners}
  if(!Object.keys(corners).length)delete next.corners
  return next
}

const record=x=>x&&typeof x==='object'&&!Array.isArray(x)
const validKey=(key,length)=>/^(0|[1-9]\d*)$/.test(key)&&Number(key)<length
export function validateRigid(asset,index,config){
  const list=asset.variants[index]?.list
  if(!list||!record(config)||!record(config.drivers)||!record(config.mapping)||!record(config.vertices))
    throw Error('Invalid rigid rig settings.')
  const slots=rigidSlots(config.count),names=sourceBones(asset,index).map(b=>b.name)
  if(!Number.isInteger(config.fps)||config.fps<1||config.fps>120)throw Error('Use 1 to 120 animation samples per second.')
  if(Object.keys(config.drivers).length!==slots.length||
    slots.some(slot=>config.drivers[slot]!==''&&!names.includes(config.drivers[slot]))||
    Object.keys(config.mapping).length!==names.length||
    names.some(name=>!Object.hasOwn(config.mapping,name)||!slots.includes(config.mapping[name])))
    throw Error('The saved rigid rig does not match the source skeleton.')
  for(const [i,edits] of Object.entries(config.vertices)){
    if(!validKey(i,list.length)||!record(edits))throw Error('Invalid rigid mesh assignment.')
    for(const [v,slot] of Object.entries(edits))
      if(!validKey(v,list[i].geometry.attributes.position.count)||!slots.includes(slot))
        throw Error('A rigid vertex assignment no longer matches this level.')
  }
  if(config.corners!==undefined){
    if(!record(config.corners))throw Error('Invalid painted corner data.')
    for(const [i,anchors] of Object.entries(config.corners)){
      const ix=list[i]?.geometry?.index
      if(!validKey(i,list.length)||!record(anchors)||!ix)throw Error('Invalid painted mesh.')
      for(const [v,corners] of Object.entries(anchors))
        if(!Object.hasOwn(config.vertices[i]||{},v)||!Array.isArray(corners)||!corners.length||
           corners.some(k=>!Number.isInteger(k)||k<0||k>=ix.count))throw Error('Invalid painted corner.')
    }
  }
  return config
}

// Use all supplied sets when deciding ownership. Several weak influences
// can collapse to one slot and outweigh the largest single source weight.
function skinSets(g,n){
  const a=g.attributes
  const ids=new Set([0])
  for(const name of Object.keys(a)){
    const match=/^(?:joints|weights)_(\d+)$/.exec(name)
    if(match)ids.add(+match[1])
  }
  return [...ids].map(i=>{
    const j=a['joints_'+i]||(!i&&a.skinIndex),w=a['weights_'+i]||(!i&&a.skinWeight)
    if(!j||!w||j.normalized||j.itemSize!==4||w.itemSize!==4||j.count!==n||w.count!==n)
      throw Error('Invalid JOINTS_'+i+' or WEIGHTS_'+i+' in the source skin.')
    return [j,w]
  })
}

// Flatten the edited neutral pose once. Keeping the original raw coordinates
// would multiply in the FBX unit conversion twice on some armatures. At rest
// the new bind pose is the identity on this model-space geometry.
function rigidGeometry(mesh,config,overrides,slots,stats){
  const src=mesh.geometry,a=src.attributes,n=a.position.count
  if(Object.keys(src.morphAttributes).length)throw Error('Bake morph targets before reducing the skeleton.')
  const g=src.clone()
  const sets=mesh.isSkinnedMesh?skinSets(src,n):[]
  const matrices=mesh.isSkinnedMesh?mesh.skeleton.bones.map((b,i)=>{
    const m=b.matrixWorld.clone().multiply(mesh.skeleton.boneInverses[i]).multiply(mesh.bindMatrix)
    if(mesh.bindMode===T.DetachedBindMode)m.premultiply(mesh.bindMatrixInverse).premultiply(mesh.matrixWorld)
    return {m,slot:slots.indexOf(config.mapping[b.name])}
  }):[{m:mesh.matrixWorld,slot:slots.indexOf(attachment(mesh,config.mapping))}]
  for(const entry of matrices){
    if(entry.slot<0||!entry.m.determinant())throw Error('Invalid bind matrix or missing joint assignment on '+mesh.name+'.')
    entry.normal=new T.Matrix3().getNormalMatrix(entry.m)
    if(a.tangent)entry.linear=new T.Matrix3().setFromMatrix4(entry.m)
  }

  const indices=new Uint16Array(n*4),weights=new Float32Array(n*4),owners=new Uint8Array(n)
  const position=new Float32Array(n*3),normal=a.normal&&new Float32Array(n*3),tangent=a.tangent&&new Float32Array(n*4)
  const p=new T.Vector3(),q=new T.Vector3(),t=new T.Vector3(),v=new T.Vector3()
  const votes=new Float64Array(slots.length)
  function add(i,j,w){
    if(!Number.isFinite(w)||w<0||!Number.isInteger(j)||!matrices[j])throw Error('Invalid skin influence on vertex '+i+'.')
    const entry=matrices[j]
    votes[entry.slot]+=w
    p.addScaledVector(v.fromBufferAttribute(a.position,i).applyMatrix4(entry.m),w)
    if(normal)q.addScaledVector(v.fromBufferAttribute(a.normal,i).applyMatrix3(entry.normal),w)
    if(tangent)t.addScaledVector(v.fromBufferAttribute(a.tangent,i).applyMatrix3(entry.linear),w)
  }
  for(let i=0;i<n;i++){
    p.set(0,0,0);q.set(0,0,0);t.set(0,0,0);votes.fill(0)
    if(!sets.length)add(i,0,1)
    for(const [j,w] of sets)for(let k=0;k<4;k++){
      const weight=w.getComponent(i,k)
      if(weight!==0)add(i,j.getComponent(i,k),weight)
    }
    const total=votes.reduce((s,w)=>s+w,0)
    if(!(total>0&&Number.isFinite(total)))throw Error('Missing skin weights on vertex '+i+'.')
    p.divideScalar(total).toArray(position,i*3)
    if(normal)q.normalize().toArray(normal,i*3)
    if(tangent){
      t.normalize().toArray(tangent,i*4)
      tangent[i*4+3]=a.tangent.getW(i)
    }
    const slot=overrides?.[i]??slots[votes.indexOf(Math.max(...votes))]
    indices[i*4]=owners[i]=slots.indexOf(slot)
    weights[i*4]=1
    stats.counts[slot]++
  }
  if(!position.every(Number.isFinite)||normal&&!normal.every(Number.isFinite)||tangent&&!tangent.every(Number.isFinite))
    throw Error('Invalid vertex transform on '+mesh.name+'.')
  // Remove the authored extra sets and their preview metadata, otherwise
  // GLB export would restore the full source skin on top of the rigid rig.
  for(const key of Object.keys(g.attributes))if(/^(?:joints|weights)_\d+$/.test(key))g.deleteAttribute(key)
  g.userData=Object.fromEntries(Object.entries(src.userData))
  g.setAttribute('position',new T.BufferAttribute(position,3))
  if(normal)g.setAttribute('normal',new T.BufferAttribute(normal,3))
  else g.computeVertexNormals()
  if(tangent)g.setAttribute('tangent',new T.BufferAttribute(tangent,4))
  g.setAttribute('skinIndex',new T.BufferAttribute(indices,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
  const corners=(g.index||g.attributes.position).count
  if(!corners||corners%3)throw Error('Expected triangles on '+mesh.name+'.')
  for(let face=0;face<corners/3;face++){
    const [x,y,z]=triangle(g,face)
    if([x,y,z].some(i=>!Number.isInteger(i)||i<0||i>=n))throw Error('Invalid triangle indices on '+mesh.name+'.')
    if(owners[x]!==owners[y]||owners[x]!==owners[z])stats.mixedTriangles++
  }
  g.computeBoundingBox();g.computeBoundingSphere()
  stats.vertices+=n
  stats.triangles+=corners/3
  stats.owners.push(owners)
  return g
}

function attachment(mesh,mapping){
  for(let b=mesh.parent;b;b=b.parent)if(b.isBone)return mapping[b.name]
  return 'Torso'
}

function diagnosticSeams(meshes,bounds,stats){
  const positions=new Map(),scale=1e6/(bounds.getSize(new T.Vector3()).length()||1)
  for(const [i,mesh] of meshes.entries()){
    const a=mesh.geometry.attributes.position
    for(let v=0;v<a.count;v++){
      const key=[a.getX(v),a.getY(v),a.getZ(v)].map(n=>Math.round(n*scale)).join(',')
      const slot=stats.owners[i][v],prior=positions.get(key)
      if(prior===undefined)positions.set(key,slot)
      else if(prior!==slot&&prior!==-1){
        positions.set(key,-1)
        stats.seams++
      }
    }
  }
  if(stats.seams)stats.warnings.push(stats.seams+' split positions have conflicting owners and may crack during motion.')
  if(stats.mixedTriangles)stats.warnings.push(stats.mixedTriangles+' triangles cross joints. Preview bends for stretching.')
  const empty=Object.keys(stats.counts).filter(slot=>!stats.counts[slot])
  if(empty.length)stats.warnings.push('No vertices assigned to '+empty.join(', ')+'.')
}

// Drivers can be separated by any number of omitted source joints. Read
// their sampled world transforms, then express each relative to its new
// parent. Copying their original local tracks would lose spine, neck and
// shoulder motion and also retain the original armature's units.
function bindDrivers(source,slots,drivers){
  const byName=new Map()
  source.traverse(node=>{if(node.isBone)byName.set(node.name,node)})
  const rig=slots.map(slot=>{
    const node=byName.get(drivers[slot])
    if(!node?.isBone)throw Error('Choose a source joint for '+slot+'.')
    const joint=new T.Bone()
    joint.name=slot
    return {node,joint,parentIndex:slots.indexOf(parent[slot]),frame:new T.Matrix4(),local:new T.Matrix4(),scale:null}
  })
  const pos=new T.Vector3(),rot=new T.Quaternion(),scale=new T.Vector3()
  const check=new T.Matrix4()
  function pose(){
    for(const entry of rig){
      const {node,joint,parentIndex,frame,local}=entry
      node.matrixWorld.decompose(pos,rot,scale)
      rot.normalize()
      const size=Math.max(scale.x,scale.y,scale.z)
      const m=check.compose(pos,rot,scale).elements
      if(Math.min(scale.x,scale.y,scale.z)<=0||m.some((n,k)=>!Number.isFinite(n)||Math.abs(n-node.matrixWorld.elements[k])>size*0.001))
        throw Error('Remove shear or reflected scale from '+node.name+' before reducing.')
      // Scale from an imported armature (e.g. centimetres) is already in
      // the mesh positions. Animation may contain small exporter rounding.
      if(!entry.scale)entry.scale=scale.clone()
      if(entry.scale.distanceTo(scale)>size*0.001)
        throw Error('Bake animated scale on '+node.name+' before reducing.')
      frame.makeRotationFromQuaternion(rot).setPosition(pos)
      if(parentIndex<0)local.copy(frame)
      else local.copy(rig[parentIndex].frame).invert().multiply(frame)
      local.decompose(joint.position,joint.quaternion,joint.scale)
      joint.quaternion.normalize()
      joint.scale.set(1,1,1)
    }
  }
  pose()
  const root=new T.Group()
  for(const entry of rig)(rig[entry.parentIndex]?.joint||root).add(entry.joint)
  root.updateMatrixWorld(true)
  const skeleton=new T.Skeleton(rig.map(e=>e.joint))
  return {root,skeleton,pose}
}

function bakeClips(source,clips,{skeleton,pose},fps){
  const player=motionPlayer(source,clips),bones=skeleton.bones
  const rest=bones.map(b=>[b.position.clone(),b.quaternion.clone()])
  const previous=new T.Quaternion(),names=new Set()
  try{
    return clips.map((clip,index)=>{
      const duration=clip.duration
      if(!Number.isFinite(duration)||duration<0||duration*fps>65535)
        throw Error('Invalid clip duration or too many samples in '+clip.name+'.')
      const last=duration===0?0:Math.max(1,Math.round(duration*fps))
      const times=new Float32Array(last+1)
      const samples=bones.map(()=>[new Float32Array(times.length*3),new Float32Array(times.length*4)])
      for(let f=0;f<=last;f++){
        const time=last?duration*f/last:0
        times[f]=time
        player.seek(index,time)
        pose()
        bones.forEach(({position,quaternion},i)=>{
          const [points,rotations]=samples[i]
          position.toArray(points,f*3)
          // Quaternions q and -q are equivalent. Keep adjacent samples in
          // the same hemisphere for interpolation and constant-track tests.
          if(quaternion.dot(f?previous.fromArray(rotations,(f-1)*4):rest[i][1])<0)
            quaternion.set(-quaternion.x,-quaternion.y,-quaternion.z,-quaternion.w)
          quaternion.toArray(rotations,f*4)
        })
      }
      const tracks=[]
      for(const [i,b] of bones.entries()){
        const [points,rotations]=samples[i],p=rest[i][0].toArray(),q=rest[i][1].toArray()
        if(points.some((v,k)=>Math.abs(v-p[k%3])>1e-6))
          tracks.push(new T.VectorKeyframeTrack(b.name+'.position',times,points))
        if(rotations.some((v,k)=>Math.abs(v-q[k%4])>1e-6))
          tracks.push(new T.QuaternionKeyframeTrack(b.name+'.quaternion',times,rotations))
      }
      if(!tracks.length)tracks.push(new T.VectorKeyframeTrack('Torso.position',times,samples[0][0]))
      const base=clip.name||'Clip'+index
      let name=base,suffix=1
      while(names.has(name))name=base+'_'+suffix++
      names.add(name)
      return new T.AnimationClip(name,duration,tracks).optimize()
    })
  }finally{
    player.dispose()
    bones.forEach((b,i)=>{b.position.copy(rest[i][0]);b.quaternion.copy(rest[i][1])})
  }
}

export function rigidAsset(asset,index,config){
  validateRigid(asset,index,config)
  const {count,drivers,mapping,fps}=config,slots=rigidSlots(count)
  const missing=slots.filter(slot=>!drivers[slot])
  if(missing.length)throw Error('Choose source joints for '+missing.join(', ')+'.')
  if(new Set(Object.values(drivers)).size!==count)throw Error('Choose a different source joint for each slot.')

  const source=clone(asset.root),sourceMeshes=[]
  source.traverse(m=>{if(m.isMesh)sourceMeshes.push(m)})
  const animations=applyRig(source,asset.clips,asset.rig)
  source.updateMatrixWorld(true)
  const rig=bindDrivers(source,slots,drivers),{root,skeleton}=rig
  const stats={vertices:0,triangles:0,mixedTriangles:0,seams:0,
    counts:Object.fromEntries(slots.map(s=>[s,0])),owners:[],warnings:[]}
  if(sourceBones(asset,index).every(numbered))
    stats.warnings.push('This rig uses numbered bones. Check inferred pivots and sides before export.')
  const bounds=new T.Box3(),level=asset.variants[index]
  const meshes=level.list.map((sourceMesh,i)=>{
    const m=sourceMeshes[asset.meshes.indexOf(sourceMesh)]
    const geometry=rigidGeometry(m,config,assignments(config,i,m.geometry),slots,stats)
    bounds.union(geometry.boundingBox)
    const result=new T.SkinnedMesh(geometry,m.material)
    result.name='RigidMesh_'+i
    result.bind(skeleton,new T.Matrix4())
    result.frustumCulled=false
    root.add(result)
    return result
  })
  diagnosticSeams(meshes,bounds,stats)
  const clips=bakeClips(source,animations,rig,fps)
  root.updateMatrixWorld(true)
  const rigid={root,meshes,clips,bounds,rigidStats:stats,demo:false,
    name:asset.name,stem:asset.stem+'_GX'+count,
    variants:[{...level,list:meshes,tris:stats.triangles}],
    tints:asset.tints?.map(item=>({...item})),tintSlot:asset.tintSlot}
  if(asset.eyes){
    const p=asset.eyes,joint=mapping[p.joint]||slotFor(slots,'Head'),other=mapping[p.other]
    const blend=other&&other!==joint?p.blend:0
    rigid.eyes={...p,joint,other:blend?other:'',blend,eyes:p.eyes.map(e=>({...e})),approved:[...p.approved]}
  }
  return rigid
}

// Three writes one skin for each mesh, even when every primitive references
// the same joint list and inverse bind table. Only register for rigidAsset.
export function rigidSkinExtension(writer){
  return {afterParse(){
    const {nodes,skins}=writer.json
    if(!skins?.length)throw Error('Rigid export needs a skinned mesh.')
    for(const skin of skins){
      if(skin.joints.length!==skins[0].joints.length||skin.joints.some((n,i)=>n!==skins[0].joints[i]))
        throw Error('Rigid meshes must use the same skeleton.')
    }
    for(const node of nodes)if(node.skin!=null)node.skin=0
    skins.length=1
  }}
}
