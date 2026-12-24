import React,{useEffect,useRef,useState} from 'react'
import {CheckCircle,FolderOpen,Warning,X,XCircle} from '@phosphor-icons/react'
import {openExportFolder} from './assets'

export function ExportResults({result,close}){
  const dialog=useRef()
  const [opening,setOpening]=useState(false),[folderError,setError]=useState('')
  const {rows,folder,warning,reportError,download}=result
  const count=rows.filter(row=>!row.error).length
  const failed=count!==rows.length
  const noun=result.textures?'texture':'model'
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  async function open(){
    setOpening(true);setError('')
    try{await openExportFolder()}
    catch(e){setError(e.message)}
    finally{setOpening(false)}
  }
  return <dialog className="export-results" ref={dialog} aria-labelledby="export-title"
    onCancel={e=>{e.preventDefault();if(!opening)close()}}>
    <h2 id="export-title">
      {count===0?<XCircle className="failure"/>:failed||warning||reportError?<Warning className="caution"/>:<CheckCircle className="success"/>}
      {count} of {rows.length} {noun}{rows.length===1?'':'s'} {download?'prepared':'exported'}
      <button onClick={close} disabled={opening} aria-label="Close export results"><X/></button>
    </h2>
    <ul className="level-results" aria-label="Results by level">
      {rows.map(({name,label,error})=><li key={name}>
        {error?<XCircle weight="fill" className="failure"/>:<CheckCircle weight="fill" className="success"/>}
        <strong>{label}</strong>
        <span>{name}</span>
        <strong className={error?'failure':'success'}>{error?'Failed':download?'Prepared':'Saved'}</strong>
        {error&&<p className="failure">{error}</p>}
      </li>)}
    </ul>
    <div className="result-notes">
      {folder&&<>
        <p>Output folder</p>
        <div className="result-path"><FolderOpen/>{folder}</div>
        {reportError?<p className="caution">Could not write Export.txt. {reportError}</p>:<p>See Export.txt for details.</p>}
      </>}
      {download&&<p>Only the prepared {noun}s are included in {download}.</p>}
      {!count&&<p>No {noun}s were saved.</p>}
      {warning&&<p className="caution">Estimated memory meets or exceeds the default 8 MiB model budget.</p>}
      {folderError&&<p className="failure" role="alert">{folderError}</p>}
    </div>
    <div className="result-actions">
      <button onClick={close} disabled={opening}>Close</button>
      {folder&&<button className="primary" onClick={open} disabled={opening}><FolderOpen/>Open output folder</button>}
    </div>
  </dialog>
}
