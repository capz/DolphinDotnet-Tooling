import {Source} from 'three'
import {attrName,topology} from './uv.js'
import {correctSeams} from './seams.js'
import {FeatherMap} from './feather.js'

export function canFix(texture,uv,mesh,slot='map') {
  if(slot!=='map'&&slot!=='emissiveMap')return false
  if(!texture?.image||!uv||mesh.geometry.attributes[attrName(texture.channel)]!==uv)return false
  const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material]
  return materials.some(m=>m[slot]===texture)&&texture.image.width*texture.image.height<=16777216
}

// Recover the starting UVs on the current index buffer. Any copies made
// for unselected neighbors already have their original coordinates.
export function blendBoundary(pixels,basis) {
  const {mesh,uv,sourceTexture:texture,sourceMaterial:material,polygons,base,ids,slot}=basis
  const {width,height}=pixels
  const target={geometry:mesh.geometry,material}
  const graph=topology(target.geometry,uv)
  const map=new FeatherMap(graph,uv,texture.flipY,width,height)
  const before=uv.clone()
  ids.forEach((id,i)=>before.setXY(id,base[2*i],base[2*i+1]))
  const radius=Math.min(24,Math.max(4,Math.round(Math.min(width,height)/32)))
  return correctSeams(pixels,pixels,[target],texture,{mesh:target,uv,graph},{map,before,polygons,radius,slot})
}

// Work from this selection's clean texture each time, so moving the UVs
// repeatedly does not leave trails. Only detach the selected mesh's map.
function correctedMaterial(basis) {
  const {sourceTexture:source,sourceMaterial:original,slot,ids,uv,base}=basis
  const unchanged=ids.every((id,i)=>uv.getX(id)===base[2*i]&&uv.getY(id)===base[2*i+1])
  if(unchanged)return {material:original,texture:source,count:0}
  const {width,height}=source.image
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(source.image,0,0)
  const pixels=ctx.getImageData(0,0,width,height)
  const count=blendBoundary(pixels,basis)
  if(count===null)throw Error('Use an untransformed texture with UVs inside 0–1.')
  if(!count)return {material:original,texture:source,count}
  ctx.putImageData(pixels,0,0)
  const texture=source.clone()
  texture.source=new Source(canvas)
  texture.needsUpdate=true
  function replace(mat){
    if(mat[slot]!==source)return mat
    const copy=mat.clone()
    copy[slot]=texture
    return copy
  }
  return {material:Array.isArray(original)?original.map(replace):replace(original),texture,count}
}

// Numeric edits have not had a drag preview. Resolve the final UVs once
// before computing the correction, and replay the captured result on redo.
export function withSeamFix(command,notify) {
  const basis=command.basis
  const {mesh,texture,sourceTexture,uv}=basis
  if(!canFix(texture,uv,mesh,basis.slot))return command
  const material=mesh.material
  command.redo()
  let result
  try{
    result=correctedMaterial(basis)
    notify('Auto-fix · '+result.count+' UV edge pair'+(result.count===1?'':'s')+' corrected')
  }catch(error){
    notify('UVs edited · Auto-fix skipped. '+error.message)
    result={material:basis.sourceMaterial,texture:sourceTexture}
  }
  return {
    undo(){command.undo();mesh.material=material;basis.texture=texture},
    redo(){command.redo();mesh.material=result.material;basis.texture=result.texture}
  }
}
