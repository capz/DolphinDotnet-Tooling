import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Bone,CaretDown,CaretRight,CaretLeft,Pause,Play,Repeat,SkipBack} from '@phosphor-icons/react'
import {Dropdown,Switch} from './Editor'
import {Viewport} from './Viewport'
import {textureLabels} from './textureLabels.js'
import {adjustment,movablePivot,replaceEdit} from './rig.js'
import {rigView,visibleBones} from './rigView.js'
import './animation.css'

const BoneTree=React.memo(function BoneTree({bones,selected,select}){
  const [collapsed,fold]=useState(new Set())
  const box=useRef()
  const tree=useMemo(()=>{
    const included=new Set(bones),parents=new Map()
    for(const bone of bones){
      let p=bone.parent
      while(p&&!included.has(p))p=p.parent
      if(!parents.has(p))parents.set(p,[])
      parents.get(p).push(bone)
    }
    return parents
  },[bones])
  useEffect(()=>{
    fold(old=>{
      const next=new Set(old)
      let node=bones.find(b=>b.name===selected)
      while(node){node=node.parent;next.delete(node)}
      return next
    })
  },[selected,bones])
  useEffect(()=>{
    box.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  },[selected,collapsed])
  function branch(node,depth){
    const children=tree.get(node),open=!collapsed.has(node)
    const label=node.name.replace(/^mixamorig[:_]?/i,'')||node.name
    return <React.Fragment key={node.uuid}>
      <div className={'joint-row'+(node.name===selected?' selected':'')} style={{paddingLeft:Math.min(depth,7)*.8+'em'}}>
        {children?<button aria-label={(open?'Collapse ':'Expand ')+label} aria-expanded={open} onClick={()=>{
          const next=new Set(collapsed)
          if(open)next.add(node)
          else next.delete(node)
          fold(next)
        }}>{open?<CaretDown/>:<CaretRight/>}</button>:<i/>}
        <button title={node.name} aria-pressed={node.name===selected} onClick={()=>select(node.name)}>
          <Bone/><span>{label}</span>
        </button>
      </div>
      {open&&children?.map(child=>branch(child,depth+1))}
    </React.Fragment>
  }
  return <div ref={box} className="bone-tree" aria-label="Bone hierarchy">{tree.get(null)?.map(node=>branch(node,0))}</div>
})

function Coordinate({value,commit,label,focus,disabled}){
  const formatted=String(+value.toFixed(5))
  const [raw,set]=useState(null)
  return <input type="number" step="any" aria-label={label} value={raw??formatted} onFocus={focus} disabled={disabled}
    onChange={e=>set(e.target.value)} onBlur={()=>{
      if(raw!==null&&raw!==''&&Number.isFinite(Math.fround(+raw))&&+raw!==+formatted)commit(+raw)
      set(null)
    }} onKeyDown={e=>{
      if(e.key==='Escape')set(null)
      if(e.key==='Enter')e.target.blur()
    }}/>
}

function Segments({labels,value,choose}){
  return <div className="seg">{labels.map((label,i)=><button key={label} aria-pressed={i===value}
    className={i===value?'active':''} onClick={()=>choose(i)}>{label}</button>)}</div>
}

