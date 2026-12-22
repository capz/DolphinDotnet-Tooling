import {BufferAttribute} from 'three'

// GLTFLoader normalizes WEIGHTS_0 in place, independently of the other sets.
// Snapshot it before any mesh (including one sharing the accessor) is built.
const additional=/^(?:joints|weights)_[1-9]\d*$/i
export function preserveSkinWeights(parser){
  const originals=new WeakMap()
  return {
    name:'TexelDolphinSkinWeights',
    async beforeRoot(){
      const ids=new Set()
      for(const mesh of parser.json.meshes??[])for(const {attributes} of mesh.primitives){
        if(attributes.WEIGHTS_0!=null&&Object.keys(attributes).some(k=>additional.test(k)))
          ids.add(attributes.WEIGHTS_0)
      }
      await Promise.all([...ids].map(async id=>{
        const weight=await parser.getDependency('accessor',id)
        originals.set(weight,weight.clone())
      }))
    },
    afterRoot({scene}){
      scene.traverse(mesh=>{
        if(!mesh.isSkinnedMesh)return
        const g=mesh.geometry,a=g.attributes
        if(!Object.keys(a).some(k=>additional.test(k))||a.weights_0)return
        // Geometry attributes survive UV corner splits and optimizer remaps.
        // Keep the entire authored rig alongside the four-slot display rig.
        if(a.skinIndex)g.setAttribute('joints_0',a.skinIndex)
        g.setAttribute('weights_0',originals.get(a.skinWeight))
        // A secondary accessor can also be the primary on another primitive.
        for(const [key,attr] of Object.entries(a)){
          if(key.startsWith('weights_')&&originals.has(attr))g.setAttribute(key,originals.get(attr))
        }
      })
    }
  }
}

// Mesh-local metadata follows geometry clones and corner copies via userData.
// A symbol keeps the diagnostic out of GLB extras and project data.
const reduction=Symbol('skin reduction')
const skinSet=/^(?:joints|weights)_(\d+)$/

export function reduceWeights(attributes,count,boneCount){
  const ids=new Set()
  for(const name of Object.keys(attributes)){
    const match=skinSet.exec(name)
    if(match)ids.add(Number(match[1]))
  }
  const sets=[...ids].sort((a,b)=>a-b).map(i=>{
    const joints=attributes['joints_'+i],weights=attributes['weights_'+i]
    if(!joints||!weights)throw Error('Missing JOINTS_'+i+' or WEIGHTS_'+i+'.')
    if([joints,weights].some(a=>a.itemSize!==4||a.count!==count)||joints.normalized)
      throw Error('Invalid JOINTS_'+i+' or WEIGHTS_'+i+' shape or encoding.')
    return {joints,weights}
  })
  const indices=new Uint16Array(count*4),values=new Float32Array(count*4)
  let maxDropped=0
  const combined=new Map()
  for(let v=0;v<count;v++){
    combined.clear()
    let total=0
    for(const {joints,weights} of sets)for(let k=0;k<4;k++){
      const weight=weights.getComponent(v,k)
      if(weight===0)continue
      if(!Number.isFinite(weight)||weight<0)throw Error('Invalid weight at vertex '+v+'.')
      const joint=joints.getComponent(v,k)
      if(!Number.isInteger(joint)||joint<0||joint>=boneCount||joint>65535)
        throw Error('Invalid joint at vertex '+v+'.')
      combined.set(joint,(combined.get(joint)??0)+weight)
      total+=weight
    }
    if(!total)throw Error('Vertex '+v+' has no positive skin weights.')
    // Stable sort breaks ties in source order, as in AnimalTown's importer.
    const best=[...combined].sort((a,b)=>b[1]-a[1]).slice(0,4)
    const kept=best.reduce((sum,[,weight])=>sum+weight,0)
    if(combined.size>4)maxDropped=Math.max(maxDropped,(total-kept)/total)
    for(let i=0;i<best.length;i++){
      indices[v*4+i]=best[i][0]
      values[v*4+i]=best[i][1]/kept
    }
  }
  return {indices:new BufferAttribute(indices,4),weights:new BufferAttribute(values,4),maxDropped}
}

export function previewSkin(mesh){
  const g=mesh.geometry
  if(!mesh.isSkinnedMesh||!g.hasAttribute('weights_0'))return
  // A malformed LOD must not prevent the others from opening or exporting.
  let result
  try{
    result=reduceWeights(g.attributes,g.attributes.position.count,mesh.skeleton.bones.length)
  }catch(e){
    g.userData={...g.userData,[reduction]:{error:e.message}}
    return
  }
  g.setAttribute('skinIndex',result.indices)
  g.setAttribute('skinWeight',result.weights)
  g.userData={...g.userData,[reduction]:{maxDropped:result.maxDropped}}
}

export function exportSkin(mesh,game){
  const g=mesh.geometry,info=g.userData[reduction]
  if(!info)return
  if(game&&info.error)throw Error(mesh.name+': '+info.error)
  const copy=mesh.geometry=g.clone()
  if(!game){
    copy.setAttribute('skinIndex',copy.attributes.joints_0)
    copy.setAttribute('skinWeight',copy.attributes.weights_0)
  }
  for(const key of Object.keys(copy.attributes)){
    if(game?skinSet.test(key):key==='joints_0'||key==='weights_0')copy.deleteAttribute(key)
  }
  return info.maxDropped
}
