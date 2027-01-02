import {sizes,priorities} from './packing.js'

// The manifest describes a sequence of binary blocks. No filenames are
// resolved against disk. The digest covers the metadata and every block.
const magic=new TextEncoder().encode('TDPROJ\r\n')
const headerSize=48
export const invalid=message=>{throw Error(message||'This project is damaged or incomplete.')}
const digest=async data=>new Uint8Array(await crypto.subtle.digest('SHA-256',data))

export function projectWriter(){
  const blocks=[]
  function add(data){
    const block=data instanceof Blob?data:new Blob([data])
    return blocks.push(block)-1
  }
  async function finish(document,version=1){
    const json=new TextEncoder().encode(JSON.stringify({document,lengths:blocks.map(b=>b.size)}))
    const body=await new Blob([json,...blocks]).arrayBuffer()
    const header=new Uint8Array(headerSize)
    const view=new DataView(header.buffer)
    header.set(magic)
    view.setUint32(8,version,true)
    view.setUint32(12,json.length,true)
    header.set(await digest(body),16)
    return new Blob([header,body],{type:'application/octet-stream'})
  }
  return {add,finish}
}

export async function projectReader(file){
  const header=new Uint8Array(await file.slice(0,headerSize).arrayBuffer())
  if(header.length!==headerSize||!magic.every((b,i)=>header[i]===b))invalid('This is not a TexelDolphin project.')
  const view=new DataView(header.buffer)
  if(![1,2,3,4,5,6].includes(view.getUint32(8,true)))invalid('Unsupported project version. Open it in the version that saved it.')
  const length=view.getUint32(12,true)
  const body=new Uint8Array(await file.slice(headerSize).arrayBuffer())
  if(length>body.length||!(await digest(body)).every((b,i)=>header[16+i]===b))invalid()
  let manifest
  try{manifest=JSON.parse(new TextDecoder().decode(body.subarray(0,length)))}catch{invalid()}
  if(!Array.isArray(manifest?.lengths)||!manifest.document)invalid()
  let start=length
  const blocks=manifest.lengths.map(n=>{
    if(!Number.isSafeInteger(n)||n<0||start+n>body.length)invalid()
    const block=body.subarray(start,start+n)
    start+=n
    return block
  })
  if(start!==body.length)invalid()
  function get(i){
    if(!Number.isInteger(i)||i<0||i>=blocks.length)invalid()
    return blocks[i]
  }
  return {document:manifest.document,get}
}

export const radii=[4,8,16,24,32,48,64,96]
export const minimums=[1,2,4,8,16,24,32,64,128]
export const tools=['Island','Polygon','Brush']
export const modes=['Model','Atlas','All LODs']
const boolean=v=>typeof v==='boolean'
const index=(n,count)=>Number.isInteger(n)&&n>=0&&n<count

export function storeRegions(writer,session,config,view){
  const levels=session.levels.map((parts,i)=>{
    const {id,list}=session.display.variants[i]
    return {id,parts:parts.map(p=>({mesh:list.indexOf(p.mesh),name:p.mesh.name,weights:writer.add(p.weights)}))}
  })
  return {levels,config,view}
}

export function restoreRegions(reader,session,saved){
  const {config,levels,view}=saved
  const count=session.levels.length
  if(!Array.isArray(config?.sizes)||config.sizes.length!==count||config.sizes.some(n=>!sizes.includes(n))||
    !minimums.includes(config.minimum)||!boolean(config.fix))invalid('Invalid optimizer settings.')
  if(!index(view?.index,count)||!tools.includes(view.tool)||!modes.includes(view.mode)||
    !index(view.priority,priorities.length)||!radii.includes(view.radius)||!boolean(view.overlay)||!boolean(view.linked))
    invalid('Invalid optimizer controls.')
  const mismatch='The saved regions do not match this model’s meshes, levels or triangles.'
  if(!Array.isArray(levels)||levels.length!==count)invalid(mismatch)
  const changes=[]
  session.levels.forEach((parts,i)=>{
    const level=levels[i],variant=session.display.variants[i]
    if(level?.id!==variant.id||!Array.isArray(level.parts)||level.parts.length!==parts.length)invalid(mismatch)
    parts.forEach((part,j)=>{
      const p=level.parts[j]
      if(!index(p?.mesh,variant.list.length)||variant.list[p.mesh]!==part.mesh||p.name!==part.mesh.name)invalid(mismatch)
      const weights=reader.get(p.weights)
      if(weights.length!==part.weights.length||weights.some(w=>w>=priorities.length))invalid(mismatch)
      changes.push([part,weights])
    })
  })
  for(const [part,weights] of changes)part.weights.set(weights)
  session.config=config
  session.view=view
}
