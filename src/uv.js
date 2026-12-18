export const attrName=channel=>channel?'uv'+channel:'uv'
export function topology(geo,uv){
  const pos=geo.attributes.position,ix=geo.index
  const pkeys=[],keys=[],peers=new Map(),edges=new Map()
  const faces=[],parent=[]
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<pos.count;i++){
    const p=[pos.getX(i),pos.getY(i),pos.getZ(i)].join(',')
    const key=p+'/'+uv.getX(i)+','+uv.getY(i)
    pkeys.push(p);keys.push(key)
    if(!peers.has(key))peers.set(key,[])
    peers.get(key).push(i)
  }
  for(let i=0;i<(ix||pos).count;i+=3){
    const tri=[i,i+1,i+2].map(j=>ix?ix.getX(j):j)
    const fi=faces.length
    faces.push(tri);parent.push(fi)
    tri.forEach((v,j)=>{
      const w=tri[(j+1)%3]
      const key=[pkeys[v],pkeys[w]].sort().join('|')
      const matches=edges.get(key)||[]
      for(const match of matches){
        const {a,b}=match
        if((keys[a]===keys[v]&&keys[b]===keys[w])||(keys[b]===keys[v]&&keys[a]===keys[w]))parent[root(fi)]=root(match.fi)
      }
      matches.push({a:v,b:w,fi});edges.set(key,matches)
    })
  }
  const groups=new Map()
  faces.forEach((tri,i)=>{
    const island=root(i)
    if(!groups.has(island))groups.set(island,new Set())
    tri.forEach(j=>groups.get(island).add(j))
  })
  function twin([a,b]){
    if(a===undefined||b===undefined)return null
    const pair=edges.get([pkeys[a],pkeys[b]].sort().join('|'))
    if(pair?.length!==2)return null
    for(const m of pair){
      const ids=pkeys[m.a]===pkeys[a]?[m.a,m.b]:[m.b,m.a]
      if(keys[ids[0]]!==keys[a]||keys[ids[1]]!==keys[b])return ids
    }
    return null
  }
  // Order both sides from the same 3D endpoint, even for mirrored UVs.
  // Keep the third vertex to locate each triangle's interior.
  function paired(pair,splitOnly){
    if(pair?.length!==2)return null
    const [left,right]=pair
    if(left.fi===right.fi||pkeys[left.a]===pkeys[left.b])return null
    if(pkeys[left.a]!==pkeys[right.b]||pkeys[left.b]!==pkeys[right.a])return null
    if(splitOnly&&keys[left.a]===keys[right.b]&&keys[left.b]===keys[right.a])return null
    const third=({fi,a,b})=>faces[fi].find(i=>i!==a&&i!==b)
    return [{fi:left.fi,start:left.a,end:left.b,inside:third(left)},
            {fi:right.fi,start:right.b,end:right.a,inside:third(right)}]
  }
  function sharedEdge(a,b){
    return paired(edges.get([pkeys[a],pkeys[b]].sort().join('|')),false)
  }
  function* seams(){
    for(const pair of edges.values()){
      const split=paired(pair,true)
      if(split)yield split
    }
  }
  function* neighbors(){
    for(const pair of edges.values()){
      if(pair.length!==2)continue
      const [a,b]=pair
      const joined=(keys[a.a]===keys[b.b]&&keys[a.b]===keys[b.a])||
        (keys[a.a]===keys[b.a]&&keys[a.b]===keys[b.b])
      yield [a.fi,b.fi,joined]
    }
  }
  return {faces,groups,seams,sharedEdge,neighbors,peers:i=>peers.get(keys[i]),island:i=>groups.get(root(i)),twin}
}
export function hitTest(t,uv,x,y,mode,radius){
  let nearest=radius*radius,result
  for(let i=t.faces.length-1;i>=0;i--){
    const f=t.faces[i]
    let pos=false,neg=false
    for(let k=0;k<3;k++){
      const a=f[k],b=f[(k+1)%3]
      const dx=uv.getX(b)-uv.getX(a),dy=uv.getY(b)-uv.getY(a)
      const u=x-uv.getX(a),v=y-uv.getY(a)
      if(mode==='Island'||mode==='Polygon'){
        if(dx*v-dy*u>0)pos=true
        if(dx*v-dy*u<0)neg=true
      }else{
        const frac=mode==='Vertex'?0:Math.min(1,Math.max(0,(u*dx+v*dy)/(dx*dx+dy*dy||1)))
        const dist=(u-frac*dx)**2+(v-frac*dy)**2
        if(dist<nearest){
          nearest=dist
          result={ids:new Set(mode==='Vertex'?t.peers(a):[...t.peers(a),...t.peers(b)]),edge:mode==='Edge'?[a,b]:[]}
        }
      }
    }
    if(mode==='Island'&&pos!==neg)return {ids:t.island(i),edge:[]}
    if(mode==='Polygon'&&pos!==neg){
      const [a,b,c]=f
      const area=(uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))-
        (uv.getY(b)-uv.getY(a))*(uv.getX(c)-uv.getX(a))
      if(area)return {ids:new Set(f),edge:[],polygons:new Set([i])}
    }
  }
  return result||{ids:new Set(),edge:[]}
}
export function transform(uv,start,ids,dx,dy,degrees=0,scale=1){
  let cx=0,cy=0
  for(const id of ids){cx+=start[2*id];cy+=start[2*id+1]}
  cx/=ids.size;cy/=ids.size
  const c=Math.cos(degrees*Math.PI/180)*scale,s=Math.sin(degrees*Math.PI/180)*scale
  for(const id of ids){
    const x=start[2*id]-cx,y=start[2*id+1]-cy
    uv.setXY(id,cx+c*x-s*y+dx,cy+s*x+c*y+dy)
  }
  uv.needsUpdate=true
}
// Grow only into empty texels, one ring at a time. Never overwrite another island.
export function dilate(rgba,mask,w,h,padding){
  const work=new Uint32Array(w*h)
  let n=0
  for(let i=0;i<mask.length;i++){
    if(mask[i]&&((i%w&&!mask[i-1])||(i%w<w-1&&!mask[i+1])||(i>=w&&!mask[i-w])||(i+w<mask.length&&!mask[i+w])))work[n++]=i
  }
  function fill(i,j){
    if(mask[j])return
    mask[j]=1
    rgba[4*j]=rgba[4*i];rgba[4*j+1]=rgba[4*i+1];rgba[4*j+2]=rgba[4*i+2];rgba[4*j+3]=rgba[4*i+3]
    work[n++]=j
  }
  let begin=0
  for(let r=0;r<padding&&begin<n;r++){
    const end=n
    for(;begin<end;begin++){
      const i=work[begin]
      if(i%w)fill(i,i-1)
      if(i%w<w-1)fill(i,i+1)
      if(i>=w)fill(i,i-w)
      if(i+w<mask.length)fill(i,i+w)
    }
  }
}

