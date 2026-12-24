import React,{useEffect,useLayoutEffect,useRef,useState,useMemo} from 'react'
import {ArrowsOutCardinal,ArrowsClockwise,FrameCorners,LinkSimple,LinkSimpleBreak,Minus,Plus,SelectionAll,UploadSimple,DownloadSimple,Eye,EyeSlash,MagnifyingGlassPlus} from '@phosphor-icons/react'
import {attrName,topology,transform,hitTest,padTexture,UVTransform,rotateByPointer} from './uv'
import {IslandBox,IslandFields} from './IslandTools'
import {polygonSelection,PolygonTransform} from './polygon'
import {canFix,withSeamFix} from './uvSeams'
import {correctSeams} from './seams'
import {AtlasBrush,FeatherTools,FeatherSession} from './FeatherBrush'
import {surfaceDrag} from './surface'
import {slots,mats,saveBlob} from './assets'
import * as T from 'three'

export function Switch({value,set,children,disabled=false}){
  return <label className="row toggle">{children}<input type="checkbox" role="switch" disabled={disabled} checked={value} onChange={e=>set(e.target.checked)}/></label>
}
export function Dropdown({label,value,values,set}){
  return <label className="row">{label}<select aria-label={typeof label==='string'?label:undefined} value={value} onChange={e=>set(e.target.value)}>
    {values.map(v=><option key={v[0]} value={v[0]}>{v[1]}</option>)}
  </select></label>
}
const empty=()=>({ids:new Set(),edge:[]})
function Atlas({uv,texture,mesh,t,sel,select,mode,snap,update,rev,editing,island,record,refresh,brush}){
  const [frame,setFrame]=useState(0)
  const ref=useRef(),drag=useRef(),[zoom,setZoom]=useState(1),[pan,setPan]=useState([0,0]),[lines,setLines]=useState(true)
  const [dimensions,size]=useState([0,0])
  const image=texture?.image,w=image?.width||1024,h=image?.height||1024
  const factor=Math.min((dimensions[0]-44)/w,(dimensions[1]-44)/h)*zoom
  const width=w*factor,height=h*factor
  const ox=(dimensions[0]-width)/2+pan[0],oy=(dimensions[1]-height)/2+pan[1]
  const cx = island && ox + (island.u + island.pose.du)*width
  const vCenter = island && island.v + island.pose.dv
  const cy = island && oy + (texture?.flipY ? 1-vCenter : vCenter)*height
  function fit(){setZoom(1);setPan([0,0])}
  useEffect(()=>{
    const el=ref.current
    const obs=new ResizeObserver(()=>size([el.clientWidth,el.clientHeight]));obs.observe(el)
    return ()=>obs.disconnect()
  },[])
  useEffect(fit,[mesh])
  useLayoutEffect(()=>{
    const el=ref.current,d=Math.min(devicePixelRatio,2)
    if(!width||width<0)return
    el.width=el.clientWidth*d;el.height=el.clientHeight*d
    const ctx=el.getContext('2d');ctx.scale(d,d)
    ctx.lineWidth=.6;ctx.strokeStyle='#353640';ctx.beginPath()
    for(let i=ox%28;i<el.clientWidth;i+=28){ctx.moveTo(i,0);ctx.lineTo(i,el.clientHeight)}
    for(let j=oy%28;j<el.clientHeight;j+=28){ctx.moveTo(0,j);ctx.lineTo(el.clientWidth,j)}
    ctx.stroke()
    if(image)ctx.drawImage(image,ox,oy,width,height)
    ctx.strokeStyle='#9194a2';ctx.strokeRect(ox,oy,width,height)
    if(!uv||!lines)return
    const x=i=>ox+uv.getX(i)*width,y=i=>oy+(texture?.flipY?1-uv.getY(i):uv.getY(i))*height
    const draw=([a,b,c])=>{ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));ctx.lineTo(x(c),y(c));ctx.closePath()}
    ctx.beginPath();t.faces.forEach(draw);ctx.lineWidth=.8;ctx.strokeStyle=t.faces.length>5000?'#ffffff66':'#ffffffae';ctx.stroke()
    if(sel.ids.size&&(!sel.polygons||island)){
      ctx.beginPath()
      if(sel.polygons)for(const fi of sel.polygons)draw(t.faces[fi])
      else for(const f of t.faces)if(f.every(i=>sel.ids.has(i)))draw(f)
      ctx.fillStyle='#bc8bff4a';ctx.fill();ctx.strokeStyle='#ccabff';ctx.lineWidth=1.6;ctx.stroke()
      if(sel.edge.length){
        const [a,b]=sel.edge
        ctx.beginPath();ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));ctx.lineWidth=3;ctx.stroke()
      }
      if(sel.ids.size<350)for(const id of sel.ids){ctx.fillStyle='#d5bcff';ctx.fillRect(x(id)-2,y(id)-2,4,4)}
    }
  },[width,height,ox,oy,t,sel,rev,lines,image,texture,frame,island?.pose,brush?.version])
  const pointer=e=>{
    const rect=ref.current.getBoundingClientRect()
    const u=(e.clientX-rect.x-ox)/width,v=(e.clientY-rect.y-oy)/height
    return [u,texture?.flipY?1-v:v]
  }
  function down(e){
    if (drag.current) return
    if(brush?.picking==='color'&&e.button===0&&factor>0){
      const rect=ref.current.getBoundingClientRect()
      brush.sampleColor((e.clientX-rect.left-ox)/factor,(e.clientY-rect.top-oy)/factor)
      return
    }
    // Commit a typed value before taking the next gesture's starting pose.
    if(document.activeElement?.matches('.transform-value input'))document.activeElement.blur()
    const handle = e.target.closest('[data-handle]')?.dataset.handle
    e.currentTarget.setPointerCapture(e.pointerId)
    const start = {id:e.pointerId,x:e.clientX,y:e.clientY,pan}
    if (e.button!==0 || !editing || !uv) {
      drag.current={...start,kind:'pan'}
      return
    }
    if (handle && island) {
      const rect=ref.current.getBoundingClientRect()
      const a=e.clientX-rect.x-cx, b=e.clientY-rect.y-cy
      drag.current={...start,kind:handle,island,before:island.pose,a,b,
        lastX:a,lastY:b,angle:island.pose.angle}
      return
    }
    let found=hitTest(t,uv,...pointer(e),mode,10/width)
    // A hit on an already selected island moves the whole selection. Never
    // mutate a Set owned by the topology when extending the selection.
    if(mode==='Polygon'){
      const face=found.polygons?.values().next().value
      if(face===undefined){
        if(!e.shiftKey)select(empty())
        return
      }
      if(sel.polygons?.has(face))found=sel
      else{
        if(e.shiftKey&&sel.polygons)found=polygonSelection(t,new Set([...sel.polygons,face]))
        found=select(found)
      }
    }else if (island && found.ids.size && [...found.ids].every(id=>sel.ids.has(id))) {
      found=sel
    } else {
      if(e.shiftKey)found.ids=new Set([...sel.ids,...found.ids])
      const same=found.ids.size===sel.ids.size&&[...found.ids].every(id=>sel.ids.has(id))
      if(same&&sel.basis)found.basis=sel.basis
      found=select(found)
    }
    if (!found.ids.size) return
    drag.current=mode==='Island'||mode==='Polygon' ? {...start,kind:'move',island:found.basis} :
      {...start,kind:'vertices',basis:found.basis,ids:found.ids,before:uv.array.slice()}
  }
  function move(e){
    const g=drag.current
    if (!g || g.id!==e.pointerId) return
    const dx=e.clientX-g.x,dy=e.clientY-g.y
    if (g.kind==='pan'){setPan([g.pan[0]+dx,g.pan[1]+dy]);return}
    if (!g.moved && Math.hypot(dx,dy)<2) return
    g.moved=true
    const delta=v=>snap?Math.round(v/factor)*factor:v
    const du=delta(dx)/width,dv=delta(dy)/height*(texture?.flipY?-1:1)
    if (g.kind==='vertices'){
      transform(uv,g.before,g.ids,du,dv)
      setFrame(i=>i+1)
    } else {
      g.before ??= g.island.pose
      const next={...g.before}
      if(g.kind==='move'){
        next.du+=du
        next.dv+=dv
      } else if (g.kind==='scale'){
        const ratio=Math.hypot(g.a+dx,g.b+dy)/Math.hypot(g.a,g.b)
        next.scale=Math.max(.0000001,Math.min(1e5,next.scale*ratio))
      } else {
        // Accumulate unsnapped increments so crossing 180° and releasing
        // Shift mid-turn are continuous, even on a second revolution.
        const x=g.a+dx,y=g.b+dy
        if(Math.hypot(x,y)<1)return
        g.angle=rotateByPointer(g.angle,g.lastX,g.lastY,x,y)
        g.lastX=x
        g.lastY=y
        next.angle=e.shiftKey?Math.round(g.angle/15)*15:g.angle
      }
      g.island.apply(next)
      refresh()
    }
    update()
  }
  function finish(e,cancel=false){
    const g=drag.current
    if (!g || (e.pointerId!=null && e.pointerId!==g.id))return
    drag.current=null
    if (!g.moved)return
    if (g.island){
      if(cancel){
        g.island.apply(g.before)
        refresh()
        update()
      }else if (Object.keys(g.before).some(key=>g.before[key]!==g.island.pose[key])) {
        record(g.island.command(g.before,g.island.pose))
      }
    } else if(g.kind==='vertices'){
      const command=g.basis.coordinateCommand(g.before)
      if(!cancel)record(command)
      else {
        command.undo()
        setFrame(i=>i+1);update()
      }
    }
  }
  useEffect(()=>{
    function key(e){
      if(!drag.current)return
      if(e.key==='Escape')finish(e,true)
      if(e.ctrlKey||e.metaKey)e.preventDefault()
    }
    window.addEventListener('keydown',key,true)
    return ()=>window.removeEventListener('keydown',key,true)
  })
  const adjust=f=>setZoom(z=>Math.max(.15,Math.min(16,z*f)))
  return <section className="atlas">
    <div className="bar"><span>{editing?'UV Editor':'Texture preview'}</span><div className="tools">
      <button title="Toggle UV overlay" onClick={()=>setLines(!lines)}>{lines?<Eye/>:<EyeSlash/>}</button>
      <button title="Zoom out" onClick={()=>adjust(.8)}><Minus/></button>{Math.round(zoom*100)}%
      <button title="Zoom in" onClick={()=>adjust(1.25)}><Plus/></button><button title="Fit texture" onClick={fit}><FrameCorners/></button>
    </div></div>
    <div className="atlas-surface" onContextMenu={e=>e.preventDefault()}
      onWheel={e=>{if(!drag.current)adjust(e.deltaY<0?1.12:1/1.12)}}
      onPointerDown={down} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}>
      <canvas ref={ref} aria-label="UV canvas"/>
      {brush&&factor>0&&<AtlasBrush {...{brush,ox,oy,factor}}/>}
      {island && lines && factor>0 && <IslandBox {...{island,cx,cy,factor,dimensions}}/>}
    </div>
    <div className="caption">{image?w+' × '+h+' px':'No texture'}<span>{uv?t.groups.size+' UV islands':'No UV set'}</span></div>
  </section>
}

