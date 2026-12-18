import * as T from 'three'

// GLTFLoader can target an unnamed node by UUID. Cloning the scene gives
// it a new UUID, so give these targets stable names before making previews.
export function nameTargets(root,clips){
  const names=new Set(),byId=new Map()
  root.traverse(node=>{names.add(node.name);byId.set(node.uuid,node)})
  function name(node,prefix){
    let n=1
    while(names.has(prefix+n))n++
    node.name=prefix+n
    names.add(node.name)
  }
  const bones=new Set()
  root.traverse(node=>{
    if(!node.isBone)return
    if(!node.name||bones.has(node.name))name(node,'Bone_')
    bones.add(node.name)
  })
  for(const clip of clips)for(const track of clip.tracks){
    const dot=track.name.lastIndexOf('.')
    const node=byId.get(track.name.slice(0,dot))
    if(!node)continue
    if(!node.name)name(node,'Node_')
    track.name=node.name+track.name.slice(dot)
  }
}

export function bonesOf(root){
  const bones=[]
  root.traverse(node=>{if(node.isBone)bones.push(node)})
  return bones
}

const triplet=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Number.isFinite(Math.fround(n)))
const validScope=(scope,n)=>scope==='all'||scope==='pivot'||Number.isInteger(scope)&&scope>=0&&scope<n
export const movablePivot=node=>node.scale.toArray().every(n=>Math.abs(n)>=1e-10)
export function validateRig(asset,edits){
  if(edits===undefined)return []
  if(!Array.isArray(edits))throw Error('Invalid bone adjustments.')
  const names=new Map(bonesOf(asset.root).map(b=>[b.name,b])),keys=new Set()
  for(const {bone,scope,position,rotation} of edits){
    const key=scope+'|'+bone
    if(!names.has(bone)||!validScope(scope,asset.clips.length)||keys.has(key)||
      !triplet(position)||!triplet(rotation)||scope==='pivot'&&(!movablePivot(names.get(bone))||rotation.some(n=>n!==0)))
      throw Error('A saved bone adjustment does not match the model or animation.')
    keys.add(key)
  }
  return edits
}

export function adjustment(edits,bone,scope){
  return edits?.find(e=>e.bone===bone&&e.scope===scope)||
    {bone,scope,position:[0,0,0],rotation:[0,0,0]}
}

export function replaceEdit(edits,edit){
  const next=(edits||[]).filter(e=>e.bone!==edit.bone||e.scope!==edit.scope)
  if(edit.position.some(Boolean)||edit.rotation.some(Boolean))next.push(edit)
  return next
}

export function rotationOf(degrees){
  return new T.Quaternion().setFromEuler(new T.Euler(...degrees.map(T.MathUtils.degToRad)))
}

function transforms(){
  return {position:new T.Vector3(),quaternion:new T.Quaternion()}
}
function entry(map,node){
  if(!map.has(node))map.set(node,transforms())
  return map.get(node)
}

// A pivot shift d is given in parent coordinates. The equivalent shift v
// in joint space satisfies newWorld = oldWorld * Translate(v) at rest.
// Subtract v from child origins and inverse binds to keep skinned vertices
// and child joints fixed while rotations use the new pivot.
function shiftPivot(node,d,rest,pivots){
  if(!movablePivot(node))throw Error('Cannot move a pivot with zero scale.')
  const v=d.clone().applyQuaternion(node.quaternion.clone().invert()).divide(node.scale)
  entry(rest,node).position.add(d)
  for(const child of node.children)entry(rest,child).position.sub(v)
  pivots.set(node,new T.Matrix4().makeTranslation(v.negate()))
}

function applyTrack(track,delta,property){
  const values=track.values
  if(property==='position'){
    // Cubic positions have [in tangent, value, out tangent] per key.
    const cubic=track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline
    for(let i=cubic?3:0;i<values.length;i+=cubic?9:3){
      values[i]+=delta.position.x;values[i+1]+=delta.position.y;values[i+2]+=delta.position.z
    }
  }else{
    // Right multiplication is linear, so transform cubic tangents too.
    const q=new T.Quaternion()
    for(let i=0;i<values.length;i+=4)q.fromArray(values,i).multiply(delta.quaternion).toArray(values,i)
  }
}

