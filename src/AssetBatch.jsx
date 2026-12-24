import React,{useEffect,useMemo,useRef,useState} from 'react'
import {DownloadSimple,Stack,X} from '@phosphor-icons/react'
import {Dropdown,Switch} from './Editor'
import {bridge,exportModels,exportTextures,ninjaAsset} from './assets.js'
import {ofKind} from './ninja/catalog.js'
import {recipe} from './ninja/library.js'
import {plan} from './ninja/batch.js'

export function AssetBatch({session,editor,finish}){
  const {lib,preview}=session,active=preview?.ninja.config
  const dialog=useRef()
  const models=useMemo(()=>ofKind(lib,'model').filter(x=>!x.part||x.id===active?.model),[lib,active])
  const banks=useMemo(()=>ofKind(lib,'texture'),[lib])
  const [images,showImages]=useState(!active?.model&&!!banks.length)
  const [bank,chooseBank]=useState(active?.texture||banks[0]?.id)
  const [sdk,useSdk]=useState(!!bridge)
  const [split,splitBy]=useState('whole')
  const [limit,resolution]=useState(models.some(m=>m.sections)?128:256),[mips,levels]=useState(2)
  const [mipmaps,generate]=useState(true),[error,fail]=useState(''),[busy,working]=useState(false)
  const [checked,select]=useState(()=>new Set(models.length<=128?models.map(m=>m.id):active?.model?[active.model]:[]))
  const entries=useMemo(()=>banks.find(b=>b.id===bank)?.textures.map(item=>({
    id:String(item.index),label:item.name||'Texture '+item.index,item
  }))||[],[bank,banks])
  const [pixels,pick]=useState(()=>new Set(active?.image!=null?[String(active.image)]:entries.slice(0,128).map(e=>e.id)))
  const options=images?entries:models,selection=images?pixels:checked,change=images?pick:select
  const format=images?sdk?'dndtex':'png':sdk?'dndmodel':'glb'
  const {jobs,problem}=useMemo(()=>{
    const selected=options.filter(x=>selection.has(x.id))
    if(!selected.length||selected.length>128)return {problem:'Select between 1 and 128 inputs.'}
    if(images)return {jobs:selected}
    try{
      const configs=selected.map(x=>recipe(session,x.id))
      return {jobs:plan(lib,configs,format,split==='groups'?'groups':split==='parts')}
    }catch(e){return {problem:e.message}}
  },[options,selection,images,session,lib,format,split])
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  async function run(){
    if(!jobs||busy)return
    working(true);fail('')
    try{
      const result=images?await exportTextures(jobs,format,mipmaps):
        await exportModels(jobs,i=>{
          const {config}=jobs[i]
          const live=[preview,editor].find(a=>a?.ninja?.lib===lib&&a.ninja.config===config)
          return {asset:live||ninjaAsset(lib,config)}
        },format,{limit:sdk?limit:Infinity,mips,approximate:false})
      finish({...result,textures:images})
    }catch(e){fail(e.message);working(false)}
  }
  return <dialog className="export-results asset-batch" ref={dialog} aria-labelledby="batch-title"
    onCancel={e=>{e.preventDefault();if(!busy)finish()}}>
    <h2 id="batch-title"><Stack/>Batch export<button disabled={busy} onClick={()=>finish()} aria-label="Close batch export"><X/></button></h2>
    <fieldset disabled={busy}>
      {models.length>0&&banks.length>0&&<div className="seg">
        {['Models','Textures'].map((name,i)=><button key={name} aria-pressed={images===!!i} className={images===!!i?'active':''}
          onClick={()=>{showImages(!!i);fail('')}}>{name}</button>)}
      </div>}
      <Dropdown label="Format" value={format} set={f=>useSdk(f.startsWith('dnd'))}
        values={[...(bridge?[images?['dndtex','DolphinDotNet · .dndtex']:['dndmodel','DolphinDotNet · .dndmodel']]:[]),
          images?['png','PNG · .png']:['glb','glTF 2.0 · .glb']]}/>
      {images?<><Dropdown label="Texture bank" value={bank} values={banks.map(b=>[b.id,b.label])}
        set={id=>{chooseBank(id);pick(new Set(banks.find(b=>b.id===id).textures.slice(0,128).map(t=>String(t.index))))}}/>
        {sdk&&<Switch value={mipmaps} set={generate}>Generate mipmaps</Switch>}
        <small>Exports the original top level of each selected texture.</small></>:<>
        <Dropdown label="Output" value={split} set={splitBy} values={[
          ['whole','Complete models'],['groups','Grouped stage sections'],['parts','Individual sections and parts']]}/>
        {sdk&&<>
          <Dropdown label="Max texture size" value={limit} set={v=>resolution(+v)} values={[32,64,128,256,512,1024].map(v=>[v,v+' px'])}/>
          <Dropdown label="Mip levels" value={mips} set={v=>levels(+v)}
            values={Array.from({length:10},(_,i)=>[i,i||'Full chain'])}/>
        </>}
        <small>{split==='whole'?'Uses the current bindings and assembly for each model.':
          'Split outputs use the original sources and bindings. Apply editor changes after splitting.'}</small>
      </>}
      <div className="level-actions">
        <button onClick={()=>change(new Set(options.map(x=>x.id)))}>All</button>
        {!images&&active?.model&&<button onClick={()=>change(new Set([active.model]))}>Current</button>}
        <button onClick={()=>change(new Set())}>None</button>
        <span>{selection.size} of {options.length} selected</span>
      </div>
      <div className="outputs">
        {options.map(x=><label key={x.id} title={x.group||x.label}>
          <input type="checkbox" checked={selection.has(x.id)} onChange={e=>{
            const next=new Set(selection)
            if(e.target.checked)next.add(x.id)
            else next.delete(x.id)
            change(next)
          }}/><span>{x.label}</span>{x.item&&<small>{x.item.width} × {x.item.height}</small>}
        </label>)}
      </div>
    </fieldset>
    {(error||problem)&&<p role="alert" className="failure">{error||problem}</p>}
    <div className="result-actions">
      <button disabled={busy} onClick={()=>finish()}>Cancel</button>
      <button className="primary" disabled={busy||!jobs} onClick={run}><DownloadSimple/>{busy?'Preparing…':
        jobs?'Export '+jobs.length+' file'+(jobs.length===1?'':'s'):'Export'}</button>
    </div>
  </dialog>
}
