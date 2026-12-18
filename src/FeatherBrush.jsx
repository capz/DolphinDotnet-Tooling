import React,{useEffect,useState} from 'react'
import {Eyedropper,Crosshair,LineSegment} from '@phosphor-icons/react'
import * as T from 'three'
import {FeatherMap,FeatherPaint} from './feather.js'
import {mats} from './assets'

function allowedFaces(mesh,texture,slot) {
  if(!Array.isArray(mesh.material))return ()=>true
  const groups=mesh.geometry.groups.filter(g=>mesh.material[g.materialIndex]?.[slot]===texture)
  return i=>groups.some(g=>3*i>=g.start&&3*i<g.start+g.count)
}

// Choose in screen space so zoom, model units and UV scale do not change
// the pick tolerance. Only consider edges of the frontmost hit triangle.
function nearbyEdge(p,view,map){
  const {clientWidth:w,clientHeight:h}=view.renderer.domElement
  const project=v=>{
    const q=v.clone().project(view.camera)
    return new T.Vector2(q.x*w/2,q.y*h/2)
  }
  const point=project(p.world)
  const ids=map.graph.faces[p.faceIndex]
  const world=ids.map(id=>p.object.getVertexPosition(id,new T.Vector3()).applyMatrix4(p.object.matrixWorld))
  const screen=world.map(project)
  let closest=12,index=-1
  screen.forEach((a,i)=>{
    const ab=screen[(i+1)%3].clone().sub(a)
    if(!ab.lengthSq())return
    const t=T.MathUtils.clamp(point.clone().sub(a).dot(ab)/ab.lengthSq(),0,1)
    const d=point.distanceTo(a.clone().addScaledVector(ab,t))
    if(d<closest){index=i;closest=d}
  })
  if(index<0)return null
  const next=(index+1)%3
  const pair=map.graph.sharedEdge(ids[index],ids[next])
  if(!pair||pair.some(e=>map.faces[e.fi]<=0))return null
  return {pair,world:[world[index],world[next]]}
}

export class FeatherSession {
  constructor({mesh,texture,slot,uv,t,asset,refresh,notify}) {
    if(!uv||!texture?.image)throw Error('Choose a Base color or Emission texture with UVs.')
    if(texture.matrixAutoUpdate)texture.updateMatrix()
    if(!texture.matrix.equals(new T.Matrix3()))throw Error('Feather brush needs a map without a UV transform.')
    const {width:w,height:h}=texture.image
    if(w*h>16777216)throw Error('Feather brush supports textures up to 16 megapixels.')
    this.mesh=mesh
    this.texture=texture
    this.slot=slot
    this.users=asset.meshes.filter(m=>mats(m).some(a=>a[slot]===texture))
    this.shared=false
    this.refresh=refresh
    this.notify=notify
    const map=new FeatherMap(t,uv,texture.flipY,w,h,allowedFaces(mesh,texture,slot))
    this.canvas=document.createElement('canvas')
    this.canvas.width=w
    this.canvas.height=h
    this.ctx=this.canvas.getContext('2d',{willReadFrequently:true})
    this.ctx.drawImage(texture.image,0,0)
    this.image=this.ctx.getImageData(0,0,w,h)
    this.paint=new FeatherPaint(map,this.image.data.slice(),this.image.data)
    this.preview=texture.clone()
    this.preview.source=new T.Source(this.canvas)
    this.preview.needsUpdate=true
    this.materials=new Map()
    this.paint.mode='edge'
    this.paint.strength=100
    this.picking='edge'
    this.original=false
    this.version=0
  }

  get dirty(){return this.paint.dirty}
  get label(){return this.picking==='edge'?'Select edge':this.picking==='color'?'Sample texture':this.picking===0?'Pick A':this.picking===1?'Pick B':'Feather'}
  get visibleTexture(){return this.original?this.texture:this.preview}
  get edge(){return this.original?null:this.paint.selectedEdge||this.hoverEdge}

