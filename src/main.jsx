import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowArcLeft,ArrowArcRight,CaretDown,Circle,DownloadSimple,File,FloppyDisk,FolderOpen,LinkSimple,LinkSimpleBreak,MouseSimple,X,Cube} from '@phosphor-icons/react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import {DolphinWordmark} from './DolphinWordmark.jsx'
import {demoAsset,readAsset,ninjaAsset,exportFiles,outputNames,exportGlb,saveBlob,bridge} from './assets'
import {Viewport,Filmstrip} from './Viewport'
import {Editor,Dropdown,Switch} from './Editor'
import {Optimizer,newDraft} from './Optimizer'
import {saveProject,openProject} from './projects'
import {ExportResults} from './ExportResults'
import {Animation} from './Animation'
import {Assets} from './Assets.jsx'
import {addSources,sessionFor} from './ninja/library.js'
import {Tints} from './Tints.jsx'
import {Eyes} from './Eyes'
import {PrintingTools} from './PrintingTools'
import {droppedFiles} from './ninja/batch.js'
import {extensions} from './ninja/catalog.js'

// Persisted tab numbers are part of the project format.
const tabs=['Texture','UV Editor','Optimize','LOD Compare','Animation','Eyes','Tints','Assets','Printing Tools']
const order=[0,1,2,3,4,5,7,6,8]
const isSourceSelection=files=>files?.length&&!files.some(f=>/\.(glb|fbx|tdproj)$/i.test(f.name))
const options=values=>values.map(v=>[v,v])
function ExportPanel({asset,index,notify,busy,setBusy,selected,setSelected}){
  const [result,setResult]=useState(null)
  const [format,Format]=useState(window.texelDolphinPreview?'glb':'dndmodel'),[limit,Limit]=useState(window.texelDolphinPreview?0:256),[mips,Mips]=useState(2),[approximate,Approximate]=useState(false)
  const levels=asset.variants.map((_,i)=>i)
  const ids=selected??levels
  const names=outputNames(asset,levels,format),game=format==='dndmodel'
  const count=ids.length+' model'+(ids.length===1?'':'s')
  function toggleLevel(i){
    const next=new Set(ids)
    if(next.has(i))next.delete(i)
    else next.add(i)
    setSelected(levels.filter(j=>next.has(j)))
  }
  function chooseFormat(f){Format(f);Limit(f==='glb'?0:256)}
  const materials=new Set(asset.meshes.flatMap(m=>m.material))
  const hasPBR=[...materials].some(m=>m.metalness>0||m.metalnessMap||m.normalMap||m.emissiveMap||m.aoMap||m.roughnessMap||m.emissive?.getHex())
  async function run(){
    if(busy||!ids.length)return
    if(!game||bridge){
      setBusy('Preparing '+count+'…')
      try{
        const outcome=await exportFiles(asset,ids,format,{limit:+limit,mips:+mips,approximate})
        if(outcome.message)notify(outcome.message)
        else if(outcome.download&&outcome.rows.every(row=>!row.error))notify('GLB export prepared')
        else setResult(outcome)
      }
      catch(e){notify(e.message)}finally{setBusy('')}
    }else{
      notify('DolphinDotNet compilation runs in TexelDolphin.exe on Windows. The browser preview can save GLB files.')
    }
  }
  return <aside className="export inspector">
    <div className="section">
      <h2>Export models</h2>
      {window.texelDolphinPreview&&<p>Preview edition · Open TexelDolphin.exe to compile DolphinDotNet models.</p>}
      <Dropdown label="Target" value={format} values={[[ 'dndmodel','DolphinDotNet'],['glb','glTF 2.0']]} set={chooseFormat}/>
      <Dropdown label="Format" value={format} values={[[ 'dndmodel','.dndmodel'],['glb','.glb']]} set={chooseFormat}/>
    </div>
    <div className="section">
      <h3>Textures</h3>
      <Dropdown label="Max size" value={limit} set={Limit} values={[...(game?[]:[[0,'Original']]),...[32,64,128,256,512,1024,...(game?[]:[2048,4096])].map(n=>[n,n+' px'])]}/>
      {game?<Dropdown label="Mip levels" value={mips} set={Mips} values={[[0,'Full chain'],...options([1,2,3,4,5,6,7,8,9])]}/>:<div className="row">Images<span>Embedded</span></div>}
      {game&&hasPBR&&<><Switch value={approximate} set={Approximate}>Approximate PBR</Switch>
        <p>{approximate?'Use diffuse shading. Normal and metallic effects will be lost on the console.':'Use native GX materials. Unsupported effects are reported per LOD.'}</p></>}
    </div>
    <div className="section outputs" role="group" aria-labelledby="export-levels">
      <h3 id="export-levels">LODs to export</h3>
      <div className="level-actions">
        <button onClick={()=>setSelected(null)}>All</button>
        <button onClick={()=>setSelected([index])} title="Select only the level in the right preview">Current</button>
        <button onClick={()=>setSelected([])}>None</button>
      </div>
      {names.map((name,i)=><label key={name} title={name}>
        <input type="checkbox" checked={ids.includes(i)} onChange={()=>toggleLevel(i)} aria-label={name}/>
        <span>{asset.stem}</span>{name.slice(asset.stem.length)}
      </label>)}
    </div>
    <div className="export-action">
      <p role="status">{ids.length} of {levels.length} selected</p>
      <button className="primary" onClick={run} disabled={!!busy||!ids.length}><DownloadSimple/>Export {count}</button>
    </div>
    {result&&<ExportResults result={result} close={()=>setResult(null)}/>}
  </aside>
}

