import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute} from 'three'
import {topology} from '../src/uv.js'
import {FeatherMap,FeatherPaint} from '../src/feather.js'

const A=[100,125,155,255],B=[124,119,150,255]
function fixture({continuous=false,reverse=false,flip=false,overlap=false,disconnect=false,heightRatio=1,allowed}={}) {
  const w=64,h=32,geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute([
    0,0,0,1,0,0,1,1,0,0,1,0, 1,0,0,2,0,0,2,1,0,1,1,0
  ],3))
  if(disconnect)geo.attributes.position.setZ(4,1)
  const x=continuous?24:40
  const uv=new Float32BufferAttribute([0,0,24,0,24,h,0,h, x,0,x+24,0,x+24,h,x,h],2)
  for(let i=0;i<8;i++){
    const y=uv.getY(i)/h
    uv.setXY(i,uv.getX(i)/w,i>3?(reverse?1-y:y)*heightRatio:y)
  }
  geo.setAttribute('uv',uv)
  geo.setIndex([0,1,2,0,2,3,4,5,6,4,6,7,...overlap?[0,1,2]:[]])
  const t=topology(geo,uv)
  const map=new FeatherMap(t,uv,flip,w,h,allowed)
  const src=new Uint8ClampedArray(w*h*4)
  const offset=(u,v)=>(v*w+u)*4
  for(let i=0;i<w*h;i++)src.set(i%w<24?A:i%w>=x?B:[10,20,30,255],4*i)
  const paint=new FeatherPaint(map,src)
  const read=(x,y)=>Array.from(paint.output.slice(offset(x,y),offset(x,y)+4))
  const left=(x,y)=>({label:map.faces[0],x,y})
  const right=(x,y)=>({label:map.faces[2],x,y})
  const select=()=>{
    paint.pick(0,left(10,12))
    paint.pick(1,right(x+12,12))
    paint.radius=10
    paint.strength=100
  }
  const stroke=(...points)=>{
    paint.begin()
    for(const p of points)paint.add(paint.footprint(p))
    return paint.finish()
  }
  return {paint,map,read,src,offset,left,right,select,stroke,uv}
}

function blendEdge({paint,map},radius=8){
  paint.mode='edge'
  paint.strength=100
  paint.radius=radius
  paint.selectEdge({pair:map.graph.sharedEdge(1,2)})
}

test('Edge samples along the entire join, including continuous UVs and mirrored FBX charts',()=>{
  for(const options of [{},{continuous:true},{reverse:true},{flip:true,reverse:true}]){
    const f=fixture(options),{map,src,offset,read,paint}=f
    const x=options.continuous?24:40
    const row=y=>options.reverse?31-y:y
    for(let y=0;y<32;y++){
      src[offset(23,y)]+=y
      src[offset(x,row(y))]+=y
    }
    const original=src.slice()
    assert.deepEqual(map.graph.sharedEdge(7,4),map.graph.sharedEdge(1,2))
    blendEdge(f)
    assert.ok(paint.changed)
    for(let y=1;y<31;y++){
      assert.deepEqual(read(23,y),read(x,row(y)))
      assert.ok(Math.abs(read(23,y)[0]-112-y)<2)
    }
    assert.ok(read(21,16)[0]>read(18,16)[0]&&read(18,16)[0]>A[0])
    assert.deepEqual(read(15,16),A)
    if(!options.continuous)assert.deepEqual(read(24,16),read(23,16))
    assert.deepEqual(src,original)
  }
})