  // Only replace materials on the viewport clone. Document textures stay
  // untouched until Apply, even when several meshes share the same source.
  display(model) {
    if(this.original)return
    const apply=m=>{
      if(m[this.slot]!==this.texture)return m
      if(!this.materials.has(m)){
        const preview=m.clone()
        preview[this.slot]=this.preview
        this.materials.set(m,preview)
      }
      return this.materials.get(m)
    }
    model.traverseVisible(o=>{
      if(o.isMesh&&(this.shared||o.geometry===this.mesh.geometry))
        o.material=Array.isArray(o.material)?o.material.map(apply):apply(o.material)
    })
  }
  dispose(){
    cancelAnimationFrame(this.frame)
    this.preview.dispose()
    for(const m of this.materials.values())m.dispose()
  }
  flush(){
    this.ctx.putImageData(this.image,0,0)
    this.preview.needsUpdate=true
    this.version++
    this.refresh()
  }
  schedule(pixels=false) {
    this.pending ||= pixels
    if(this.frame)return
    this.frame=requestAnimationFrame(()=>{
      this.frame=null
      if(this.pending)this.flush()
      else this.refresh()
      this.pending=false
    })
  }
  step(redo){
    if(this.paint.active)return
    this.paint.step(redo)
    this.hoverEdge=null
    this.original=false
    this.flush()
  }
  configure(key,value){
    this.paint[key]=value
    if(this.cursor&&this.picking===null)this.centers=this.paint.footprint(this.cursor)
    if(this.dirty||this.paint.selectedEdge){
      this.paint.replay()
      this.flush()
    }else this.refresh()
  }

  chooseSource(mode){
    if(this.dirty)return this.notify('Undo the preview strokes or apply the blend before switching tools.')
    this.paint.mode=mode
    this.paint.strength=mode==='edge'?100:80
    this.paint.samples=[null,null]
    this.paint.color=null
    this.paint.past=[]
    this.paint.future=[]
    this.picking=mode==='both'?0:mode
    this.hoverEdge=null
    this.centers=null
    this.refresh()
  }
  sampleColor(x,y){
    if(this.original)return this.notify('Turn off Show original to sample the preview.')
    try{
      this.paint.pickColor(x,y)
      this.picking=null
      this.notify('')
      if(this.dirty)this.flush()
      else this.refresh()
    }catch(error){this.notify(error.message)}
  }

  point(hit) {
    if(!hit||hit.object.geometry!==this.mesh.geometry)return null
    const {face,barycoord:q,faceIndex}=hit
    const {points,faces}=this.paint.map
    if(faces[faceIndex]<=0)return null
    const a=points[face.a],b=points[face.b],c=points[face.c]
    const uvArea=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))
    if(!uvArea)return null
    return {x:q.x*a.x+q.y*b.x+q.z*c.x,y:q.x*a.y+q.y*b.y+q.z*c.y,
      label:faces[faceIndex],world:hit.point,uvArea,face,faceIndex,object:hit.object}
  }
  hover(hit,view){
    const p=this.original?null:this.point(hit)
    this.cursor=p
    this.hoverEdge=this.picking==='edge'&&p?nearbyEdge(p,view,this.paint.map):null
    this.centers=this.picking===null?this.paint.footprint(p):null
    this.schedule()
  }

  begin(hit,view) {
    const paint=this.paint
    this.hover(hit,view)
    if(this.original){this.notify('Turn off Show original to continue painting.');return}
    if(this.picking==='edge'){
      if(!this.hoverEdge)return this.notify('Click near an edge shared by two faces using the selected texture.')
      paint.selectEdge(this.hoverEdge)
      this.notify('')
      this.flush()
      return
    }
    if(this.picking==='color'){this.notify('Click a color on the flat texture first.');return}
    if(!this.cursor){this.notify('Pick a face on the selected mesh and texture.');return}
    if(this.picking!==null){
      try{
        paint.pick(this.picking,this.cursor)
        this.picking=!paint.samples[0]?0:!paint.samples[1]?1:null
        this.hover(hit)
      }catch(error){this.notify(error.message)}
      return
    }
    if(!this.centers){
      this.notify(paint.continuous?'Brush inside the selected island.':'Start the stroke within the brush radius of the shared edge.')
      return
    }
    paint.begin()
    paint.add(this.centers)
    this.schedule(true)
    return {
      move:(_,next)=>{
        this.hover(next)
        paint.add(this.centers)
        this.schedule(true)
      },
      finish:cancel=>{
        const changed=paint.finish(cancel)
        if(!cancel&&!changed)this.notify('No change here. Brush over the sampled colors near the join.')
        this.schedule(true)
      }
    }
  }
}

