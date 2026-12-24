import {check} from './binary.js'
import {defaults,lookup} from './catalog.js'

// Never use a raw member name as a disk path. Reserve the ordinal even when
// an individual conversion fails or two archives use the same member name.
export function plan(lib,configs,format,split=false){
  check(['dndmodel','glb'].includes(format),'Unknown output format.')
  const jobs=[]
  function add(config,label){
    const base=label.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,64)
    const name=String(jobs.length+1).padStart(3,'0')+'_'+base+'.'+format
    jobs.push({name,label,config})
  }
  for(const config of configs){
    const model=lookup(lib,config.model,'model')
    if(!split){add(config,model.label);continue}
    if(model.sections){
      const ids=model.sections.map((_,i)=>i)
      for(const i of ids)if(!config.skip.includes(i)){
        add({...config,skip:ids.filter(j=>j!==i)},model.label+' section '+model.sections[i].id)
        check(jobs.length<=128,'Select fewer sections (128 maximum).')
      }
    }else{
      add({...config,parts:[]},model.label)
      for(const part of config.parts)if(part.visible){
        const source=lookup(lib,part.model,'model')
        const base=defaults(lib,source)
        add({...base,texture:part.texture,fps:config.fps,euler:config.euler,
          motions:part.joint==='shared'?config.motions:base.motions},source.label)
      }
    }
  }
  check(jobs.length&&jobs.length<=128,'Select between 1 and 128 outputs.')
  return jobs
}

// Chromium exposes directory children in batches. Capture the entries before
// the drop handler yields, then drain every batch, preserving relative paths.
export async function droppedFiles(transfer){
  const entries=Array.from(transfer.items||[],i=>i.webkitGetAsEntry?.()).filter(Boolean)
  if(!entries.some(x=>x.isDirectory))return [...transfer.files]
  const files=[]
  async function visit(entry,prefix,depth){
    check(depth<=32&&files.length<4096,'Folder exceeds import limits.')
    if(entry.isFile){
      const file=await new Promise((ok,fail)=>entry.file(ok,fail))
      Object.defineProperty(file,'webkitRelativePath',{value:prefix+file.name})
      files.push(file)
    }else if(entry.isDirectory){
      const reader=entry.createReader()
      for(;;){
        const batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail))
        if(!batch.length)break
        for(const child of batch)await visit(child,prefix+entry.name+'/',depth+1)
      }
    }
  }
  for(const entry of entries)await visit(entry,'',0)
  return files
}
