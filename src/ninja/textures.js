import {check} from './binary.js'

const formats={0:'I4',1:'I8',2:'IA4',3:'IA8',4:'RGB565',5:'RGB5A3',6:'RGBA8',14:'CMPR'}
const tile=f=>[f<=2||f===14?8:4,f===0||f===14?8:4,f===6?64:32]
export function textureDirectory(r){
  const entries=[]
  let p=0
  if(r.magic()==='GVMH'){
    const flags=r.u16(8),count=r.u16(10),seen=new Set()
    const stride=2+(flags&8?28:0)+(flags&4?2:0)+(flags&2?2:0)+(flags&1?4:0)
    p=8+r.u32(4,true)
    check(count&&count<=4096&&flags<=15&&12+count*stride<=p,'Invalid GVM directory.')
    for(let i=0;i<count;i++){
      const at=12+i*stride,index=r.u16(at)
      check(!seen.has(index),'Duplicate GVM texture index.')
      seen.add(index)
      entries.push({index,name:flags&8?r.name(at+2,28):''})
    }
  }else entries.push({index:0,name:''})
  for(const item of entries){
    while(p<r.size&&!r.u8(p))p++
    if(r.magic(p)==='GBIX')p+=8+r.u32(p+4,true)
    check(r.magic(p)==='GVRT','Missing GVRT texture header.')
    const end=p+8+r.u32(p+4,true),f=r.u8(p+11),width=r.u16(p+12),height=r.u16(p+14)
    check(width&&height&&width<=1024&&height<=1024,'Invalid GX dimensions.')
    const [tw,th,size]=tile(f),levels=[]
    let w=width,h=height,at=p+16
    if(formats[f])for(;;){
      const n=Math.ceil(w/tw)*Math.ceil(h/th)*size
      check(at+n<=end,'Truncated GX texture.')
      levels.push({data:r.slice(at,n),width:w,height:h})
      at+=n
      if(!(r.u8(p+10)&1)||(w===1&&h===1)||at===end)break
      w=Math.max(w>>1,1);h=Math.max(h>>1,1)
    }
    r.range(p+16,end-p-16)
    Object.assign(item,{width,height,f,format:formats[f]||'Unsupported GX '+f,levels})
    p=end
  }
  return entries
}

const five=n=>((n&31)<<3)|((n&31)>>2)
const rgb565=v=>[five(v>>11),((v>>3)&252)|((v>>9)&3),five(v),255]
function cmpr(data,p){
  const a=data.u16(p),b=data.u16(p+2),left=rgb565(a),right=rgb565(b)
  const mix=k=>left.map((v,i)=>(k*v+(8-k)*right[i])>>3)
  const last=mix(a>b?3:4)
  if(a<=b)last[3]=0
  return [left,right,mix(a>b?5:4),last]
}
export function pixels(item,level=0){
  const {f,levels}=item
  check(levels[level],'Unsupported texture format or mip level: '+item.format)
  const {width,height,data}=levels[level],bytes=data.bytes
  const out=new Uint8ClampedArray(width*height*4),[tw,th,size]=tile(f)
  let p=0
  for(let y=0;y<height;y+=th)for(let x=0;x<width;x+=tw,p+=size){
    const palette=f===14?[0,8,16,24].map(offset=>cmpr(data,p+offset)):null
    for(let j=0;j<th&&y+j<height;j++)for(let i=0;i<tw&&x+i<width;i++){
      const d=((y+j)*width+x+i)*4,k=j*tw+i,q=p+k*2
      if(f===14){
        const block=(j>>2)*2+(i>>2)
        out.set(palette[block][bytes[p+block*8+4+(j&3)]>>(6-2*(i&3))&3],d)
      }else if(f===6){
        out[d]=bytes[q+1];out[d+1]=bytes[q+32];out[d+2]=bytes[q+33];out[d+3]=bytes[q]
      }else if(f===4||f===5){
        const v=data.u16(q)
        if(f===4)out.set(rgb565(v),d)
        else if(v&32768)out.set([five(v>>10),five(v>>5),five(v),255],d)
        else{
          const a=v>>12
          out.set([(v>>8&15)*17,(v>>4&15)*17,(v&15)*17,a<<5|a<<2|a>>1],d)
        }
      }else{
        const v=bytes[p+k]
        const gray=f===0?(bytes[p+(k>>1)]>>(k%2?0:4)&15)*17:f===1?v:f===2?(v&15)*17:bytes[q+1]
        out[d]=out[d+1]=out[d+2]=gray
        out[d+3]=f===2?(v>>4)*17:f===3?bytes[q]:gray
      }
    }
  }
  return out
}
export function textureCanvas(item,level=0){
  const rgba=pixels(item,level),{width,height}=item.levels[level]
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  canvas.getContext('2d').putImageData(new ImageData(rgba,width,height),0,0)
  return canvas
}
