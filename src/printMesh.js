import * as T from 'three'
import {zipSync,strToU8} from 'fflate'

// Printing always works on an independent, static snapshot of the selected LOD.
// The imported geometry, UVs, rig, materials and game-export data are never edited.
export function snapshotPrintMesh(asset,index){
  asset.root.updateMatrixWorld(true)
  const materials=[],materialIds=new Map(),point=new T.Vector3(),parts=[]
  function materialId(material){
    if(!materialIds.has(material)){
      materialIds.set(material,materials.length)
      materials.push({name:material?.name||'Material '+(materials.length+1),color:'#'+(material?.color?.getHexString(T.SRGBColorSpace)??'b6b6b6')})
    }
    return materialIds.get(material)
  }
  for(const mesh of asset.variants[index].list){
    const g=mesh.geometry,p=g.attributes.position
    if(!p)continue
    const vertices=[],faces=[],mats=Array.isArray(mesh.material)?mesh.material:[mesh.material]
    for(let i=0;i<p.count;i++){
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld)
      if(![point.x,point.y,point.z].every(Number.isFinite))throw Error('The model contains non-finite vertex positions.')
      vertices.push([point.x,point.y,point.z])
    }
    const count=g.index?.count??p.count,start=Math.max(0,g.drawRange.start),end=Math.min(count,start+g.drawRange.count)
    if(start%3||end%3)throw Error('Printing requires triangle geometry.')
    const groups=g.groups.length?g.groups:[{start:0,count,materialIndex:0}]
    const flip=mesh.matrixWorld.determinant()<0
    for(const group of groups){
      if(group.start%3||group.count%3)throw Error('Printing requires triangle-aligned material groups.')
      for(let i=Math.max(start,group.start);i+2<Math.min(end,group.start+group.count);i+=3){
        const ids=[i,i+1,i+2].map(n=>g.index?g.index.getX(n):n)
        if(ids.some(n=>!Number.isInteger(n)||n<0||n>=p.count))throw Error('The model has invalid triangle indices.')
        if(flip)[ids[1],ids[2]]=[ids[2],ids[1]]
        faces.push([...ids,materialId(mats[group.materialIndex]??mats[0])])
      }
    }
    if(faces.length)parts.push({name:mesh.name||'Part '+(parts.length+1),vertices,faces})
  }
  if(!parts.length)throw Error('No printable triangle meshes found.')
  return {parts:parts.map(compactPart),materials}
}

