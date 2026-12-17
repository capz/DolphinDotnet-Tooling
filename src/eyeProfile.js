import catalog from './eyeCatalog.json' with {type:'json'}
export {catalog}
const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
export function identify(stem){
  const k=key(stem.replace(/(_edited|_lod\d+|_saved)+$/i,''))
  return catalog.findIndex(v=>[v.key,v.name,v.stem].some(n=>key(n)===k))
}
const hash=bytes=>bytes.reduce((v,n)=>Math.imul(v^n,16777619)>>>0,2166136261)
const jointHash=name=>hash(new TextEncoder().encode(key(name)))
function match(names,token){
  const found=names.filter(name=>key(name)&&jointHash(name)===token)
  if(found.length!==1)throw Error('Choose a unique eye attachment joint on this model.')
  return found[0]
}
export function faceFit(host,names){
  const {face,surface,joints,blend}=catalog[host]
  const [x,y,width,height,size,,top,bottom,outer=0]=face
  const [depth,inward,down,curve]=surface
  const find=name=>names.find(n=>key(n)===key(name))
  const joint=find(joints[0])||names.find(n=>key(n).endsWith('head'))||names[0]||''
  const other=joints[1]&&find(joints[1])
  return {host,approved:[host],mirror:true,joint,other:other||'',blend:other?blend:0,
    eyes:[{x,y,depth,size},{x,y,depth,size}],width,height,outer,top,bottom,inward,down,curve}
}

export function checkFit(p,names){
  const valid=(x,lo=0,hi=21)=>Number.isInteger(x)&&x>=lo&&x<=hi
  if(!p||!valid(p.host)||!Array.isArray(p.approved)||!p.approved.length||
    new Set(p.approved).size!==p.approved.length||!p.approved.every(n=>valid(n))||
    typeof p.mirror!=='boolean'||!Array.isArray(p.eyes)||p.eyes.length!==2||
    !p.eyes.every(e=>valid(e.x,0,500)&&valid(e.y,0,1000)&&valid(e.depth,-500,500)&&valid(e.size,1,250))||
    !valid(p.blend,0,100)||!valid(p.outer,0,255)||!valid(p.width,1,300)||!valid(p.height,1,300)||
    ![p.inward,p.down,p.curve].every(n=>valid(n,-128,127))||![p.top,p.bottom].every(n=>valid(n,0,0xffffff))||
    typeof p.joint!=='string'||typeof p.other!=='string'||
    (p.mirror&&['x','y','depth','size'].some(k=>p.eyes[0][k]!==p.eyes[1][k])))throw Error('Invalid villager eye profile.')
  if(names){
    match(names,jointHash(p.joint))
    if(p.blend)match(names,jointHash(p.other))
  }
  return p
}

// ATEY v1. Offsets and ranges match AnimalTown.Eyes/EyeRecord.cs.
// Node slots are local to a cooked model. Canonical name hashes let the
// AnimalTown cooker rebind them when preparing the shipping skeleton.
export function encodeFit(p,names){
  checkFit(p,names)
  const b=new Uint8Array(96),v=new DataView(b.buffer)
  b.set([65,84,69,89,1,p.host,p.approved.length,+p.mirror,...p.approved])
  const bind=(at,slot,name)=>{
    const token=jointHash(name)
    v.setUint16(at,names.indexOf(match(names,token)))
    v.setUint32(slot,token)
  }
  bind(30,68,p.joint)
  if(p.blend)bind(32,72,p.other)
  b.set([p.blend,p.outer],34)
  p.eyes.forEach(({x,y,depth,size},i)=>[x,y,depth,size].forEach((n,j)=>v.setInt16(36+i*8+j*2,n)))
  b.set([p.inward,p.down,p.curve],52)
  v.setUint16(56,p.width);v.setUint16(58,p.height)
  for(const [i,n] of [p.top,p.bottom].entries())b.set([n>>16,n>>8,n],60+i*3)
  v.setUint32(92,hash(b.subarray(0,92)))
  return b
}
export function decodeFit(b,names){
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength)
  if(b.length!==96||v.getUint32(0)!==0x41544559||b[4]!==1||b[7]>1||b[6]>22||
    hash(b.subarray(0,92))!==v.getUint32(92))throw Error('Damaged or unsupported villager eyes.')
  const read=i=>v.getUint16(i)
  const eyes=[36,44].map(i=>({x:read(i),y:read(i+2),depth:v.getInt16(i+4),size:read(i+6)}))
  return checkFit({host:b[5],approved:[...b.slice(8,8+b[6])],mirror:!!b[7],
    joint:match(names,v.getUint32(68)),other:b[34]?match(names,v.getUint32(72)):'',blend:b[34],outer:b[35],
    eyes,inward:v.getInt8(52),down:v.getInt8(53),curve:v.getInt8(54),width:read(56),height:read(58),
    top:v.getUint32(59)&0xffffff,bottom:v.getUint32(62)&0xffffff},names)
}

export function eyeExtension(profile){
  return writer=>({afterParse(){
    const {asset,nodes}=writer.json
    const bytes=encodeFit(profile,nodes.map(n=>n.name||''))
    asset.extras={...asset.extras,animalTownEyes:btoa(String.fromCharCode(...bytes))}
  }})
}
