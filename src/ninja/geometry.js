import * as T from 'three'
import {check} from './binary.js'

// Geometry clones and UV splits carry this tag without exporting a GLB extra.
export const njProjectFlip=Symbol('NJ winding differs from project order')

export function reverseWinding(indices){
  for(let i=0;i<indices.length;i+=3){
    const b=indices[i+1]
    indices[i+1]=indices[i+2]
    indices[i+2]=b
  }
}

// Keep corner attributes independent. The same position can have different
// UVs, colors and normals on opposite sides of a seam.
export class Primitive{
  constructor(ctx){
    this.ctx=ctx
    this.positions=[];this.normals=[];this.colors=[];this.uv=[];this.indices=[]
    this.bones=[];this.weights=[];this.joints=new Map()
    this.extra=[]
  }
  get count(){return this.positions.length/3}
  vertex({position,normal,color,uv,skin}){
    check(--this.ctx.budget.vertices>=0,'Scene exceeds the vertex budget.')
    this.positions.push(...position)
    if(normal)this.normals.push(...normal)
    if(color)this.colors.push(...color)
    this.uv.push(...(uv||[0,0]))
    if(skin){
      if(skin.length>4){
        for(const {bone} of skin.slice(4))if(!this.joints.has(bone))this.joints.set(bone,this.joints.size)
        this.extra.push([this.count-1,skin.slice(4)])
      }
      for(let i=0;i<4;i++){
        const pair=skin[i]
        if(pair&&!this.joints.has(pair.bone))this.joints.set(pair.bone,this.joints.size)
        this.bones.push(pair?this.joints.get(pair.bone):0)
        this.weights.push(pair?pair.weight:0)
      }
    }
  }
  triangles(primitive,count,clockwise){
    const base=this.count-count
    check(count>=3&&[144,152,160].includes(primitive)&&(primitive!==144||count%3===0),'Invalid GX primitive.')
    for(let i=0;i<count-2;i+=primitive===144?3:1){
      const a=primitive===160?base:base+i,b=base+i+1,c=base+i+2
      // Convert the first face to CCW. Only strips alternate winding.
      const odd=primitive===152&&i%2===1
      if(clockwise!==odd)this.indices.push(a,c,b)
      else this.indices.push(a,b,c)
    }
  }
  finish(parent,state){
    if(!this.count)return
    check(--this.ctx.budget.meshes>=0,'Scene exceeds the mesh budget.')
    const g=new T.BufferGeometry()
    if(this.ctx.format==='NJ'){
      // NJ vertices have already been transformed into the parent's bind
      // space. A reflection shared by every joint reverses the faces again.
      const parentDet=parent.matrixWorld.determinant()
      const mirrored=this.joints.size&&[...this.joints.keys()].every(b=>b.matrixWorld.determinant()*parentDet<0)
      if(mirrored)reverseWinding(this.indices)
      else g.userData[njProjectFlip]=true
    }
    const attr=(name,values,n)=>g.setAttribute(name,new T.Float32BufferAttribute(values,n))
    attr('position',this.positions,3)
    attr('uv',this.uv,2)
    g.setIndex(this.indices)
    if(this.normals.length===this.positions.length)attr('normal',this.normals,3)
    else g.computeVertexNormals()
    const colors=this.colors.length===this.count*4
    if(colors)attr('color',this.colors,4)
    const mat=this.ctx.material(state,colors)
    let mesh
    if(this.joints.size){
      check(this.joints.size<=256&&this.weights.length===this.count*4,'Invalid Ninja joint count.')
      g.setAttribute('skinIndex',new T.Uint16BufferAttribute(this.bones,4))
      attr('skinWeight',this.weights,4)
      if(this.extra.length){
        // Feed the existing editor reducer. Preserve all weights in GLB
        // and let the SDK export report dropped contributions.
        const indices=new Uint16Array(this.count*4),weights=new Float32Array(this.count*4)
        for(const [v,tail] of this.extra)tail.forEach(({bone,weight},k)=>{
          indices[v*4+k]=this.joints.get(bone)
          weights[v*4+k]=weight
        })
        g.setAttribute('joints_0',g.attributes.skinIndex)
        g.setAttribute('weights_0',g.attributes.skinWeight)
        g.setAttribute('joints_1',new T.BufferAttribute(indices,4))
        g.setAttribute('weights_1',new T.BufferAttribute(weights,4))
        this.ctx.warn('More than four influences. Preview and SDK export use the strongest four.')
      }
      mesh=new T.SkinnedMesh(g,mat)
      parent.add(mesh)
      mesh.updateWorldMatrix(true,false)
      mesh.bind(new T.Skeleton([...this.joints.keys()]))
    }else{
      mesh=new T.Mesh(g,mat)
      parent.add(mesh)
    }
    mesh.name='Surface_'+this.ctx.budget.meshes
  }
}

