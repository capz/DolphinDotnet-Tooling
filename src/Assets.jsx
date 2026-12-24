import React,{useEffect,useMemo,useRef,useState} from 'react'
import {CaretDown,CaretRight,Cube,Eye,EyeSlash,FilePlus,Folder,FolderOpen,ImageSquare,
  PersonSimpleRun,Plus,Stack,ArrowSquareOut,Warning,X} from '@phosphor-icons/react'
import {Animation} from './Animation'
import {AssetBatch} from './AssetBatch'
import {ExportResults} from './ExportResults'
import {Dropdown,Switch} from './Editor'
import {ninjaAsset} from './assets.js'
import {defaults,extensions,lookup,ofKind} from './ninja/catalog.js'
import {previewSelection,recipe,sourceGroups} from './ninja/library.js'
import {textureCanvas} from './ninja/textures.js'
import {partFor} from './ninja/scene.js'
import './assets.css'

// Decode thumbnails only as rows enter the scroll viewport. The selected
// model uses the live viewport, so it needs no second WebGL renderer.
function Thumbnail({item,selected,views,preview}){
  const ref=useRef()
  useEffect(()=>{
    const canvas=ref.current
    if(!canvas)return
    function draw(source){
      const ctx=canvas.getContext('2d')
      const size=Math.min(source.width,source.height)
      ctx.drawImage(source,(source.width-size)/2,(source.height-size)/2,size,size,0,0,48,48)
      canvas.hidden=false
    }
    if(item.kind==='model'){
      if(!selected)return
      const frame=requestAnimationFrame(()=>{
        const view=views.rig
        if(view){view.render();draw(view.renderer.domElement)}
      })
      return ()=>cancelAnimationFrame(frame)
    }
    const tex=item.textures.find(t=>t.levels.length)
    if(!tex)return
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)return
      observer.disconnect()
      const mip=tex.levels.findIndex(l=>Math.max(l.width,l.height)<=64)
      draw(textureCanvas(tex,mip<0?0:mip))
    })
    observer.observe(canvas.parentElement)
    return ()=>observer.disconnect()
  },[item,views,selected,preview])
  if(item.kind==='motion')return <PersonSimpleRun/>
  return <span className="asset-icon">{item.kind==='texture'?<ImageSquare/>:<Cube/>}
    <canvas hidden ref={ref} width="48" height="48"/></span>
}

function LibraryTree({lib,active,choose,views,preview}){
  const [query,filter]=useState(''),[expanded,toggle]=useState(new Map())
  const groups=useMemo(()=>sourceGroups(lib),[lib])
  const needle=query.trim().toLowerCase()
  const root=useRef()
  useEffect(()=>{
    const box=root.current,row=box.querySelector('[aria-pressed=true]')
    if(row)box.scrollTop=Math.max(0,row.offsetTop-box.clientHeight/2)
  },[active,lib])
  return <>
    {lib.items.length>12&&<input className="asset-find" type="search" placeholder="Filter assets" aria-label="Filter assets"
      value={query} onChange={e=>filter(e.target.value)}/>}
    <div className="source-tree" role="group" aria-label="Source assets" ref={root}>
      {groups.map(([group,members],i)=>{
        const list=needle?members.filter(x=>(group+' '+x.label).toLowerCase().includes(needle)):members
        if(!list.length)return null
        const open=!group||!!needle||(expanded.get(group)??(members.some(m=>m.id===active)||!i))
        return <div key={group} className={group?'source-group':''}>
          {group&&<button className="source-folder" aria-expanded={open} title={group}
            onClick={()=>{const next=new Map(expanded);next.set(group,!open);toggle(next)}}>
            {open?<CaretDown/>:<CaretRight/>}{open?<FolderOpen/>:<Folder/>}<span>{group}</span>
          </button>}
          {open&&list.map(item=><button key={item.id} className="source-row" aria-pressed={item.id===active}
            title={item.group+' · '+item.label} onClick={()=>choose(item)}>
            <Thumbnail item={item} selected={item.id===active} views={views} preview={item.id===active?preview:null}/>
            <span>{item.label}</span>
          </button>)}
        </div>
      })}
    </div>
  </>
}