function App(){
  const [asset,setAsset]=useState(),[tab,setTab]=useState(3),[menu,Menu]=useState(''),[msg,Msg]=useState(''),[busy,Busy]=useState('Opening sample…')
  const [index,Index]=useState(2),[left,Left]=useState(0),[link,Link]=useState(true),[wa,Wa]=useState(false),[wb,Wb]=useState(true),[we,We]=useState(false)
  const [rev,Rev]=useState(0),[distance,Distance]=useState(2),[dialog,Dialog]=useState(''),[drag,Drag]=useState(false)
  const [drag3D,setDrag3D]=useState(false)
  const views=useRef({linked:true}).current,file=useRef(),timer=useRef(),history=useRef({past:[],future:[]}).current
  const printCache=useRef({source:null,sessions:new Map()}).current,printActions=useRef(null)
  const [printHistory,setPrintHistory]=useState({past:0,future:0,dirty:false})
  const [draft,setDraft]=useState(null)
  const [selected,setSelected]=useState(null)
  const projectFile=useRef()
  const [browser,setBrowser]=useState(null)
  const showing=tab===7&&browser?browser.preview:asset
  const browsing=showing!==asset
  const [brush,setBrush]=useState(null)
  const [,refreshBrush]=React.useReducer(n=>n+1,0)
  useEffect(()=>()=>brush?.dispose(),[brush])
  useEffect(()=>{
    if(tab!==8&&printCache.source&&printCache.source!==asset?.root.uuid+':'+rev){
      printCache.source=null;printCache.sessions.clear();setPrintHistory({past:0,future:0,dirty:false})
    }
  },[asset,rev,tab])
  function leaveBrush(){
    if(draft?.past.length||draft?.restored){
      notify('Apply the optimization or cancel the preview first.')
      return false
    }
    if(brush?.dirty){
      notify('Apply the blend or cancel the preview first.')
      return false
    }
    if(brush)setBrush(null)
    return true
  }
  function Tab(i){
    if(i===tab||!leaveBrush())return
    if((i===2||i===8)&&!asset)return
    try{setDraft(i===2?{...newDraft(asset),previousTab:tab}:null)}
    catch(e){notify(e.message);return}
    setTab(i)
  }
  function openPreview(target){
    if(!showing||busy)return
    if(!browsing){Tab(target);return}
    if((history.past.length||printHistory.dirty)&&!window.confirm('Discard current editor changes and open the preview?'))return
    history.past.length=history.future.length=0
    printCache.source=null;printCache.sessions.clear();setPrintHistory({past:0,future:0,dirty:false})
    setAsset(showing);Index(0);Left(0);Distance(2);setSelected(null);setDrag3D(false)
    setBrush(null);setDraft(null);setTab(target);update()
  }
  async function add(files){
    if(busy)return
    Busy('Reading GameCube assets…');Msg('')
    try{setBrowser(await addSources(browser,files,ninjaAsset))}
    catch(e){notify(e.message)}finally{Busy('')}
  }
  function finishOptimization(result,level){
    setDraft(null)
    if(!result){setTab(draft.previousTab);return}
    const show=(a,i)=>{setAsset(a);setSelected(null);Index(i);Left(0)}
    record({undo:()=>show(asset,index),redo:()=>show(result,level)})
    setTab(3)
    Wb(false)
    notify('Optimization applied to '+result.variants.length+' levels. Ctrl+Z restores the original.')
  }
  function pickFile(input){
    if(brush?.dirty)return notify('Apply the blend or cancel the preview first.')
    input.current.click()
  }
  const picker=()=>pickFile(file)
  views.linked=draft?true:link
  const update=()=>Rev(v=>v+1)
  function notify(s){clearTimeout(timer.current);Msg(s);timer.current=setTimeout(()=>Msg(''),7000)}
  function reset(){
    for(const k of ['a','b','edit','rig','eyes','tints','printing'])views[k]?.reset()
    Distance(2)
  }
  function changeDistance(value){
    const ratio=value/distance
    if(views.a)views.a.zoom(ratio)
    if(!views.linked)views.b?.zoom(ratio)
    Distance(value)
  }
  function undo(){
    if(browsing)return
    if(tab===8)return printActions.current?.undo()
    if(draft)return draft.step(false)
    if(brush)return brush.step(false)
    const command=history.past.pop()
    if(command){command.undo();history.future.push(command);update()}
  }
  function redo(){
    if(browsing)return
    if(tab===8)return printActions.current?.redo()
    if(draft)return draft.step(true)
    if(brush)return brush.step(true)
    const command=history.future.pop()
    if(command){command.redo();history.past.push(command);update()}
  }
  function record(command){
    command.redo();history.past.push(command);history.future.length=0
    if(history.past.length>25)history.past.shift()
    update()
  }
  async function drop(transfer){
    try{
      const files=await droppedFiles(transfer)
      if(tab===7&&isSourceSelection(files))await add(files)
      else if(files.length)await load(files)
    }catch(e){notify(e.message)}
  }
  async function load(files){
    const project=files?.find(f=>/\.tdproj$/i.test(f.name))
    if(project&&files.length!==1)return notify('Open one .tdproj file by itself. It includes its model and textures.')
    if(brush?.dirty)return notify('Apply the blend or cancel the preview first.')
    if(asset&&(draft?.past.length||history.past.length||printHistory.dirty)&&!window.confirm('Discard current edits and open another file?'))return
    Busy(project?'Opening project…':'Opening model…');Msg('')
    try{
      const restored=project?await openProject(project):null
      const sources=isSourceSelection(files)?await addSources(null,files,ninjaAsset):null
      if(sources&&!sources.preview){
        setBrowser(sources);setDraft(null);setBrush(null);setTab(7)
        return
      }
      const data=restored?.asset||sources?.preview||await (files?readAsset(files):demoAsset())
      const workspace=restored?.workspace??{left:0,index:data.variants.length-1,tab:data.ninja?7:data.variants.length>1?3:0}
      const next=restored?.session?{...newDraft(data,restored.session),previousTab:workspace.tab,restored:true}:null
      // Replace the live document only after all layers and regions validate.
      history.past.length=history.future.length=0
      printCache.source=null;printCache.sessions.clear();setPrintHistory({past:0,future:0,dirty:false})
      setBrowser(sources||(data.ninja?sessionFor(data):null))
      Left(workspace.left);Index(workspace.index);setAsset(data);setSelected(null);setDrag3D(false);Distance(2)
      setBrush(null);setDraft(next);setTab(next?2:workspace.tab);update()
      if(project)notify(next?'Project opened · Continue marking priorities.':'Project opened · '+project.name)
      else if(files&&!data.ninja)notify(data.variants.length+' detail level'+(data.variants.length>1?'s':'')+' loaded')
    }catch(e){notify((project?'Could not open project. ':'Could not open model. ')+e.message)}finally{Busy('')}
  }
  useEffect(()=>{load()},[])
  useEffect(()=>{
    const key=e=>{
      if(document.querySelector('dialog[open]')){
        if((e.ctrlKey||e.metaKey)&&['o','s','e'].includes(e.key.toLowerCase()))e.preventDefault()
        return
      }
      if(e.key==='Escape'){Menu('');Dialog('');Msg('')}
      if(e.defaultPrevented||!(e.ctrlKey||e.metaKey)||e.target.matches('input[type=number],input[type=text],input[type=search]')||busy)return
      const k=e.key.toLowerCase(),fn={o:picker,z:e.shiftKey?redo:undo,y:redo,s:e.shiftKey?saveProgress:save,e:()=>tab===8?notify('Use Export 3MF or Export STL in Printing Tools.'):openPreview(3)}[k]
      if(fn){e.preventDefault();fn()}
    }
    const before=e=>{if(draft?.past.length||brush?.dirty||history.past.length||printHistory.dirty){e.preventDefault();e.returnValue=true}}
    window.addEventListener('keydown',key);window.addEventListener('beforeunload',before)
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('beforeunload',before)}
  })
  async function save(){
    if(tab===8)return notify('Use Export 3MF or Export STL to save the print draft.')
    if(draft)return notify('Apply the optimization or cancel the preview before saving a GLB. Use Ctrl+Shift+S to save this project.')
    if(!showing||!leaveBrush())return
    Busy('Embedding textures…')
    try{saveBlob(await exportGlb(showing),showing.stem+'_edited.glb');notify('All detail levels saved in one GLB.')}
    catch(e){notify(e.message)}finally{Busy('')}
  }
  async function saveProgress(){
    if(!showing||busy)return
    if(brush?.dirty)return notify('Apply the blend or cancel the brush preview before saving the project.')
    Busy('Saving project…')
    try{
      const workspaceTab=draft?.previousTab??tab
      const project=await saveProject(showing,draft,{tab:workspaceTab===8?0:workspaceTab,index:browsing?0:index,left:browsing?0:left})
      saveBlob(project,showing.stem+'.tdproj')
      if(tab===8)return notify('Source project saved. Print drafts are separate; export them from Printing Tools.')
      notify('Project copy prepared · '+showing.stem+'.tdproj')
    }catch(e){notify('Could not save project. '+e.message)}finally{Busy('')}
  }
  function openSelected(e){
    if(e.target.files.length)load([...e.target.files])
    e.target.value=''
  }
  const menus={
    File:[['Open model…',picker,'Ctrl O'],['Open project…',()=>pickFile(projectFile)],['Save project…',saveProgress,'Ctrl Shift S'],['Save GLB copy',save,'Ctrl S'],['Export models',()=>openPreview(3),'Ctrl E'],['Open sample',()=>load()]],
    Edit:[['Undo',undo,'Ctrl Z'],['Redo',redo,'Ctrl Y']],
    View:[...order.map(i=>[tabs[i],()=>Tab(i)]),['Frame model',reset],['Controls & formats',()=>Dialog('help')]]
  }
  const state={asset,rev,views}
  return <main onDragOver={e=>{e.preventDefault();if(e.dataTransfer.types.includes('Files'))Drag(true)}} onDragLeave={e=>{if(!e.relatedTarget)Drag(false)}} onDrop={e=>{e.preventDefault();Drag(false);if(!busy&&e.dataTransfer.files.length)drop(e.dataTransfer)}} onPointerDown={()=>Menu('')}>
    <input hidden ref={file} type="file" multiple accept={'.glb,.fbx,.tdproj,.png,.jpg,.jpeg,.webp,.bmp,.tga,'+extensions} onChange={openSelected}/>
    <header className="wordmark-header">
      <input hidden ref={projectFile} type="file" accept=".tdproj" onChange={openSelected}/>
      <div className="brand"><Cube weight="fill"/>TexelDolphin</div>
      <nav onPointerDown={e=>e.stopPropagation()}>
      {Object.entries(menus).map(([k,items])=><div key={k}>
        <button className={menu===k?'opened':''} onClick={()=>Menu(menu===k?'':k)}>{k}{k==='View'&&<CaretDown/>}</button>
        {menu===k&&<div className="menu">{items.map(([name,fn,shortcut])=><button key={name} onClick={()=>{Menu('');fn()}}>{name}<small>{shortcut}</small></button>)}</div>}
      </div>)}
      </nav>
      <button className="filename" title="Open a GLB, FBX, GameCube asset or project (Ctrl+O)" onClick={picker}><File/><span>{showing?.name||'Open model…'}{!browsing&&(history.past.length||draft?.past.length)?' *':''}</span></button>
      <div className="tools">
        <button onClick={picker} title="Open model"><FolderOpen/></button>
        <button onClick={undo} title="Undo" disabled={browsing||!(tab===8?printHistory.past:(draft??brush?.paint??history).past.length)}><ArrowArcLeft/></button>
        <button onClick={redo} title="Redo" disabled={browsing||!(tab===8?printHistory.future:(draft??brush?.paint??history).future.length)}><ArrowArcRight/></button>
        <button className="save-project" onClick={saveProgress} disabled={!showing||!!busy} title="Save project (Ctrl+Shift+S)"><FloppyDisk/>Save project</button>
        {tab!==3&&tab!==8&&<button className="export-shortcut" disabled={!showing} onClick={()=>openPreview(3)}><DownloadSimple/>Export</button>}
      </div>
      <DolphinWordmark/>
    </header>
    <div className="tabs">{order.map(i=><button key={i} className={tab===i?'current':''} onClick={()=>{Tab(i);Distance(2)}}>{tabs[i]}</button>)}</div>
    {asset||tab===7?<div className={'workspace'+(tab===7?' assets-workspace':tab===4?' animation-workspace':tab===5?' eyes-workspace':tab===6?' tint-workspace':tab===8?' printing-workspace':'')}>
      {tab===7?<Assets session={browser} editor={asset} {...{views,rev,index,notify,add}} choose={Index}
        open={openPreview} update={setBrowser}/>:tab===8?<PrintingTools {...{asset,index,views,notify}} sourceRev={rev} choose={Index} cache={printCache} actions={printActions} reportHistory={setPrintHistory}/>:tab===6?<Tints key={asset.root.uuid} {...state} {...{index,record}} choose={Index}/>:tab===5?<Eyes key={asset.root.uuid} {...state} {...{index,record}} choose={Index}/>:
      tab===4?<Animation key={asset.root.uuid} {...state} {...{index,record}} choose={Index}/>:tab===3?<><div className="compare">
        <div className="bar">
          <Switch value={link} set={v=>{if(v)views.b?.copy(views.a);Link(v)}}>{link?<LinkSimple/>:<LinkSimpleBreak/>}Link cameras</Switch>
        </div>
        <div className="pair">
          <Viewport {...state} slot="a" index={left} choose={Left} wire={wa} setWire={Wa}/>
          <Viewport {...state} slot="b" index={index} choose={Index} wire={wb} setWire={Wb}/>
        </div>
        <div className="lower">
          <Filmstrip {...state} index={index} choose={Index}/>
          <div className="distance"><label htmlFor="distance">Preview distance</label>
          <div><input id="distance" type="range" min="-1" max="3" step=".02" value={Math.log2(distance)} onChange={e=>changeDistance(2**+e.target.value)}/>
          <div>{[.5,1,2,4,8].map(n=><button key={n} onClick={()=>changeDistance(n)}>{n/2}×</button>)}</div></div></div>
        </div>
      </div>
      <ExportPanel {...{asset,index,notify,busy,selected,setSelected}} setBusy={Busy}/>
      </>:draft?<Optimizer key={asset.root.uuid} {...{draft,notify,update,rev,views}} finish={finishOptimization}/>:<Editor {...{asset,index,rev,record,notify,update:()=>views.edit?.render(),drag3D,setDrag3D,brush,setBrush,refreshBrush,leaveBrush}} editing={tab===1}>
        <Viewport {...state} slot="edit" index={index} choose={i=>{if(leaveBrush())Index(i)}} wire={we} setWire={We}/>
      </Editor>}
    </div>:<div className="empty"><button className="primary" onClick={picker}>Open GLB or FBX</button></div>}
    <footer><span><Circle weight="fill"/>Live preview</span>
      {(draft||brush||tab===1&&drag3D||tab===5)?<><span><MouseSimple/>{draft?'Assign priority':brush?brush.label:tab===5?'Drag to place':'Drag texture'} (LMB)</span><span><MouseSimple/>Orbit (Alt + LMB)</span></>:<span><MouseSimple/>Orbit (LMB)</span>}
      <span><MouseSimple/>Zoom (Wheel)</span><span><MouseSimple/>Pan (RMB)</span>
      <button onClick={()=>Dialog('help')}>Controls &amp; formats</button>
    </footer>
    {msg&&<button className="toast" onClick={()=>Msg('')}>{msg}<X/></button>}
    {dialog&&<div className="scrim" onClick={()=>Dialog('')}><section className="modal" onClick={e=>e.stopPropagation()}>
      <h2>Working in TexelDolphin<button onClick={()=>Dialog('')}><X/></button></h2>
      <p>Open a GameCube archive or add related files in Assets. Select a model, bind textures and motions, then open the preview in the editor. Batch export can split stages and write separate texture packages.</p>
      <p>Drop a GLB with embedded images or an FBX with its texture files. The loader groups authored LODs and names such as Body_LOD0. Unnumbered parts stay visible at every level.</p>
      <p>Select the right-hand model to edit it in Texture or UV Editor. Click a mesh to target it. Drag on the atlas to change UVs, then check the seam in 3D. A resize keeps UV coordinates fixed. Padding extends island colors into empty texels.</p>
      <p>In Optimize, choose a priority and click or brush textured faces on the source. Alt + drag orbits. Set each atlas size below the model. Apply commits all levels together. Ctrl+Z restores them.</p>
      <p>In Animation, choose a clip and press Play. Pause and select a bone to move or rotate it. Joint pivot moves the bend point while preserving the resting mesh. Ctrl+Z undoes a correction.</p>
      <p>In Tints, use Add tint and Apply tint to approve up to seven colors. Original is always available. Save or export after applying your changes. The selected tint is a preview only.</p>
      <p>In Eyes, preview a preset and use + to approve it. Drag the first row to change the default. Drag an eye to place it or a handle to resize. Use Side to set depth.</p>
      <p>Printing Tools prepares a separate static mesh draft at a physical scale. Analyze and preview repairs, then export STL or 3MF. Print drafts do not alter the source model or get saved inside a .tdproj.</p>
      <p>Ctrl+Shift+S saves a .tdproj with the model, images and optimizer marks, even during preview. Open it from File → Open project. Ctrl+S saves a GLB copy. LOD Compare exports separate files.</p>
      <p>FBX is an import format. Save the original for constraints, animation curves and other authoring features that GLB may omit.</p>
    </section></div>}
    {(busy||drag)&&<div className="scrim">{drag?'Drop your model and textures':busy}</div>}
  </main>
}
createRoot(document.getElementById('root')).render(<App/>)
