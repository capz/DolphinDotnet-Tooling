import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {attrName,topology,dilate} from './uv.js'
import {copyCorners} from './polygon.js'
import {correctSeams} from './seams.js'
import {packAtlas,consolidate,preset} from './packing.js'

const slots=['map','emissiveMap','normalMap','aoMap','metalnessMap','roughnessMap','alphaMap']
const materials=m=>Array.isArray(m.material)?m.material:[m.material]
const meshes=root=>{
  const list=[]
  root.traverse(o=>{if(o.isMesh)list.push(o)})
  return list
}
const textures=m=>materials(m).flatMap(mat=>slots.map(k=>mat[k]).filter(t=>t?.image))
const area=t=>t.image.width*t.image.height
const coord=(v,n)=>Math.max(0,Math.min(n,v*n))
const archive=new WeakMap()

// Keep a reusable master only while the result is still the exact asset we
// applied. New texture edits and UV changes must win over the saved recipe.
function fingerprint(asset){
  return asset.meshes.flatMap(m=>[m.geometry,m.material,...Object.entries(m.geometry.attributes)
    .filter(([name])=>/^uv\d*$/.test(name)).map(([,uv])=>uv.version),...textures(m)])
}
export function remember(output,session,config,view,edited=false){
  const weights=session.levels.map(parts=>parts.map(p=>p.weights.slice()))
  const order=session.levels.map((parts,i)=>parts.map(p=>session.display.variants[i].list.indexOf(p.mesh)))
  archive.set(output,{source:session.source,config,weights,order,view,stamp:edited?null:fingerprint(output)})
}

export function appliedOptimization(asset){
  const saved=archive.get(asset)
  if(!saved)return null
  const stamp=fingerprint(asset)
  const current=saved.stamp?.length===stamp.length&&stamp.every((v,i)=>v===saved.stamp[i])
  return {...saved,edited:!current}
}

function materialFaces(mesh,count){
  const indices=new Int32Array(count)
  if(Array.isArray(mesh.material)){
    indices.fill(-1)
    for(const g of mesh.geometry.groups)indices.fill(g.materialIndex,g.start/3,(g.start+g.count)/3)
  }
  return indices
}

function part(mesh,prev,graphs){
  const geo=mesh.geometry
  const count=(geo.index||geo.attributes.position).count/3
  const indices=materialFaces(mesh,count)
  const stack=materials(mesh).map(m=>{
    const byChannel=new Map()
    for(const slot of slots){
      const texture=m[slot]
      if(!texture?.image)continue
      const name=attrName(texture.channel)
      if(!byChannel.has(name))byChannel.set(name,[])
      byChannel.get(name).push({texture,slot})
    }
    return byChannel
  })
  function graph(name){
    if(!graphs.has(name)){
      const uv=geo.attributes[name]
      if(!uv)throw Error(mesh.name+' needs '+name.toUpperCase()+' for its textures.')
      graphs.set(name,topology(geo,uv))
    }
    return graphs.get(name)
  }
  const weights=prev?prev.slice():new Uint8Array(count).fill(2)
  const channel=fi=>stack[indices[fi]]?.keys().next().value
  return {mesh,indices,stack,weights,graph,channel}
}

export function optimizerSession(asset){
  const recipe=appliedOptimization(asset)
  const source=recipe&&!recipe.edited?recipe.source:asset
  const single=source.variants.length===1
  const variants=single?Array.from({length:4},(_,i)=>({...source.variants[0],id:i,label:'LOD '+i})):source.variants
  const graphs=new Map()
  const levels=variants.map((v,i)=>v.list.flatMap((m,position)=>{
    if(!textures(m).length)return []
    if(!graphs.has(m))graphs.set(m,new Map())
    // UV splits and image edits keep face order. Match by mesh position
    // even if a previously untextured mesh just gained a color map.
    const j=recipe?.order[i].indexOf(position)
    return [part(m,recipe?.weights[i][j],graphs.get(m))]
  }))
  const unique=new Map()
  for(const m of source.meshes)for(const t of textures(m))unique.set(t.source,area(t))
  const config=recipe?.config||{sizes:variants.map((_,i)=>preset(i)),minimum:8,fix:true}
  return {source,display:{...source,variants,rig:asset.rig,gx:asset.gx,eyes:asset.eyes,tints:asset.tints,tintSlot:asset.tintSlot},levels,config,single,view:recipe?.view,
    pixels:new Map(),before:[...unique.values()].reduce((a,b)=>a+b,0)*4}
}

