import {Reader,check,decompress,bml,MiB} from './binary.js'
import {textureDirectory} from './textures.js'

export const extensions='.gj,.gjcm,.nj,.njcm,.njm,.nmdm,.gvm,.gvr,.bml,.rel,.prs,.fmt1,.fmt2,.bin'
const known=new Set(extensions.split(','))
const basename=s=>s.split('/').pop()
export const stem=s=>basename(s).toLowerCase().replace(/\.prs$/,'').replace(/\.[^.]*$/,'')
export const isNinja=name=>known.has(name.slice(name.lastIndexOf('.')).toLowerCase())
export function names(r,p=0){
  const at=r.u32(p),n=r.u32(p+4)
  check(n<=4096,'Invalid texture list.')
  r.range(at,n*12)
  return Array.from({length:n},(_,i)=>r.name(r.u32(at+12*i)))
}
function chunks(r){
  const items=[]
  let list=[]
  for(let p=0;p<r.size;){
    if(!r.u8(p)){p++;continue}
    const tag=r.magic(p)
    let block=r.slice(p+8,r.u32(p+4,true))
    // A few GC packs contain little-endian Ninja members.
    if((tag==='NJTL'||tag==='GJTL'||tag==='NMDM')&&block.u32(0)>block.size||
      (tag==='NJCM'||tag==='GJCM')&&(block.u32(0)>8191||block.u32(4)>block.size))
      block=new Reader(block.bytes,true)
    if(tag==='GJTL'||tag==='NJTL')list=names(block)
    if(tag==='GJCM'||tag==='NJCM')items.push({kind:'model',format:tag.slice(0,2),data:block,roots:[0],names:list})
    if(tag==='NMDM')items.push({kind:'motion',data:block,header:0,relative:true})
    check(items.length<=4096,'Too many Ninja chunks.')
    p+=8+block.size
  }
  for(const item of items)if(item.kind==='model'&&!item.names.length)item.names=list
  check(items.length,'No model or motion chunks.')
  return items
}

function stage(data,p,format=data.magic(p)){
  const n=data.u16(p+8),table=data.u32(p+16),textures=data.u32(p+20)
  check(n&&n<=4096,'Invalid stage section count.')
  data.range(table,n*52)
  const sections=[]
  let total=0
  for(let i=0;i<n;i++){
    const s=table+i*52,objects=[]
    for(const animated of [false,true]){
      const stride=animated?(format==='legacy'?28:32):16,base=data.u32(s+(animated?36:32)),count=data.u32(s+(animated?44:40))
      total+=count
      check(total<=16384,'Too many stage objects.')
      if(count)data.range(base,stride*count)
      for(let j=0;j<count;j++){
        const at=base+j*stride,flags=data.u32(at+stride-4)
        objects.push({root:data.u32(at),flags,animated,hidden:!!(flags&512),
          motion:animated?data.u32(at+4):0,speed:animated?data.float(at+(format==='legacy'?12:16)):1})
      }
    }
    sections.push({id:data.i32(s),position:data.xyz(s+4),angles:[16,20,24].map(k=>data.i32(s+k)),
      radius:data.float(s+28),objects})
  }
  return [{kind:'model',format,data,sections,names:textures?names(data,textures):[]}]
}

