import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {catalog,defaults,ofKind} from './ninja/catalog.js'
import {compactStage} from './ninja/stage.js'
import {textureCanvas} from './ninja/textures.js'
import {buildScene} from './ninja/scene.js'
import {zipSync} from 'fflate'
import {makeDemo} from './demo.js'
import {preserveSkinWeights,previewSkin,exportSkin} from './skinWeights.js'
import {exportBatch} from './exportBatch.js'
import {applyRig,bonesOf,nameTargets} from './rig.js'
import {rigidSkinExtension} from './rigidRig.js'
import {decodeTints,tintExtension} from './tints.js'
import {decodeFit,eyeExtension} from './eyeProfile.js'

export const slots={map:'Base color',normalMap:'Normal',roughnessMap:'Roughness',metalnessMap:'Metallic',aoMap:'Occlusion',emissiveMap:'Emission',alphaMap:'Alpha'}
export const bridge=globalThis.window?.chrome?.webview
const basename=s=>s.split(/[\\/]/).pop()
export function indexScene(root,name,clips=[],demo=false){
  nameTargets(root,clips)
  root.updateMatrixWorld(true)
  const meshes=[],levels=new Map(),explicit=new Map(),common=[]
  root.traverse(node=>{
    if(node.userData.lodOrder)node.userData.lodOrder.forEach((id,i)=>{
      const child=node.children.find(c=>c.ID===id)
      if(child)explicit.set(child,i)
    })
  })
  root.traverse(m=>{
    if(!m.isMesh)return
    m.geometry=m.geometry.clone()
    previewSkin(m)
    // UV editing requires mutable float attributes, including normalized and interleaved accessors.
    for(const [key,a] of Object.entries(m.geometry.attributes)){
      if(!/^uv\d*$/.test(key))continue
      const data=new Float32Array(a.count*2)
      for(let i=0;i<a.count;i++){data[i*2]=a.getX(i);data[i*2+1]=a.getY(i)}
      m.geometry.setAttribute(key,new T.BufferAttribute(data,2))
    }
    const ids=[]
    for(let o=m;o;o=o.parent){
      if(explicit.has(o)){ids.unshift(explicit.get(o));break}
      const digit=o.name.match(/(?:^|[._\s-])lod[_\s-]?(\d+)(?:$|[._\s-])/i)
      if(digit)ids.push(+digit[1])
    }
    if(!m.name)m.name='Mesh '+(meshes.length+1)
    const group=ids[0]
    if(group===undefined)common.push(m)
    else { if(!levels.has(group))levels.set(group,[]);levels.get(group).push(m) }
    meshes.push(m)
    for(const mat of mats(m))for(const key of Object.keys(slots)){
      if(mat[key]?.image)mat[key].anisotropy=4
    }
  })
  if(!meshes.length)throw Error('No triangle meshes found.')
  if(!levels.size)levels.set(0,[])
  const variants=[...levels].sort((a,b)=>a[0]-b[0]).map(([id,own])=>{
    const textured=m=>mats(m).some(mat=>mat.map?.image)
    const list=[...own,...common].sort((a,b)=>Number(textured(b))-Number(textured(a)))
    const tris=list.reduce((s,m)=>s+(m.geometry.index||m.geometry.attributes.position).count/3,0)
    return {id,list,tris,label:'LOD '+id}
  })
  const bounds=new T.Box3()
  for(const m of meshes){
    // Skinning may cancel an armature's scale. Frame the displayed pose
    // rather than applying the armature scale to the raw bind vertices twice.
    const shape=m.isSkinnedMesh?m:m.geometry
    shape.computeBoundingBox()
    bounds.union(shape.boundingBox.clone().applyMatrix4(m.matrixWorld))
  }
  if(!Number.isFinite(bounds.max.x)||bounds.isEmpty())throw Error('The model has invalid bounds.')
  return {root,meshes,variants,clips,name,demo,bounds,stem:demo?'Radio':name.replace(/\.[^.]+$/,'').replace(/[^a-zA-Z0-9_-]+/g,'_')||'Model'}
}
export const mats=m=>Array.isArray(m.material)?m.material:[m.material]
export const demoAsset=async()=>indexScene(await makeDemo(),'Field_Radio.glb',[],true)
export function scopedScene(asset,idx){
  const scene=clone(asset.root)
  const allowed=new Set(idx===null?asset.meshes:asset.variants[idx].list)
  let i=0
  scene.traverse(m=>{
    if(m.isMesh)m.visible=allowed.has(asset.meshes[i++])
  })
  return scene
}

export function ninjaAsset(lib,config){
  const scene=buildScene(lib,config)
  const asset=indexScene(scene.root,scene.name,scene.clips)
  asset.inputs=lib.inputs
  asset.ninja={lib,config,issues:scene.issues,joints:scene.joints}
  return asset
}

