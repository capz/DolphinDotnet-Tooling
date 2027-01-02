import {checkTints} from './tints.js'
import * as T from 'three'
import {demoAsset,readAsset,mats,slots} from './assets.js'
import {appliedOptimization,destination,optimizerSession,remember} from './atlasBaker.js'
import {njProjectFlip,reverseWinding} from './ninja/geometry.js'
import {copyCorners} from './polygon.js'
import {bonesOf,validateRig} from './rig.js'
import {checkGxLevels} from './gxLevels.js'
import {checkFit} from './eyeProfile.js'
import {invalid,projectReader,projectWriter,restoreRegions,storeRegions} from './projectFormat.js'

const uvNames=g=>Object.keys(g.attributes).filter(k=>/^uv\d*$/.test(k))
const triangles=g=>(g.index||g.attributes.position).count/3
const png=canvas=>new Promise((resolve,reject)=>canvas.toBlob(
  blob=>blob?resolve(blob):reject(Error('Could not encode an edited texture.')),'image/png'))

// Version 5 projects store NJ triangle corners in the order used by 0.19.4.
// Swap on both read and write so existing UV splits still map to the same
// source vertices. Only touch the private index copy, never the live mesh.
function projectIndices(geometry,values){
  const indices=new Uint32Array(values)
  if(geometry.userData[njProjectFlip])reverseWinding(indices)
  return indices
}

// Imported files retain all of their rigging, animations, FBX material groups
// and vertex attributes. Save UVs, split corners and texture replacements
// over the imported scene. Bone adjustments are stored separately.
async function snapshot(writer,asset){
  const textures=new Map(),images=[],meshes=[]
  for(const mesh of asset.meshes){
    const g=mesh.geometry
    const uv=uvNames(g).map(name=>({name,data:writer.add(g.attributes[name].array)}))
    const bindings=[]
    for(const [mi,mat] of mats(mesh).entries())for(const slot of Object.keys(slots)){
      const t=mat[slot]
      if(!(t?.image instanceof HTMLCanvasElement))continue
      if(!textures.has(t)){
        textures.set(t,images.length)
        images.push({data:writer.add(await png(t.image)),name:t.name,channel:t.channel,flipY:t.flipY,anisotropy:t.anisotropy})
      }
      bindings.push({mi,slot,texture:textures.get(t)})
    }
    meshes.push({name:mesh.name,count:triangles(g),vertices:g.attributes.position.count,
      index:g.index?writer.add(projectIndices(g,g.index.array)):null,uv,bindings})
  }
  return {meshes,images}
}

export async function saveProject(asset,draft,workspace){
  const writer=projectWriter(),stages=[]
  // An unapplied draft may be on top of a previously applied optimization.
  // Keep the two separate so Cancel returns to the exact previous result.
  let current=asset
  for(;;){
    const stage=await snapshot(writer,current)
    stages.unshift(stage)
    const saved=appliedOptimization(current)
    if(!saved)break
    const session=optimizerSession(saved.source)
    session.levels.forEach((parts,i)=>parts.forEach((part,j)=>part.weights=saved.weights[i][j]))
    stage.applied=storeRegions(writer,session,saved.config,saved.view)
    stage.edited=saved.edited
    current=saved.source
  }
  const inputs=current.inputs?.map(file=>({name:file.name,path:file.webkitRelativePath||undefined,type:file.type,data:writer.add(file)}))
  if(!inputs&&!current.demo)invalid('The input model is unavailable.')
  const pending=draft?storeRegions(writer,draft.session,draft.config,draft.view):null
  const rig=asset.rig?.length?validateRig(asset,asset.rig):undefined
  // Keep legacy projects readable. Older editors must reject a rig project
  // rather than silently dropping corrections when saving it again.
  const playback=workspace.tab===4||workspace.tab===7?asset.playback:undefined
  const eyes=asset.eyes?checkFit(asset.eyes,bonesOf(asset.root).map(b=>b.name)):undefined
  const tints=asset.tints?.length?checkTints(asset.tints):undefined
  const ninja=current.ninja?.config
  const gx=asset.gx&&checkGxLevels(asset,asset.gx)
  const version=gx?6:ninja||workspace.tab===7?5:tints||workspace.tab===6?4:eyes||workspace.tab===5?3:rig||workspace.tab===4?2:1
  return writer.finish({ninja,inputs:inputs||[],demo:current.demo,stages,pending,workspace,rig,gx,playback,eyes,tints,tintSlot:tints?asset.tintSlot:undefined},version)
}

// Recover duplicated corners from the original triangle order. No position,
// skin weight, animation or material data is inferred from a GLB conversion.
function geometryFor(reader,original,saved){
  const n=original.attributes.position.count,extra=saved.vertices-n
  const mismatch='Project geometry does not match the source triangles.'
  if(!Number.isInteger(saved.vertices)||extra<0||saved.count!==triangles(original)||
    extra>saved.count*3||!!original.index!==(saved.index!==null))invalid(mismatch)
  let geometry
  if(original.index){
    const bytes=reader.get(saved.index)
    if(bytes.length!==original.index.count*4)invalid(mismatch)
    const indices=projectIndices(original,bytes.slice().buffer),copies=new Array(extra).fill(-1)
    for(const [i,id] of indices.entries()){
      const src=original.index.getX(i)
      if(id===src)continue
      if(id<n||id>=saved.vertices||(copies[id-n]!==-1&&copies[id-n]!==src))invalid(mismatch)
      copies[id-n]=src
    }
    if(copies.includes(-1))invalid(mismatch)
    geometry=extra?copyCorners(original,copies,Array.from(indices)):original.clone()
  }else{
    if(extra)invalid(mismatch)
    geometry=original.clone()
  }
  const names=new Set(uvNames(geometry))
  for(const {name,data} of saved.uv){
    if(!names.delete(name))invalid(mismatch)
    const bytes=reader.get(data),a=geometry.attributes[name]
    if(a.array.byteLength!==bytes.length)invalid(mismatch)
    const values=new Float32Array(bytes.slice().buffer)
    if(!values.every(Number.isFinite))invalid(mismatch)
    a.array.set(values)
    a.needsUpdate=true
  }
  if(names.size)invalid(mismatch)
  return geometry
}

