import {Color,DoubleSide,Float32BufferAttribute,MeshBasicMaterial} from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {autoRigid,paintRigid,rigidSlots,reduceRigid,rigidAsset,validateRigid} from './rigidRig.js'

export const palettes=[10,5,1]

// Keep the source level independent of the skeletal level. A single GLB
// can supply all three, or each can use a different geometry and atlas.
export function newGxLevels(asset,index=0){
  return {sources:palettes.map((_,i)=>Math.min(index+i,asset.variants.length-1)),edits:{}}
}

export function checkGxLevels(asset,levels){
  const {sources,edits}=levels||{}
  if(!Array.isArray(sources)||sources.length!==3||!sources.every(i=>Number.isInteger(i)&&i>=0&&i<asset.variants.length)||
     !edits||typeof edits!=='object'||Array.isArray(edits))throw Error('Invalid GX rig levels.')
  for(const [key,config] of Object.entries(edits)){
    const [index,count]=key.split('/').map(Number)
    if(index+'/'+count!==key||!Number.isInteger(index)||!palettes.includes(count)||config?.count!==count)
      throw Error('Invalid GX rig assignment.')
    validateRigid(asset,index,config)
  }
  return levels
}

// Each level inherits finer edits until explicitly overridden. Resetting
// the override restores inheritance without rebuilding the source asset.
export function gxConfig(asset,levels,count){
  const level=palettes.indexOf(count)
  if(level<0)throw Error('Choose a 10, 5 or 1 bone palette.')
  const index=levels.sources[level]
  for(let i=level;i>=0;i--){
    const config=levels.edits[index+'/'+palettes[i]]
    if(config)return {index,config:i===level?config:reduceRigid(config,count)}
  }
  return {index,config:autoRigid(asset,index,count)}
}

export function editGx(levels,count,config){
  const key=levels.sources[palettes.indexOf(count)]+'/'+count
  const edits={...levels.edits}
  if(config)edits[key]=config
  else delete edits[key]
  return {...levels,edits}
}

export function gxAsset(asset,levels,count){
  const {index,config}=gxConfig(asset,levels,count)
  const result=rigidAsset(asset,index,config)
  result.gxJoints=count
  return result
}

export function gxOutputs(asset,counts,format){
  return counts.map(count=>({
    name:asset.stem+'_GX'+count+'.'+format,
    label:count===1?'1 bone':count+' bones'
  }))
}

// Brush commands use the same zero-based mesh and triangle indices as
// the source level. Apply them in order so an artist can undo a region.
export function paintGx(asset,levels,commands){
  if(!Array.isArray(commands))throw Error('Expected an array of GX brush strokes.')
  for(const {level,mesh,faces,slot} of commands){
    if(!Number.isInteger(mesh)||!Array.isArray(faces)||!faces.length||!faces.every(Number.isInteger))
      throw Error('Each stroke needs a mesh index and one or more triangle indices.')
    const {index,config}=gxConfig(asset,levels,level)
    const painted=faces.reduce((c,face)=>paintRigid(asset,index,c,mesh,face,slot),config)
    levels=editGx(levels,level,painted)
  }
  return levels
}

const colors=['#9c84fa','#ffe189','#64d8eb','#2f87d7','#fe8f86','#e33a62','#9ce893','#32926a','#f7a963','#ab5838']

// Build a separate, untextured inspection copy. Keep the same vertex
// order, skin and clips, including when a mesh uses several materials.
export function inspectGx(model){
  const root=clone(model.root),meshes=[]
  const palette=Object.fromEntries(rigidSlots(10).map((slot,i)=>[slot,colors[i]]))
  const slots=rigidSlots(model.gxJoints)
  const swatches=slots.map(slot=>new Color(palette[slot]))
  const material=new MeshBasicMaterial({vertexColors:true,side:DoubleSide})
  root.traverse(m=>{
    if(!m.isMesh)return
    const owners=model.rigidStats.owners[meshes.length]
    const data=new Float32Array(owners.length*3)
    owners.forEach((owner,i)=>swatches[owner].toArray(data,3*i))
    m.geometry=m.geometry.clone()
    m.geometry.setAttribute('color',new Float32BufferAttribute(data,3))
    m.material=material
    meshes.push(m)
  })
  const asset={...model,root,meshes,variants:[{...model.variants[0],list:meshes}],tints:[],tintSlot:0,eyes:null}
  const vertices=model.rigidStats.owners.map(row=>Array.from(row))
  return {asset,lookup:{slots,colors:slots.map(slot=>palette[slot]),vertices}}
}
