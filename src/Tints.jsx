import React,{useEffect,useState} from 'react'
import {LockSimple,Plus,X} from '@phosphor-icons/react'
import {Viewport} from './Viewport'
import {Switch} from './Editor'
import {activeTint} from './tints.js'
import './tints.css'

const original={slot:0,name:'Original'}
export function Tints({asset,views,index,choose,rev,record}){
  const [wire,setWire]=useState(false),[compare,show]=useState(false)
  const [draft,set]=useState(()=>activeTint(asset)||original)
  const items=asset.tints||[]
  useEffect(()=>{set(activeTint(asset)||original);show(false)},[asset,asset.tints])
  const next=Array.from({length:7},(_,i)=>i+1).find(slot=>!items.some(t=>t.slot===slot))
  const valid=draft.name.trim()&&/^[ -~]{1,12}$/.test(draft.name)&&/^#[0-9a-f]{6}$/i.test(draft.color)&&
    Number.isInteger(draft.strength)&&draft.strength>=1&&draft.strength<=100
  const rows=[original,...items]
  const selected=rows.find(t=>t.slot===draft.slot)
  if(!selected)rows.push(draft)
  function select(t){
    asset.tintSlot=items.includes(t)?t.slot:0
    set(t);show(false)
  }
  function change(patch){set({...draft,...patch});show(false)}
  function commit(tints,slot){
    const before=asset.tints,previous=asset.tintSlot
    function apply(list,id){asset.tints=list;asset.tintSlot=id}
    record({undo:()=>apply(before,previous),redo:()=>apply(tints,slot)})
  }
  function apply(){
    const t={...draft,name:draft.name.trim(),color:draft.color.toUpperCase()}
    commit([...items.filter(x=>x.slot!==t.slot),t].sort((a,b)=>a.slot-b.slot),t.slot)
  }
  return <>
    <Viewport {...{asset,views,index,choose,wire,setWire,rev}} slot="tints" tint={compare||!draft.slot?null:valid?draft:selected}/>
    <aside className="inspector tint-panel">
      <h2>Villager tints</h2>
      <div className="tint-label"><strong>Approved tints</strong>{items.length+1} / 8</div>
      <div className="tint-list">{rows.map(t=><div key={t.slot} className={draft.slot===t.slot?'chosen':''}>
        <button aria-pressed={draft.slot===t.slot} onClick={()=>select(t)}>
          {t.slot}<i style={{background:t.color}}/>{t.name}{t===draft&&!selected?' *':''}
        </button>
        {t.slot===0?<LockSimple/>:<button title={'Remove '+t.name} onClick={()=>{
          if(!items.includes(t))select(original)
          else commit(items.filter(x=>x!==t),asset.tintSlot===t.slot?0:asset.tintSlot)
        }}><X/></button>}
      </div>)}</div>
      <button className="add-tint" disabled={!next||!selected} onClick={()=>select({slot:next,name:'Tint '+next,color:'#A292E6',strength:35})}><Plus/>Add tint</button>
      {draft.slot!==0&&<>
        <h3>Edit tint</h3>
        <label>Name<input maxLength={12} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
        <label>Color<span><input type="color" aria-label="Pick tint" value={/^#[0-9a-f]{6}$/i.test(draft.color)?draft.color:'#000000'} onChange={e=>change({color:e.target.value.toUpperCase()})}/>
          <input aria-label="Hex color" maxLength={7} value={draft.color} onChange={e=>change({color:e.target.value})}/></span></label>
        <label>Strength (%)<input type="number" min="1" max="100" value={draft.strength} onChange={e=>change({strength:e.target.value===''?'':+e.target.value})}/></label>
        <input aria-label="Tint strength" type="range" min="1" max="100" value={draft.strength} onChange={e=>change({strength:+e.target.value})}/>
        <Switch value={compare} set={show}>Show original</Switch>
      </>}
      <p>{!draft.slot||valid?'Eyes keep their own colors.':'Use a printable ASCII name, #RRGGBB and a whole strength from 1 to 100.'}</p>
      {!!draft.slot&&<button className="primary" disabled={!valid||draft===selected} onClick={apply}>Apply tint</button>}
    </aside>
  </>
}