export function padTexture(ctx,meshes,texture,padding,image){
  const {width:w,height:h}=ctx.canvas
  const layer=document.createElement('canvas')
  layer.width=w;layer.height=h
  const mask=layer.getContext('2d',{willReadFrequently:true})
  if(texture.matrixAutoUpdate)texture.updateMatrix()
  if(!texture.matrix.equals(new texture.matrix.constructor()))throw Error('Padding requires a texture without a UV transform. Disable padding to keep the transform.')
  for(const m of meshes){
    const g=m.geometry,uv=g.attributes[attrName(texture.channel)]
    if(!uv)throw Error('Cannot add padding without texture coordinates.')
    const ix=g.index
    mask.beginPath()
    for(let i=0;i<(ix||uv).count;i+=3){
      const a=ix?ix.getX(i):i,b=ix?ix.getX(i+1):i+1,c=ix?ix.getX(i+2):i+2
      const x=j=>uv.getX(j)*w,y=j=>(texture.flipY?1-uv.getY(j):uv.getY(j))*h
      const winding=(x(b)-x(a))*(y(c)-y(a))-(y(b)-y(a))*(x(c)-x(a))
      if(Math.min(x(a),x(b),x(c),y(a),y(b),y(c))<-.01||Math.max(x(a),x(b),x(c))>w+.01||Math.max(y(a),y(b),y(c))>h+.01)throw Error('UVs tile outside the atlas. Disable padding to preserve repeating textures.')
      mask.moveTo(x(a),y(a))
      mask.lineTo(x(winding>0?b:c),y(winding>0?b:c))
      mask.lineTo(x(winding>0?c:b),y(winding>0?c:b))
      mask.closePath()
    }
    mask.fill()
  }
  const alpha=mask.getImageData(0,0,w,h).data
  const occupied=new Uint8Array(w*h)
  for(let i=0;i<w*h;i++)occupied[i]=alpha[4*i+3]
  const pixels=image||ctx.getImageData(0,0,w,h)
  dilate(pixels.data,occupied,w,h,padding)
  ctx.putImageData(pixels,0,0)
  return pixels
}