// Source nodes shared across LODs need an independent geometry and material
// binding for each atlas. Keep the parent transform, hierarchy and skeleton.
export function destination(session){
  const {source,display}=session
  const root=clone(source.root)
  const nodes=meshes(root)
  const mapping=new Map(source.meshes.map((m,i)=>[m,nodes[i]]))
  const repeated=new Map()
  for(const v of display.variants)for(const m of v.list)repeated.set(m,(repeated.get(m)||0)+1)
  const groups=new Map()
  const variants=display.variants.map(v=>({...v,list:v.list.map(m=>{
    const base=mapping.get(m)
    if(repeated.get(m)===1)return base
    if(!groups.has(m)){
      if(!base.parent)throw Error('Open the mesh as part of a scene to generate texture levels.')
      if(base.morphTargetInfluences&&source.clips.some(c=>c.tracks.some(t=>t.name.startsWith(base.name+'.morphTargetInfluences'))))
        throw Error('Use authored LODs for animated morph targets.')
      const group=new T.Group()
      group.name=base.name
      group.position.copy(base.position);group.quaternion.copy(base.quaternion);group.scale.copy(base.scale)
      base.parent.add(group)
      for(const child of base.children.slice())group.add(child)
      base.removeFromParent()
      groups.set(m,group)
    }
    const child=base.clone(false)
    child.position.set(0,0,0);child.quaternion.identity();child.scale.setScalar(1)
    child.updateMatrix()
    child.name='LOD'+v.id+'_'+base.name
    if(!textures(m).length)child.geometry=base.geometry.clone()
    groups.get(m).add(child)
    return child
  })}))
  root.updateMatrixWorld(true)
  return {...source,root,variants,meshes:meshes(root),rig:display.rig,gx:display.gx,eyes:display.eyes,tints:display.tints,tintSlot:display.tintSlot}
}

function validate(t){
  if(t.matrixAutoUpdate)t.updateMatrix()
  if(!t.matrix.equals(new T.Matrix3()))throw Error('Bake texture transforms before optimizing.')
  if(t.isCompressedTexture||t.isDataTexture||!area(t))throw Error('Use a decoded PNG, JPEG or WebP texture.')
}

function collect(parts){
  const atlases=new Map()
  for(const part of parts){
    const {mesh,indices,stack,weights}=part
    for(const [mi,channels] of stack.entries())for(const [name,entries] of channels){
      for(const {texture} of entries)validate(texture)
      // Identical texture stacks share an atlas within a level. Different
      // UV channels and unrelated materials get independent layouts.
      const key=name+entries.map(({texture:t,slot})=>slot+t.uuid).join('/')
      if(!atlases.has(key)){
        const width=Math.max(...entries.map(e=>e.texture.image.width))
        const height=Math.max(...entries.map(e=>e.texture.image.height))
        atlases.set(key,{name,entries,width,height,charts:[],users:[]})
      }
      const atlas=atlases.get(key)
      const graph=part.graph(name),uv=mesh.geometry.attributes[name]
      const parent=new Int32Array(weights.length)
      for(let i=0;i<parent.length;i++)parent[i]=i
      function find(i){
        while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
        return i
      }
      for(const [a,b,joined] of graph.neighbors()){
        if(joined&&indices[a]===mi&&indices[b]===mi&&weights[a]===weights[b])parent[find(a)]=find(b)
      }
      const regions=new Map()
      for(let fi=0;fi<indices.length;fi++){
        if(indices[fi]!==mi)continue
        const id=find(fi)
        if(!regions.has(id))regions.set(id,{part,faces:[],priority:weights[fi],x:Infinity,y:Infinity,r:0,b:0})
        const chart=regions.get(id)
        chart.faces.push(fi)
        for(const v of graph.faces[fi]){
          const u=uv.getX(v),t=uv.getY(v)
          if(!(u>=-1e-6&&u<=1.000001&&t>=-1e-6&&t<=1.000001))
            throw Error(mesh.name+' uses tiled UVs. Keep UVs inside 0–1 to optimize.')
          const x=coord(u,atlas.width),y=coord(t,atlas.height)
          chart.x=Math.min(chart.x,Math.floor(x),atlas.width-1)
          chart.y=Math.min(chart.y,Math.floor(y),atlas.height-1)
          chart.r=Math.max(chart.r,Math.ceil(x))
          chart.b=Math.max(chart.b,Math.ceil(y))
        }
      }
      if(!regions.size)continue
      for(const c of regions.values()){
        c.w=Math.max(1,c.r-c.x);c.h=Math.max(1,c.b-c.y)
        atlas.charts.push(c)
      }
      atlas.users.push({part,mi})
    }
  }
  return [...atlases.values()].filter(a=>a.charts.length)
}