const edgeKey=(a,b)=>a<b?a+':'+b:b+':'+a
const faceKey=(a,b,c)=>[a,b,c].sort((x,y)=>x-y).join(':')
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0)
const distance=(a,b)=>Math.hypot(...sub(a,b))
function boundsOf(vertices){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(const v of vertices)for(let i=0;i<3;i++){min[i]=Math.min(min[i],v[i]);max[i]=Math.max(max[i],v[i])}
  return {min,max,size:sub(max,min)}
}
function* usedVertices(draft){
  for(const part of draft.parts)for(const face of part.faces)for(let i=0;i<3;i++)yield part.vertices[face[i]]
}
export function printDimensions(draft,height){
  const bounds=boundsOf(usedVertices(draft))
  const valid=Number.isFinite(height)&&height>0&&bounds.size[1]>0&&bounds.size.every(Number.isFinite)
  const scale=valid?height/bounds.size[1]:0
  return {...bounds,scale,width:bounds.size[0]*scale,depth:bounds.size[2]*scale,height:bounds.size[1]*scale,valid}
}
function canonical(part,epsilon){
  const map=new Map(),vertices=[],ids=[]
  for(const v of part.vertices){
    const key=v.map(n=>Math.round(n/epsilon)).join(':')
    if(!map.has(key)){map.set(key,vertices.length);vertices.push(v)}
    ids.push(map.get(key))
  }
  return {vertices,ids}
}
function topology(part,epsilon){
  const {vertices,ids}=canonical(part,epsilon),edges=new Map(),duplicate=[],degenerate=[],seen=new Set(),mapped=[]
  for(let i=0;i<part.faces.length;i++){
    const [a,b,c,m]=part.faces[i],f=[ids[a],ids[b],ids[c],m]
    mapped.push(f)
    const [u,v,w]=f
    if(u===v||v===w||u===w||Math.hypot(...cross(sub(vertices[v],vertices[u]),sub(vertices[w],vertices[u])))<=epsilon*epsilon){
      degenerate.push(i);continue
    }
    const key=faceKey(u,v,w)
    if(seen.has(key))duplicate.push(i)
    seen.add(key)
    for(const [a,b] of [[u,v],[v,w],[w,u]]){
      const key=edgeKey(a,b),list=edges.get(key)??[]
      list.push({face:i,a,b});edges.set(key,list)
    }
  }
  const neighbors=Array.from({length:part.faces.length},()=>[])
  const open=[],nonManifold=[],winding=[]
  for(const list of edges.values()){
    if(list.length===1)open.push(list[0])
    if(list.length>2)nonManifold.push(list[0])
    if(list.length===2&&list[0].a===list[1].a)winding.push(list[0])
    for(let j=1;j<list.length;j++){
      const a=list[0],b=list[j],flip=a.a===b.a
      neighbors[a.face].push([b.face,flip]);neighbors[b.face].push([a.face,flip])
    }
  }
  const skipped=new Set(degenerate),visited=new Set(),shells=[]
  for(let i=0;i<mapped.length;i++){
    if(visited.has(i)||skipped.has(i))continue
    const faces=[],queue=[i],flips=new Map([[i,false]])
    let conflict=false
    visited.add(i)
    for(let j=0;j<queue.length;j++){
      const f=queue[j];faces.push(f)
      for(const [next,reverse] of neighbors[f]){
        const flip=flips.get(f)!==reverse
        if(flips.has(next)){if(flips.get(next)!==flip)conflict=true;continue}
        flips.set(next,flip);visited.add(next);queue.push(next)
      }
    }
    shells.push({faces,flips,conflict})
  }
  return {vertices,ids,mapped,edges,open,nonManifold,winding,duplicate,degenerate,shells}
}
const edgeLines=(t,list)=>list.flatMap(({a,b})=>[t.vertices[a],t.vertices[b]])
const faceLines=(t,faces)=>faces.slice(0,3333).flatMap(i=>{
  const [a,b,c]=t.mapped[i];return [[a,b],[b,c],[c,a]].flatMap(([u,v])=>[t.vertices[u],t.vertices[v]])
})
function appendLines(destination,source){
  // Keep the viewport responsive on dense meshes; issue counts are never capped.
  for(let i=0;i<source.length&&destination.length<20000;i++)destination.push(source[i])
}
function signedVolume(part,faces){
  const origin=part.vertices[part.faces[faces[0]][0]]
  let volume=0
  for(const i of faces){
    const [a,b,c]=part.faces[i].slice(0,3).map(n=>sub(part.vertices[n],origin))
    volume+=dot(a,cross(b,c))
  }
  return volume/6
}
function* shellVertices(t,shell){
  for(const i of shell.faces)for(let j=0;j<3;j++)yield t.vertices[t.mapped[i][j]]
}
export function diagnosePrint(draft,{height=120,nozzle=.4}={}){
  const dimensions=printDimensions(draft,height)
  const epsilon=dimensions.scale?Math.max(1e-10,.001/dimensions.scale):1e-8
  const counts={open:0,nonManifold:0,winding:0,inward:0,zeroVolume:0,degenerate:0,duplicate:0,thin:0,shells:0}
  const lines=Object.fromEntries(Object.keys(counts).map(key=>[key,[]]))
  if(!dimensions.valid)return {dimensions,counts,lines,blocking:true}
  for(const part of draft.parts){
    const t=topology(part,epsilon)
    for(const key of ['open','nonManifold','winding']){
      counts[key]+=t[key].length;appendLines(lines[key],edgeLines(t,t[key].slice(0,10000)))
    }
    for(const key of ['degenerate','duplicate']){
      counts[key]+=t[key].length;appendLines(lines[key],faceLines(t,t[key]))
    }
    counts.shells+=t.shells.length
    const boundary=new Set([...t.edges.values()].filter(e=>e.length!==2).flatMap(e=>e.map(x=>x.face)))
    // This is a conservative envelope screening of whole connected shells,
    // not a local thickness measurement or an overhang/slicing simulation.
    for(const shell of t.shells){
      const box=boundsOf(shellVertices(t,shell))
      if(!shell.conflict&&!shell.faces.some(i=>boundary.has(i)||shell.flips.get(i))){
        const volume=signedVolume(part,shell.faces)
        if(Math.abs(volume)<=epsilon**3){
          counts.zeroVolume++;appendLines(lines.zeroVolume,faceLines(t,shell.faces))
        }else if(volume<0){
          counts.inward++;appendLines(lines.inward,faceLines(t,shell.faces))
        }
      }
      if(Math.min(...box.size)*dimensions.scale<nozzle){
        counts.thin++
        appendLines(lines.thin,faceLines(t,shell.faces))
      }
    }
  }
  const blocking=['open','nonManifold','winding','inward','zeroVolume','degenerate','duplicate'].some(key=>counts[key]>0)
  return {dimensions,counts,lines,blocking}
}