function Setting({brush,name,title,min,max}) {
  const value=brush.paint[name]
  const [draft,setDraft]=useState(null)
  const set=n=>{if(Number.isInteger(n)&&n>=min&&n<=max)brush.configure(name,n)}
  return <>
    <label className="row">{title}<input type="number" min={min} max={max} value={draft??value}
      onChange={e=>{setDraft(e.target.value);set(e.target.valueAsNumber)}}
      onBlur={()=>setDraft(null)} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}}/></label>
    <input type="range" min={min} max={max} value={value} aria-label={title} onChange={e=>set(+e.target.value)}/>
  </>
}

export function FeatherTools({brush,apply,cancel,Switch}) {
  const {paint,picking}=brush
  const color=paint.mode==='color',edge=paint.mode==='edge'
  const source=color||edge?paint.mode:'both'
  const hex=paint.color&&'#'+paint.color.rgb.map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase()
  const hint=brush.original?'Showing the original. Turn off to continue painting.':
    edge?(!paint.selectedEdge?'Click an edge between two faces on the model.':
      paint.changed?'Both sides sampled along the edge.':'No blend here. Check contrast, opacity and UV overlap.'):
    picking==='color'?(brush.dirty?'Click a pixel to recolor all preview strokes.':'Click a color on the flat texture.'):
    picking===0?'Pick a patch of paint on the model.':picking===1?'Pick the other side of the join on the model.':
    brush.dirty?'Previewing the blend. Check the join before applying.':
    paint.continuous?'Brush along the color transition on the model.':'Brush along the shared edge on the model.'
  return <>
    <div className="section">
      <div className="seg feather-modes">
        {[['edge','Edge'],['both','Two regions'],['color','Pick color']].map(([key,title])=>
          <button key={key} className={source===key?'active':''} aria-pressed={source===key}
            onClick={()=>source!==key&&brush.chooseSource(key)}>{title}</button>)}
      </div>
      {edge?<div className="edge-status" role="status">
        <LineSegment weight="fill" aria-hidden="true"/>
        <div><h3>{paint.selectedEdge?'1 shared edge':'Select an edge'}</h3><p>{hint}</p></div>
      </div>:color?<div className="feather-picks feather-color">
        <button className={picking==='color'?'next':''} aria-pressed={picking==='color'} disabled={brush.original}
          onClick={()=>{
            brush.picking=picking==='color'&&hex?null:'color'
            brush.centers=null
            brush.refresh()
          }}><Eyedropper/>Sample texture</button>
        <output aria-label="Picked color"><i style={{background:hex}}/>{hex||'—'}</output>
      </div>:<div className="feather-picks">
        {paint.samples.map((p,i)=><button key={i} className={picking===i?'next':''}
          aria-pressed={picking===i} onClick={()=>{
            if(brush.dirty)return brush.notify('Undo the preview strokes or apply the blend before picking new regions.')
            brush.picking=i
            brush.centers=null
            brush.refresh()
          }}>
          {p&&<i style={{background:'rgb('+p.rgb.join(',')+')'}}/>}
          {(p&&picking!==i?'Region ':'Pick ')+(i?'B':'A')}
        </button>)}
      </div>}
      {!edge&&<p role="status">{hint}</p>}
    </div>
    <div className="section feather-controls">
      <h3>{edge?'Edge blend':'Feather brush'}</h3>
      <Setting brush={brush} title="Radius (px)" name="radius" min={2} max={128}/>
      <Setting brush={brush} title="Strength (%)" name="strength" min={1} max={100}/>
      {source==='both'&&<label className="row">Blend<select value={paint.mode} onChange={e=>brush.configure('mode',e.target.value)}>
        <option value="both">Both sides</option>
        <option value="toB">Match A to B</option>
        <option value="toA">Match B to A</option>
      </select></label>}
    </div>
    <div className="section feather-actions">
      {brush.users.length>1&&<Switch value={brush.shared} set={value=>{brush.shared=value;brush.refresh()}}>All {brush.users.length} linked meshes</Switch>}
      <Switch disabled={!brush.dirty} value={brush.original} set={value=>{
        brush.original=value
        brush.hover(null)
        brush.refresh()
      }}>Show original</Switch>
      <button className="primary" disabled={!brush.dirty||!paint.changed||brush.original} onClick={apply}>Apply blend</button>
      <button className="wide" onClick={cancel}>Cancel</button>
    </div>
  </>
}

