// All offsets refer to the current block. Never resolve a name on disk.
export function check(ok,message){
  if(!ok)throw new Error(message)
}
export class Reader{
  constructor(bytes,little=false){
    this.little=little
    this.bytes=bytes
    this.size=bytes.length
    this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  }
  range(p,n){
    check(Number.isSafeInteger(p)&&p>=0&&n>=0&&p+n<=this.size,'Truncated block or invalid offset at '+p+'.')
    return p
  }
  slice(p,n){this.range(p,n);return new Reader(this.bytes.subarray(p,p+n),this.little)}
  u8(p){return this.view.getUint8(this.range(p,1))}
  u16(p){return this.view.getUint16(this.range(p,2),this.little)}
  i16(p){return this.view.getInt16(this.range(p,2),this.little)}
  u32(p,le=this.little){return this.view.getUint32(this.range(p,4),le)}
  i32(p){return this.view.getInt32(this.range(p,4),this.little)}
  float(p){
    const value=this.view.getFloat32(this.range(p,4),this.little)
    check(Number.isFinite(value),'Non-finite Ninja coordinate.')
    return value
  }
  xyz(p){return [this.float(p),this.float(p+4),this.float(p+8)]}
  magic(p=0){return String.fromCharCode(...this.bytes.subarray(p,p+4))}
  name(p,n=256){
    this.range(p,1)
    const b=this.bytes.subarray(p,p+n),end=b.indexOf(0)
    return new TextDecoder('shift_jis').decode(end<0?b:b.subarray(0,end)).trim()
  }
}
export const MiB=1024*1024

// PRS control bits run low to high, interleaved with literals and copy bytes.
// Copies may overlap (a one-byte displacement is run-length encoding).
export function decompress(r,expected=0,limit=64*MiB){
  check(expected<=limit&&limit>0,'PRS exceeds the expansion budget.')
  let bytes=new Uint8Array(expected||Math.min(limit,65536)),size=0,p=0,control=0
  function bit(){
    if(control<2)control=256|r.u8(p++)
    const b=control&1
    control>>=1
    return b
  }
  function reserve(n){
    check(size+n<=(expected||limit),'PRS output exceeds its declared size or limit.')
    if(size+n>bytes.length){
      const next=new Uint8Array(Math.min(limit,Math.max(size+n,bytes.length*2)))
      next.set(bytes);bytes=next
    }
  }
  for(;;){
    if(bit()){reserve(1);bytes[size++]=r.u8(p++);continue}
    let distance,count
    if(bit()){
      const code=r.u8(p++)|r.u8(p++)<<8
      if(!(code>>3))break
      distance=8192-(code>>3)
      count=(code&7)?(code&7)+2:r.u8(p++)+1
    }else{
      count=2+2*bit()+bit()
      distance=256-r.u8(p++)
    }
    check(distance<=size,'Invalid PRS back-reference.')
    reserve(count)
    while(count--){bytes[size]=bytes[size-distance];size++}
  }
  check(size&&(!expected||expected===size),'PRS output size mismatch.')
  check(!r.bytes.subarray(p).some(Boolean),'Unexpected trailing PRS data.')
  return new Reader(size===bytes.length?bytes:bytes.slice(0,size))
}

export function* bml(r){
  if(r.u32(4)>2048)r=new Reader(r.bytes,true)
  const count=r.u32(4)
  check(count>0&&count<=2048,'Invalid GameCube BML directory.')
  let p=Math.ceil((count+1)/32)*2048
  // Embedded packs use 32-byte blocks. Some loose archives use DVD sector
  // alignment with the same header flags. Verify the complete layout.
  const length=alignment=>{
    let end=p
    for(let i=1;i<=count;i++)for(const d of [32,44])
      end=Math.ceil((end+r.u32(i*64+d))/alignment)*alignment
    return end
  }
  const alignment=length(32)!==r.size&&length(2048)===r.size?2048:32
  for(let i=0;i<count;i++){
    const at=64+i*64,name=r.name(at,32)
    check(name&&!/[\\/]/.test(name),'Invalid BML member name.')
    for(const delta of [32,44]){
      const packed=r.u32(at+delta),size=r.u32(at+(delta===32?40:48))
      if(delta===44&&!packed&&!size)continue
      check(packed&&(size||!r.u8(8)),'Invalid BML member size.')
      yield {name:delta===32?name:name.replace(/\.[^.]*$/,'')+'.gvm',data:r.slice(p,packed),size,member:i}
      p=Math.ceil((p+packed)/alignment)*alignment
    }
  }
}
