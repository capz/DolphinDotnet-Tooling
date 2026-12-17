import {BufferAttribute,BufferGeometry} from 'three'
import {IslandTransform} from './uv.js'

// Preserve the raw integer components of normalized attributes, including
// interleaved colors, skin indices, extra UV channels and morph targets.
function extend(attribute, copies) {
  const {itemSize:size,count,array}=attribute
  const data=new array.constructor((count+copies.length)*size)
  if(attribute.isInterleavedBufferAttribute){
    for(let i=0;i<count;i++){
      const offset=i*attribute.data.stride+attribute.offset
      data.set(array.subarray(offset,offset+size),i*size)
    }
  }else data.set(array)
  copies.forEach((id,i)=>data.copyWithin((count+i)*size,id*size,(id+1)*size))
  const result=new BufferAttribute(data,size,attribute.normalized)
  result.name=attribute.name
  if(attribute.gpuType!==undefined)result.gpuType=attribute.gpuType
  if(attribute.isFloat16BufferAttribute)result.isFloat16BufferAttribute=true
  return result
}

// Leave selected indices stable for the transform, raycaster and any
// subsequent Shift picks. Only neighbors sharing a corner need a copy.
export function separateCorners(geometry,polygons,ids) {
  const {index,attributes}=geometry
  if(!index)return geometry
  const count=attributes.position.count
  const copies=new Map()
  const indices=new Array(index.count)
  for(let i=0;i<index.count;i++){
    const id=index.getX(i)
    if(ids.has(id)&&!polygons.has(Math.floor(i/3))){
      if(!copies.has(id))copies.set(id,count+copies.size)
      indices[i]=copies.get(id)
    }else indices[i]=id
  }
  if(!copies.size)return geometry
  const split=new BufferGeometry()
  const extra=[...copies.keys()]
  split.setIndex(indices)
  for(const [name,a] of Object.entries(attributes))split.setAttribute(name,extend(a,extra))
  for(const [name,targets] of Object.entries(geometry.morphAttributes)){
    split.morphAttributes[name]=targets.map(a=>extend(a,extra))
  }
  split.morphTargetsRelative=geometry.morphTargetsRelative
  for(const g of geometry.groups)split.addGroup(g.start,g.count,g.materialIndex)
  split.setDrawRange(geometry.drawRange.start,geometry.drawRange.count)
  split.name=geometry.name
  split.userData=geometry.userData
  return split
}

export function polygonSelection(graph,polygons) {
  const ids=new Set()
  for(const face of polygons)for(const id of graph.faces[face])ids.add(id)
  return {ids,polygons,edge:[]}
}

// A click is read-only. Split lazily on the first actual transform. Going
// back to the starting pose (including Escape and undo) restores the index
// and every original attribute, so repeated edits do not grow the mesh.
export class PolygonTransform extends IslandTransform {
  constructor(mesh,uv,selection,texture) {
    super(uv,selection.ids,texture?.image?.width||1024,texture?.image?.height||1024,texture?.flipY)
    this.mesh=mesh
    this.texture=texture
    this.sourceTexture=texture
    this.sourceMaterial=mesh.material
    this.original=mesh.geometry
    this.channel=Object.keys(this.original.attributes).find(key=>this.original.attributes[key]===uv)
    this.polygons=selection.polygons
  }
  apply(pose) {
    const home=pose.du===0&&pose.dv===0&&pose.angle===0&&pose.scale===1
    if(!home&&!this.split){
      this.split=separateCorners(this.original,this.polygons,new Set(this.ids))
    }
    const geometry=home?this.original:this.split
    this.mesh.geometry=geometry
    this.uv=geometry.attributes[this.channel]
    if(home&&this.split!==this.original){
      this.pose=pose
      this.version=this.uv.version
    }else super.apply(pose)
  }
  command(before,after) {
    return {...super.command(before,after),polygon:this}
  }
}