export async function readAsset(files,ninjaConfig){
  if(ninjaConfig)return ninjaAsset(await catalog(files),ninjaConfig)
  const file=files.find(f=>/\.(glb|fbx)$/i.test(f.name))
  if(!file){
    const lib=await catalog(files),model=ofKind(lib,'model')[0]
    if(!model){
      const banks=ofKind(lib,'texture')
      const bank=banks.find(x=>x.bank)||banks[0]
      if(bank&&!lib.issues.length&&!ofKind(lib,'motion').length)
        return ninjaAsset(lib,{model:'',texture:bank.id})
      throw Error(lib.issues[0]||'Include a model with the motion library.')
    }
    return ninjaAsset(lib,defaults(lib,model))
  }
  const manager=new T.LoadingManager()
  const urls=new Map(),embedded=new Set(),missing=[],used=new Set()
  for(const f of files)if(f!==file)urls.set(f.name.toLowerCase(),{file:f,url:URL.createObjectURL(f)})
  manager.setURLModifier(path=>{
    if(/^blob:/i.test(path)){embedded.add(path);return path}
    if(/^data:/i.test(path))return path
    const base=basename(decodeURIComponent(path))
    const local=urls.get(base.toLowerCase())
    if(!local)throw Error('Include '+base+' when opening the model.')
    used.add(local.file)
    return local.url
  })
  manager.onError=p=>missing.push(basename(p).slice(0,60))
  try{
    const bytes=await file.arrayBuffer()
    let root,clips,eyes,tints
    if(/\.glb$/i.test(file.name)){
      const gltf=await new GLTFLoader(manager).register(preserveSkinWeights).parseAsync(bytes,'')
      root=gltf.scene; clips=gltf.animations
      tints=gltf.parser.json.asset.extras?.dndTints
      eyes=gltf.parser.json.asset.extras?.animalTownEyes
    }else{
      const ready=new Promise(resolve=>manager.onLoad=resolve)
      manager.itemStart('fbx')
      root=new FBXLoader(manager).parse(bytes,'')
      manager.itemEnd('fbx')
      await ready
      clips=root.animations
      const meters=new T.Group()
      meters.name='FBX_Meters'
      meters.scale.setScalar((Number(root.userData.unitScaleFactor)||1)/100)
      meters.add(root)
      root=meters
      // FBXLoader emits Phong materials. Use the same diffuse colors and maps for preview and GLB.
      const converted=new Map()
      root.traverse(m=>{
        if(!m.isMesh)return
        const mm=mats(m).map(old=>{
          if(!converted.has(old)){
            const std=new T.MeshStandardMaterial({roughness:.7,metalness:0})
            for(const k of ['name','color','transparent','opacity','alphaTest','side','vertexColors','emissive',...Object.keys(slots)])if(old[k]!=null)std[k]=old[k]
            std.emissive=std.emissive.clone().multiplyScalar(old.emissiveIntensity??1)
            converted.set(old,std)
          }
          return converted.get(old)
        })
        m.material=mm.length===1?mm[0]:mm
      })
    }
    if(missing.length)throw Error('Could not decode model textures. Check embedded images or include PNG/JPEG sidecars.')
    const asset=indexScene(root,file.name,clips)
    if(tints!=null)asset.tints=decodeTints(tints)
    if(eyes!=null){
      if(typeof eyes!=='string'||eyes.length!==128)throw Error('Invalid villager eye record.')
      asset.eyes=decodeFit(Uint8Array.from(atob(eyes),c=>c.charCodeAt(0)),bonesOf(root).map(b=>b.name))
    }
    // Keep an immutable copy, including only sidecars referenced by this
    // model. A later project save must work if the input files have moved.
    asset.inputs=[new File([bytes],file.name,{type:file.type})]
    for(const f of used)asset.inputs.push(new File([await f.arrayBuffer()],f.name,{type:f.type}))
    return asset
  }finally{
    for(const {url} of urls.values())URL.revokeObjectURL(url)
    for(const url of embedded)URL.revokeObjectURL(url)
  }
}