// REL motion tables end at the root slot. Model libraries instead have a
// pointer list ending at a null or the delta-coded relocation fields.
function rel(r){
  const slot=r.u32(r.size-16)
  check(!(slot%4)&&slot<r.size-16,'Invalid REL root.')
  if(['fmt1','fmt2'].includes(r.magic(slot)))return stage(r,slot)
  // Earlier GC stages omit the magic and count preceding the section
  // descriptor. Require a consistent section table before treating it as one.
  if(slot>=8&&slot+16<=r.size&&r.u16(slot)>0&&!r.u16(slot+2)&&r.u32(slot+8)+r.u16(slot)*52<=slot&&
    r.u32(slot+12)>slot&&r.u32(slot+12)<r.size-8)return stage(r,slot-8,'legacy')
  const start=r.u32(slot)
  if(start>0&&start<slot&&(slot-start)%8===0&&(slot-start)/8<=4096){
    const clips=[]
    for(let p=start;p<slot;p+=8){
      const h=r.u32(p+4)
      if(!h||h+12>r.size||h%4||!r.u32(h+4)||r.u32(h)>=h){clips.length=0;break}
      clips.push({kind:'motion',header:h,data:r,number:r.u32(p)})
    }
    if(clips.length)return clips
  }
  const end=r.u32(r.size-32),n=r.u32(r.size-28)
  check(end>slot&&end<=r.size-32&&n>0&&end+n*2<=r.size-32,'Invalid REL relocation directory.')
  const data=r.slice(0,end)
  for(let i=0,field=0;i<n;i++){
    field+=4*r.u16(end+2*i)
    check(data.u32(field)<end,'External REL address.')
  }
  const roots=[]
  let list=[]
  for(let i=0;;i++){
    check(i<=256,'Unterminated REL root list.')
    if(slot+i*4===end)break
    const p=data.u32(slot+i*4)
    if(!p)break
    const base=data.u32(p),count=data.u32(p+4)
    if(count&&count<=4096&&base+count*12===p)list=names(data,p)
    else {data.range(p,52);roots.push(p)}
  }
  check(roots.length,'No REL model roots.')
  if(!list.length)for(let p=12;p<Math.min(8192,roots[0]);p+=4){
    const base=data.u32(p),count=data.u32(p+4)
    if(count&&count<=256&&base+count*12===p){
      try{
        const candidate=names(data,p)
        if(candidate.every(s=>s&&!/[\x00-\x1f]/.test(s))){list=candidate;break}
      }catch{/* Non-directory data can resemble a texture list. */}
    }
  }
  const whole={kind:'model',data,format:'NJ',roots,names:list}
  return roots.length===1?[whole]:[whole,...roots.map(root=>({...whole,roots:[root],part:true}))]
}

export function inspect(r){
  switch(r.magic()){
    case 'GVMH':case 'GVRT':case 'GBIX':return [{kind:'texture',textures:textureDirectory(r),loose:r.magic()!=='GVMH'}]
    case 'GJCM':case 'GJTL':case 'NJCM':case 'NJTL':case 'NMDM':return chunks(r)
    case 'fmt1':case 'fmt2':return stage(r,0)
    default:return rel(r)
  }
}

export async function catalog(files){
  const items=[],issues=[],inputs=[]
  let remaining=192*MiB,bytes=0,textureCount=0
  const expand=(r,size)=>{
    const data=decompress(r,size,Math.min(remaining,64*MiB))
    remaining-=data.size
    return data
  }
  function visit(r,name,group,member,depth=0){
    check(depth<4,'Archive nesting too deep.')
    const tagged=/^(GVMH|GVRT|GBIX|[GN]J(CM|TL)|NMDM|fmt[12])$/.test(r.magic())
    check(!/\.njs$/i.test(name),'Ninja shape animations are unsupported.')
    check(!['PVMH','PVRT'].includes(r.magic()),'Expected GameCube GVM textures, found PVR.')
    if(!tagged&&/\.prs$/i.test(name))return visit(expand(r),name.slice(0,-4),group,member,depth+1)
    if(!tagged&&(/\.bml$/i.test(name)||(r.size>=2048&&r.u32(4)>0&&r.u32(4)<=2048&&/\.[a-z0-9]{2,5}$/i.test(r.name(64,32))))){
      for(const entry of bml(r)){
        try{visit(entry.size?expand(entry.data,entry.size):new Reader(entry.data.bytes),entry.name,group,entry.member,depth+1)}
        catch(e){issues.push(group+' / '+entry.name+': '+e.message)}
      }
      return
    }
    const decoded=inspect(r)
    for(const entry of decoded)textureCount+=entry.textures?.length||0
    check(textureCount<=16384,'Too many texture entries.')
    check(items.length+decoded.length<=8192,'Too many assets.')
    decoded.forEach((v,i)=>{
      const label=decoded.length===1?name:v.part?name+' / root '+(i-1):v.roots?.length>1?name+' / all':name+' #'+i
      items.push({...v,id:String(items.length),name,label,group,member})
    })
  }
  check(files.length<=4096,'Select at most 4,096 files at once.')
  for(const file of files){
    const path=file.webkitRelativePath||file.name
    if(!isNinja(path)&&files.length>1){
      const tag=new Reader(new Uint8Array(await file.slice(0,4).arrayBuffer())).magic()
      if(!/^(GVMH|GVRT|GBIX|[GN]J(CM|TL)|NMDM|fmt[12])$/.test(tag))continue
    }
    bytes+=file.size
    check(bytes<=256*MiB,'Select up to 256 MiB of source files.')
    inputs.push(file)
    try{
      const data=new Reader(new Uint8Array(await file.arrayBuffer()))
      visit(data,basename(path),path,null)
    }catch(e){issues.push(path+': '+e.message)}
  }
  check(items.length,issues[0]||'No recognized GameCube assets.')
  // Loose GVRs from a player texture archive have no internal directory.
  // Keep the individual files selectable and expose a bank in input order.
  const groups=new Map()
  for(const item of items)if(item.loose&&item.member==null){
    const dir=folder(item.group)
    if(!groups.has(dir))groups.set(dir,[])
    const entries=groups.get(dir)
    entries.push({...item.textures[0],index:entries.length,name:stem(item.name).replace(/^\d+_/,'')})
  }
  for(const [dir,textures] of groups)if(textures.length>1){
    const name='Loose GVRs ('+textures.length+')'
    items.push({kind:'texture',id:String(items.length),name,label:dir+name,group:dir,textures,bank:true})
  }
  return {items,issues,inputs}
}
export const ofKind=(lib,kind)=>lib.items.filter(x=>x.kind===kind)
export function lookup(lib,id,kind){
  const item=lib.items.find(x=>x.id===id&&x.kind===kind)
  check(item,'Missing '+kind+' selection.')
  return item
}
const folder=s=>s.slice(0,s.lastIndexOf('/')+1)