// Only duplicate a vertex where incident triangles actually need different
// transforms. All edited channels share the resulting index buffer.
function remap(part,layouts){
  const source=part.mesh.geometry
  const copies=[],first=[],extra=new Map(),vertices=[]
  const indices=new Array(part.weights.length*3)
  for(let f=0;f<part.weights.length;f++){
    const key=layouts.map(({regions})=>regions[f]?.id??'-').join(',')
    for(let i=3*f;i<3*f+3;i++){
      const v=source.index?source.index.getX(i):i
      let dst=v
      first[v]??=key
      if(first[v]!==key){
        const id=v+'/'+key
        if(!extra.has(id)){
          extra.set(id,source.attributes.position.count+copies.length)
          copies.push(v)
        }
        dst=extra.get(id)
      }
      indices[i]=dst
      vertices[dst]??={v,f}
    }
  }
  const geometry=copies.length?copyCorners(source,copies,indices):source.clone()
  for(const {name,regions} of layouts){
    const uv=geometry.attributes[name]
    vertices.forEach(({f},dst)=>{
      const region=regions[f]
      if(!region)return
      const {item,rect,width,height,size}=region
      const u=(coord(uv.getX(dst),width)-rect.x)/rect.w
      const v=(coord(uv.getY(dst),height)-rect.y)/rect.h
      uv.setXY(dst,(item.x+u*item.w)/size,(item.y+v*item.h)/size)
    })
  }
  return geometry
}

function canvas(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d',{willReadFrequently:true})
}

function pixels(session,t){
  if(!session.pixels.has(t.source)){
    const {width:w,height:h}=t.image
    const ctx=canvas(w,h)
    if(!ctx)throw Error('Unable to allocate the source atlas.')
    ctx.drawImage(t.image,0,0)
    const image=ctx.getImageData(0,0,w,h)
    ctx.canvas.width=0
    session.pixels.set(t.source,image)
  }
  return session.pixels.get(t.source)
}

// A shared one-pixel sample is safe only when every map in the stack is
// constant across the whole source footprint, including its alpha channel.
function solidKey(session,atlas,c){
  const colors=[]
  for(const {texture:t} of atlas.entries){
    const src=pixels(session,t),w=src.width,h=src.height
    const x=Math.floor(c.x*w/atlas.width),r=Math.ceil((c.x+c.w)*w/atlas.width)
    const top=t.flipY?atlas.height-c.y-c.h:c.y
    const y=Math.floor(top*h/atlas.height),b=Math.ceil((top+c.h)*h/atlas.height)
    const data=new Uint32Array(src.data.buffer)
    const color=data[y*w+x]
    for(let row=y;row<b;row++)for(let i=row*w+x;i<row*w+r;i++)if(data[i]!==color)return
    colors.push(color)
  }
  return colors.join(',')
}

