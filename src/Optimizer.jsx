import React,{useEffect,useMemo,useRef,useState} from 'react'
import * as T from 'three'
import {Check,WarningCircle} from '@phosphor-icons/react'
import {Switch,Dropdown} from './Editor'
import {Viewport,useThumbnails,displayPositions} from './Viewport'
import {optimizerSession,remember,destination,optimizeLevel,disposeLevel,installLevel} from './atlasBaker.js'
import {sizes,priorities} from './packing'
import {minimums,radii,tools,modes} from './projectFormat'
import {paintStroke,pickFaces} from './priority'
import {slots} from './assets'
import './optimizer.css'

const colors=['#b888fa','#55afef','#51d88b','#f4b545','#ff605e']
const pixels=n=>[n,n+' px']
const amount=n=>Number(n.toFixed(1))
const memory=n=>n>=1048576?amount(n/1048576)+' MiB':amount(n/1024)+' KiB'
const percent=n=>Math.floor(100*n)+'%'

export function newDraft(asset,session=optimizerSession(asset)){
  return {session,output:destination(session),config:session.config,view:session.view,past:[],future:[],results:[]}
}

// Decorate the viewport clone only. Keep the underlying mesh available for
// raycasts and never put priority colors on exported materials.
function tint(model,parts){
  const overlays=[]
  model.traverseVisible(object=>{
    if(!object.isMesh)return
    const part=parts.find(p=>p.mesh.geometry===object.geometry)
    if(!part)return
    const indices=priorities.map(()=>[])
    part.weights.forEach((p,i)=>{
      if(p===2||!part.channel(i))return
      indices[p].push(...part.graph(part.channel(i)).faces[i])
    })
    let position
    for(const [p,ids] of indices.entries()){
      if(!ids.length)continue
      const geometry=new T.BufferGeometry()
      position??=displayPositions(part.mesh)
      geometry.setAttribute('position',position)
      geometry.setIndex(ids)
      const material=new T.MeshBasicMaterial({color:colors[p],transparent:true,opacity:.57,
        side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2})
      const overlay=new T.Mesh(geometry,material)
      overlay.renderOrder=10;overlay.raycast=()=>{}
      overlays.push(overlay);object.add(overlay)
    }
  })
  return ()=>overlays.forEach(o=>{o.geometry.dispose();o.material.dispose()})
}

function AtlasPreview({result}){
  const [id,choose]=useState(0)
  const ref=useRef()
  const item=result?.maps[id]||result?.maps[0]
  useEffect(()=>{
    if(!item)return
    const canvas=ref.current,ctx=canvas.getContext('2d')
    canvas.width=canvas.height=1024
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(item.texture.image,0,0,1024,1024)
    const s=1024/item.layout.size
    ctx.lineWidth=2
    for(const {group,x,y,w,h} of item.layout.items){
      ctx.strokeStyle=colors[group.priority]
      ctx.strokeRect(x*s,(item.texture.flipY?item.layout.size-y-h:y)*s,w*s,h*s)
    }
  },[item])
  if(!item)return <div className="empty">No texture on this level</div>
  return <div className="packed">
    <select aria-label="Atlas map" value={result.maps.indexOf(item)} onChange={e=>choose(+e.target.value)}>
      {result.maps.map((v,i)=><option key={i} value={i}>{v.mesh} · {slots[v.slot]}</option>)}
    </select>
    <canvas ref={ref} aria-label="Packed texture atlas"/>
    <div>{result.size} × {result.size} px · {item.layout.pad} px padding · {item.layout.items.length} regions</div>
  </div>
}

function usePreview(draft,rev){
  const {session,config,output}=draft
  const [preview,setPreview]=useState({})
  useEffect(()=>{
    let timer,level=0,stopped=false
    const results=[]
    function run(){
      if(stopped)return
      try{
        if(!session.before)throw Error('No texture images found. Add an image in Texture first.')
        results.push(optimizeLevel(session,level,config))
        if(++level<session.levels.length){timer=setTimeout(run,0);return}
        results.forEach((r,i)=>installLevel(session,output,i,r))
        draft.results.forEach(disposeLevel)
        draft.results=results
        setPreview({results,rev})
      }catch(error){
        results.forEach(disposeLevel)
        setPreview({error:session.display.variants[level].label+' · '+error.message,rev})
      }
    }
    timer=setTimeout(run,90)
    return ()=>{stopped=true;clearTimeout(timer);if(results!==draft.results)results.forEach(disposeLevel)}
  },[rev,session,config,draft,output])
  useEffect(()=>()=>{if(!draft.applied)draft.results.forEach(disposeLevel);session.pixels.clear()},[draft,session])
  return {output,...preview,pending:preview.rev!==rev}
}