async function restoreSnapshot(reader,asset,stage){
  if(!Array.isArray(stage.meshes)||stage.meshes.length!==asset.meshes.length||!Array.isArray(stage.images))
    invalid('The project mesh list does not match the input model.')
  const textures=new Map()
  for(const [i,mesh] of asset.meshes.entries()){
    const saved=stage.meshes[i]
    if(saved.name!==mesh.name)invalid('The project mesh order does not match the input model.')
    mesh.geometry=geometryFor(reader,mesh.geometry,saved)
    if(!saved.bindings.length)continue
    const materials=mats(mesh).map(m=>m.clone())
    for(const {mi,slot,texture} of saved.bindings){
      if(!Number.isInteger(mi)||!materials[mi]||!Object.hasOwn(slots,slot)||
        !Number.isInteger(texture)||!stage.images[texture])invalid()
      if(!textures.has(texture)){
        const old=materials[mi][slot]
        const {data,name,channel,flipY,anisotropy}=stage.images[texture]
        if(typeof name!=='string'||typeof flipY!=='boolean'||!Number.isInteger(channel)||channel<0||channel>3||
          !Number.isFinite(anisotropy)||anisotropy<1||anisotropy>16)invalid()
        const image=await createImageBitmap(new Blob([reader.get(data)],{type:'image/png'}))
        const canvas=document.createElement('canvas')
        canvas.width=image.width;canvas.height=image.height
        try{canvas.getContext('2d').drawImage(image,0,0)}finally{image.close()}
        const t=old?old.clone():new T.Texture()
        if(!old)t.colorSpace=T.SRGBColorSpace
        t.source=new T.Source(canvas)
        Object.assign(t,{name,channel,flipY,anisotropy,needsUpdate:true})
        textures.set(texture,t)
      }
      materials[mi][slot]=textures.get(texture)
    }
    mesh.material=Array.isArray(mesh.material)?materials:materials[0]
  }
}

export async function openProject(file){
  const reader=await projectReader(file)
  const {inputs,demo,stages,pending,workspace}=reader.document
  if(typeof demo!=='boolean'||!Array.isArray(inputs)||!Array.isArray(stages)||!stages.length||stages[0].applied||
    (demo?inputs.length:!inputs.length))invalid()
  const files=inputs.map(({name,data,type,path})=>{
    if(typeof name!=='string'||!name||/[\\/]/.test(name))invalid()
    const file=new File([reader.get(data)],name,{type})
    if(path!==undefined){
      if(typeof path!=='string'||path.split('/').pop()!==name)invalid()
      Object.defineProperty(file,'webkitRelativePath',{value:path})
    }
    return file
  })
  let asset=demo?await demoAsset():await readAsset(files,reader.document.ninja)
  await restoreSnapshot(reader,asset,stages[0])
  for(const stage of stages.slice(1)){
    if(!stage.applied||typeof stage.edited!=='boolean')invalid()
    const session=optimizerSession(asset)
    restoreRegions(reader,session,stage.applied)
    asset=destination(session)
    await restoreSnapshot(reader,asset,stage)
    remember(asset,session,session.config,session.view,stage.edited)
  }
  const {tab,index,left}=workspace
  if(![0,1,3,4,5,6,7].includes(tab)||![index,left].every(i=>Number.isInteger(i)&&i>=0&&i<asset.variants.length))invalid()
  asset.tints=checkTints(reader.document.tints??[])
  asset.tintSlot=asset.tints.some(t=>t.slot===reader.document.tintSlot)?reader.document.tintSlot:0
  if(reader.document.eyes)asset.eyes=checkFit(reader.document.eyes,bonesOf(asset.root).map(b=>b.name))
  asset.rig=validateRig(asset,reader.document.rig)
  if(reader.document.gx!==undefined)asset.gx=checkGxLevels(asset,reader.document.gx)
  const playback=reader.document.playback
  if(playback){
    const {clip,time,speed,bone,shown,loop,local,pivot,rotate}=playback
    if(!Number.isInteger(clip)||clip< -1||clip>=asset.clips.length||
      !Number.isFinite(time)||time<0||time>(asset.clips[clip]?.duration||0)||
      ![.25,.5,1,1.5,2].includes(speed)||typeof bone!=='string'||
      ![shown,loop,local,pivot,rotate].every(v=>typeof v==='boolean')||
      (pivot&&(clip!==-1||rotate))||(local&&clip===-1))invalid('Invalid animation controls.')
    asset.playback=playback
  }
  const session=pending?optimizerSession(asset):null
  if(session)restoreRegions(reader,session,pending)
  return {asset,workspace,session}
}