function markers(brush,position) {
  if(brush.original||(!brush.cursor&&brush.picking===null))return null
  return brush.paint.samples.map((p,i)=>p&&<div key={i} aria-hidden="true"
    className={'feather-pin '+(i?'b':'a')} style={position(p)}>{i?'B':'A'}</div>)
}

function EdgeLine({a,b}){
  if(a.display==='none'||b.display==='none')return null
  const dx=b.left-a.left,dy=b.top-a.top
  return <i className="feather-edge" aria-hidden="true" style={{
    ...a,width:Math.hypot(dx,dy),transform:'rotate('+Math.atan2(dy,dx)+'rad)'
  }}/>
}

export function AtlasBrush({brush,ox,oy,factor}) {
  const position=p=>({left:ox+p.x*factor,top:oy+p.y*factor})
  const size=2*factor*brush.paint.radius
  if(brush.edge){
    const {points}=brush.paint.map
    return brush.edge.pair.map(({start,end},i)=>
      <EdgeLine key={i} a={position(points[start])} b={position(points[end])}/>)
  }
  return <>
    {brush.paint.color&&!brush.original&&<Crosshair aria-hidden="true" className="feather-sample" style={position(brush.paint.color)}/>}
    {markers(brush,position)}
    {brush.centers?.map((p,i)=><div key={i} className="feather-ring" style={{
      ...position(p),width:size,height:size,clipPath:p.angle!=null?'inset(49% 0 0 0)':undefined,
      transform:'translate(-50%,-50%) rotate('+(p.angle||0)+'rad)'
    }}/>)}
  </>
}

export function ModelBrush({brush,view}) {
  const [,redraw]=useState(0)
  useEffect(()=>{
    const update=()=>redraw(i=>i+1)
    view.controls.addEventListener('change',update)
    return ()=>view.controls.removeEventListener('change',update)
  },[view])
  const el=view.renderer.domElement
  function screen(world) {
    const p=world.clone().project(view.camera)
    return {left:(p.x+1)*el.clientWidth/2,top:(1-p.y)*el.clientHeight/2,
      display:p.z<-1||p.z>1?'none':undefined}
  }
  if(brush.edge){
    const [a,b]=brush.edge.world
    return <EdgeLine a={screen(a)} b={screen(b)}/>
  }
  const p=brush.cursor
  let size
  if(p&&brush.centers){
    const [a,b,c]=['a','b','c'].map(k=>screen(p.object.getVertexPosition(p.face[k],new T.Vector3()).applyMatrix4(p.object.matrixWorld)))
    const area=Math.abs((b.left-a.left)*(c.top-a.top)-(b.top-a.top)*(c.left-a.left))
    size=2*brush.paint.radius*Math.sqrt(area/p.uvArea)
  }
  return <>
    {markers(brush,p=>screen(p.world))}
    {size>0&&<div className="feather-ring" style={{...screen(p.world),width:size,height:size}}/>}
  </>
}