function replaceTexture({texture,mesh,asset,slot,mat,record},image,shared,users){
  const next=texture?texture.clone():new T.Texture()
  next.source=new T.Source(image)
  if(!texture){
    next.flipY=/\.fbx$/i.test(asset.name)
    next.colorSpace=T.SRGBColorSpace
    if(!mesh.geometry.attributes.uv&&mat.emissiveMap)next.channel=mat.emissiveMap.channel
  }
  next.name=texture?.name||'BaseColor'
  next.needsUpdate=true
  const apply=m=>{const b=m.clone();b[slot]=next;b.needsUpdate=true;return b}
  const changes=(shared?users:[mesh]).map(m=>{
    const mm=mats(m).map(a=>(a===mat||(texture&&a[slot]===texture))?apply(a):a)
    return [m,m.material,Array.isArray(m.material)?mm:mm[0]]
  })
  record({undo:()=>changes.forEach(([m,old])=>m.material=old),redo:()=>changes.forEach(([m,,next])=>m.material=next)})
}

function TextureTools({texture,mat,mesh,asset,slot,record,notify,uv,t}){
  const original=texture?.image
  const [w,W]=useState(0),[h,H]=useState(0),[lock,Lock]=useState(true),[filter,Filter]=useState('Smooth'),[padding,Pad]=useState(8),[protect,Protect]=useState(true)
  const [shared,Share]=useState(true),file=useRef()
  const [smart,setSmart]=useState(true)
  const canCorrect=slot==='map'&&filter==='Smooth'
  useEffect(()=>{W(original?.width||1024);H(original?.height||1024)},[original])
  const ratio=(original?.width||1)/(original?.height||1)
  const users=texture?asset.meshes.filter(m=>mats(m).some(a=>a[slot]===texture)):[mesh]
  const replace=image=>replaceTexture({texture,mesh,asset,slot,mat,record},image,shared,users)
  function resize(){
    if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<1||Math.max(w,h)>8192||w*h>16777216)return notify('Use whole pixels up to 8192 per side and 16 megapixels total.')
    try{
      const out=document.createElement('canvas')
      out.width=w;out.height=h
      const ctx=out.getContext('2d',{willReadFrequently:true})
      ctx.imageSmoothingEnabled=filter!=='Nearest';ctx.imageSmoothingQuality='high'
      let source=original,reference,pixels
      const targets=shared?users:[mesh]
      const pad=protect&&padding>0
      const prefill=pad&&filter==='Smooth'&&(w<original.width||h<original.height)
      const correct=smart&&canCorrect&&(w!==original.width||h!==original.height)
      const large=original.width*original.height>16777216
      if(prefill&&large)throw Error('Limit the source to 16 megapixels or turn off padding before reducing it.')
      if(prefill||(correct&&!large)){
        source=document.createElement('canvas')
        source.width=original.width;source.height=original.height
        const src=source.getContext('2d',{willReadFrequently:true})
        src.drawImage(original,0,0)
        // Fill gutters before reducing. Padding leaves occupied reference texels intact.
        reference=prefill
          ?padTexture(src,targets,texture,Math.min(64,Math.ceil(2*Math.max(original.width/w,original.height/h))))
          :src.getImageData(0,0,source.width,source.height)
      }
      ctx.drawImage(source,0,0,w,h)
      let status=correct?'Seam correction skipped':'UV layout preserved'
      if(correct&&reference){
        pixels=ctx.getImageData(0,0,w,h)
        const n=correctSeams(reference,pixels,targets,texture,{mesh,uv,graph:t})
        if(n!==null)status=n+' UV edge pair'+(n===1?'':'s')+' corrected'
        if(!n&&!pad)pixels=null
      }
      if(pad)padTexture(ctx,targets,texture,Math.min(64,padding),pixels)
      else if(pixels)ctx.putImageData(pixels,0,0)
      replace(out)
      notify('Resized to '+w+' × '+h+' px · '+status)
    }catch(e){notify(e.message)}
  }
  const download=()=>{
    const c=document.createElement('canvas')
    c.width=original.width;c.height=original.height;c.getContext('2d').drawImage(original,0,0)
    c.toBlob(b=>saveBlob(b,asset.stem+'_'+slot+'.png'))
  }
  return <>
    {original&&<div className="section">
      <h3>Resize texture</h3>
      <div className="dims"><label>Width<input type="number" value={w||''} onChange={e=>{W(+e.target.value);if(lock)H(Math.round(+e.target.value/ratio))}}/></label>
      <button title="Lock aspect ratio" className={lock?'on':''} onClick={()=>Lock(!lock)}>{lock?<LinkSimple/>:<LinkSimpleBreak/>}</button>
      <label>Height<input type="number" value={h||''} onChange={e=>{H(+e.target.value);if(lock)W(Math.round(+e.target.value*ratio))}}/></label></div>
      <Dropdown label="Filter" value={filter} set={Filter} values={['Smooth','Nearest'].map(a=>[a,a])}/>
      {canCorrect&&<>
        <Switch value={smart} set={setSmart}>Smart seam correction</Switch>
        <p>Blends small color differences across split UV edges.</p>
      </>}
      <Switch value={protect} set={Protect}>Seam padding</Switch>
      {protect&&<label className="row">Padding (px)<input type="number" min="0" max="64" value={padding} onChange={e=>Pad(Math.max(0,Math.min(64,Math.floor(+e.target.value))))}/></label>}
      {users.length>1&&<Switch value={shared} set={Share}>All {users.length} linked meshes</Switch>}
      <button className="primary" onClick={resize}>Apply resize</button>
    </div>}
    <div className="section">
      <input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp" onChange={async e=>{
        const f=e.target.files[0];if(!f)return
        try{
          const source=await createImageBitmap(f)
          const canvas=document.createElement('canvas')
          canvas.width=source.width;canvas.height=source.height
          canvas.getContext('2d').drawImage(source,0,0)
          source.close();replace(canvas);notify(original?'Texture replaced':'Base color texture added')
        }catch{notify('Unable to decode the image.')}
        e.target.value=''
      }}/>
      <button className="wide" onClick={()=>file.current.click()}><UploadSimple/>{original?'Replace image':'Add image'}</button>
      {original&&<button className="wide" onClick={download}><DownloadSimple/>Save PNG</button>}
    </div>
  </>
}

