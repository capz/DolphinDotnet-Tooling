import {blendSharedEdge,linear,srgb} from './seams.js'

const clamp = t=>Math.max(0,Math.min(1,t))
const smooth = t=>t*t*(3-2*t)
const distance = (a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const lerp = (a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
const gap = (a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))

// Use half-open scanlines through pixel centers. Shared triangle edges are
// covered once. Conflicting coverage, even within a folded chart, is unsafe.
function raster(owner,width,tri,label) {
  const edges=tri.map((a,i)=>{
    const b=tri[(i+1)%3]
    return a.y<b.y?[a,b]:[b,a]
  })
  const start=Math.ceil(Math.min(...tri.map(v=>v.y))-.5)
  const end=Math.ceil(Math.max(...tri.map(v=>v.y))-.5)
  for(let y=start;y<end;y++){
    let left=Infinity,right=-Infinity
    for(const [a,b] of edges){
      if(y+.5<a.y||y+.5>=b.y)continue
      const x=a.x+(y+.5-a.y)*(b.x-a.x)/(b.y-a.y)
      left=Math.min(left,x)
      right=Math.max(right,x)
    }
    for(let x=Math.ceil(left-.5);x<right-.5;x++){
      const i=y*width+x
      owner[i]=owner[i]?-1:label
    }
  }
}

function edge({start,end,inside},points) {
  const a=points[start], b=points[end], c=points[inside]
  const dx=b.x-a.x,dy=b.y-a.y
  const side=Math.sign(dx*(c.y-a.y)-dy*(c.x-a.x))
  if(!side)return null
  return {a,b,angle:Math.atan2(side*dy,side*dx),project(p){
    return clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy))
  }}
}

export class FeatherMap {
  constructor(graph,uv,flipY,width,height,allowed=()=>true) {
    this.width=width
    this.height=height
    this.uv=uv
    this.flipY=flipY
    this.points=Array.from({length:uv.count},(_,i)=>{
      const u=uv.getX(i),v=uv.getY(i)
      if(!(u>=0&&u<=1&&v>=0&&v<=1))throw Error('Use UVs inside a single atlas.')
      return {x:u*width,y:(flipY?1-v:v)*height}
    })
    this.owner=new Int32Array(width*height)
    const labels=new Map()
    this.faces=graph.faces.map((ids,i)=>{
      const island=graph.island(i)
      if(!labels.has(island))labels.set(island,labels.size+1)
      const label=allowed(i)?labels.get(island):-1
      raster(this.owner,width,ids.map(id=>this.points[id]),label)
      return label
    })
    this.graph=graph
  }

  // Orient the pair by the two picks. The endpoints have already been
  // matched in 3D by topology(), independent of atlas rotation or mirroring.
  joins(a,b) {
    const pairs=[]
    for(const [left,right] of this.graph.seams()){
      const l=this.faces[left.fi],r=this.faces[right.fi]
      if(!((l===a&&r===b)||(l===b&&r===a)))continue
      const pair=(l===a?[left,right]:[right,left]).map(e=>edge(e,this.points))
      if(pair.every(Boolean))pairs.push(pair)
    }
    if(a!==b&&!pairs.length)throw Error('Pick two regions on the same island or on islands sharing a 3D edge.')
    return pairs
  }

  // With a single color the hit triangle identifies which seam to follow.
  // Keep the same pair order even when the pointer crosses to the other face.
  colorFootprint(p,radius) {
    if(!this.byFace){
      this.byFace=new Map()
      for(const edges of this.graph.seams()){
        if(edges.some(e=>this.faces[e.fi]<=0))continue
        const pair=edges.map(e=>edge(e,this.points))
        if(!pair.every(Boolean))continue
        edges.forEach(({fi},i)=>{
          pair[i].label=this.faces[fi]
          if(!this.byFace.has(fi))this.byFace.set(fi,[])
          this.byFace.get(fi).push({pair,i})
        })
      }
    }
    let nearest=radius,centers
    for(const {pair,i} of this.byFace.get(p.faceIndex)||[]){
      const e=pair[i],t=e.project(p)
      const d=distance(p,lerp(e.a,e.b,t))
      if(d>nearest)continue
      nearest=d
      centers=pair.map(s=>({...lerp(s.a,s.b,t),angle:s.angle,label:s.label}))
    }
    return centers??[{x:p.x,y:p.y,label:p.label}]
  }

  // Extend only painted borders into empty, opaque texels. Never replace
  // another chart, a transparent texel or artwork on the protected side.
  gutter(output,i,x,y) {
    const {width:w,height:h,owner}=this
    const fill=(step,limit)=>{
      for(let n=1;n<=Math.min(2,limit);n++){
        const j=i+n*step
        if(owner[j]!==0||output[4*j+3]!==255)break
        for(let c=0;c<3;c++)output[4*j+c]=output[4*i+c]
      }
    }
    if(x&&owner[i-1]===0)fill(-1,x)
    if(x<w-1&&owner[i+1]===0)fill(1,w-1-x)
    if(y&&owner[i-w]===0)fill(-w,y)
    if(y<h-1&&owner[i+w]===0)fill(w,h-1-y)
  }