test('Edge matches fractional distances on unequal UV edges and protects markings, alpha and blocked faces',()=>{
  const f=fixture({heightRatio:.5}),{src,read,offset}=f
  for(let y=0;y<16;y++)src[offset(40,y)]+=y*2
  src.set([254,45,20,255],offset(40,5))
  src[offset(23,16)+3]=80
  src.set([11,12,13,255],offset(21,20))
  blendEdge(f)
  assert.deepEqual(read(23,10),A)
  assert.deepEqual(read(40,5),[254,45,20,255])
  assert.deepEqual(read(23,16),[...A.slice(0,3),80])
  assert.deepEqual(read(23,20),read(40,10))
  assert.notDeepEqual(read(23,20),read(23,4))
  assert.deepEqual(read(21,20),[11,12,13,255])
  assert.deepEqual(read(20,20),A)
  const blocked=fixture({allowed:i=>i<2})
  blendEdge(blocked)
  assert.deepEqual(blocked.paint.output,blocked.src)
  assert.equal(blocked.paint.dirty,false)
  assert.equal(f.map.graph.sharedEdge(0,1),null)
  assert.equal(fixture({overlap:true}).map.graph.sharedEdge(1,2),null)
  assert.equal(fixture({disconnect:true}).map.graph.sharedEdge(1,2),null)
})

test('Diagonal edges through texel centers do not leave a line of unblended pixels',()=>{
  for(const h of [64,45,19]){
    const w=64,geo=new BufferGeometry()
    geo.setAttribute('position',new Float32BufferAttribute([0,0,0,1,0,0,1,1,0,0,1,0],3))
    geo.setIndex([0,1,2,0,2,3])
    const uv=new Float32BufferAttribute([0,0,1,0,1,1,0,1],2)
    const graph=topology(geo,uv)
    const map=new FeatherMap(graph,uv,false,w,h)
    const src=new Uint8ClampedArray(w*h*4)
    const depth=(x,y)=>(h*(x+.5)-w*(y+.5))/Math.hypot(w,h)
    for(let i=0;i<w*h;i++)src.set([depth(i%w,Math.floor(i/w))>0?100:140,150,155,255],4*i)
    const paint=new FeatherPaint(map,src)
    paint.mode='edge'
    paint.strength=100
    paint.radius=6
    paint.selectEdge({pair:graph.sharedEdge(0,2)})
    for(let y=1;y<h-1;y++)for(let x=2;x<w-2;x++){
      if(Math.abs(depth(x,y))<1)assert.equal(paint.output[4*(y*w+x)],122)
    }
  }
})

test('Selecting a different edge replaces the preview and undo restores the last edge',()=>{
  const f=fixture(),{paint,map,src,read}=f
  blendEdge(f)
  const original=paint.output.slice()
  paint.strength=50
  paint.replay()
  assert.ok(read(23,16)[0]>A[0]&&read(23,16)[0]<read(40,16)[0])
  paint.strength=100
  paint.replay()
  assert.deepEqual(paint.output,original)
  paint.selectEdge({pair:map.graph.sharedEdge(0,2)})
  assert.deepEqual(paint.output,src)
  assert.equal(paint.dirty,false)
  paint.step(false)
  assert.deepEqual(paint.output,original)
  paint.step(false)
  assert.deepEqual(paint.output,src)
  paint.step(true)
  assert.deepEqual(paint.output,original)
})

test('Picker samples one image pixel and feathers both mirrored seam edges from either side',()=>{
  for(const flip of [true,false]){
    const {paint,read,src,offset,left,right,stroke}=fixture({reverse:true,flip})
    paint.mode='color'
    paint.radius=9
    paint.strength=100
    const target=[156,170,180,255]
    src.set(target,offset(8,4))
    src[offset(22,25)+3]=127
    paint.output.set(src)
    const a={...left(23,25.5),faceIndex:0},b={...right(40,6.5),faceIndex:3}
    assert.equal(paint.footprint(a),null)
    assert.throws(()=>paint.pickColor(-.01,2),/inside/)
    assert.throws(()=>paint.pickColor(22,25),/opaque/)
    paint.pickColor(8.9,4.2)
    assert.deepEqual(paint.color,{x:8.5,y:4.5,rgb:target.slice(0,3)})
    assert.deepEqual(paint.footprint(a),paint.footprint(b))
    assert.ok(stroke(a,b))
    assert.ok(read(23,25)[0]>=155&&read(40,6)[0]>=155)
    assert.ok(read(19,25)[0]>A[0]&&read(19,25)[0]<155)
    assert.deepEqual(read(22,25),[...A.slice(0,3),127])
    assert.deepEqual(read(40,25),B)
    assert.deepEqual(read(24,25),read(23,25))
    paint.pickColor(3,10)
    assert.deepEqual(read(23,25),A)
    const result=paint.output.slice()
    paint.step(false)
    assert.deepEqual(paint.output,src)
    paint.step(true)
    assert.deepEqual(paint.output,result)
  }
})

