import * as T from 'three'
import {check} from './binary.js'
import {lookup,stem,defaults,namedTextures} from './catalog.js'
import {textureCanvas} from './textures.js'
import {orientation,motion} from './motion.js'
import {gj} from './geometry.js'
import {ninja} from './chunks.js'

function materials(model,archive,session){
  const textures=archive?.textures||[],cache=new Map()
  const byIndex=new Map(textures.map(t=>[t.index,t])),byName=namedTextures(textures)
  // A single loose archive member may be for a later named slot. Avoid
  // applying it to slot zero when the model actually names that file.
  if(archive?.loose&&model.names.length){
    const key=stem(archive.name).replace(/^\d+_/,'')
    if(model.names.some(name=>stem(name)===key))byName.set(key,textures[0])
  }
  const wrap=[T.ClampToEdgeWrapping,T.RepeatWrapping,T.MirroredRepeatWrapping]
  function resolve({texture:id,wrapS=1,wrapT=1,point=false}){
    if(id==null)return null
    const name=model.names[id]
    const item=name&&byName.size?byName.get(stem(name)):byIndex.get(id)
    if(!item){
      session.warn('Missing or ambiguous texture '+(name||id)+' on '+model.label+'.')
      return null
    }
    const key=[item.index,wrapS,wrapT,point].join(':')
    if(!cache.has(key)){
      if(!session.images.has(item)){
        session.budget.pixels-=item.width*item.height
        check(session.budget.pixels>=0,'Decoded textures exceed 128 MiB.')
        session.images.set(item,session.image(item))
      }
      const t=new T.Texture(session.images.get(item))
      t.name=item.name||name||'Texture_'+id
      // GX tiles and GLB UVs both use the upper-left corner as their origin.
      t.flipY=false
      t.colorSpace=T.SRGBColorSpace
      t.wrapS=wrap[wrapS];t.wrapT=wrap[wrapT]
      t.minFilter=t.magFilter=point?T.NearestFilter:T.LinearFilter
      t.needsUpdate=true
      cache.set(key,t)
    }
    return cache.get(key)
  }
  return (state,vertexColors)=>{
    const map=resolve(state),[r,g,b,a]=state.diffuse||[1,1,1,1]
    const transparent=!!state.alpha||a<1
    const material={name:map?.name||'Diffuse',map,vertexColors,color:new T.Color(r,g,b),
      transparent,opacity:a,side:state.double?T.DoubleSide:T.FrontSide,depthWrite:!transparent}
    // Both formats pack source and destination factors into two 3-bit
    // fields. Light cards add to the existing color. Shading their black
    // borders with a specular term would make the whole rectangle visible.
    if(state.alpha&&(state.blend===0x21||state.blend===0x09)){
      session.warn('Additive layers use standard alpha in GLB and SDK exports.')
      return new T.MeshBasicMaterial({...material,blending:T.CustomBlending,
        blendSrc:state.blend===0x21?T.SrcAlphaFactor:T.OneFactor,blendDst:T.OneFactor})
    }
    if(transparent&&state.blend!=null&&state.blend!==0x25)session.warn('Custom blending uses standard alpha.')
    if(state.unlit)session.warn('Unlit surfaces use the editor diffuse shader.')
    return new T.MeshStandardMaterial({...material,roughness:1,metalness:0})
  }
}

