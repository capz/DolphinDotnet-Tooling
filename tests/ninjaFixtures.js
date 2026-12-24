// Tiny original fixtures. No retail data or file system dependencies.
function buffer(size){
  const b=new Uint8Array(size),v=new DataView(b.buffer)
  return {b,u:(p,n)=>v.setUint32(p,n),le:(p,n)=>v.setUint32(p,n,true),h:(p,n)=>v.setUint16(p,n),
    f:(p,n)=>v.setFloat32(p,n),tag:(p,s)=>b.set(new TextEncoder().encode(s),p)}
}
export function wrapper(tag,bytes){
  const d=buffer(bytes.length+8)
  d.tag(0,tag);d.le(4,bytes.length);d.b.set(bytes,8)
  return d.b
}
export function gx(format=6){
  const {b,h}=buffer(format===6?72:40)
  b[3]=format;h(4,4);h(6,4)
  for(let i=0;i<16;i++){
    b[8+i*2]=255;b[9+i*2]=80
    if(format===6){b[40+i*2]=160;b[41+i*2]=230}
  }
  return wrapper('GVRT',b)
}
function triangle(d,p){
  const {b,h,u,f}=d
  u(p,7);u(p+4,p+64)
  u(p+64,p+104);u(p+72,p+212);h(p+80,1)
  for(const [offset,type,base,size] of [[104,1,152,36],[120,5,188,12]]){
    b[p+offset]=type;h(p+offset+2,3);u(p+offset+8,p+base);u(p+offset+12,size)
  }
  b[p+136]=255
  f(p+164,0.5);f(p+168,1);f(p+176,1)
  h(p+192,128);h(p+194,255);h(p+196,255)
  u(p+212,p+228);u(p+216,2);u(p+220,p+244);u(p+224,9)
  b[p+228]=1;u(p+232,0x808);b[p+236]=8
  b.set([144,0,3,0,0,1,1,2,2],p+244)
}
export function gj(){
  const d=buffer(256)
  triangle(d,0)
  return wrapper('GJCM',d.b)
}
export function stage(){
  const d=buffer(576),{tag,u,h,f,b}=d
  triangle(d,32)
  tag(300,'fmt2');h(308,1);u(316,332);u(560,300)
  u(332,9);f(336,10);u(364,400);u(368,420);u(372,1);u(376,1)
  u(400,32);u(420,32);u(424,500);f(436,1)
  u(492,452);u(496,2);u(500,492);u(504,30);h(508,1);h(510,1)
  u(468,30);f(472,3)
  return b
}
export function njm(mask=1,compact=false){
  const step=compact?8:mask===8192?20:16
  const {u,h,f,b}=buffer(20+step*2)
  u(0,12);u(4,30);h(8,mask);h(10,1);u(12,20);u(16,2)
  if(compact){h(28,30);h(34,16384)}
  else{
    u(20+step,30)
    if(mask===2)u(48,65536)
    else if(mask===8192){f(24,1);f(56,1)}
    else f(40,2)
  }
  return wrapper('NMDM',b)
}
// The same +Z square in two NJ strips with opposite starting orders.
export function njStrips(normals=true,mirrored=false){
  const {u,h,f,b}=buffer(256)
  u(0,mirrored?3:7);u(4,64);u(64,100);u(68,224)
  if(mirrored){f(32,-1);f(36,1);f(40,1)}
  const stride=normals?24:12
  u(100,(1+stride)<<16|(normals?41:34));h(104,4)
  for(let i=0;i<4;i++){
    const p=108+i*stride
    f(p,i%2);f(p+4,i>>1)
    if(normals)f(p+20,1)
  }
  u(108+stride*4,255)
  const strips=[64,11,2,4,0,1,2,3,-4,1,0,3,2,255]
  strips.forEach((value,i)=>h(224+2*i,value))
  return wrapper('NJCM',b)
}
export function weighted(){
  const {u,h,f,b}=buffer(640)
  u(0,7);u(4,112);u(44,56);u(56,7);u(60,136)
  u(112,160);u(136,260);u(140,360)
  for(const [p,phase,w] of [[160,0,128],[260,2,127]]){
    u(p,22<<16|phase<<8|44);h(p+4,3)
    for(let i=0;i<3;i++){
      const v=p+8+28*i
      f(v,i===1?1:0);f(v+4,i===2?1:0);f(v+20,1);u(v+24,w<<16|i)
    }
    u(p+92,255)
  }
  h(360,64);h(362,5);h(364,1);h(366,3);h(370,1);h(372,2);h(374,255)
  return wrapper('NJCM',b)
}
export function prs(raw){
  const bytes=[]
  let index,bit=8
  function flag(v){
    if(bit===8){index=bytes.push(0)-1;bit=0}
    bytes[index]|=v<<bit++
  }
  for(const v of raw){flag(1);bytes.push(v)}
  flag(0);flag(1);bytes.push(0,0)
  return Uint8Array.from(bytes)
}
export function archive(){
  const {b,tag,u}=buffer(3072)
  u(4,2);tag(64,'demo.gj');tag(128,'demo.njm')
  let p=2048
  for(const [at,sizeAt,raw] of [[96,104,gj()],[108,112,gx()],[160,168,njm()]]){
    const data=prs(raw)
    u(at,data.length);u(sizeAt,raw.length);b.set(data,p)
    p=Math.ceil((p+data.length)/32)*32
  }
  return b
}