function MotionBindings({config,matched,motions,change}){
  const [custom,show]=useState(false)
  const ids=config.motions
  const auto=JSON.stringify(ids)===JSON.stringify(matched)
  const value=!ids.length?'none':auto?'auto':ids.length===1?ids[0]:'custom'
  function select(key){
    show(key==='custom')
    if(key!=='custom')change({motions:key==='auto'?matched:key==='none'?[]:[key]})
  }
  return <>
    <Dropdown label="Motions" value={value} set={select} values={[
      ['none','None'],...(matched.length?[['auto','Matched ('+matched.length+')']]:[]),
      ...(motions.length>1?[['custom','Choose clips…']]:[]),...motions.map(x=>[x.id,x.label])
    ]}/>
    {(custom||value==='custom')&&<div className="clip-selection outputs">
      {motions.map(x=><label key={x.id} title={x.label}>
        <input type="checkbox" checked={ids.includes(x.id)} onChange={e=>change({
          motions:e.target.checked?[...ids,x.id]:ids.filter(id=>id!==x.id)
        })}/><span>{x.label}</span>
      </label>)}
    </div>}
  </>
}

function Bindings({lib,config,model,change,textures}){
  const matched=useMemo(()=>defaults(lib,model),[lib,model])
  const motions=useMemo(()=>ofKind(lib,'motion'),[lib])
  return <div className="section">
    <h3>Bindings</h3>
    <Dropdown label="Textures" value={config.texture} set={texture=>change({texture})} values={textures}/>
    <MotionBindings key={model.id} {...{config,motions,change}} matched={matched.motions}/>
    <Dropdown label="FPS" value={config.fps} set={v=>change({fps:+v})}
      values={[...new Set([15,24,25,30,50,60,120,config.fps])].map(v=>[v,v])}/>
    {(motions.length>0||model.sections)&&<details className="asset-options">
      <summary>Motion options</summary>
      <Dropdown label="Euler keys" value={config.euler} set={v=>change({euler:+v})}
        values={[[0,'Automatic'],[8,'8 bytes'],[16,'16 bytes']]}/>
    </details>}
  </div>
}

function Assembly({lib,model,config,joints,change,textures}){
  const [adding,add]=useState(false)
  const models=ofKind(lib,'model').filter(x=>!x.sections&&x!==model)
  const update=(i,patch)=>change({parts:config.parts.map((p,j)=>i===j?{...p,...patch}:p)})
  const remove=i=>change({parts:config.parts.filter((_,j)=>i!==j)})
  return <div className="section assembly">
    <div className="asset-heading"><h3>Assembly</h3>
      <button className="add-part" disabled={!models.length||config.parts.length>=32} aria-expanded={adding}
        onClick={()=>add(!adding)}><Plus/>Part</button>
    </div>
    {adding&&<Dropdown label="Add part" value="" values={[['','Select model…'],...models.map(x=>[x.id,x.label])]}
      set={id=>{
        if(id&&change({parts:[...config.parts,partFor(lib,lookup(lib,id,'model'))]}))add(false)
      }}/>}
    {config.parts.map((part,i)=>{
      const source=lookup(lib,part.model,'model')
      return <div className="asset-part" key={part.model+'-'+i}>
        <div><Cube/><span title={source.label}>{source.label}</span>
          <select aria-label={'Attach '+source.label+' to'} value={part.joint} onChange={e=>update(i,{joint:e.target.value})}>
            <option value="root">Root</option><option value="shared">Shared rig</option>
            {joints.map(name=><option key={name}>{name}</option>)}
          </select>
          <button title={(part.visible?'Hide ':'Show ')+source.label} aria-pressed={part.visible} onClick={()=>update(i,{visible:!part.visible})}>
            {part.visible?<Eye/>:<EyeSlash/>}
          </button>
          <button title={'Remove '+source.label} onClick={()=>remove(i)}><X/></button>
        </div>
        <Dropdown label="Part texture" value={part.texture} values={textures} set={texture=>update(i,{texture})}/>
      </div>
    })}
    {!models.length&&<small>Add another model to attach a part.</small>}
  </div>
}

function Sections({model,config,change}){
  const ids=model.sections.map((_,i)=>i)
  const active=ids.filter(i=>!config.skip.includes(i))
  return <div className="section">
    <h3>Stage</h3>
    <Dropdown label="Sections" value={active.length===1?active[0]:config.skip.length?'subset':'all'}
      values={[['all','All ('+ids.length+')'],...(config.skip.length&&active.length>1?[['subset','Selection']]:[]),
        ...model.sections.map((s,i)=>[i,'Section '+s.id+' · '+s.objects.length+' objects'])]}
      set={id=>{if(id!=='subset')change({skip:id==='all'?[]:ids.filter(i=>i!==+id)})}}/>
    <Switch value={config.hidden} set={hidden=>change({hidden})}>Show hidden objects</Switch>
  </div>
}