function drawPatches(atlas,t,scale){
  const {size,items}=atlas.layout
  const ctx=canvas(size*scale,size*scale)
  ctx.scale(scale,scale)
  ctx.imageSmoothingQuality='high'
  const {width:w,height:h}=t.image
  for(const item of items){
    const g=item.group
    const sx=g.x*w/atlas.width,sy=(t.flipY?atlas.height-g.y-g.h:g.y)*h/atlas.height
    const y=t.flipY?size-item.y-item.h:item.y
    ctx.drawImage(t.image,sx,sy,g.w*w/atlas.width,g.h*h/atlas.height,item.x,y,item.w,item.h)
  }
  return ctx.getImageData(0,0,size*scale,size*scale)
}

// Canvas resampling handles the interior of a patch. At its outline a
// downsampling footprint can include unrelated paint from outside a triangle.
// Integrate only covered subpixels there, then extend the edge into gutters.
function sampleEdges(atlas,t,targets,image){
  const {size,items}=atlas.layout
  const scale=4,n=size*scale
  const ctx=canvas(n,n)
  const occupied=new Uint8Array(size*size)
  const pixels=image.data
  ctx.beginPath()
  for(const item of items)for(const chart of item.group.charts){
    const geo=targets.get(chart.part).geometry
    const uv=geo.attributes[atlas.name],index=geo.index
    for(const f of chart.faces){
      const a=index?index.getX(3*f):3*f,b=index?index.getX(3*f+1):3*f+1,c=index?index.getX(3*f+2):3*f+2
      const x=uv.getX(a)*n,y=uv.getY(a)*n
      const u=uv.getX(b)*n,v=uv.getY(b)*n,s=uv.getX(c)*n,r=uv.getY(c)*n
      ctx.moveTo(x,y)
      // Consistent winding prevents mirrored or stacked UVs cancelling out.
      if((u-x)*(r-y)>(s-x)*(v-y)){ctx.lineTo(u,v);ctx.lineTo(s,r)}
      else{ctx.lineTo(s,r);ctx.lineTo(u,v)}
      ctx.closePath()
    }
  }
  ctx.fill()
  const mask=ctx.getImageData(0,0,n,n).data
  const samples=drawPatches(atlas,t,scale).data
  for(const item of items){
    const {x,y,w,h,group}=item
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
      const dst=(t.flipY?size-1-j:j)*size+i
      if(group.flat||(group.w===w&&group.h===h)){occupied[dst]=1;continue}
      let total=0,alpha=0,red=0,green=0,blue=0
      for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
        const row=j*scale+dy,col=i*scale+dx
        const weight=mask[4*(row*n+col)+3]
        if(!weight)continue
        const k=4*((t.flipY?n-row-1:row)*n+col)
        const a=weight*samples[k+3]
        red+=a*samples[k];green+=a*samples[k+1];blue+=a*samples[k+2]
        alpha+=a;total+=weight
      }
      if(!total)continue
      occupied[dst]=1
      if(total===255*scale*scale)continue
      pixels[dst*4]=red/(alpha||1);pixels[dst*4+1]=green/(alpha||1)
      pixels[dst*4+2]=blue/(alpha||1);pixels[dst*4+3]=alpha/total
    }
  }
  dilate(pixels,occupied,size,size,2)
}

function bake(session,atlas,t,slot,targets,fix){
  const {size,pad,items}=atlas.layout
  const image=drawPatches(atlas,t,1)
  sampleEdges(atlas,t,targets,image)
  let corrected=0
  if(fix&&(slot==='map'||slot==='emissiveMap')){
    const original=new Map()
    for(const {part} of atlas.users){
      const target=targets.get(part)
      original.set(target,target.original[atlas.name])
    }
    corrected=correctSeams(pixels(session,t),image,[...original.keys()],t,null,null,{slot,original})||0
  }
  const data=new Uint32Array(image.data.buffer)
  for(const item of items){
    const {x,w,h}=item,y=t.flipY?size-item.y-h:item.y
    for(let v=-pad;v<h+pad;v++)for(let u=-pad;u<w+pad;u++){
      if(u>=0&&u<w&&v>=0&&v<h)continue
      const a=x+Math.min(w-1,Math.max(0,u)),b=y+Math.min(h-1,Math.max(0,v))
      data[(v+y)*size+u+x]=data[b*size+a]
    }
  }
  const ctx=canvas(size,size)
  ctx.putImageData(image,0,0)
  const texture=t.clone()
  texture.source=new T.Source(ctx.canvas)
  texture.anisotropy=1
  texture.needsUpdate=true
  return {texture,corrected}
}