test('Picked paint crosses continuous UVs and respects blocked texels and other materials',()=>{
  for(const options of [{continuous:true},{allowed:i=>i<2},{overlap:true},{disconnect:true}]){
    const {paint,read,left,stroke}=fixture(options)
    paint.mode='color'
    paint.radius=6
    paint.pickColor(31,16)
    stroke({...left(23,16),faceIndex:0})
    if(options.continuous)assert.notDeepEqual(read(23,16),A)
    else if(options.overlap)assert.deepEqual(read(23,16),A)
    else {
      assert.deepEqual(read(40,16),B)
      assert.notDeepEqual(read(23,16),A)
    }
  }
})

test('Two islands meet at the stroke, fall off smoothly, and only the nearest two gutter pixels change',()=>{
  const {paint,map,read,src,left,select,stroke,uv}=fixture()
  const original=src.slice(),coords=uv.array.slice()
  select()
  assert.equal(map.owner.filter(n=>n>0).length,2*24*32)
  assert.ok(stroke(left(23,16)))
  assert.ok(Math.abs(read(23,16)[0]-read(40,16)[0])<=2)
  assert.ok(read(23,16)[0]>read(18,16)[0]&&read(18,16)[0]>A[0])
  assert.deepEqual(read(13,16),A)
  assert.deepEqual(read(25,16),read(23,16))
  assert.deepEqual(read(38,16),read(40,16))
  assert.deepEqual(read(26,16),[10,20,30,255])
  assert.deepEqual(src,original)
  assert.deepEqual(uv.array,coords)
  const result=paint.output.slice()
  assert.equal(stroke(left(23,16)),false)
  assert.deepEqual(paint.output,result)
})

test('One-sided matching leaves the reference side exact on both continuous and split charts',()=>{
  for(const continuous of [true,false])for(const mode of ['toA','toB']){
    const {paint,select,read,stroke,left}=fixture({continuous})
    select()
    paint.mode=mode
    stroke(left(24,16))
    const target=mode==='toA'?A:B
    for(const x of [23,continuous?24:40]){
      assert.deepEqual(read(x,16),target)
    }
    assert.deepEqual(read(mode==='toA'?20:continuous?27:43,16),target)
  }
})

test('Opposite edge coordinates are aligned on mirrored charts including flipped FBX maps',()=>{
  for(const flip of [true,false]){
    const {stroke,right,select,read}=fixture({reverse:true,flip})
    select()
    stroke(right(40.5,6.5))
    assert.deepEqual(read(23,25),read(40,6))
    assert.notDeepEqual(read(23,25),A)
    assert.deepEqual(read(23,6),A)
  }
})

test('A shorter matching UV edge receives the same fractional position along the join',()=>{
  const {paint,select,stroke,read,left}=fixture({heightRatio:.5})
  select()
  paint.radius=3
  assert.deepEqual(paint.footprint(left(23.5,24)).map(p=>p.y),[24,12])
  stroke(left(23.5,24))
  assert.ok(read(40,12)[0]<B[0])
  assert.ok(read(23,24)[0]>A[0])
  assert.deepEqual(read(40,24),B)
})