// A selection retains its original texel-space extents until it is deselected.
// Recompute from that snapshot on every input, never from the previous frame.
export class IslandTransform {
  constructor(uv, ids, width, height, flipY = false) {
    this.uv = uv
    this.version = uv.version
    this.width = width
    this.height = height
    this.vScale = flipY ? -height : height
    this.ids = [...ids]
    this.base = new Float32Array(ids.size * 2)
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    this.ids.forEach((id, i) => {
      const u = uv.getX(id), v = uv.getY(id)
      this.base[2*i] = u
      this.base[2*i+1] = v
      left = Math.min(left, u)
      right = Math.max(right, u)
      top = Math.min(top, v)
      bottom = Math.max(bottom, v)
    })
    this.u = (left + right) / 2
    this.v = (top + bottom) / 2
    this.spanX = (right - left) * width
    this.spanY = (bottom - top) * height
    this.pose = {scale: 1, angle: 0, du: 0, dv: 0}
  }

  apply(pose) {
    const {scale, angle, du, dv} = pose
    if (!(scale > 0) || ![scale, angle, du, dv].every(Number.isFinite)) {
      throw new RangeError('Scale must be positive and all transform values must be finite.')
    }
    const radians = (angle % 360) * Math.PI / 180
    const c = Math.cos(radians) * scale, s = Math.sin(radians) * scale
    // Rotation is clockwise on screen for both GLB and vertically flipped FBX maps.
    this.ids.forEach((id, i) => {
      if (scale === 1 && radians === 0) {
        this.uv.setXY(id, this.base[2*i] + du, this.base[2*i+1] + dv)
        return
      }
      const x = (this.base[2*i] - this.u) * this.width
      const y = (this.base[2*i+1] - this.v) * this.vScale
      this.uv.setXY(id,
        this.u + du + (c*x - s*y) / this.width,
        this.v + dv + (s*x + c*y) / this.vScale)
    })
    this.pose = pose
    this.uv.needsUpdate = true
    this.version = this.uv.version
  }

  command(before, after) {
    return {undo: () => this.apply(before), redo: () => this.apply(after)}
  }
}

// A selection owns its clean texture and UV snapshot across repeated edits.
// Capture the map slot too: two slots can reference the same image.
export class UVTransform extends IslandTransform {
  constructor(mesh,uv,selection,texture,slot='map') {
    super(uv,selection.ids,texture?.image?.width||1024,texture?.image?.height||1024,texture?.flipY)
    this.mesh=mesh
    this.slot=slot
    this.texture=texture
    this.sourceTexture=texture
    this.sourceMaterial=mesh.material
  }
  command(before,after) {
    return {...super.command(before,after),basis:this}
  }
  // Vertex and edge operations can move individual points independently.
  // Keep their exact coordinates instead of inferring a single group pose.
  coordinateCommand(before) {
    const uv=this.uv
    const after=uv.array.slice()
    const set=data=>{
      uv.array.set(data)
      uv.needsUpdate=true
      this.version=uv.version
    }
    return {basis:this,undo:()=>set(before),redo:()=>set(after)}
  }
}

export function rotateByPointer(startAngle, startX, startY, x, y) {
  const turn = Math.atan2(startX*y - startY*x, startX*x + startY*y)
  return startAngle + turn * 180 / Math.PI
}