// Use the same ambiguity rules for choosing a bank and resolving its maps.
export function namedTextures(textures){
  const names=new Map()
  for(const t of textures)if(t.name){
    const key=stem(t.name)
    names.set(key,names.has(key)?null:t)
  }
  return names
}

export function defaults(lib,model){
  const {name,group,member}=model,base=stem(name)
  const required=model.names?.map(stem)
  // Object packs can keep their shared GVM next to the BML. Extracted
  // directories use the archive name, sometimes with a disambiguation suffix.
  const owner=member!=null?stem(group):basename(folder(group).slice(0,-1)).toLowerCase().split('__')[0]
  function score(x){
    if(x.group===group&&member!=null&&member===x.member)return 100
    const match=stem(x.name)===base||stem(x.name)===base.replace(/[nd]$/,'')||
      (model.sections&&stem(x.name)===base.replace(/(?:_\d+)?nm?$/,''))
    const same=folder(x.group)===folder(group)
    // A model can have its own GVM in a separate directory alongside an
    // unrelated GVM named after the enclosing pack. Keep a usable local
    // pair together since alternate packs can share most texture names.
    if(required?.length&&x.textures){
      const names=namedTextures(x.textures)
      if(match&&same&&required.some(key=>names.get(key)))return 95
      if(required.every(key=>names.get(key)))return match?94:same?93:92
    }
    if(match)return same?90:65
    if(x.kind==='motion'&&(stem(x.name).startsWith(base+'_')||stem(x.name).endsWith('_'+base)))return same?80:60
    if(owner&&x.kind==='texture'&&x.member==null){
      if(stem(x.name)===owner)return 72
      if(stem(x.name)===owner.replace(/^bm_/,''))return 70
      // Some object packs append the length of the first model (e.g. _4m)
      // to the archive name but share one bank across all lengths.
      if(!required?.length&&stem(x.name)===owner.replace(/_\d+m$/,''))return 64
    }
    if(x.bank&&explicitBank)return 30
    if(x.group===group)return 40
    return 0
  }
  const sources=ofKind(lib,'texture')
  const explicitBank=!model.names?.length&&sources.every(x=>x.loose||x.bank)&&
    sources.filter(x=>x.bank).length===1&&!lib.inputs.some(f=>f.webkitRelativePath)
  const textures=sources.map(x=>[x,score(x)]).sort((a,b)=>b[1]-a[1])
  // Identical filenames recur in normal and alternate creature archives.
  // Never attach both archives' motions just because the stems match.
  const motions=ofKind(lib,'motion')
  const embedded=motions.filter(x=>x.group===group)
  const matches=motions.filter(x=>score(x)>0)
  const nearby=matches.filter(x=>folder(x.group)===folder(group))
  const local=motions.filter(x=>folder(x.group)===folder(group))
  const clips=embedded.length?embedded:nearby.length?nearby:matches.length?matches:local.length?local:
    new Set(motions.map(x=>x.group)).size===1?motions:[]
  return {model:model.id,texture:textures.length&&textures[0][1]!==textures[1]?.[1]?textures[0][0].id:'',
    motions:clips.slice(0,256).map(x=>x.id),fps:30,euler:0,parts:[],hidden:false,skip:[]}
}
