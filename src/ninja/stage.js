import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// GX provides independent indices for each attribute. Reuse an SDK vertex
// only if every component matches, including UV seams and vertex colors.
function weld(g){
  const attributes=Object.entries(g.attributes)
  const ids=new Map(),vertices=[],indices=[]
  const remap=new Map()
  for(const src of g.index.array){
    if(!remap.has(src)){
      let key=''
      for(const [,a] of attributes){
        const p=src*a.itemSize
        for(let i=p;i<p+a.itemSize;i++)key+=a.array[i]+','
      }
      if(!ids.has(key)){
        ids.set(key,vertices.length)
        vertices.push(src)
      }
      remap.set(src,ids.get(key))
    }
    indices.push(remap.get(src))
  }
  if(vertices.length===g.attributes.position.count)return g
  const result=new T.BufferGeometry()
  for(const [name,a] of attributes){
    const out=new T.BufferAttribute(new a.array.constructor(vertices.length*a.itemSize),a.itemSize,a.normalized)
    vertices.forEach((v,i)=>out.copyAt(i,a,v))
    result.setAttribute(name,out)
  }
  return result.setIndex(indices)
}

// Compact the SDK export clone only. Keep the editable section trees,
// and leave animated targets, attachments and rig corrections intact.
export function compactStage(root,clips){
  if(!root.children.some(n=>n.userData.ninjaSection))return
  root.updateMatrixWorld(true)
  const keep=new Set(clips.flatMap(c=>c.tracks.map(t=>t.name.split('.')[0])))
  root.traverse(n=>{
    if(n.isSkinnedMesh)for(const bone of n.skeleton.bones)keep.add(bone.name)
  })
  const batches=new Map(),inverse=root.matrixWorld.clone().invert()
  for(const section of root.children.slice()){
    if(!section.userData.ninjaSection||keep.has(section.name))continue
    for(const obj of section.children.slice()){
      let movable=false
      obj.traverse(n=>{
        if(keep.has(n.name)||n.isSkinnedMesh||Array.isArray(n.material))movable=true
        if(n.isMesh&&(!n.geometry.index||n.geometry.morphAttributes.position))movable=true
      })
      if(movable){
        // Placements have an identity wrapper. The section carries the
        // transform, and motion tracks target nodes within the placement.
        if(!keep.has(obj.name)&&obj.matrix.equals(new T.Matrix4())){
          section.add(...obj.children.slice())
          section.remove(obj)
        }
        continue
      }
      obj.traverseVisible(n=>{
        if(!n.isMesh)return
        const transform=new T.Matrix4().multiplyMatrices(inverse,n.matrixWorld)
        const g=n.geometry.clone().applyMatrix4(transform)
        if(transform.determinant()<0){
          const a=g.index.array
          for(let i=0;i<a.length;i+=3)[a[i+1],a[i+2]]=[a[i+2],a[i+1]]
        }
        // Keep order-dependent surfaces separate. Preserve edited material
        // channels as well as the original diffuse texture.
        const m=n.material
        const key=JSON.stringify([Object.keys(g.attributes).sort(),m.map?.uuid,
          m.color.toArray(),m.side,m.opacity,m.alphaTest,m.transparent,m.vertexColors,
          m.roughness,m.metalness,m.emissive?.toArray(),m.emissiveIntensity,
          m.transparent||m.normalMap||m.aoMap||m.alphaMap||m.emissiveMap||
            m.roughnessMap||m.metalnessMap?n.uuid:null])
        const groups=batches.get(key)||[]
        let group=groups.at(-1)
        if(!group||group.size+g.attributes.position.count>65535){
          group={size:0,geometry:[],material:m}
          groups.push(group)
        }
        group.size+=g.attributes.position.count
        group.geometry.push(g)
        batches.set(key,groups)
      })
      section.remove(obj)
    }
    if(!section.children.length)root.remove(section)
  }
  let i=0
  for(const groups of batches.values())for(const batch of groups){
    const combined=mergeGeometries(batch.geometry,false)
    if(!combined)throw Error('Stage geometry could not be combined.')
    const mesh=new T.Mesh(combined,batch.material)
    mesh.name='Static_'+i++
    root.add(mesh)
  }
  root.traverse(n=>{
    if(n.isMesh&&!n.isSkinnedMesh&&n.geometry.index&&!n.geometry.morphAttributes.position)
      n.geometry=weld(n.geometry)
  })
}