  sample(source,p) {
    const {width:w,height:h,owner}=this
    const px=Math.floor(p.x),py=Math.floor(p.y)
    const center=py*w+px
    if(px<0||py<0||px>=w||py>=h||p.label<=0||owner[center]!==p.label)
      throw Error('Pick a little farther inside a non-overlapping region.')
    if(source[center*4+3]!==255)throw Error('Pick an opaque patch of paint.')
    const channels=[[],[],[]]
    for(let y=Math.max(0,py-2);y<=Math.min(h-1,py+2);y++){
      for(let x=Math.max(0,px-2);x<=Math.min(w-1,px+2);x++){
        const i=y*w+x
        if(owner[i]!==p.label||source[i*4+3]!==255)continue
        for(let c=0;c<3;c++)channels[c].push(source[i*4+c])
      }
    }
    return {...p,rgb:channels.map(values=>values.sort((a,b)=>a-b)[values.length>>1])}
  }
}

// A fixed source and one byte of coverage per texel keep overlapping dabs
// from accumulating extra color when the mouse slows down.
export class FeatherPaint {
  constructor(map,source,output=source.slice()) {
    this.map=map
    this.source=source
    this.output=output
    this.coverage=new Uint8Array(map.width*map.height)
    this.samples=[null,null]
    this.radius=24
    this.strength=80
    this.mode='both'
    this.past=[]
    this.future=[]
    this.changed=0
  }

  pick(side,point) {
    const samples=this.samples.slice()
    samples[side]=this.map.sample(this.source,point)
    const [a,b]=samples
    if(a&&b){
      const diff=gap(a.rgb,b.rgb)
      if(!diff)throw Error('The samples already match. Pick a different color.')
      if(diff>80)throw Error('These colors are far apart. Pick similar paint on either side of the join.')
      this.pairs=this.map.joins(a.label,b.label)
      this.delta=a.rgb.map((v,c)=>linear[b.rgb[c]]-linear[v])
      this.axis=a.rgb.map((v,c)=>b.rgb[c]-v)
      this.length2=this.axis.reduce((sum,n)=>sum+n*n,0)
    }
    this.samples=samples
    // A discarded stroke can leave a mask on pixels with no color change.
    // A new sample must be able to paint those pixels again.
    if(!this.dirty)this.coverage.fill(0)
    this.future=[]
  }

  pickColor(x,y) {
    const {width,height}=this.map
    x=Math.floor(x);y=Math.floor(y)
    if(!(x>=0&&x<width&&y>=0&&y<height))throw Error('Click inside the texture image.')
    const k=4*(y*width+x)
    if(this.output[k+3]!==255)throw Error('Pick an opaque pixel on the texture.')
    this.color={x:x+.5,y:y+.5,rgb:Array.from(this.output.subarray(k,k+3))}
    if(this.dirty)this.replay()
    else this.coverage.fill(0)
    this.future=[]
  }

  // Edge selections replace the preview. Undo can revisit the previous
  // selection without storing copies of the image.
  get selectedEdge(){return this.mode==='edge'?this.past.at(-1):null}
  selectEdge(edge){
    this.past.push(edge)
    if(this.past.length>25)this.past.shift()
    this.future=[]
    this.replay()
  }

  footprint(p) {
    if(!p)return null
    if(this.mode==='color')return this.color?this.map.colorFootprint(p,this.radius):null
    if(!this.samples.every(Boolean))return null
    const side=this.samples.findIndex(s=>s.label===p.label)
    if(side<0)return null
    let nearest=this.radius,centers=null
    for(const pair of this.pairs){
      // The ends of a wrapped cylinder can belong to the same chart.
      for(let i=0;i<2;i++){
        if(!this.continuous&&i!==side)continue
        const e=pair[i], t=e.project(p)
        const d=distance(p,lerp(e.a,e.b,t))
        if(d>nearest)continue
        nearest=d
        centers=pair.map(s=>({...lerp(s.a,s.b,t),angle:s.angle}))
      }
    }
    return centers??(this.continuous?[{x:p.x,y:p.y}]:null)
  }

  get continuous(){return this.samples[0]?.label===this.samples[1]?.label&&this.mode!=='color'}
  get directional(){return this.mode!=='color'&&!this.continuous}

