import * as T from 'three'
import {check} from './binary.js'
import {Primitive} from './geometry.js'

const strides={32:16,33:32,34:12,35:16,37:16,41:24,42:28,44:28,48:16,49:20}
const argb=v=>[v>>>16&255,v>>>8&255,v&255,v>>>24].map(x=>x/255)
const vector=a=>new T.Vector3(...a)

function vertices(ctx,cache,bone,world,normalMatrix,p){
  const r=ctx.data
  while(p){
    check(--ctx.budget.ops>=0,'Too many vertex chunks.')
    const header=r.u32(p),type=header&255,phase=header>>8&3
    if(type===255)return
    if(header===0){p+=4;continue}
    const count=r.u16(p+(r.little?6:4)),base=r.u16(p+(r.little?4:6)),stride=strides[type],weighted=type===37||type===44
    check(count&&stride&&header>>>16===1+count*stride/4&&(!weighted||phase!==3),'Unsupported or invalid Ninja vertex chunk '+type+'.')
    p+=8
    r.range(p,count*stride)
    for(let i=0;i<count;i++,p+=stride){
      check(--ctx.budget.vertices>=0,'Too many Ninja vertices.')
      const position=vector(r.xyz(p)).applyMatrix4(world),word=r.u32(p+stride-4)
      let normal
      if(type===33||type>=41){
        const bits=r.u32(p+12)
        const n=type>=48?[20,10,0].map(k=>((bits>>k)<<22>>22)/512):r.xyz(p+(type===33?16:12))
        normal=vector(n).applyNormalMatrix(normalMatrix)
      }
      const index=base+(weighted?word&65535:i),weight=weighted?(word>>>16)/255:1
      check(index<=65535&&weight>=0&&weight<=1,'Invalid Ninja joint weight or cache index.')
      if(!weighted||!phase)cache.set(index,{position:new T.Vector3(),normal:normal?new T.Vector3():null,skin:[],color:[35,42,49].includes(type)?argb(word):null})
      const vertex=cache.get(index)
      check(vertex&&!vertex.complete&&vertex.skin.length<8,'Invalid Ninja weight sequence.')
      // Ninja can supply a distinct bone-local rest position per influence.
      // Accumulate in model space before converting to the single GLB bind point.
      if(weight){
        if(vertex.skin.length&&position.distanceTo(vertex.skin[0].position)>0.002)
          ctx.warn('Joint-local positions combined into a weighted bind pose.')
        vertex.position.addScaledVector(position,weight)
        if(normal&&vertex.normal)vertex.normal.addScaledVector(normal,weight)
        vertex.skin.push({bone,weight,position})
      }
      vertex.complete=!weighted||phase===2
      if(vertex.complete){
        const total=vertex.skin.reduce((sum,w)=>sum+w.weight,0)
        check(total>0&&Math.abs(total-1)<0.06,'Incomplete Ninja weights.')
        vertex.position.divideScalar(total)
        vertex.normal?.normalize()
        for(const v of vertex.skin)v.weight/=total
      }
    }
  }
}

function polygons(ctx,parent,cache,lists,normalMatrix,state,p,depth=0){
  const r=ctx.data
  check(depth<9,'Cyclic Ninja polygon list.')
  while(p){
    check(--ctx.budget.ops>=0,'Polygon budget exhausted.')
    const header=r.u16(p),type=header&255,flags=header>>8
    p+=2
    if(type===255)return
    if(!type)continue
    if(type===4){lists.set(flags,p);return}
    if(type===5){
      check(lists.has(flags),'Missing cached polygon list.')
      polygons(ctx,parent,cache,lists,normalMatrix,state,lists.get(flags),depth+1)
      continue
    }
    if(type===1){state.blend=flags;continue}
    if(type===2||type===3){ctx.warn('Ninja lighting approximated.');continue}
    if(type===8||type===9){
      const texture=r.u16(p)
      p+=2
      if(type===9){ctx.warn('Second Ninja texture omitted.');continue}
      state.texture=texture&8191
      state.point=!(texture>>14)
      state.wrapS=flags&32?0:flags&128?2:1
      state.wrapT=flags&16?0:flags&64?2:1
      if(texture&0xa000)ctx.warn('Mip filtering approximated.')
      continue
    }
    const size=r.u16(p)*2
    p+=2
    const end=p+size
    r.range(p,size)
    if(type>=17&&type<=23){
      state.blend=flags
      if(type&1){check(size>=4,'Short diffuse color.');state.diffuse=argb(r.u32(p))}
      if(type&6)ctx.warn('Ninja ambient or specular color approximated.')
      p=end
      continue
    }
    check(type>=64&&type<=75&&size>=2,'Unsupported polygon type '+type+'.')
    const uv=type%3!==1,extra=type>=73
    if(extra||flags&64)ctx.warn('Secondary UV or environment mapping approximated.')
    const info=r.u16(p),count=info&16383,user=info>>14
    p+=2
    const out=new Primitive(ctx)
    for(let i=0;i<count;i++){
      const n=r.i16(p)
      p+=2
      for(let j=0;j<Math.abs(n);j++){
        const v=cache.get(r.u16(p))
        check(v?.complete,'Missing Ninja vertex.')
        p+=2
        let coords,normal=v.normal?.toArray(),color=v.color
        if(uv){
          const scale=type%3===0?1023:255
          coords=[r.i16(p)/scale,r.i16(p+2)/scale]
          p+=extra?8:4
        }
        if(type>=67&&type<=69){
          normal=vector([0,2,4].map(d=>r.i16(p+d)/32767)).applyNormalMatrix(normalMatrix).toArray()
          p+=6
        }
        if(type>=70&&type<=72){color=argb(r.u32(p));p+=4}
        if(j>=2)p+=2*user
        check(p<=end,'Truncated Ninja strip.')
        out.vertex({uv:coords,normal,color,position:v.position.toArray(),skin:v.skin})
      }
      // A positive NJ strip starts counterclockwise. Its sign reverses only the starting order.
      out.triangles(152,Math.abs(n),n<0)
    }
    check(p<=end,'Truncated Ninja strips.')
    out.finish(parent,{...state,alpha:!!(flags&8),double:!!(flags&16),unlit:!!(flags&1)})
    p=end
  }
}

export function ninja(ctx,parent,nodes){
  const r=ctx.data,cache=new Map(),lists=new Map()
  parent.updateWorldMatrix(true,true)
  const inverse=parent.matrixWorld.clone().invert()
  for(const {mesh,bone} of nodes){
    if(!mesh)continue
    const world=new T.Matrix4().multiplyMatrices(inverse,bone.matrixWorld)
    const normal=new T.Matrix3().getNormalMatrix(world)
    vertices(ctx,cache,bone,world,normal,r.u32(mesh))
    polygons(ctx,parent,cache,lists,normal,{blend:0x25},r.u32(mesh+4))
  }
}