function warningFor(results,variants){
  return results.flatMap((r,i)=>r.retained>=1?[]:[variants[i].label+' retains '+percent(r.retained)+
    ' of Critical resolution. '+(r.suggested?'Full detail needs about '+r.suggested+' px.':'Protect fewer regions.')])
}

export function Optimizer({draft,finish,views,notify,update,rev}){
  const {session,config}=draft,{display,levels}=session
  const {variants}=display
  const view=draft.view
  const [index,choose]=useState(view?.index??0),[tool,setTool]=useState(view?.tool??'Island'),[mode,setMode]=useState(view?.mode??'Model')
  const [priority,assign]=useState(view?.priority??4),[overlay,setOverlay]=useState(view?.overlay??true),[linked,link]=useState(view?.linked??true)
  const [radius,setRadius]=useState(view?.radius??24),[active,enable]=useState(true)
  draft.view={index,tool,mode,priority,overlay,linked,radius}
  const [leftWire,wireLeft]=useState(false),[rightWire,wireRight]=useState(false)
  const [paintRev,redraw]=React.useReducer(n=>n+1,0)
  const decorate=useMemo(()=>overlay?model=>tint(model,levels[index]):null,[index,levels,overlay,rev,paintRev])
  const preview=usePreview(draft,rev)
  const {results,output,error,pending}=preview
  const thumbnails=useThumbnails(output,preview.rev,2)
  const bytes=results?.reduce((sum,r)=>sum+r.bytes,0)
  const warnings=results?warningFor(results,variants):[]
  const current=results?.[index]
  function record(command){
    draft.past.push(command)
    if(draft.past.length>25)draft.past.shift()
    draft.future.length=0
    update()
  }
  draft.step=redo=>{
    const from=redo?draft.future:draft.past,to=redo?draft.past:draft.future
    if(!from.length)return
    const command=from.pop()
    if(redo)command.redo()
    else command.undo()
    to.push(command);update()
  }
  function change(values){
    const next={...config,...values}
    draft.config=next
    record({undo:()=>draft.config=config,redo:()=>draft.config=next})
  }
  function start(hit,shift,view){
    const stroke=paintStroke(session,index,priority,linked)
    function stamp(point){
      if(!point)return false
      const part=levels[index].find(p=>p.mesh.geometry===point.object.geometry)
      if(!part?.channel(point.faceIndex))return false
      const distance=-point.point.clone().applyMatrix4(view.camera.matrixWorldInverse).z
      const span=2*distance*Math.tan(view.camera.fov*Math.PI/360)
      const ids=pickFaces(part,point,tool,span*radius/view.renderer.domElement.clientHeight)
      stroke.mark(part,ids)
      redraw()
      return true
    }
    try{
      if(!stamp(hit)){notify('Pick a textured face on the source model.');return}
    }catch(error){stroke.undo();notify(error.message);return}
    return {useHit:true,move(caster,point){if(tool==='Brush')stamp(point)},
      finish(cancel){
        if(cancel){stroke.undo();redraw()}
        else if(stroke.changed())record(stroke)
      }}
  }
  function apply(){
    if(!results||pending||error)return
    if(warnings.length&&!window.confirm(warnings.join('\n')+'\n\nApply with reduced detail?'))return
    remember(output,session,config,draft.view)
    draft.applied=true
    finish(output,index)
  }
  return <>
    <div className="opt-work">
      <div className="pair opt-bars">
        <div className="bar"><strong>Source</strong><Switch value={overlay} set={setOverlay}>Priority overlay</Switch></div>
        <div className="bar"><strong>Optimized</strong>
          <div className="seg">{modes.map(m=>
            <button key={m} aria-pressed={mode===m} className={mode===m?'active':''} onClick={()=>setMode(m)}>{m}</button>)}</div>
        </div>
      </div>
      <div className="pair">
        <Viewport asset={display} {...{views,index,rev,decorate}} slot="a" wire={leftWire} setWire={wireLeft}
          brushRadius={active&&tool==='Brush'?radius:0}
          onTextureDrag={active?start:null} stopTextureDrag={()=>enable(false)}/>
        <div className="optimized">
          <Viewport asset={output} {...{views,index}} slot="b" rev={preview.rev} wire={rightWire} setWire={wireRight}/>
          {mode==='Atlas'&&<AtlasPreview result={current}/>}
          {mode==='All LODs'&&<div className="all-levels">{variants.map((v,i)=>
            <button key={i} onClick={()=>{choose(i);setMode('Model')}}>
              {thumbnails[i]&&<img src={thumbnails[i]} alt=""/>}<span>{v.label} · {config.sizes[i]} px</span>
            </button>)}</div>}
          {(pending||error)&&<div className="bake-state" role="status">{pending?'Baking textures…':'Preview unavailable'}</div>}
        </div>
      </div>
      <div className="size-strip">{variants.map((v,i)=>
        <div key={i} className={index===i?'current':''}>
          <button aria-pressed={index===i} onClick={()=>choose(i)}>
            {thumbnails[i]&&<img src={thumbnails[i]} alt=""/>}<span>{v.label}</span>
          </button>
          <select aria-label={v.label+' texture size'} value={config.sizes[i]} onChange={e=>{
            choose(i);change({sizes:config.sizes.map((n,j)=>i===j?+e.target.value:n)})
          }}>{sizes.map(n=><option key={n} value={n}>{n} px</option>)}</select>
        </div>)}</div>
    </div>
    <aside className="inspector optimizer">
      <div className="section">
        <h2>Texture optimizer</h2>
        <h3>Assign priority</h3>
        <div className="seg">{tools.map(m=><button key={m}
          aria-pressed={active&&tool===m} className={active&&tool===m?'active':''}
          onClick={()=>{setTool(m);enable(true)}}>{m}</button>)}</div>
        <div className="priority">{[4,3,2,1,0].map(p=>
          <button key={p} aria-pressed={p===priority} onClick={()=>{assign(p);enable(true)}}>
            <i style={{background:colors[p]}}/>{priorities[p]}{p===priority&&<Check weight="bold"/>}
          </button>)}</div>
        {tool==='Brush'&&<Dropdown label="Brush radius" value={radius} values={radii.map(pixels)} set={v=>setRadius(+v)}/>}
        <Switch value={linked} set={link}>Link priorities</Switch>
        <p>{!active?'Choose a tool to resume painting.':linked?'Mark the source to update matching surfaces on all levels.':'Marks affect only '+variants[index].label+'.'}</p>
      </div>
      <div className="section">
        <h3>Atlas settings</h3>
        <Dropdown label="Critical minimum" value={config.minimum} values={minimums.map(pixels)} set={v=>change({minimum:+v})}/>
        <Switch value={config.fix} set={fix=>change({fix})}>Fix seams</Switch>
      </div>
      <div className="section opt-budget" aria-live="polite">
        <h3>Texture budget</h3>
        {pending?<p>Updating all levels…</p>:error?<p role="alert">{error}</p>:<>
          <strong>{memory(session.before)} → {memory(bytes)}</strong>
          <progress aria-label="Atlas occupancy" value={current.occupancy} max="1"/>
          <p>RGBA8 · {variants.length} {session.single?'texture LODs · same mesh':'LODs'}<br/>
            {variants[index].label} · {percent(current.occupancy)} packed · {current.corrected} {current.corrected===1?'pair':'pairs'} fixed</p>
          {!!warnings.length&&<p role="alert"><WarningCircle/> {warnings.find(w=>w.startsWith(variants[index].label+' '))||warnings[0]}</p>}
        </>}
      </div>
      <div className="opt-actions">
        <button className="primary" disabled={pending||!!error||!results} onClick={apply}>Apply optimization</button>
        <button className="wide" onClick={()=>finish(null)}>Cancel</button>
      </div>
    </aside>
  </>
}