  // Offset the source color instead of averaging neighboring pixels. On a
  // continuous chart use the local color's position between the two picks.
  correct(i,side,weight) {
    const {source,output,mode,delta,samples:[a,b]}=this
    const k=4*i
    if(source[k+3]!==255)return false
    if(mode==='color'){
      let changed=false
      for(let c=0;c<3;c++){
        output[k+c]=srgb(linear[source[k+c]]*(1-weight)+linear[this.color.rgb[c]]*weight)
        if(output[k+c]!==source[k+c])changed=true
      }
      return changed
    }
    let da=0,db=0,along=0
    for(let c=0;c<3;c++){
      const v=source[k+c]
      da=Math.max(da,Math.abs(v-a.rgb[c]))
      db=Math.max(db,Math.abs(v-b.rgb[c]))
      along+=(v-a.rgb[c])*this.axis[c]
    }
    const error=side===0?da:side===1?db:Math.min(da,db)
    if(error>=48)return false
    const mix=side??smooth(clamp((along/this.length2-.2)/.6))
    const target=mode==='both' ? .5 : mode==='toB' ? 1 : 0
    const amount=(target-mix)*weight*(1-smooth(clamp((error-24)/24)))
    if(!amount)return false
    let changed=false
    for(let c=0;c<3;c++){
      const value=linear[source[k+c]]+amount*delta[c]
      output[k+c]=srgb(Math.min(65535,Math.max(0,value)))
      if(output[k+c]!==source[k+c])changed=true
    }
    return changed
  }

  // Blend the distance to the entire pointer segment. This leaves no
  // scalloping between dabs and makes straight strokes independent of speed.
  segment(from,to,mask=this.coverage) {
    if(!to)return
    if(from?.length!==to.length||to.some((p,i)=>p.label!==from[i].label||distance(p,from[i])>Math.max(2*this.radius,48)))from=to
    const {radius:r,map:{width:w,height:h,owner}}=this
    to.forEach((point,side)=>{
      const start=from[side],dx=point.x-start.x,dy=point.y-start.y
      const length2=dx*dx+dy*dy
      const label=point.label??this.samples[side].label
      const x0=Math.max(0,Math.floor(Math.min(start.x,point.x)-r))
      const x1=Math.min(w,Math.ceil(Math.max(start.x,point.x)+r))
      const y0=Math.max(0,Math.floor(Math.min(start.y,point.y)-r))
      const y1=Math.min(h,Math.ceil(Math.max(start.y,point.y)+r))
      for(let y=y0;y<y1;y++){
        for(let x=x0;x<x1;x++){
          const i=y*w+x
          if(owner[i]!==label||mask[i]===255)continue
          const px=x+.5-start.x,py=y+.5-start.y
          const t=length2 ? clamp((px*dx+py*dy)/length2) : 0
          const d2=(px-t*dx)**2+(py-t*dy)**2
          if(d2>=r*r)continue
          const weight=Math.round(255*(1-smooth(Math.sqrt(d2)/r)))
          if(weight<=mask[i])continue
          mask[i]=weight
          if(mask===this.coverage)this.applyPixel(i,this.directional?side:null,x,y)
        }
      }
    })
  }
  applyPixel(i,side,x,y) {
    if(this.correct(i,side,this.coverage[i]*this.strength/25500)){
      this.map.gutter(this.output,i,x,y)
      this.changed++
    }
  }

  get dirty(){return this.mode==='edge'?!!this.changed:!!(this.active||this.base||this.past.length)}

  begin() {
    this.active=[]
    this.startChanges=this.changed
  }
  add(centers) {
    const last=this.active.at(-1)
    if(!centers&&!last)return
    if(last&&centers&&last.length===centers.length&&centers.every((p,i)=>distance(p,last[i])<.1))return
    this.segment(last,centers)
    this.active.push(centers)
  }
  finish(cancel=false) {
    const stroke=this.active
    this.active=null
    if(cancel){this.replay();return false}
    if(this.changed===this.startChanges)return false
    this.past.push(stroke)
    // Keep the most recent 25 strokes editable. Earlier strokes retain
    // their footprint in a single mask, never one texture per command.
    if(this.past.length>25){
      this.base??=new Uint8Array(this.coverage.length)
      const oldest=this.past.shift()
      oldest.forEach((p,i)=>this.segment(oldest[i-1],p,this.base))
    }
    this.future=[]
    return true
  }
  replay() {
    this.coverage.fill(0)
    this.output.set(this.source)
    this.changed=0
    if(this.mode==='edge'){
      const edge=this.selectedEdge
      if(edge)this.changed=blendSharedEdge(this.map,edge.pair,this.source,this.output,this.coverage,this.radius,this.strength)
      return
    }
    if(this.base){
      const {owner,width}=this.map
      this.coverage.set(this.base)
      for(let i=0;i<this.base.length;i++){
        if(!this.base[i])continue
        const side=this.directional?Number(owner[i]===this.samples[1].label):null
        this.applyPixel(i,side,i%width,Math.floor(i/width))
      }
    }
    for(const path of this.past)path.forEach((point,i)=>this.segment(path[i-1],point))
  }
  step(redo) {
    const from=redo?this.future:this.past
    if(!from.length||this.active)return
    const to=redo?this.past:this.future
    to.push(from.pop())
    this.replay()
  }
}
