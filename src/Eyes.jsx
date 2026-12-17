import React,{useEffect,useMemo,useRef,useState} from 'react'
import {CaretLeft,CaretRight,Check,DotsSixVertical,Eye,Pause,Play,Plus,X} from '@phosphor-icons/react'
import {Viewport} from './Viewport'
import {Dropdown,Switch} from './Editor'
import {bonesOf} from './rig.js'
import {catalog,faceFit,identify} from './eyeProfile.js'
import {eyeTriangles} from './eyeGeometry.js'
import {eyeView,place} from './eyeView.js'
import './eyes.css'

function Dimension({label,value,min,max,step=1,change,finish}){
  const [raw,set]=useState(null)
  const bound=n=>Math.max(min,Math.min(max,Math.round(n/step)*step))
  return <label className="eye-dimension">{label}
    <input type="range" min={min} max={max} step={step} value={value}
      onChange={e=>change(+e.target.value)} onPointerUp={finish} onKeyUp={finish} onBlur={finish}/>
    <input type="number" aria-label={label} min={min} max={max} step={step} value={raw??value}
      onChange={e=>set(e.target.value)} onKeyDown={e=>{
        if(e.key==='Escape')set(null)
        if(e.key==='Enter')e.target.blur()
      }} onBlur={()=>{
        if(raw!==null&&raw!==''&&Number.isFinite(+raw)&&bound(+raw)!==value)change(bound(+raw),true)
        set(null)
      }}/>
  </label>
}

const Thumbnail=React.memo(function Thumbnail({look}){
  const canvas=useRef()
  useEffect(()=>{
    const ctx=canvas.current.getContext('2d')
    const p=faceFit(0,[])
    const open=catalog[look].style[13]/100
    for(const i of [0,1]){
      const vertices=[]
      eyeTriangles(p,look,i,0,open,v=>vertices.push(v),false)
      for(let j=0;j<vertices.length;j+=3){
        const tri=vertices.slice(j,j+3)
        ctx.beginPath()
        for(const [x,y] of tri)ctx.lineTo(160+x*.88,62+(650-y)*.94)
        ctx.closePath()
        ctx.fillStyle=ctx.strokeStyle='rgb('+tri[1][3].join(',')+')'
        ctx.fill();ctx.stroke()
      }
    }
  },[look])
  return <canvas aria-hidden="true" ref={canvas} width={320} height={124}/>
})

function Approved({p,look,select,change}){
  const drag=useRef()
  function move(i,j){
    if(i===j||j<0||j>=p.approved.length)return
    const order=p.approved.slice()
    order.splice(j,0,...order.splice(i,1))
    change(order)
  }
  return <div className="approvals" onDragOver={e=>{if(drag.current!=null){e.preventDefault();e.stopPropagation()}}}>{p.approved.map((id,i)=>
    <div key={id} className={id===look?'chosen':''} draggable
      onDragStart={e=>{drag.current=i;e.dataTransfer.setData('text/plain',catalog[id].name)}}
      onDragEnd={()=>drag.current=null}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{
        e.preventDefault();e.stopPropagation()
        if(drag.current!=null)move(drag.current,i)
        drag.current=null
      }}>
      <button title={'Move '+catalog[id].name+' to first · drag to reorder or use arrow keys'}
        onClick={()=>move(i,0)} onKeyDown={e=>{
          if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(i,i+(e.key==='ArrowUp'?-1:1))}
        }}><DotsSixVertical weight="bold"/></button>
      <button onClick={()=>select(id)} aria-pressed={look===id} aria-label={'Preview approved '+catalog[id].name}>
        <Eye/>{catalog[id].name}{!i&&<small>Default</small>}
      </button>
      <button title={'Remove '+catalog[id].name} disabled={p.approved.length<2}
        onClick={()=>change(p.approved.filter(x=>x!==id))}><X/></button>
    </div>)}</div>
}

