import {attrName, topology} from './uv.js'

// Compare encoded 8-bit RGB to preserve deliberate breaks in the original.
// Mix in linear light so a bright and dark sample don't leave a dark line.
const sourceLimit = 32, resizedLimit = 64
export const linear = Array.from({length:256}, (_,i) => {
  const x = i / 255
  return Math.round(65535 * (x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4))
})
export function srgb(value) {
  const x = value / 65535
  return Math.round(255 * (x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055))
}

// Parameterize in image pixels, including non-square atlases and FBX's V flip.
// Only accept texel centers inside this triangle, even near a narrow corner.
function edgeSampler(uv, flipY, {start,end,inside}, {width,height}) {
  const x = i => uv.getX(i)*width
  const y = i => (flipY ? 1-uv.getY(i) : uv.getY(i))*height
  const ax=x(start), ay=y(start), bx=x(end), by=y(end), cx=x(inside), cy=y(inside)
  const dx=bx-ax, dy=by-ay, length=Math.hypot(dx,dy)
  const sign=Math.sign(dx*(cy-ay)-dy*(cx-ax))
  if (!sign || !length) return null
  const nx=-sign*dy/length, ny=sign*dx/length
  function sample(t,depth=.5) {
    // Sample inward and check the rounded center against all sides.
    const u=Math.floor(ax+t*dx+depth*nx), v=Math.floor(ay+t*dy+depth*ny)
    if (u<0 || v<0 || u>=width || v>=height) return -1
    const px=u+.5, py=v+.5
    if ((px-ax)*nx+(py-ay)*ny < 0 ||
        sign*((cx-bx)*(py-by)-(cy-by)*(px-bx)) < 0 ||
        sign*((ax-cx)*(py-cy)-(ay-cy)*(px-cx)) < 0) return -1
    return 4*(v*width+u)
  }
  return {length,sample}
}

function difference(data, a, b) {
  if (a<0 || b<0 || a===b || data[a+3]!==255 || data[b+3]!==255) return Infinity
  return Math.max(Math.abs(data[a]-data[b]), Math.abs(data[a+1]-data[b+1]), Math.abs(data[a+2]-data[b+2]))
}

function faceMaterials(mesh, texture, faceCount, slot='map') {
  if (!Array.isArray(mesh.material)) return () => mesh.material[slot]===texture ? mesh.material : null
  const faces = new Array(faceCount)
  for (const {start,count,materialIndex} of mesh.geometry.groups) {
    const mat = mesh.material[materialIndex]
    if (mat?.[slot]===texture) faces.fill(mat,start/3,(start+count)/3)
  }
  return i => faces[i]
}

// Read every linked mesh against the same snapshot. Accumulate all suggestions
// before writing, so shared texels are not blended repeatedly by successive LODs.
export function correctSeams(source, resized, meshes, texture, cached, boundary, bake) {
  if (texture.matrixAutoUpdate) texture.updateMatrix()
  if (!texture.matrix.equals(new texture.matrix.constructor())) return null
  const pixels=resized.data, pending=new Map()
  let corrected=0
  function contribute(i,j,target=i,weight=1) {
    let sums=pending.get(target)
    // At tight corners, the border itself takes precedence over falloff.
    if (sums && sums[4]>weight) return
    if (!sums || sums[4]<weight) pending.set(target,sums=[0,0,0,0,weight])
    for (let c=0;c<3;c++) sums[c]+=linear[pixels[j+c]]-linear[pixels[i+c]]
    sums[3]++
  }
  function feather(edge,t,i,j){
    // Carry the edge offset inward with cubic falloff, preserving detail.
    for(let d=1;d<boundary.radius;d++){
      const k=edge.sample(t,d+.5)
      if(k===i)continue
      if(k<0||boundary.map.owner[k/4]<=0||difference(pixels,i,k)>sourceLimit)break
      const x=d/boundary.radius
      contribute(i,j,k,1-x*x*(3-2*x))
    }
  }
  for (const mesh of meshes) {
    const geometry=mesh.geometry, uv=geometry.attributes[attrName(texture.channel)]
    if (!uv) return null
    for (let i=0;i<uv.count;i++) {
      const u=uv.getX(i), v=uv.getY(i)
      if (!(u>=0 && u<=1 && v>=0 && v<=1)) return null
    }
    const graph=cached?.mesh===mesh && cached.uv===uv ? cached.graph : topology(geometry,uv)
    const material=faceMaterials(mesh,texture,graph.faces.length,boundary?.slot??bake?.slot)
    const old=boundary?.before||bake?.original.get(mesh)||uv
    const moved=id=>uv.getX(id)!==old.getX(id)||uv.getY(id)!==old.getY(id)
    for (const [a,b] of graph.seams()) {
      if(boundary){
        const {polygons}=boundary
        if(polygons&&polygons.has(a.fi)===polygons.has(b.fi))continue
        // A vertex or edge edit may touch many faces. Only the splits with
        // a moved endpoint can require a new color correction.
        if(!moved(a.start)&&!moved(a.end)&&!moved(b.start)&&!moved(b.end))continue
      }
      const mat=material(a.fi)
      if (!mat || mat!==material(b.fi)) continue
      const left=edgeSampler(uv,texture.flipY,a,resized), right=edgeSampler(uv,texture.flipY,b,resized)
      if (!left || !right) continue
      const refLeft=edgeSampler(old,texture.flipY,a,source), refRight=edgeSampler(old,texture.flipY,b,source)
      if (!refLeft || !refRight) continue
      const steps=Math.ceil(Math.max(left.length,right.length))
      let changed=false
      for (let s=0;s<steps;s++) {
        const t=(s+.5)/steps
        const i=left.sample(t), j=right.sample(t)
        const gap=difference(pixels,i,j)
        if (!gap || gap>resizedLimit) continue
        if (difference(source.data,refLeft.sample(t),refRight.sample(t))>sourceLimit) continue
        if(boundary){
          const {map}=boundary
          if(map.owner[i/4]!==map.faces[a.fi]||map.owner[j/4]!==map.faces[b.fi])continue
          feather(left,t,i,j)
          feather(right,t,j,i)
        }
        contribute(i,j)
        contribute(j,i)
        changed=true
      }
      if (changed) corrected++
    }
  }
  for (const [index,sums] of pending) {
    for (let c=0;c<3;c++) {
      const adjusted=linear[pixels[index+c]]+sums[c]*sums[4]/(2*sums[3])
      pixels[index+c]=srgb(Math.min(65535,Math.max(0,adjusted)))
    }
    if(boundary&&sums[4]===1){
      const i=index/4
      boundary.map.gutter(pixels,i,i%resized.width,Math.floor(i/resized.width))
    }
  }
  return corrected
}
