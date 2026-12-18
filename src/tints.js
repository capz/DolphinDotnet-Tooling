// Stable 1-based slot numbers are stored on player cards. Never renumber
// surviving entries when an artist deletes one. Zero always means Original.
function invalid(){throw Error('Invalid approved villager tints.')}
export function checkTints(items){
  if(!Array.isArray(items)||items.length>7)invalid()
  const used=new Set()
  for(const item of items){
    if(!item)invalid()
    const {slot,name,strength,color}=item
    if(!Number.isInteger(slot)||slot<1||slot>7||used.has(slot)||
      typeof name!=='string'||!/^[ -~]{1,12}$/.test(name)||!name.trim()||
      typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||
      !Number.isInteger(strength)||strength<1||strength>100)invalid()
    used.add(slot)
  }
  return items
}

function hash(bytes){
  let h=2166136261
  for(const b of bytes.subarray(0,124))h=Math.imul(h^b,16777619)
  return h>>>0
}

export function encodeTints(items){
  const bytes=new Uint8Array(128),v=new DataView(bytes.buffer)
  v.setUint32(0,0x544e5431)
  for(const item of checkTints(items)){
    const pos=4+16*(item.slot-1)
    v.setUint32(pos,parseInt(item.color.slice(1),16)*256+Math.round(item.strength*255/100))
    bytes.set(new TextEncoder().encode(item.name),pos+4)
  }
  v.setUint32(124,hash(bytes))
  return btoa(String.fromCharCode(...bytes))
}

export function decodeTints(data){
  if(typeof data!=='string'||data.length!==172)invalid()
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),v=new DataView(bytes.buffer)
  if(bytes.length!==128||v.getUint32(0)!==0x544e5431||v.getUint32(124)!==hash(bytes)||bytes.slice(116,124).some(Boolean))invalid()
  const items=[]
  for(let slot=1;slot<=7;slot++){
    const pos=4+16*(slot-1),value=v.getUint32(pos)
    if(!bytes.subarray(pos,pos+16).some(Boolean))continue
    if(!(value&255))invalid()
    const name=String.fromCharCode(...bytes.subarray(pos+4,pos+16)).replace(/\0+$/,'')
    items.push({slot,name,color:'#'+(value>>>8).toString(16).padStart(6,'0').toUpperCase(),
      strength:Math.max(1,Math.round((value&255)*100/255))})
  }
  return checkTints(items)
}

export function tintExtension(items){
  return writer=>({afterParse(){
    const {asset}=writer.json
    asset.extras={...asset.extras,dndTints:encodeTints(items)}
  }})
}

export function activeTint(asset){return asset.tints?.find(t=>t.slot===asset.tintSlot)}

export function tintValues(tint){
  if(!tint)return [0,0,0,0]
  const rgb=parseInt(tint.color.slice(1),16)
  return [rgb>>16,(rgb>>8)&255,rgb&255,Math.round(tint.strength*255/100)]
}

// The two cover patches mask baked-in eyes. Match their fur to the body,
// leaving lids, iris, pupil, reflections and sclera unchanged.
export function tintCover(p,tint){
  if(!tint)return p
  const [r,g,b,a]=tintValues(tint)
  const mix=color=>[r,g,b].reduce((result,c,i)=>{
    const original=(color>>(16-i*8))&255
    return result*256+Math.round(original+(c-original)*a/255)
  },0)
  return {...p,top:mix(p.top),bottom:mix(p.bottom)}
}