export function Eyes({asset,index,views,choose,record}){
  const names=useMemo(()=>bonesOf(asset.root).map(b=>b.name),[asset])
  const host=identify(asset.stem)
  const initial=useMemo(()=>host>=0&&names.length?faceFit(host,names):null,[host,names])
  const [wire,setWire]=useState(false),[angle,view]=useState('Front')
  const [look,selectLook]=useState(asset.eyes?.approved[0]??Math.max(0,host))
  const [playing,play]=useState(false),[original,show]=useState(false),[side,select]=useState(0)
  const [gaze,aim]=useState(0),[clip,chooseClip]=useState(-1)
  const [live,preview]=useState(null)
  const p=live||asset.eyes||initial,ref=useRef(),controller=useRef(),strip=useRef()
  function commit(next){
    const before=asset.eyes
    preview(null)
    if(next===before)return
    record({undo:()=>asset.eyes=before,redo:()=>asset.eyes=next})
  }
  function chooseLook(id){selectLook(id);show(false)}
  function setHost(value){
    const next=faceFit(+value,names)
    play(false);chooseLook(+value);select(0);commit(next);view('Front')
  }
  ref.current={p,select,preview,commit,side,gaze,clip,playing,original,look,angle}
  useEffect(()=>{
    const c=eyeView(views.eyes,asset,ref)
    controller.current=c
    return ()=>{c.dispose();controller.current=null}
  },[asset,index,asset.rig,views])
  useEffect(()=>controller.current?.frame(),[p?.host,angle,index,asset.rig])
  useEffect(()=>{controller.current?.refresh()})
  useEffect(()=>{
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[look])
  const key=p?.mirror?0:side
  function dimension(label,field,min,max,local=false,factor=1){
    const value=(local?p.eyes[key]:p)[field]*factor
    return <Dimension key={field+key} {...{label,min,max,value}} step={factor}
      change={(value,done)=>{
        const patch={[field]:value/factor}
        const next=local?place(p,key,patch):{...p,...patch}
        if(done)commit(next)
        else preview(next)
      }} finish={()=>{if(live)commit(live)}}/>
  }
  function scroll(n){
    const list=strip.current,step=list.children[1].offsetLeft-list.children[0].offsetLeft
    list.scrollBy({left:step*n*Math.max(1,Math.floor(list.clientWidth/step)),behavior:'smooth'})
  }
  return <>
    <div className="eyes-work">
      <Viewport {...{asset,views,index,choose,wire,setWire}} slot="eyes" rev={asset.rig}>
        <select value={angle} aria-label="Eye view" onChange={e=>view(e.target.value)}>
          {['Front','Side','Full body'].map(v=><option key={v}>{v}</option>)}
        </select>
      </Viewport>
      <div className="eye-preview">
        <select value={clip} aria-label="Preview animation" onChange={e=>{chooseClip(+e.target.value);play(false)}}>
          <option value="-1">Rest pose</option>
          {asset.clips.map((c,i)=><option key={i} value={i}>{c.name||'Clip '+(i+1)}</option>)}
        </select>
        <button className="primary" aria-label={playing?'Pause':'Play'} onClick={()=>play(!playing)}>
          {playing?<Pause weight="fill"/>:<Play weight="fill"/>}
        </button>
        <button className="wide" disabled={!p||original} onClick={()=>controller.current.blink()}>Blink</button>
        <label>Gaze<input type="range" min="-1" max="1" step=".02" value={gaze}
          onChange={e=>aim(+e.target.value)} onDoubleClick={()=>aim(0)}/></label>
        <Switch value={original} set={show} disabled={!p}>Show original</Switch>
      </div>
      <div className="eye-gallery">
        <button aria-label="Previous presets" onClick={()=>scroll(-1)}><CaretLeft/></button>
        <div ref={strip}>{catalog.map(({name},i)=>{
          const allowed=p?.approved.includes(i)
          return <div key={i} className="eye-tile">
            <button aria-label={'Preview '+name} aria-pressed={look===i} disabled={!p} onClick={()=>chooseLook(i)}>
              <Thumbnail look={i}/>{name}
            </button>
            {p&&<button title={(allowed?'Approved ':'Approve ')+name} disabled={allowed} onClick={()=>{
              chooseLook(i);commit({...p,approved:[...p.approved,i]})
            }}>{allowed?<Check weight="bold"/>:<Plus weight="bold"/>}</button>}
          </div>
        })}</div>
        <button aria-label="Next presets" onClick={()=>scroll(1)}><CaretRight/></button>
      </div>
    </div>
    <aside className="inspector eye-inspector">
      <div className="section">
        <h2>Villager eyes</h2>
        {names.length?<Dropdown label="Face fit" value={p?.host??''} set={setHost}
          values={[...(!p?[['','Choose a villager…']]:[]),...catalog.map((c,i)=>[i,c.name])]}/>:
          <p>Open a rigged villager GLB or FBX to attach eyes.</p>}
        {p&&<>
          <h3>Approved presets</h3>
          <Approved {...{p,look}} select={chooseLook} change={approved=>commit({...p,approved})}/>
          <p>The first approved preset is the fallback.</p>
          {!p.approved.includes(look)&&<button className="wide" onClick={()=>commit({...p,approved:[...p.approved,look]})}>
            <Plus/>Approve {catalog[look].name}</button>}
        </>}
      </div>
      {p&&<div className="section">
        <h3>Placement</h3>
        <Switch value={p.mirror} set={mirror=>commit({...p,mirror,eyes:mirror?[p.eyes[side],p.eyes[side]]:p.eyes})}>Mirror eyes</Switch>
        {!p.mirror&&<div className="seg">{['Screen left','Screen right'].map((name,i)=>
          <button key={i} className={i===side?'active':''} onClick={()=>select(i)}>{name}</button>)}</div>}
        {p.mirror?dimension('Spacing','x',0,1000,true,2):dimension('From center','x',0,500,true)}
        {dimension('Height','y',0,1000,true)}
        {dimension('Depth','depth',-500,500,true)}
        {dimension('Size','size',1,250,true)}
        <Dropdown label="Head joint" value={p.joint} values={names.map(n=>[n,n])}
          set={joint=>commit({...p,joint,...(joint===p.other?{other:'',blend:0}:{})})}/>
        <details><summary>Surface &amp; fur cover</summary>
          <Dropdown label="Second joint" value={p.other} values={[['','None'],...names.filter(n=>n!==p.joint).map(n=>[n,n])]}
            set={other=>commit({...p,other,blend:other?p.blend||25:0})}/>
          {p.other&&dimension('Weight %','blend',1,100)}
          {dimension('Inward','inward',-128,127)}
          {dimension('Down','down',-128,127)}
          {dimension('Curve','curve',-128,127)}
          {dimension('Cover width','width',1,300)}
          {dimension('Cover height','height',1,300)}
          {p.host!==11&&dimension('Lash cover','outer',0,255)}
          {['top','bottom'].map(k=><label key={k} className="row">Fur {k}
            <input type="color" value={'#'+p[k].toString(16).padStart(6,'0')}
              onChange={e=>commit({...p,[k]:parseInt(e.target.value.slice(1),16)})}/>
          </label>)}
        </details>
        <button className="wide" onClick={()=>commit({...faceFit(p.host,names),approved:p.approved})}>Reset placement</button>
      </div>}
    </aside>
  </>
}