test('A chart wrapped around a prism has two edge footprints on the same island',()=>{
  const geo=new BufferGeometry()
  const positions=[],coords=[],indices=[]
  const corners=[[0,0],[1,0],[1,1],[0,1],[0,0]]
  corners.forEach(([x,z],i)=>{
    positions.push(x,0,z,x,1,z)
    coords.push(i/4,0,i/4,1)
    const j=i*2
    if(i<4)indices.push(j,j+2,j+3,j,j+3,j+1)
  })
  const uv=new Float32BufferAttribute(coords,2)
  geo.setAttribute('position',new Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',uv)
  geo.setIndex(indices)
  const map=new FeatherMap(topology(geo,uv),uv,false,64,32)
  const source=new Uint8ClampedArray(64*32*4)
  for(let i=0;i<64*32;i++)source.set(i%64<32?A:B,4*i)
  const paint=new FeatherPaint(map,source)
  const pick=x=>({x,y:14.5,label:map.faces[0]})
  paint.pick(0,pick(6))
  paint.pick(1,pick(58))
  paint.radius=8
  paint.strength=100
  assert.ok(paint.continuous)
  assert.equal(paint.footprint(pick(32)).length,1)
  paint.begin()
  paint.add(paint.footprint(pick(63)))
  paint.finish()
  const red=x=>paint.output[4*(64*14+x)]
  assert.ok(Math.abs(red(0)-red(63))<=2)
  assert.equal(red(10),A[0])
  assert.equal(red(54),B[0])
})

test('Reject unsafe samples and refuse to bridge unrelated charts or other materials',()=>{
  assert.throws(fixture({disconnect:true}).select,/sharing a 3D edge/)
  assert.throws(fixture({allowed:i=>i<2}).select,/non-overlapping/)
  const {map,paint,left,src,offset}=fixture({overlap:true})
  assert.equal(map.owner[3*64+20],-1)
  assert.throws(()=>paint.pick(0,left(20,3)),/non-overlapping/)
  src[offset(4,24)+3]=0
  assert.throws(()=>paint.pick(0,left(4,24)),/opaque/)
  const uv=new Float32BufferAttribute([-1,.5],2)
  assert.throws(()=>new FeatherMap(null,uv,false,1,1),/single atlas/)
})

test('Strong markings, alpha, fine variations and distant pixels survive the blend',()=>{
  const {paint,src,offset,read,select,stroke,left}=fixture()
  for(const [x,color] of [[22,[234,50,12,255]],[21,[100,125,155,128]],[20,[105,130,160,255]]]){
    src.set(color,offset(x,16))
  }
  paint.output.set(src)
  select()
  stroke(left(23,16))
  assert.deepEqual(read(22,16),[234,50,12,255])
  assert.deepEqual(read(21,16),[100,125,155,128])
  assert.ok(read(20,16)[0]>read(20,15)[0])
  assert.deepEqual(read(23,0),A)
})

test('Draft strokes replay deterministically and cancel never consumes a history step',()=>{
  const {paint,select,stroke,left,src}=fixture()
  select()
  stroke(left(24,7),left(24,10))
  const first=paint.output.slice()
  paint.begin()
  paint.add(paint.footprint(left(24,25)))
  paint.finish(true)
  assert.deepEqual(paint.output,first)
  stroke(left(24,25))
  const last=paint.output.slice()
  assert.notDeepEqual(first,last)
  paint.step(false)
  assert.deepEqual(paint.output,first)
  paint.step(false)
  assert.deepEqual(paint.output,src)
  paint.step(true)
  paint.step(true)
  assert.deepEqual(paint.output,last)
  paint.strength=40
  paint.replay()
  assert.notDeepEqual(paint.output,last)
  paint.strength=100
  paint.replay()
  assert.deepEqual(paint.output,last)
})

test('Fast and slow straight strokes have the same continuous falloff',()=>{
  const fast=fixture(),slow=fixture()
  fast.select()
  slow.select()
  fast.stroke(fast.left(24,2),fast.left(24,30))
  slow.stroke(...Array.from({length:29},(_,i)=>slow.left(24,i+2)))
  assert.deepEqual(fast.paint.output,slow.paint.output)
})

test('Bounded draft history retains paint older than 25 strokes and can still be cancelled',()=>{
  const {paint,select,stroke,left,src}=fixture()
  select()
  paint.radius=2
  stroke(left(24,.5))
  const oldest=paint.output.slice()
  for(let i=1;i<=25;i++)stroke(left(24,i+.5))
  const complete=paint.output.slice()
  assert.equal(paint.past.length,25)
  for(let i=0;i<25;i++)paint.step(false)
  assert.deepEqual(paint.output,oldest)
  assert.ok(paint.dirty)
  assert.notDeepEqual(src,paint.output)
  for(let i=0;i<25;i++)paint.step(true)
  assert.deepEqual(paint.output,complete)
})
