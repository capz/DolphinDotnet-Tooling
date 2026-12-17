// Preparing a GLB and compiling it can fail independently for each LOD.
// Keep the original display order and require explicit confirmation of each
// successful file from the publisher, including after a partial failure.
export async function exportBatch(levels,prepare,publish){
  const files={},preparationErrors={}
  for(const [i,{name}] of levels.entries()){
    try{files[name]=await prepare(i)}
    catch(e){preparationErrors[name]=e.message||'Could not prepare this level.'}
  }
  let result={}
  if(Object.keys(files).length){
    try{result=await publish(files,preparationErrors)}
    catch(e){result={error:e.message||'Could not write the export.'}}
    if(result.message)return result // Folder picker cancelled
  }
  const saved=new Set(result.saved)
  const rows=levels.map(({name,label})=>({
    name,label,error:preparationErrors[name]||result.failed?.[name]||result.error||
      (saved.has(name)?null:'No output was confirmed for this level.')
  }))
  return {...result,rows}
}