function hierarchy(ctx,parent,roots,prefix,shared){
  const nodes=[],seen=new Set(),r=ctx.data
  function walk(p,ancestor,depth){
    do{
      check(depth<128&&!seen.has(p)&&--ctx.budget.nodes>=0,'Cyclic or excessive Ninja hierarchy.')
      seen.add(p)
      r.range(p,52)
      const flags=r.u32(p),mesh=flags&8?0:r.u32(p+4)
      check(flags<=8191,'Unknown Ninja node flags.')
      const bone=shared?shared[nodes.length]?.bone:new T.Bone()
      check(bone,'Part has more nodes than the shared rig.')
      if(shared)check(bone.parent===ancestor,'Incompatible shared rig hierarchy.')
      else{
        bone.name=prefix+'Node_'+nodes.length
        if(!(flags&1))bone.position.fromArray(r.xyz(p+8))
        if(!(flags&2))bone.quaternion.copy(orientation([20,24,28].map(k=>r.i32(p+k)),flags))
        if(!(flags&4))bone.scale.fromArray(r.xyz(p+32))
        if(flags&0x1f80)ctx.warn('Additional Ninja evaluation flags approximated.')
        ancestor.add(bone)
      }
      nodes.push({bone,flags,mesh})
      const child=r.u32(p+44)
      if(child&&!(flags&16))walk(child,bone,depth+1)
      p=r.u32(p+48)
    }while(p)
  }
  for(const p of roots)walk(p,parent,0)
  if(shared)check(nodes.length===shared.length,'Shared rig node count mismatch.')
  if(ctx.format==='NJ')ninja(ctx,parent,nodes)
  else for(const node of nodes)if(node.mesh)gj(ctx,node)
  return nodes
}

function buildStage(ctx,root,config,clips){
  const animated=[],nodes=[],templates=new Map()
  let index=0,hidden=0
  for(const [i,s] of ctx.sections.entries()){
    if(config.skip.includes(i))continue
    const group=new T.Group()
    group.name='Section_'+s.id+'_'+i
    group.position.fromArray(s.position)
    group.quaternion.copy(orientation(s.angles,0))
    group.userData.radius=s.radius
    group.userData.ninjaSection=true
    root.add(group)
    for(const obj of s.objects){
      if(obj.hidden&&!config.hidden){hidden++;continue}
      const object=new T.Group()
      object.name='Object_'+index
      object.userData.flags=obj.flags
      group.add(object)
      const prefix='S'+index+++'_'
      let branch
      if(templates.has(obj.root)){
        // A stage can place the same GJ tree repeatedly. Give each placement
        // new transform and motion targets while sharing its immutable buffers.
        const first=templates.get(obj.root),bones=[]
        for(const child of first.object.children)object.add(child.clone())
        object.traverse(node=>{
          if(node.isBone){
            check(--ctx.budget.nodes>=0,'Too many stage nodes.')
            node.name=prefix+'Node_'+bones.length
            bones.push(node)
          }
          if(node.isMesh){
            check(--ctx.budget.meshes>=0,'Too many stage meshes.')
            node.name='Surface_'+ctx.budget.meshes
          }
        })
        branch=first.branch.map((n,k)=>({...n,bone:bones[k]}))
      }else{
        branch=hierarchy(ctx,object,[obj.root],prefix)
        templates.set(obj.root,{object,branch})
      }
      nodes.push(...branch)
      if(obj.animated&&obj.motion){
        const options={...config,fps:config.fps*(obj.speed||1)}
        try{
          const clip=motion({data:ctx.data,header:obj.motion,label:object.name},branch,options,ctx.budget)
          if(ctx.data.u16(obj.motion+10)&64)ctx.warn('Spline motions use linear interpolation.')
          animated.push(...clip.tracks)
        }catch(e){ctx.warn(object.name+' motion skipped: '+e.message)}
      }
    }
  }
  if(hidden)ctx.warn(hidden+' flagged stage objects hidden.')
  if(animated.length)clips.push(new T.AnimationClip('Stage',-1,animated))
  return nodes
}

