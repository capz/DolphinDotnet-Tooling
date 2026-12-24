import {check} from './binary.js'
import {defaults,lookup} from './catalog.js'

// Never use a raw member name as a disk path. Reserve the ordinal even when
// an individual conversion fails or two archives use the same member name.
export function plan(lib,configs,format,split=false){
  check(['dndmodel','glb','tdproj'].includes(format),'Unknown output format.')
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
      const active=ids.filter(i=>!config.skip.includes(i)&&model.sections[i].objects.some(o=>config.hidden||!o.hidden))
      // Split large maps along section boundaries. Keep placements in world
      // coordinates so packages can be streamed or loaded side by side.
      const weight=i=>model.sections[i].objects.reduce((w,o)=>w+(o.hidden&&!config.hidden?0:o.animated?4:1),0)
      const target=split==='groups'?Math.ceil(active.reduce((sum,i)=>sum+weight(i),0)/8):1
      let start=0
      while(start<active.length){
        let cost=0,end=start
        do{cost+=weight(active[end++])}while(end<active.length&&cost+weight(active[end])<=target)
        const selected=new Set(active.slice(start,end))
        const label=end===start+1?' section '+model.sections[active[start]].id:' sections '+active[start]+'-'+active[end-1]
        add({...config,skip:ids.filter(i=>!selected.has(i))},model.label+label)
        check(jobs.length<=128,'Select fewer sections or use grouped sections (128 outputs maximum).')
        start=end
      }
    }else if(split==='groups'){
      add(config,model.label)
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