export function optimizeLevel(session,index,config){
  const parts=session.levels[index],size=config.sizes[index]
  const atlases=collect(parts),layouts=new Map(parts.map(p=>[p,new Map()]))
  const maps=[],targets=new Map()
  let id=0,retained=1,suggested=0,corrected=0,used=0,protectedCount=0
  for(const a of atlases){
    const groups=consolidate(a.charts,c=>solidKey(session,a,c))
    const layout=a.layout=packAtlas(groups,size,config.minimum)
    used+=layout.used
    retained=Math.min(retained,layout.retained)
    suggested=Math.max(suggested,layout.suggested||0)
    for(const item of layout.items){
      if(item.group.priority===4&&!item.group.flat)protectedCount++
      id++
      for(const chart of item.group.charts){
        const channels=layouts.get(chart.part)
        if(!channels.has(a.name))channels.set(a.name,{name:a.name,regions:[]})
        const {regions}=channels.get(a.name)
        const region={id,item,rect:item.group.flat?chart:item.group,width:a.width,height:a.height,size}
        for(const fi of chart.faces)regions[fi]=region
      }
    }
  }
  for(const part of parts){
    const channels=[...layouts.get(part).values()]
    const geometry=remap(part,channels)
    const material=materials(part.mesh).map(m=>m.clone())
    const original={}
    // Preserve the expanded original UV buffer for comparing source seams.
    for(const {name} of channels){
      const before=part.mesh.geometry.attributes[name],after=geometry.attributes[name]
      if(before.count===after.count)original[name]=before
      else{
        const uv=after.clone()
        const index=part.mesh.geometry.index
        for(let i=0;i<geometry.index.count;i++){
          const v=index.getX(i)
          uv.setXY(geometry.index.getX(i),before.getX(v),before.getY(v))
        }
        original[name]=uv
      }
    }
    targets.set(part,{geometry,material:Array.isArray(part.mesh.material)?material:material[0],original})
  }
  // Compute all source comparisons before replacing any texture bindings.
  const bindings=[]
  for(const a of atlases){
    const baked=new Map()
    for(const {texture:t,slot} of a.entries){
      const key=t.source.uuid+'/'+t.flipY+'/'+t.colorSpace+'/'+(slot==='map'||slot==='emissiveMap'?slot:'data')
      if(!baked.has(key)){
        const result=bake(session,a,t,slot,targets,config.fix)
        corrected+=result.corrected
        baked.set(key,result.texture)
        maps.push({slot,texture:result.texture,layout:a.layout,mesh:a.users[0].part.mesh.name})
      }
      for(const {part,mi} of a.users)bindings.push([materials(targets.get(part))[mi],slot,baked.get(key)])
    }
  }
  for(const [material,slot,texture] of bindings)material[slot]=texture
  return {size,targets,maps,retained,suggested,protectedCount,corrected,
    occupancy:used/(atlases.length*size*size||1),bytes:maps.length*size*size*4}
}

export function installLevel(session,output,i,result){
  for(const [part,{geometry,material}] of result.targets){
    const index=session.display.variants[i].list.indexOf(part.mesh)
    const target=output.variants[i].list[index]
    target.geometry=geometry
    target.material=material
  }
}

export function disposeLevel(result){
  if(!result)return
  for(const {texture} of result.maps)texture.dispose()
  for(const target of result.targets.values()){
    target.geometry.dispose()
    materials(target).forEach(m=>m.dispose())
  }
}