export function Animation({asset,index,choose,rev,views,record,inspect=false}){
  const {clips}=asset
  const frame=1/(asset.ninja?.config.fps||30)
  const bones=useMemo(()=>inspect?[]:visibleBones(asset,index),[asset,index,inspect])
  const saved=asset.playback
  const [wire,setWire]=useState(false),[shown,show]=useState(saved?.shown??true),[bone,pick]=useState(saved?.bone??'')
  const rest=inspect&&clips.length>1&&/^appear/i.test(clips[0].name)
  const [clip,setClip]=useState(saved?.clip??(clips.length&&!rest?0:-1)),[time,setTime]=useState(saved?.time??0)
  const [playing,play]=useState(false),[speed,rate]=useState(saved?.speed??1),[loop,repeat]=useState(saved?.loop??true)
  const [pivot,setPivot]=useState(saved?.pivot??false),[rotate,rotateMode]=useState(saved?.rotate??false),[local,onlyClip]=useState(saved?.local??false)
  const [live,preview]=useState(null)
  const state=useRef(),controller=useRef()
  const duration=clips[clip]?.duration||0
  const joint=bones.find(b=>b.name===bone)||bones[0],selected=joint?.name
  const locked=pivot&&joint&&!movablePivot(joint)
  const scope=pivot?'pivot':local&&clip>=0?clip:'all'
  const edit=adjustment(asset.rig,selected,scope)
  const values=live||edit
  const select=useCallback(name=>{play(false);pick(name);show(true)},[])
  function write(next){
    const before=asset.rig,after=next
    record({undo:()=>asset.rig=before,redo:()=>asset.rig=after})
  }
  function commit(value){write(replaceEdit(asset.rig,value))}
  function scrub(t){play(false);setTime(Math.min(duration,Math.max(0,t)))}
  function chooseClip(i){
    setClip(i);play(false);setTime(0)
    if(i>=0)setPivot(false)
    else onlyClip(false)
  }
  function toggle(){
    if(!duration)return
    if(time>=duration)setTime(0)
    play(!playing)
  }
  state.current={clip,time,shown:!inspect&&shown,playing,selected,edit,select,rotate,commit,preview,locked}
  useEffect(()=>{
    asset.playback={clip,time,speed,loop,shown,bone:selected||bone,pivot,rotate,local}
  },[asset,clip,time,speed,loop,shown,selected,bone,pivot,rotate,local])
  useEffect(()=>{
    if(inspect&&asset.ninja?.config.model==='')return textureLabels(views.rig)
    const controls=rigView(views.rig,asset,bones,state)
    controller.current=controls
    return ()=>{controls.dispose();controller.current=null}
  },[asset,bones,rev,views,inspect])
  useEffect(()=>{controller.current?.seek(time)},[clip,time,shown,selected,rotate,playing,locked,scope])
  useEffect(()=>{
    if(!playing)return
    let frame,then=performance.now(),t=state.current.time
    function step(now){
      t+=Math.max(0,now-then)*speed/1000;then=now
      if(t>=duration){
        if(!loop){setTime(duration);play(false);return}
        t%=duration
      }
      setTime(t)
      frame=requestAnimationFrame(step)
    }
    frame=requestAnimationFrame(step)
    return ()=>cancelAnimationFrame(frame)
  },[playing,loop,speed,duration])
  useEffect(()=>{
    function key(e){
      if(e.code==='Space'&&!e.repeat&&!e.target.matches('input,button,select')&&!document.querySelector('.scrim')){
        e.preventDefault();toggle()
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  const title=playing?'Pause':'Play'
  return <>
    <div className={'motion-work'+(inspect&&!clips.length?' static-preview':'')}>
      <Viewport {...{asset,index,choose,views,rev,wire,setWire}} slot="rig"/>
      {(!inspect||clips.length>0)&&<div className="timeline">
        <div className="transport">
          <select aria-label="Animation clip" value={clip} onChange={e=>chooseClip(+e.target.value)}>
            <option value="-1">Rest pose</option>
            {clips.map((c,i)=><option value={i} key={i}>{c.name||'Clip '+(i+1)}</option>)}
          </select>
          <button title="Go to start" disabled={!duration} onClick={()=>scrub(0)}><SkipBack weight="fill"/></button>
          <button title="Previous frame" disabled={!duration} onClick={()=>scrub(time-frame)}><CaretLeft weight="fill"/></button>
          <button className="primary" aria-label={title} title={title} disabled={!duration} onClick={toggle}>
            {playing?<Pause weight="fill"/>:<Play weight="fill"/>}
          </button>
          <button title="Next frame" disabled={!duration} onClick={()=>scrub(time+frame)}><CaretRight weight="fill"/></button>
          <button aria-pressed={loop} title="Loop" disabled={!duration} onClick={()=>repeat(!loop)}><Repeat weight="bold"/></button>
          <select aria-label="Playback speed" value={speed} disabled={!duration} onChange={e=>rate(+e.target.value)}>
            {[.25,.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}
          </select>
          <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
        </div>
        {duration?<div className="time-ruler">
          <div>{Array.from({length:11},(_,i)=><span key={i}>{(duration*i/10).toFixed(2)} s</span>)}</div>
          <input type="range" min="0" max={duration} value={time} step="any" aria-label="Animation time"
            onChange={e=>scrub(+e.target.value)}/>
        </div>:<p>{clips.length?'Select a clip to play its animation.':'This model contains no animation clips.'}</p>}
      </div>}
    </div>
    {!inspect&&<aside className="inspector rig-inspector">
      <div className="section">
        <h2>Skeleton</h2>
        <Switch value={shown&&!!bones.length} disabled={!bones.length} set={show}>Show bones</Switch>
        {bones.length?<BoneTree {...{bones,selected,select}}/>:<p>No joints on this level. Open a rigged GLB or FBX to adjust bones.</p>}
      </div>
      {!!selected&&<div className="section">
        <h3>Bone adjustment</h3>
        <div className="row">Mode<Segments labels={['Pose offset','Joint pivot']} value={+pivot} choose={i=>{
          play(false);setPivot(!!i)
          if(i){chooseClip(-1);rotateMode(false)}
        }}/></div>
        {!pivot&&<>
          <Dropdown label="Scope" value={scope==='all'?'all':'clip'} set={v=>onlyClip(v==='clip')}
            values={clip<0?[['all','All clips']]:[['all','All clips'],['clip','Current clip']]}/>
          <Segments labels={['Move','Rotate']} value={+rotate} choose={i=>{play(false);show(true);rotateMode(!!i)}}/>
        </>}
        <div className="joint-fields" key={selected+':'+scope}>
          <span/><b>X</b><b>Y</b><b>Z</b>
          {(pivot?['position']:['position','rotation']).map(field=><React.Fragment key={field}>
            <span>{field==='position'?'Position':'Rotation (°)'}</span>
            {values[field].map((v,i)=><Coordinate key={i} label={(field==='position'?'Position ':'Rotation ')+'XYZ'[i]} value={v}
              disabled={locked} focus={()=>play(false)} commit={n=>commit({...edit,[field]:edit[field].map((x,j)=>j===i?n:x)})}/>)}
          </React.Fragment>)}
        </div>
        <p>{locked?'This joint has zero scale. Its pivot cannot move.':pivot?'Move the bend point in the rest pose. The resting mesh stays in place.':'Offsets follow the animation. Pause to drag the handles.'}</p>
        <button className="wide" disabled={!asset.rig?.some(e=>e.bone===selected)}
          onClick={()=>write(asset.rig.filter(e=>e.bone!==selected))}>Reset bone</button>
      </div>}
    </aside>}
  </>
}
