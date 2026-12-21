import React from 'react'
import {Camera,Moon,Sun,SunHorizon} from '@phosphor-icons/react'
import {lighting} from './gxPreview'

export function PreviewControls({slot,settings,change,automatic}){
  const {mode,light,game,gxLimit,townLimit}=settings
  if(mode==='Studio')return null
  const town=mode==='AnimalTown'
  const Icon=light==='Night'?Moon:light==='Noon'?Sun:SunHorizon
  return <div className="preview-controls">
    {town&&<label className="lighting">
      <Icon weight="fill"/>
      <select aria-label={'Lighting '+slot} value={light} onChange={e=>change({light:e.target.value})}>
        {Object.keys(lighting).map(name=><option key={name}>{name}</option>)}
      </select>
    </label>}
    <select aria-label={'Preview texture limit '+slot} title="Maximum texture size for this preview only"
      value={town?townLimit:gxLimit} onChange={e=>change({[town?'townLimit':'gxLimit']:+e.target.value})}>
      {town&&<option value={0}>Auto · {automatic} px</option>}
      {(town?[128,64,32]:[1024,512,256,128,64,32]).map(size=>
        <option key={size} value={size}>{size} px</option>)}
    </select>
    {town&&<button aria-pressed={game} aria-label={'Game camera '+slot} title="AnimalTown camera at 640 × 480"
      onClick={()=>change({game:!game})}><Camera/><span>Game camera</span></button>}
    {town&&<span className="resolution">640 × 480</span>}
  </div>
}