const mapsFor=mat=>Object.keys(slots).filter(k=>mat[k]?.image)
const defaultSlot=mat=>mat.map?.image?'map':mat.emissiveMap?.image?'emissiveMap':mapsFor(mat)[0]||'map'
function bindSelection(found,mesh,uv,texture,slot){
  if(!found.ids.size)return empty()
  const Transform=found.polygons?PolygonTransform:UVTransform
  return {...found,basis:new Transform(mesh,uv,found,texture,slot)}
}

export function Editor({asset,index,editing,rev,record:commitEdit,notify,update,drag3D,setDrag3D,brush,setBrush,refreshBrush,leaveBrush,children}){
  const list=asset.variants[index].list
  const [part,setPart]=useState(0),[mi,setMi]=useState(0),[key,setKey]=useState(null),[channel,Channel]=useState('auto')
  const [mode,Mode]=useState('Island'),[sel,setSelection]=useState(empty),[snap,Snap]=useState(false),[amount,Amount]=useState(1)
  const mesh=list[part]||list[0],mat=mats(mesh)[mi]||mats(mesh)[0]
  const available=mapsFor(mat)
  const missingBase=!mat.map?.image
  // Only Texture offers an empty slot. Default to the actual imported color
  // texture, including on materials containing Emission and data maps.
  if(missingBase&&(!editing||!available.length))available.push('map')
  const slot=available.includes(key)?key:defaultSlot(mat),texture=mat[slot]
  const attrs=mesh.geometry.attributes
  const channels=Object.keys(attrs).filter(k=>/^uv\d*$/.test(k))
  const uv=attrs[!editing||channel==='auto'?attrName(texture?.channel):channel]
  const t=useMemo(()=>uv&&topology(mesh.geometry,uv),[mesh,uv,rev])
  const [,refresh]=React.useReducer(n=>n+1,0)
  const polygon=mode==='Polygon'
  const [autoFix,setAutoFix]=useState(false)
  useEffect(()=>setAutoFix(false),[asset])
  const allowFix=canFix(texture,uv,mesh,slot)
  function record(command){
    commitEdit(command.basis&&autoFix?withSeamFix(command,notify):command)
  }
  const canDrag=editing&&(mode==='Island'||polygon)&&!!uv
  const basis=sel.basis?.mesh===mesh&&sel.basis.uv===uv?sel.basis:null
  const island=canDrag?basis:null
  function select(found){
    const value=found.basis?found:bindSelection(found,mesh,uv,texture,slot)
    setSelection(value)
    return value
  }
  // An undo from an earlier selection can replace UV buffers or map
  // bindings. Rebase against the restored data before the next gesture.
  useLayoutEffect(()=>{
    if(!basis)return
    if(basis.version!==uv.version||basis.texture!==texture||basis.slot!==slot){
      setSelection(s=>bindSelection(s,mesh,uv,texture,slot))
    }
  },[rev,basis,uv,mesh,texture,slot])
  function choose(i){setPart(i);setMi(0);setKey(null);Channel('auto');setSelection(empty())}
  useEffect(()=>choose(0),[index,asset])
  useLayoutEffect(()=>{
    if(!canDrag)setDrag3D(false)
    setSelection(s=>editing&&s.basis?.mesh===mesh&&s.basis.uv===uv?s:empty())
  },[uv,mode,mesh,editing,canDrag,setDrag3D])
  function pick(hit,extend){
    const i=list.findIndex(m=>m.geometry===hit.object.geometry)
    if(i<0)return
    const target=list[i],materialIndex=hit.face.materialIndex||0
    // Keep the active map and its pixel grid when extending a selection
    // across material groups that share the same mesh and UV buffer.
    if(target===mesh&&island){
      const selected=polygon?sel.polygons.has(hit.faceIndex):[...t.island(hit.faceIndex)].every(id=>sel.ids.has(id))
      if(selected)return {graph:t,basis:island}
    }
    const add=extend&&target===mesh&&!!island
    const keepMap=add||(target===mesh&&materialIndex===mi)
    if(!keepMap){choose(i);setMi(materialIndex)}
    if(!editing||!(mode==='Island'||polygon))return
    const targetMat=mats(target)[materialIndex]||mats(target)[0]
    const targetSlot=keepMap?slot:defaultSlot(targetMat)
    const map=targetMat[targetSlot]
    const coords=keepMap?uv:target.geometry.attributes[attrName(map?.channel)]
    if(!coords)return
    const graph=keepMap?t:topology(target.geometry,coords)
    const found=polygon
      ?polygonSelection(graph,new Set([...(add?sel.polygons:[]),hit.faceIndex]))
      :{ids:new Set([...(add?sel.ids:[]),...graph.island(hit.faceIndex)]),edge:[]}
    const selected=bindSelection(found,target,coords,keepMap?texture:map,targetSlot)
    setSelection(selected)
    return {graph,basis:selected.basis}
  }
  function startDrag(hit,extend){
    const selected=pick(hit,extend)
    if(!selected)return
    const gesture=surfaceDrag(hit,selected.graph,selected.basis,snap)
    return {
      move(caster){
        if(gesture.move(caster)){refresh();update()}
      },
      finish(cancel){
        const command=gesture.finish(cancel)
        if(command)record(command)
        if(cancel){refresh();update()}
      }
    }
  }
  function beginFeather(){
    if(brush)return
    try{
      setBrush(new FeatherSession({asset,mesh,uv,t,texture,slot,refresh:refreshBrush,notify}))
      notify('')
    }catch(error){notify(error.message)}
  }
  function applyBlend(){
    brush.flush()
    replaceTexture({texture,mesh,asset,slot,mat,record},brush.canvas,brush.shared,brush.users)
    setBrush(null)
    notify('Blend applied · UV layout preserved')
  }
  function adjust(x,y,d=0,s=1){
    if(island){
      const pose=island.pose
      record(island.command(pose,{...pose,du:pose.du+x/island.width,dv:pose.dv+y/island.height}))
      return
    }
    const prev=uv.array.slice()
    transform(uv,prev,sel.ids,x/(texture?.image?.width||1024),y/(texture?.image?.height||1024),d,s)
    record(basis.coordinateCommand(prev))
  }
  function selectAll(){
    if(!polygon)return select({ids:new Set(Array.from({length:uv.count},(_,i)=>i)),edge:[]})
    const found=polygonSelection(t,new Set(t.faces.keys()))
    select(found)
  }
  const selection=useMemo(()=>editing&&t&&(!polygon||island)?{...sel,mesh,faces:t.faces}:null,[sel,mesh,t,editing,polygon,island])
  const mate=t?.twin(sel.edge)
  const stitch=()=>{
    const before=uv.array.slice()
    sel.edge.forEach((v,i)=>{for(const id of t.peers(v))uv.setXY(id,before[mate[i]*2],before[mate[i]*2+1])})
    uv.needsUpdate=true
    record(basis.coordinateCommand(before))
    select(empty())
    if(!autoFix||!allowFix)notify('Matched both endpoints to the opposite UV edge.')
  }
  return <>
    <div className="editwork">
      {React.cloneElement(children,{selection,brush,onPick:brush?null:pick,
        onTextureDrag:brush?(hit,shift,view)=>brush.begin(hit,view):canDrag&&drag3D?startDrag:null,
        stopTextureDrag:()=>brush?leaveBrush():setDrag3D(false)})}
      <Atlas {...{mesh,texture:brush?.visibleTexture||texture,t,uv,sel,select,mode,snap,update,rev,editing,island,record,refresh,brush}}/>
    </div>
    <aside className={'inspector'+(editing?' uv-tools':'')}>
      <div className={'section'+(missingBase&&!editing?' missing-base':'')}>
        <h2>{editing?'UV tools':'Texture'}</h2>
        <Dropdown label="Mesh" value={list.indexOf(mesh)} set={i=>{if(leaveBrush())choose(+i)}} values={list.map((m,i)=>[i,m.name])}/>
        {mats(mesh).length>1&&<Dropdown label="Material" value={mi} set={i=>{if(leaveBrush()){setMi(+i);setKey(null)}}} values={mats(mesh).map((m,i)=>[i,m.name||'Material '+i])}/>}
        <Dropdown label="Map" value={slot} set={v=>{if(leaveBrush())setKey(v)}} values={available.map(k=>[k,k==='map'&&missingBase?'Base color (empty)':slots[k]])}/>
        {missingBase&&!brush&&<p>{!editing&&slot==='map'?'Add a Base color image below. Other maps stay unchanged.':'No Base color texture on this material.'}</p>}
        {!editing&&(slot==='map'||slot==='emissiveMap')&&texture?.image&&<div className="seg">
          <button className={!brush?'active':''} aria-pressed={!brush} onClick={leaveBrush}>Resize</button>
          <button className={brush?'active':''} aria-pressed={!!brush} onClick={beginFeather}>Feather brush</button>
        </div>}
        {editing&&<Dropdown label="UV set" value={channel} set={Channel} values={[[ 'auto','From map'],...channels.map(k=>[k,k==='uv'?'UV0':k.toUpperCase()])]}/>}
      </div>
      {editing?(uv?<><div className="section">
        <h3>Selection</h3>
        <div className="seg selection-modes">{['Vertex','Edge','Polygon','Island'].map(v=><button key={v}
          aria-pressed={mode===v} className={mode===v?'active':''} onClick={()=>{if(v!==mode){select(empty());Mode(v)}}}>{v}</button>)}</div>
        {canDrag&&<Switch value={drag3D} set={setDrag3D}>Drag texture in 3D</Switch>}
        <Switch value={snap} set={Snap}>Snap to pixels</Switch>
        <Switch value={autoFix&&allowFix} disabled={!allowFix} set={setAutoFix}>Auto-fix seams</Switch>
        <p>{allowFix?'Blend small color differences on '+slots[slot]+' after each UV edit.':
          'Choose Base color or Emission and its UV set on a map up to 16 megapixels.'}</p>
        <button className="wide" onClick={selectAll}><SelectionAll/>Select all</button>
        {polygon?<p role="status">{sel.polygons?.size?sel.polygons.size+' polygon'+(sel.polygons.size===1?'':'s')+' selected':'Pick a face in 3D or on the atlas.'}<br/>Shift-click to add polygons.</p>:
          <p>{sel.ids.size?sel.ids.size+(sel.ids.size===1?' vertex':' vertices')+' selected':drag3D?'Drag on the model to move its texture. Shift-click adds islands. Esc cancels a drag.':'Drag on the atlas to edit. Shift adds to the selection. Right-drag to pan.'}</p>}
      </div>
      <div className="section">
        <h3>Transform</h3>
        <label className="row">Step (px)<input type="number" min="1" value={amount} onChange={e=>Amount(+e.target.value)}/></label>
        <fieldset disabled={!sel.ids.size}><div className="seg">{[['−U',-1,0],['+U',1,0],['−V',0,-1],['+V',0,1]].map(([l,x,y])=><button key={l} onClick={()=>adjust(amount*x,amount*y)}>{l}</button>)}</div>
        {canDrag?<IslandFields island={island} record={record}/>:<>
        <div className="seg">{[-90,-5,5,90].map(d=><button key={d} onClick={()=>adjust(0,0,d)}>{d}°</button>)}</div>
        <div className="seg">{[.9,1.1].map(s=><button key={s} onClick={()=>adjust(0,0,0,s)}>Scale {s}×</button>)}</div></>}</fieldset>
        {mode==='Edge'&&<><p>{mate?'Align this edge to its mesh neighbour. Check for texture stretch.':'Select a split edge with one matching neighbour.'}</p><button className="primary" disabled={!mate} onClick={stitch}>Stitch edge</button></>}
      </div></>:<div className="section"><p>This mesh has no coordinates for the selected UV set.</p></div>):
      brush?<FeatherTools brush={brush} apply={applyBlend} cancel={()=>setBrush(null)} Switch={Switch}/>:
      <TextureTools {...{texture,mesh,asset,slot,mat,record,notify,uv,t}}/>}
    </aside>
  </>
}
