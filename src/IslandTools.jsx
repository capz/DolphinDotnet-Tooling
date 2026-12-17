import React, {useState} from 'react'
import {ArrowClockwise, CrosshairSimple} from '@phosphor-icons/react'

export function IslandBox({island, cx, cy, factor, dimensions}) {
  const {scale, angle} = island.pose
  const rotateLabel=island.polygons?'Rotate polygons':'Rotate island'
  const w = Math.max(26, island.spanX * factor * scale)
  const h = Math.max(26, island.spanY * factor * scale)
  const radians = angle * Math.PI / 180
  const rotationX = cx + Math.sin(radians) * (h / 2 + 46)
  const rotationY = cy - Math.cos(radians) * (h / 2 + 46)
  const inside = h > 110 && (rotationX < 16 || rotationX > dimensions[0]-16 ||
    rotationY < 16 || rotationY > dimensions[1]-16)
  return <div className="island-box" style={{
    width:w, height:h, left:cx-w/2, top:cy-h/2, transform:'rotate('+angle+'deg)'
  }}>
    <CrosshairSimple className="pivot" weight="bold"/>
    {['top left','top right','bottom right','bottom left'].map(corner =>
      <button key={corner} data-handle="scale" className={corner} tabIndex={-1}
        title={'Scale uniformly from '+corner} aria-label={'Scale uniformly from '+corner}/>
    )}
    <button data-handle="rotate" className={inside?'inset':''} tabIndex={-1}
      title={rotateLabel+' · Hold Shift for 15° steps'} aria-label={rotateLabel}>
      <ArrowClockwise weight="bold"/>
    </button>
  </div>
}

function ValueField({label, value, unit, onCommit, positive=false}) {
  const [draft, setDraft] = useState(null)
  const formatted = Number(value.toFixed(5))
  function finish(e) {
    if (draft === null) return
    const number = e.currentTarget.valueAsNumber
    if (e.currentTarget.validity.valid && Number.isFinite(number)) {
      if (number !== formatted) onCommit(number)
    } else {
      e.currentTarget.reportValidity()
    }
    setDraft(null)
  }
  return <label className="row">{label}
    <span className="transform-value">
      <input type="number" step="any" min={positive ? .00001 : -1e7} max={1e7} required
        aria-label={label} value={draft ?? formatted}
        onFocus={e=>e.target.select()}
        onChange={e=>setDraft(e.target.value)}
        onBlur={finish}
        onKeyDown={e=>{
          if (e.key==='Enter') e.currentTarget.blur()
          if (e.key==='Escape') {
            setDraft(null)
            requestAnimationFrame(()=>e.target.blur())
          }
        }}/>
      <span aria-hidden="true">{unit}</span>
    </span>
  </label>
}

export function IslandFields({island, record}) {
  function change(values) {
    const before = island.pose
    record(island.command(before, {...before,...values}))
  }
  return <>
    <ValueField label="Uniform scale" unit="%" positive value={(island?.pose.scale ?? 1)*100}
      onCommit={value=>change({scale:value/100})}/>
    <ValueField label="Rotation" unit="°" value={island?.pose.angle ?? 0}
      onCommit={angle=>change({angle})}/>
    <p>Shift snaps rotation to 15°</p>
  </>
}