export async function exportGlb(asset,idx=null,game=false,limit=Infinity,approximate=false,report={}){
  const scene=scopedScene(asset,idx)
  const animations=applyRig(scene,asset.clips,asset.rig)
  if(game&&asset.ninja)compactStage(scene,animations)
  scene.traverseVisible(o=>{
    if(!o.isMesh)return
    const original=o.geometry
    const dropped=exportSkin(o,game)
    if(!game)return
    if(dropped!=null)report.maxDropped=Math.max(report.maxDropped??0,dropped)
    if(o.geometry.attributes.tangent){
      if(!approximate&&mats(o).some(m=>m.normalMap))throw Error('Normal mapping uses tangents. Bake the material or enable Approximate PBR to use diffuse shading.')
      if(o.geometry===original)o.geometry=original.clone()
      o.geometry.deleteAttribute('tangent')
    }
    if(o.geometry.attributes.position.count>65535)throw Error(o.name+' exceeds 65,535 vertices. Split this primitive first.')
  })
  const exporter=new GLTFExporter()
  if(asset.rigidStats)exporter.register(rigidSkinExtension)
  if(asset.tints?.length)exporter.register(tintExtension(asset.tints))
  if(asset.eyes)exporter.register(eyeExtension(asset.eyes))
  const result=await exporter.parseAsync(scene,{binary:true,trs:true,animations,onlyVisible:true,maxTextureSize:limit})
  return new Uint8Array(result)
}
export function saveBlob(bytes,name){
  const el=document.createElement('a')
  el.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
  el.download=name;el.click()
  setTimeout(()=>URL.revokeObjectURL(el.href),30000)
}
function toBase64(bytes){
  let s=''
  for(let i=0;i<bytes.length;i+=24576)s+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
  return s
}
export function outputNames(asset,ids,format){
  return ids.map(i=>asset.stem+(asset.variants.length>1?'_LOD'+asset.variants[i].id:'_edited')+'.'+format)
}
function desktopRequest(request){
  return new Promise((resolve,reject)=>{
    const done=({data})=>{
      bridge.removeEventListener('message',done)
      if(data.error)reject(Error(data.error))
      else resolve(data)
    }
    bridge.addEventListener('message',done)
    try{bridge.postMessage(request)}
    catch(e){bridge.removeEventListener('message',done);reject(e)}
  })
}
export const openExportFolder=()=>desktopRequest('openExportFolder')

export async function exportFiles(asset,ids,format,options){
  const names=outputNames(asset,ids,format),game=format==='dndmodel'
  if(game&&!bridge)throw Error('Open TexelDolphin.exe on Windows to compile .dndmodel files. The browser preview can export embedded GLBs.')
  const levels=names.map((name,i)=>({name,label:asset.variants[ids[i]].label}))
  return exportModels(levels,i=>({asset,idx:ids[i]}),format,options,asset.stem+'_LODs.zip')
}

// Each source can be built lazily so batch export does not keep every
// decoded mesh and texture alive at once.
export async function exportModels(levels,source,format,options,zipName){
  const batch=!zipName
  if(!levels.length||((batch||format==='dndmodel')&&levels.length>128))throw Error('Select between 1 and 128 models.')
  const names=levels.map(l=>l.name),game=format==='dndmodel'
  if(game&&!bridge)throw Error('Use the Windows editor to compile SDK packages.')
  const skinLoss={},rigidJoints={}
  let bytes=0
  return exportBatch(levels,async i=>{
    const {asset,idx=null}=source(i)
    const report={}
    const data=await exportGlb(asset,idx,game,game?Infinity:options.limit||Infinity,options.approximate,report)
    bytes+=data.length
    if(batch&&bytes>256*1024*1024)throw Error('Batch exceeds 256 MiB. Export fewer models at once.')
    if(asset.gxJoints)rigidJoints[names[i]]=asset.gxJoints
    else if(report.maxDropped!=null)skinLoss[names[i]]=report.maxDropped
    return game?toBase64(data):data
  },(files,preparationErrors)=>{
    if(game)return desktopRequest({files,preparationErrors,skinLoss,rigidJoints,...options})
    const download=names.length===1?names[0]:zipName||'Ninja_models.zip'
    saveBlob(names.length===1?files[names[0]]:zipSync(files,{level:1}),download)
    return {download,saved:Object.keys(files)}
  })
}

export async function exportTextures(entries,format,mipmaps){
  const game=format==='dndtex'
  if(game&&!bridge)throw Error('Use the Windows editor to compile SDK textures.')
  if(!entries.length||entries.length>128)throw Error('Choose between 1 and 128 textures.')
  const levels=entries.map(({label},i)=>({
    name:String(i+1).padStart(3,'0')+'_'+label.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,64)+'.'+format,label
  }))
  let bytes=0
  return exportBatch(levels,async i=>{
    const canvas=textureCanvas(entries[i].item)
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
    if(!blob)throw Error('PNG encoding failed.')
    bytes+=blob.size
    if(bytes>256*1024*1024)throw Error('Export fewer textures at once.')
    const data=new Uint8Array(await blob.arrayBuffer())
    return game?toBase64(data):data
  },(files,preparationErrors)=>{
    if(game)return desktopRequest({files,preparationErrors,limit:1024,mips:mipmaps?0:1,approximate:false})
    const download=levels.length===1?levels[0].name:'Ninja_textures.zip'
    saveBlob(levels.length===1?files[download]:zipSync(files,{level:0}),download)
    return {download,saved:Object.keys(files)}
  })
}
