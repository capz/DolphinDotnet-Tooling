import {catalog,defaults,lookup,ofKind} from './catalog.js'
import {check} from './binary.js'

export function sessionFor(asset){
  const {lib,config}=asset.ninja
  return {lib,preview:asset,recipes:new Map(config.model?[[config.model,config]]:[])}
}

export function recipe(session,id){
  return session.recipes.get(id)??defaults(session.lib,lookup(session.lib,id,'model'))
}

// Keep selections per source, without retaining every decoded scene. Only
// install a new preview once the hierarchy and all visible parts validate.
export function previewSelection(session,config,build,editor){
  const {lib}=session
  const reuse=editor?.ninja?.lib===lib&&editor.ninja.config===config
  const preview=reuse?editor:build(lib,config)
  const recipes=new Map(session.recipes)
  if(config.model)recipes.set(config.model,config)
  return {...session,preview,recipes}
}

const identity=file=>JSON.stringify([file.webkitRelativePath||file.name,file.size,file.lastModified])
export async function addSources(previous,files,build){
  const inputs=[...previous?.lib.inputs||[]],seen=new Set(inputs.map(identity))
  for(const file of files)if(!seen.has(identity(file))){
    inputs.push(file)
    seen.add(identity(file))
  }
  check(!previous||inputs.length!==previous.lib.inputs.length,'These files are already loaded.')
  const lib=await catalog(inputs)
  const recipes=new Map(),session={lib,recipes,preview:null}
  const current=previous?.preview?.ninja.config
  if(previous){
    // Rebuilding the catalog can move the synthetic banks appended after
    // the real members. Check the original prefix before reusing its IDs.
    const old=previous.lib
    for(const entry of old.items)if(!entry.bank){
      const next=lib.items[+entry.id]
      check(next?.kind===entry.kind&&next.label===entry.label&&next.group===entry.group,
        'A source changed on disk. Reopen the files together.')
    }
    function remap(id){
      if(!id)return id
      const x=lookup(old,id,'texture')
      return x.bank?lib.items.find(item=>item.bank&&item.group===x.group)?.id??'':id
    }
    function updateBinding(c){
      const before=defaults(old,lookup(old,c.model,'model'))
      const after=defaults(lib,lookup(lib,c.model,'model'))
      return {...c,texture:c.texture===before.texture?after.texture:remap(c.texture),
        motions:JSON.stringify(c.motions)===JSON.stringify(before.motions)?after.motions:c.motions}
    }
    for(const [id,c] of previous.recipes){
      const parts=c.parts.map(part=>{
        const oldDefault=defaults(old,lookup(old,part.model,'model')).texture
        return {...part,texture:part.texture===oldDefault?
          defaults(lib,lookup(lib,part.model,'model')).texture:remap(part.texture)}
      })
      recipes.set(id,{...updateBinding(c),parts})
    }
    if(current?.model)return previewSelection(session,recipes.get(current.model),build)
    if(current&&!ofKind(lib,'model').length)
      return previewSelection(session,{...current,texture:remap(current.texture)},build)
  }
  // An archive can start with an empty hierarchy or an unsupported member.
  // Leave the entire catalog available even if it has no previewable model.
  const models=ofKind(lib,'model'),banks=ofKind(lib,'texture')
  const bank=banks.find(x=>x.bank)||banks[0]
  const first=models[0]?defaults(lib,models[0]):bank?{model:'',texture:bank.id}:null
  if(first)try{return previewSelection(session,first,build)}
  catch(e){lib.issues.push(e.message)}
  return session
}

// A group is a file container (BML, REL, multi-chunk model) or a folder of
// loose members. A single loose file needs no duplicate parent row.
export function sourceGroups(lib){
  const counts=new Map(),groups=new Map()
  for(const x of lib.items)counts.set(x.group,(counts.get(x.group)||0)+1)
  for(const x of lib.items){
    const container=x.member!=null||counts.get(x.group)>1&&!x.bank
    const name=container?x.group:x.group.slice(0,x.group.lastIndexOf('/'))
    const key=x.bank?'':x.group.includes('/')||container?name:''
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(x)
  }
  return [...groups]
}