export function gj(ctx,{mesh,bone}){
  const r=ctx.data,props=new Map()
  let at=r.u32(mesh)
  for(;r.u8(at)!==255;at+=16){
    const type=r.u8(at),count=r.u16(at+2),base=r.u32(at+8),length=r.u32(at+12)
    check(!props.has(type)&&[1,2,3,5].includes(type),'Unsupported GJ vertex attribute '+type+'.')
    const width=type<=2?12:4
    check(count*width<=length,'Short GJ attribute buffer.')
    r.range(base,length)
    props.set(type,{count,base,width})
  }
  for(const alpha of [false,true]){
    const groups=r.u32(mesh+(alpha?12:8)),count=r.u16(mesh+(alpha?18:16))
    check(count<=4096,'Excessive GJ group count.')
    let flags=0
    const state={alpha}
    for(let i=0;i<count;i++){
      const group=groups+i*16,commands=r.u32(group),n=r.u32(group+4)
      ctx.budget.ops-=n+1
      check(n<=2048&&ctx.budget.ops>=0,'Too many GJ material parameters.')
      for(let j=0;j<n;j++){
        const p=commands+j*8,kind=r.u8(p),v=r.u32(p+4)
        if(kind===1)flags=v
        else if(kind===8){
          state.texture=v&8191
          state.wrapS=v&0x80000?2:v&0x40000?1:0
          state.wrapT=v&0x20000?2:v&0x10000?1:0
        }else if(kind===4){state.alpha=alpha||!!(v&0x4000);state.blend=(v>>8)&63}
        else if(kind===5)state.diffuse=[v>>>24,v>>>16&255,v>>>8&255,v&255].map(x=>x/255)
        else if(kind!==0)ctx.warn('GJ material parameter '+kind+' approximated.')
      }
      check((flags&8)&&!(flags&~0xcfc),'Unsupported GJ index layout.')
      const out=new Primitive(ctx)
      let p=r.u32(group+8)
      const length=r.u32(group+12),end=p+length
      r.range(p,length)
      const index=(type,bit)=>{
        const a=props.get(type),wide=flags&(bit>>1)
        const id=wide?r.u16(p):r.u8(p)
        p+=wide?2:1
        check(a&&id<a.count&&p<=end,'Invalid GJ vertex index.')
        return a.base+a.width*id
      }
      while(p<end){
        const mode=r.u8(p++)
        if(!mode){check(--ctx.budget.ops>=0,'Excessive GJ padding.');continue}
        const n=r.u16(p);p+=2
        for(let v=0;v<n;v++){
          const position=r.xyz(index(1,8)),normal=flags&32?r.xyz(index(2,32)):null
          const color=flags&128?index(3,128):null,uv=flags&2048?index(5,2048):null
          out.vertex({position,normal,color:color===null?null:[0,1,2,3].map(d=>r.u8(color+d)/255),
            uv:uv===null?null:[r.i16(uv)/255,r.i16(uv+2)/255]})
        }
        out.triangles(mode,n,true) // GX front faces start clockwise.
      }
      out.finish(bone,state)
    }
  }
}