function consistentWinding(part,epsilon){
  const t=topology(part,epsilon),faces=part.faces.map(f=>[...f])
  const boundary=new Set([...t.edges.values()].filter(e=>e.length!==2).flatMap(e=>e.map(x=>x.face)))
  const nonManifold=new Set([...t.edges.values()].filter(e=>e.length>2).flatMap(e=>e.map(x=>x.face)))
  for(const shell of t.shells){
    if(shell.conflict||shell.faces.some(i=>nonManifold.has(i)))continue
    const closed=!shell.faces.some(i=>boundary.has(i))
    for(const i of shell.faces){
      if(shell.flips.get(i))[faces[i][1],faces[i][2]]=[faces[i][2],faces[i][1]]
    }
    if(closed&&signedVolume({...part,faces},shell.faces)<0)for(const i of shell.faces)[faces[i][1],faces[i][2]]=[faces[i][2],faces[i][1]]
  }
  return {...part,faces}
}
function closePlanarHoles(part,epsilon,maxDiameter){
  const t=topology(part,epsilon),out=new Map(),incoming=new Map()
  for(const e of t.open){
    out.set(e.a,[...(out.get(e.a)??[]),e])
    incoming.set(e.b,(incoming.get(e.b)??0)+1)
  }
  const representative=new Map()
  t.ids.forEach((id,i)=>{if(!representative.has(id))representative.set(id,i)})
  const visited=new Set(),vertices=[...part.vertices],faces=part.faces.map(f=>[...f])
  for(const first of t.open){
    if(visited.has(first))continue
    const loop=[],edges=[]
    let e=first
    while(e&&!visited.has(e)&&loop.length<=64){
      visited.add(e);loop.push(e.a);edges.push(e)
      e=out.get(e.b)?.length===1&&incoming.get(e.b)===1?out.get(e.b)[0]:null
    }
    if(e!==first||loop.length<3||loop.length>64||new Set(loop).size!==loop.length)continue
    const pts=loop.map(i=>t.vertices[i]),box=boundsOf(pts)
    if(Math.hypot(...box.size)>maxDiameter)continue
    const center=pts[0].map((_,i)=>pts.reduce((s,p)=>s+p[i],0)/pts.length)
    const n=[0,0,0]
    for(let i=0;i<pts.length;i++){
      const q=cross(sub(pts[i],center),sub(pts[(i+1)%pts.length],center))
      for(let j=0;j<3;j++)n[j]+=q[j]
    }
    const len=Math.hypot(...n)
    if(len<=epsilon*epsilon)continue
    const normal=n.map(v=>v/len)
    if(pts.some(v=>Math.abs(dot(sub(v,center),normal))>epsilon*5))continue
    // Only cap convex loops. A fan over concave or nonplanar holes can
    // overlap geometry; those holes require manual modeling instead.
    if(pts.some((v,i)=>dot(cross(sub(pts[(i+1)%pts.length],v),sub(center,v)),normal)<=epsilon*epsilon))continue
    const id=vertices.length;vertices.push(center)
    for(const edge of edges)faces.push([representative.get(edge.b),representative.get(edge.a),id,t.mapped[edge.face][3]])
  }
  return {...part,vertices,faces}
}
function compactPart(part){
  const vertices=[],ids=new Map()
  const faces=part.faces.map(([a,b,c,m])=>[...[a,b,c].map(i=>{
    if(!ids.has(i)){ids.set(i,vertices.length);vertices.push(part.vertices[i])}
    return ids.get(i)
  }),m])
  return {...part,vertices,faces}
}
export function repairPrint(draft,options,settings){
  const {scale}=printDimensions(draft,settings.height)
  if(!scale)throw Error('Choose a valid physical height first.')
  const epsilon=Math.max(1e-10,.001/scale)
  const parts=draft.parts.map(original=>{
    let part=original
    if(options.weld){
      const {vertices,ids}=canonical(part,epsilon)
      part={...part,vertices,faces:part.faces.map(([a,b,c,m])=>[ids[a],ids[b],ids[c],m])}
    }
    if(options.clean){
      const t=topology(part,epsilon),remove=new Set([...t.degenerate,...t.duplicate])
      part={...part,faces:part.faces.filter((_,i)=>!remove.has(i))}
    }
    if(options.winding)part=consistentWinding(part,epsilon)
    if(options.holes)part=closePlanarHoles(part,epsilon,10/scale)
    return compactPart(part)
  }).filter(p=>p.faces.length)
  if(!parts.length)throw Error('The selected repairs would remove every triangle.')
  return {...draft,parts}
}