function TextureInfo({lib,config,change}){
  const bank=lookup(lib,config.texture,'texture')
  const item=bank.textures.find(t=>t.index===config.image)
  return <div className="section">
    <h3>Textures</h3>
    <Dropdown label="Image" value={config.image??'all'} set={v=>change({image:v==='all'?null:+v,mip:0})}
      values={[['all','All ('+bank.textures.length+')'],...bank.textures.map(t=>[t.index,t.name||'Texture '+t.index])]}/>
    {item&&<><Dropdown label="Mip level" value={config.mip??0} set={v=>change({mip:+v})}
      values={item.levels.map((l,i)=>[i,i+' · '+l.width+' × '+l.height])}/>
      <small>{item.format} · {item.width} × {item.height}</small></>}
  </div>
}

export function Assets({session,editor,views,rev,open,add,update,notify,index,choose}){
  const files=useRef(),directory=useRef()
  const [batch,showBatch]=useState(false),[result,report]=useState(null),[error,fail]=useState('')
  const lib=session?.lib,preview=session?session.preview:editor
  useEffect(()=>{fail('')},[lib])
  const config=preview?.ninja?.config
  const model=config?.model?lookup(lib,config.model,'model'):null
  const textures=useMemo(()=>[['','None'],...(lib?ofKind(lib,'texture').map(t=>[t.id,t.label]):[])],[lib])
  const active=config?.model||config?.texture
  const issues=[...lib?.issues||[],...preview?.ninja?.issues||[]]
  function load(e){
    const inputs=[...e.target.files]
    e.target.value=''
    fail('')
    if(inputs.length)add(inputs)
  }
  function select(next){
    try{
      update(previewSelection(session,next,ninjaAsset,editor))
      fail('')
      return true
    }catch(e){fail(e.message);return false}
  }
  function change(patch){return select({...config,...patch})}
  function pick(item){
    if(item.id===active)return
    if(item.kind==='model')select(recipe(session,item.id))
    else if(item.kind==='texture'){
      const many=item.textures.length>1024||item.textures.reduce((n,t)=>n+t.width*t.height,0)>32*1024*1024
      select({model:'',texture:item.id,image:many?item.textures.find(t=>t.levels.length)?.index:null})
    }else if(model)change({motions:[item.id]})
    else fail('Select a model first to preview this motion.')
  }
  function finish(outcome){
    showBatch(false)
    if(outcome?.message)notify(outcome.message)
    else if(outcome)report(outcome)
  }
  return <>
    {preview?<Animation key={preview.root.uuid} asset={preview} inspect views={views} rev={rev}
      index={preview===editor?index:0} choose={preview===editor?choose:undefined}/>:
      <div className="asset-empty"><Cube/><h2>Choose a model or texture</h2>
        <p>Add a matching model to preview motion files.</p></div>}
    <aside className="inspector asset-inspector" aria-label="Assets">
      <div className="asset-scroll">
        <div className="section">
          <div className="asset-heading">
            <h2>Assets</h2>
            <input ref={files} type="file" aria-label="Add asset files" multiple hidden accept={extensions} onChange={load}/>
            <input ref={directory} type="file" aria-label="Add asset folder" multiple hidden webkitdirectory="" onChange={load}/>
            <button onClick={()=>files.current.click()}><FilePlus/>Add files</button>
            <button onClick={()=>directory.current.click()}><Folder/>Folder</button>
          </div>
          {lib?<LibraryTree {...{lib,active,views,preview}} choose={pick}/>:<p>Add a GameCube model, texture bank, archive or folder to start browsing.</p>}
          {!!issues.length&&<details className="asset-options warnings">
            <summary>{issues.length} import {issues.length===1?'note':'notes'}</summary>
            <ul>{issues.map((s,i)=><li key={i}>{s}</li>)}</ul>
          </details>}
        </div>
        {model?<><Bindings {...{lib,config,model,change,textures}}/>
          {model.sections?<Sections {...{model,config,change}}/>:
            <Assembly key={model.id} {...{lib,model,config,change,textures}} joints={preview.ninja.joints}/>}
        </>:config&&<TextureInfo {...{lib,config,change}}/>}
      </div>
      <div className="asset-actions">
        {error&&<button className="asset-error" role="alert" onClick={()=>fail('')}><Warning/>{error}<X/></button>}
        <button className="primary" onClick={()=>open(0)} disabled={!config}><ArrowSquareOut/>Open in editor</button>
        <button className="wide" onClick={()=>showBatch(true)} disabled={!lib||!lib.items.some(x=>x.kind!=='motion')}><Stack/>Batch export</button>
      </div>
    </aside>
    {batch&&<AssetBatch {...{session,editor,finish}}/>}
    {result&&<ExportResults result={result} close={()=>report(null)}/>}
  </>
}