// Represent a texture-only source as a set of flat, editable surfaces so
// the existing material, UV, project and GLB paths can consume it directly.
function textureScene(lib,config,image){
  const source=lookup(lib,config.texture,'texture')
  const root=new T.Group(),issues=new Set()
  const entries=source.textures.filter(item=>item.levels.length&&(config.image==null||item.index===config.image))
  check(entries.length,'No directly decodable GX textures.')
  check(entries.length<=1024,'Open a smaller texture bank (1,024 images maximum).')
  if(config.image==null&&entries.length!==source.textures.length)issues.add('Unsupported texture formats were skipped.')
  const level=config.mip??0
  check(Number.isInteger(level)&&level>=0&&entries.every(t=>t.levels[level]),'Invalid mip level.')
  const session={budget:{pixels:32*1024*1024},images:new Map(),image:t=>image(t,level),warn:s=>issues.add(s)}
  const material=materials({names:[]},source,session),columns=Math.ceil(Math.sqrt(entries.length))
  for(const [i,t] of entries.entries()){
    const scale=1/Math.max(t.width,t.height)
    const plane=new T.PlaneGeometry(t.width*scale,t.height*scale)
    const uv=plane.attributes.uv
    for(let k=0;k<uv.count;k++)uv.setY(k,1-uv.getY(k))
    const m=material({texture:t.index,wrapS:0,wrapT:0,alpha:true,double:true},false)
    const mesh=new T.Mesh(plane,m)
    mesh.position.set(i%columns*1.05,-Math.floor(i/columns)*1.05,0)
    mesh.name='Texture_'+t.index
    root.add(mesh)
  }
  root.updateMatrixWorld(true)
  return {root,clips:[],name:source.label,issues:[...issues],joints:[]}
}

export function buildScene(lib,config,image=textureCanvas){
  if(config.model==='')return textureScene(lib,config,image)
  const {fps,euler,parts,motions,skip}=config
  check(Number.isFinite(fps)&&fps>0&&fps<=240&&[0,8,16].includes(euler),'Invalid timing options.')
  check(Array.isArray(parts)&&parts.length<=32&&Array.isArray(motions)&&motions.length<=256&&
    Array.isArray(skip)&&skip.length<=4096,'Invalid assembly or clip count (maximum 256).')
  const root=new T.Group(),clips=[],issues=new Set()
  const budget={vertices:1500000,meshes:8192,nodes:16384,keys:1500000,ops:200000,pixels:32*1024*1024}
  const warn=message=>issues.add(message),session={budget,warn,images:new Map(),image}
  function context(model,id){
    const archive=id===''?null:lookup(lib,id,'texture')
    return {...model,warn,budget,material:materials(model,archive,session)}
  }
  check(motions.every(id=>typeof id==='string')&&new Set(motions).size===motions.length&&
    skip.every(i=>Number.isSafeInteger(i)&&i>=0)&&typeof config.hidden==='boolean','Invalid asset selections.')
  const model=lookup(lib,config.model,'model'),ctx=context(model,config.texture)
  root.name='Ninja'
  const nodes=model.sections?buildStage(ctx,root,config,clips):hierarchy(ctx,root,model.roots,'')
  for(const id of motions){
    const item=lookup(lib,id,'motion')
    try{
      const clip=motion(item,nodes,config,budget)
      if(item.data.u16(item.header+10)&64)warn('Spline motions use linear interpolation.')
      if(clips.some(c=>c.name===clip.name))clip.name+='_'+id
      clips.push(clip)
    }catch(e){warn(item.label+' skipped: '+e.message)}
  }
  for(const [i,part] of parts.entries()){
    check(typeof part?.visible==='boolean'&&typeof part.joint==='string','Invalid assembly part.')
    const source=lookup(lib,part.model,'model')
    check(!source.sections,'Use a model as an attachment.')
    if(part.texture!=='')lookup(lib,part.texture,'texture')
    if(!part.visible)continue
    const shared=part.joint==='shared'
    const target=shared||part.joint==='root'?root:nodes.find(n=>n.bone.name===part.joint)?.bone
    check(target,'Missing attachment joint.')
    hierarchy(context(source,part.texture),target,source.roots,'P'+i+'_',shared?nodes:null)
  }
  check(budget.meshes<8192,'No visible triangle meshes.')
  root.updateMatrixWorld(true)
  let count=0
  root.traverse(node=>{count++})
  if(count>1024)warn(model.sections?'Large stage. SDK export batches static surfaces. Split sections if needed.':
    'Over 1,024 SDK nodes. Export smaller sections or parts.')
  return {root,clips,name:model.label,issues:[...issues],joints:nodes.map(n=>n.bone.name)}
}

export function partFor(lib,model){
  return {model:model.id,texture:defaults(lib,model).texture,joint:'root',visible:true}
}