// Coordinate conversion preserves handedness (Y-up source to Z-up print)
// and translates the lowest point to the bed, with X/Y centered.
function printTransform(draft,height){
  const d=printDimensions(draft,height)
  if(!d.valid)throw Error('The model must have finite, non-zero height.')
  const cx=(d.min[0]+d.max[0])/2,cz=(d.min[2]+d.max[2])/2
  return v=>[(v[0]-cx)*d.scale,-(v[2]-cz)*d.scale,(v[1]-d.min[1])*d.scale]
}
export function exportPrintStl(draft,height){
  const transform=printTransform(draft,height),count=draft.parts.reduce((n,p)=>n+p.faces.length,0)
  const buffer=new ArrayBuffer(84+50*count),bytes=new DataView(buffer)
  bytes.setUint32(80,count,true)
  let offset=84
  for(const part of draft.parts)for(const [a,b,c] of part.faces){
    const pts=[a,b,c].map(i=>transform(part.vertices[i])),normal=cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])),len=Math.hypot(...normal)
    if(!len)throw Error('Remove degenerate triangles before export.')
    for(const value of [...normal.map(v=>v/len),...pts.flat()]){
      bytes.setFloat32(offset,value,true);offset+=4
    }
    offset+=2
  }
  return new Uint8Array(buffer)
}
const xml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))
export function exportPrint3mf(draft,height){
  const transform=printTransform(draft,height),resources=[],items=[],colors=[],colorIds=new Map()
  const epsilon=Math.max(1e-10,.001/printDimensions(draft,height).scale)
  const matIds=draft.materials.map(m=>{
    const color=/^#[0-9a-f]{6}$/i.test(m.color)?m.color.toUpperCase():'#B6B6B6'
    if(!colorIds.has(color)){colorIds.set(color,colors.length);colors.push({...m,color})}
    return colorIds.get(color)
  })
  resources.push('<basematerials id="1">'+colors.map(m=>'<base name="'+xml(m.name)+'" displaycolor="'+m.color+'FF"/>').join('')+'</basematerials>')
  draft.parts.forEach((source,i)=>{
    // UV/material seams frequently duplicate position vertices. Write an
    // indexed geometric mesh rather than disconnected coincident triangles.
    const {vertices:unique,ids}=canonical(source,epsilon)
    const part=compactPart({...source,vertices:unique,faces:source.faces.map(([a,b,c,m])=>[ids[a],ids[b],ids[c],m])})
    const id=i+2,vertices=part.vertices.map(v=>{
      const [x,y,z]=transform(v);return '<vertex x="'+x+'" y="'+y+'" z="'+z+'"/>'
    }).join('')
    const triangles=part.faces.map(([a,b,c,m])=>'<triangle v1="'+a+'" v2="'+b+'" v3="'+c+'" pid="1" p1="'+matIds[m]+'"/>').join('')
    resources.push('<object id="'+id+'" name="'+xml(part.name)+'" type="model"><mesh><vertices>'+vertices+'</vertices><triangles>'+triangles+'</triangles></mesh></object>')
    items.push('<item objectid="'+id+'"/>')
  })
  const model='<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>'+resources.join('')+'</resources><build>'+items.join('')+'</build></model>'
  const types='<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
  const rels='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
  return zipSync({'[Content_Types].xml':strToU8(types),'_rels/.rels':strToU8(rels),'3D/3dmodel.model':strToU8(model)})
}