function adjustClip(clip,rest,local){
  if(!rest.size&&!local?.size)return clip
  const offsets=new Map(),missing=new Map()
  for(const [node,delta] of rest)offsets.set(node.name,delta)
  for(const [node,delta] of local||[]){
    const base=rest.get(node)||transforms()
    offsets.set(node.name,{
      position:base.position.clone().add(delta.position),
      quaternion:base.quaternion.clone().multiply(delta.quaternion)
    })
    if(delta.position.lengthSq())missing.set(node.name+'.position',new T.VectorKeyframeTrack(
      node.name+'.position',[0],node.position.clone().add(delta.position).toArray()))
    if(delta.quaternion.w!==1)missing.set(node.name+'.quaternion',new T.QuaternionKeyframeTrack(
      node.name+'.quaternion',[0],node.quaternion.clone().multiply(delta.quaternion).toArray()))
  }
  const tracks=clip.tracks.map(track=>{
    missing.delete(track.name)
    const dot=track.name.lastIndexOf('.'),property=track.name.slice(dot+1)
    const delta=offsets.get(track.name.slice(0,dot))
    if(!delta||!['position','quaternion'].includes(property))return track
    const copy=track.clone()
    applyTrack(copy,delta,property)
    return copy
  })
  return new T.AnimationClip(clip.name,clip.duration,[...tracks,...missing.values()],clip.blendMode)
}

// Work exclusively on a disposable skeleton clone. SkeletonUtils shares the
// inverse bind matrices with the source, so replace arrays before editing.
export function applyRig(root,clips,edits,pivots=new Map()){
  pivots.clear()
  if(!edits?.length)return clips
  const byName=new Map(bonesOf(root).map(b=>[b.name,b]))
  const rest=new Map(),perClip=new Map()
  for(const edit of edits){
    const node=byName.get(edit.bone)
    if(!node)throw Error('Missing bone '+edit.bone)
    const d=new T.Vector3().fromArray(edit.position)
    if(edit.scope==='pivot'){shiftPivot(node,d,rest,pivots);continue}
    const all=edit.scope==='all'
    if(!all&&!perClip.has(edit.scope))perClip.set(edit.scope,new Map())
    const offset=entry(all?rest:perClip.get(edit.scope),node)
    offset.position.add(d)
    offset.quaternion.copy(rotationOf(edit.rotation))
  }
  const visited=new Set()
  if(pivots.size)root.traverse(mesh=>{
    const sk=mesh.skeleton
    if(!sk||visited.has(sk))return
    visited.add(sk)
    sk.boneInverses=sk.boneInverses.map((bind,i)=>{
      const shift=pivots.get(sk.bones[i])
      return shift?bind.clone().premultiply(shift):bind
    })
  })
  for(const [node,delta] of rest){
    node.position.add(delta.position)
    node.quaternion.multiply(delta.quaternion)
    node.updateMatrix()
  }
  root.updateMatrixWorld(true)
  return clips.map((clip,i)=>adjustClip(clip,rest,perClip.get(i)))
}

// Exact absolute sampling works when paused, scrubbing backwards, or
// standing on the last key. The UI controls wrapping independently.
export function motionPlayer(root,clips){
  const mixer=new T.AnimationMixer(root)
  let current=-1,action
  return {
    seek(index,time){
      if(index!==current){
        mixer.stopAllAction()
        current=index
        action=clips[index]?mixer.clipAction(clips[index]):null
        if(action){
          action.setLoop(T.LoopOnce,1)
          action.clampWhenFinished=true
          action.play()
          action.paused=true
        }
      }
      if(action){
        action.time=T.MathUtils.clamp(time,0,clips[index].duration)
        mixer.update(0)
      }
      root.updateMatrixWorld(true)
    },
    dispose(){mixer.stopAllAction();mixer.uncacheRoot(root)}
  }
}
