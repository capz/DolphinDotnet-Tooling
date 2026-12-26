import React,{useEffect,useMemo,useReducer,useState} from 'react'
import * as T from 'three'
import {Viewport} from './Viewport'
import {saveBlob} from './assets'
import {diagnosePrint,exportPrint3mf,exportPrintStl,repairPrint,snapshotPrintMesh} from './printMesh.js'
import './printing.css'

const issueRows=[
  ['open','Open edges'],['nonManifold','Non-manifold edges'],['winding','Winding conflicts'],['inward','Inward-facing shells'],['zeroVolume','Zero-volume shells'],
  ['degenerate','Degenerate faces'],['duplicate','Duplicate faces'],['thin','Thin components'],['shells','Connected shells']
]
const repairs=[['weld','Weld vertices'],['winding','Correct winding'],['clean','Remove duplicate / degenerate faces'],['holes','Close small planar holes']]
const beds=[180,220,256,300,350]
const initialSettings={height:120,nozzle:.4,bed:256}
const number=n=>Number.isFinite(n)?n.toFixed(1):'–'
function newSession(asset,index){
  return {draft:snapshotPrintMesh(asset,index),settings:{...initialSettings},
    options:{weld:true,winding:true,clean:true,holes:false},past:[],future:[],preview:null}
}
function previewAsset(draft,source){
  const root=new T.Group(),meshes=[]
  const materials=draft.materials.map(m=>new T.MeshStandardMaterial({color:m.color,roughness:.72,side:T.DoubleSide}))
  let tris=0
  for(const part of draft.parts){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(part.vertices.flat(),3))
    geometry.setIndex(part.faces.flatMap(f=>f.slice(0,3)))
    let start=0
    for(let i=1;i<=part.faces.length;i++){
      if(i===part.faces.length||part.faces[i][3]!==part.faces[start][3]){
        geometry.addGroup(start*3,(i-start)*3,part.faces[start][3]);start=i
      }
    }
    geometry.computeVertexNormals()
    const mesh=new T.Mesh(geometry,materials);mesh.name=part.name
    root.add(mesh);meshes.push(mesh);tris+=part.faces.length
  }
  root.updateMatrixWorld(true)
  const bounds=new T.Box3().setFromObject(root)
  return {root,meshes,variants:[{id:0,label:'Print draft',list:meshes,tris}],bounds,
    stem:source.stem,name:source.name,clips:[]}
}
function decoratePrint(model,report,settings,mode,issue){
  const objects=[]
  const {dimensions,lines}=report
  if(dimensions.valid){
    const size=settings.bed/dimensions.scale,d=dimensions
    const grid=new T.GridHelper(size,Math.max(1,Math.round(settings.bed/10)),0x9999a7,0x737380)
    grid.position.set((d.min[0]+d.max[0])/2,d.min[1]-.001/Math.max(d.scale,.00001),(d.min[2]+d.max[2])/2)
    model.add(grid);objects.push(grid)
  }
  if(mode==='Issues')for(const [key] of issueRows){
    if(key==='shells'||(issue!=='all'&&issue!==key)||!lines[key].length)continue
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(lines[key].flat(),3))
    const material=new T.LineBasicMaterial({color:key==='thin'?0xffbb39:0xff545c,depthTest:true,transparent:true,opacity:.93})
    const overlay=new T.LineSegments(geometry,material)
    overlay.renderOrder=10;overlay.raycast=()=>{};model.add(overlay);objects.push(overlay)
  }
  return ()=>objects.forEach(o=>{o.removeFromParent();o.geometry.dispose();o.material.dispose()})
}
function PrintInspector({session,report,mode,setMode,issue,setIssue,changeConfig,changeOptions,
  changeColor,preview,apply,discard,reset,exportFile,index,choose,variants}){
  const settings=session.settings,{counts,dimensions}=report,colors=new Set(session.draft.materials.map(m=>m.color.toUpperCase()))
  const fits=dimensions.valid&&dimensions.width<=settings.bed&&dimensions.depth<=settings.bed&&dimensions.height<=settings.bed
  const valid=dimensions.valid&&Number.isFinite(settings.nozzle)&&settings.nozzle>0
  const exportable=valid&&fits&&!report.blocking&&!session.preview
  return <aside className="inspector print-panel">
    <div className="section">
      <h2>Printing Tools</h2>
      <h3>Print setup</h3>
      <label className="row">Source LOD<select aria-label="Source level of detail" value={index} onChange={e=>choose(+e.target.value)}>
        {variants.map((v,i)=><option key={i} value={i}>{v.label}</option>)}
      </select></label>
      <label className="row">Height (mm)<input type="number" aria-label="Print height (mm)" min="1" max="2000" step="1" value={settings.height}
        onChange={e=>changeConfig({height:e.target.value===''?'':+e.target.value})}/></label>
      <label className="row">Nozzle (mm)<select aria-label="Nozzle diameter" value={settings.nozzle}
        onChange={e=>changeConfig({nozzle:+e.target.value})}>{[.2,.25,.4,.6,.8,1].map(n=><option key={n}>{n}</option>)}</select></label>
      <label className="row">Print volume<select aria-label="Print volume" value={settings.bed} onChange={e=>changeConfig({bed:+e.target.value})}>
        {beds.map(n=><option key={n} value={n}>{n} × {n} × {n} mm</option>)}
      </select></label>
      <p className={fits?'':'print-warning'}>{number(dimensions.width)} × {number(dimensions.depth)} × {number(dimensions.height)} mm{!fits?' · Outside print volume':''}</p>
    </div>
    <div className="section">
      <h3>Mesh diagnostics</h3>
      <div className="print-issues">{issueRows.map(([key,label])=><button key={key} disabled={key==='shells'}
        className={issue===key&&mode==='Issues'?'on':''} aria-pressed={issue===key&&mode==='Issues'}
        onClick={()=>{setIssue(issue===key?'all':key);setMode('Issues')}}>
        <i className={key==='shells'?'neutral':counts[key]?(key==='thin'?'warning':'error'):'ok'}/><span>{label}</span><b>{counts[key].toLocaleString('en-US')}</b>
      </button>)}</div>
      <button className="wide" onClick={()=>{setIssue('all');setMode('Issues')}}>Analyze mesh</button>
      <p>Thin components are screened by shell dimensions, not local wall thickness. Connected shells can be intentional.</p>
    </div>
    <div className="section">
      <h3>Repair</h3>
      {repairs.map(([key,label])=><label className="print-check" key={key}><input type="checkbox" checked={session.options[key]} disabled={!!session.preview}
        onChange={e=>changeOptions({[key]:e.target.checked})}/>{label}</label>)}
      <p>Repairs stay in the print draft. Hole caps are limited to small convex planar loops (10 mm).</p>
      <div className="print-actions">
        <button className="wide" disabled={!valid||!Object.values(session.options).some(Boolean)} onClick={session.preview?discard:preview}>{session.preview?'Discard preview':'Preview repairs'}</button>
        <button className="primary" disabled={!session.preview} onClick={apply}>Apply repairs</button>
      </div>
      {session.preview&&<p className="print-preview-note">Preview active · apply or discard before export.</p>}
      <button className="wide" onClick={reset}>Reset print draft</button>
    </div>
    <div className="section">
      <h3>Material colors</h3>
      <p>{colors.size} unique colors · set the solid print color for each source material. Textures are not converted to geometry.</p>
      <div className="print-materials">{session.draft.materials.map((m,i)=><label key={i}>
        <input type="color" aria-label={'Color for '+m.name+' '+(i+1)} value={m.color} disabled={!!session.preview} onChange={e=>changeColor(i,e.target.value)}/>
        <span title={m.name}>{m.name}</span>
      </label>)}</div>
      {colors.size>7&&<p className="print-warning">More than seven unique colors. Reuse colors to fit a seven-color print.</p>}
    </div>
    <div className="section print-output">
      <h3>Output</h3>
      {!exportable&&<p className="print-warning">Repair blocking geometry defects, apply or discard the preview, and fit the model inside the print volume before export.</p>}
      {exportable&&<p>Ready to export. Check thickness, supports and material assignments in your slicer.</p>}
      <button className="primary" disabled={!exportable} onClick={()=>exportFile('3mf')}>Export 3MF</button>
      <button className="wide" disabled={!exportable} onClick={()=>exportFile('stl')}>Export STL</button>
      <small>3MF retains base-material colors; STL contains geometry only.</small>
    </div>
  </aside>
}
export function PrintingTools({asset,index,sourceRev,cache,...props}){
  const result=useMemo(()=>{
    try{
    const source=asset.root.uuid+':'+sourceRev
    if(cache.source!==source){cache.source=source;cache.sessions=new Map()}
    if(!cache.sessions.has(index))cache.sessions.set(index,newSession(asset,index))
      return {session:cache.sessions.get(index)}
    }catch(error){return {error:error.message}}
  },[asset,index,sourceRev,cache])
  if(result.error)return <div className="empty"><p>Cannot prepare this mesh: {result.error}</p></div>
  return <PrintWorkspace {...{asset,index,cache}} {...props} session={result.session}/>
}
function PrintWorkspace({asset,index,choose,views,cache,actions,reportHistory,notify,session}){
  const [,refresh]=useReducer(n=>n+1,0),[mode,setMode]=useState('Issues'),[issue,setIssue]=useState('all')
  const displayed=session.preview??session.draft
  const report=useMemo(()=>diagnosePrint(displayed,session.settings),[displayed,session.settings])
  const visual=useMemo(()=>previewAsset(displayed,asset),[displayed,asset])
  useEffect(()=>()=>{const materials=new Set();for(const mesh of visual.meshes){
    mesh.geometry.dispose();mesh.material.forEach(m=>materials.add(m))
  }materials.forEach(m=>m.dispose())},[visual])
  const decorate=useMemo(()=>model=>decoratePrint(model,report,session.settings,mode,issue),[report,session.settings,mode,issue])
  function update(){
    reportHistory({past:session.past.length+(session.preview?1:0),future:session.preview?0:session.future.length,dirty:[...cache.sessions.values()].some(s=>s.past.length||s.preview)})
    refresh()
  }
  function commit(draft){
    session.past.push(session.draft);if(session.past.length>25)session.past.shift()
    session.draft=draft;session.future=[];session.preview=null;update()
  }
  function undo(){
    if(session.preview){session.preview=null;update();return}
    if(!session.past.length)return
    session.future.push(session.draft);session.draft=session.past.pop();update()
  }
  function redo(){
    if(session.preview||!session.future.length)return
    session.past.push(session.draft);session.draft=session.future.pop();update()
  }
  useEffect(()=>{
    actions.current={undo,redo}
    reportHistory({past:session.past.length+(session.preview?1:0),future:session.preview?0:session.future.length,dirty:[...cache.sessions.values()].some(s=>s.past.length||s.preview)})
    return ()=>{actions.current=null}
  },[session,mode,issue])
  const changeConfig=patch=>{session.settings={...session.settings,...patch};session.preview=null;update()}
  const changeOptions=patch=>{session.options={...session.options,...patch};update()}
  const changeColor=(i,color)=>commit({...session.draft,materials:session.draft.materials.map((m,j)=>j===i?{...m,color}:m)})
  const preview=()=>{
    try{session.preview=repairPrint(session.draft,session.options,session.settings);setMode('Issues');setIssue('all');update()}
    catch(e){notify(e.message)}
  }
  const apply=()=>{if(session.preview){commit(session.preview);notify('Repairs applied to the print draft only. Ctrl+Z restores it.')}}
  const discard=()=>{session.preview=null;update()}
  const reset=()=>{
    if(session.past.length||session.preview){
      if(!window.confirm('Reset repairs and material colors for this print draft?'))return
    }
    session.draft=snapshotPrintMesh(asset,index);session.preview=null;session.past=[];session.future=[];update()
  }
  function exportFile(format){
    try{
      if(report.blocking||session.preview)throw Error('Repair the blocking mesh defects and finish the preview before exporting.')
      const data=format==='3mf'?exportPrint3mf(session.draft,session.settings.height):exportPrintStl(session.draft,session.settings.height)
      saveBlob(new Blob([data],{type:format==='3mf'?'application/vnd.ms-package.3dmanufacturing-3dmodel+xml':'model/stl'}),asset.stem+'_print.'+format)
      notify('Print draft exported. Verify the file in your slicer before printing.')
    }catch(e){notify(e.message)}
  }
  return <>
    <div className="print-view">
      <div className="bar print-bar"><div className="seg"><span>Preview</span>{['Model','Issues','Wireframe'].map(value=><button key={value}
        className={mode===value?'active':''} aria-pressed={mode===value} onClick={()=>setMode(value)}>{value}</button>)}</div>
        <small>{session.preview?'Repair preview':'Print draft'}</small>
      </div>
      <Viewport asset={visual} index={0} rev={0} views={views} slot="printing" wire={mode==='Wireframe'}
        setWire={v=>setMode(v?'Wireframe':'Model')} decorate={decorate} studioOnly/>
    </div>
    <PrintInspector {...{session,report,mode,setMode,issue,setIssue,changeConfig,changeOptions,changeColor,preview,apply,discard,reset,exportFile,index,choose}}
      variants={asset.variants}/>
  </>
}
