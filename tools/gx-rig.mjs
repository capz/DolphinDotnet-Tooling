// Headless counterpart to the GX authoring workflow. The GLB and compiler
// jobs use the same editor code, including skin reduction, eye and tint data.
import {parseArgs} from 'node:util'
import {readFile,mkdir,stat,writeFile,unlink} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {execFileSync} from 'node:child_process'
import {Canvas,ImageData,createCanvas,loadImage} from '@napi-rs/canvas'
import {readAsset,exportGlb} from '../src/assets.js'
import {openProject,saveProject} from '../src/projects.js'
import {palettes,newGxLevels,gxConfig,checkGxLevels,gxAsset,gxOutputs,inspectGx,paintGx} from '../src/gxLevels.js'

function canvas(w,h){
  const c=createCanvas(w,h)
  Object.defineProperty(c,'data',{value:undefined})
  c.toBlob=(callback,mime='image/png')=>callback(new Blob([c.toBuffer(mime)],{type:mime}))
  return c
}
Object.assign(globalThis,{
  self:globalThis,HTMLCanvasElement:Canvas,ImageData,ImageBitmap:Canvas,
  async createImageBitmap(blob){
    const image=await loadImage(Buffer.from(await blob.arrayBuffer()))
    const c=canvas(image.width,image.height)
    c.close=()=>{}
    c.getContext('2d').drawImage(image,0,0)
    return c
  },
  document:{createElement(tag){
    if(tag!=='canvas')throw Error('Unexpected browser dependency.')
    return canvas(1,1)
  }},
  FileReader:class{
    async readAsArrayBuffer(blob){
      this.result=await blob.arrayBuffer()
      this.onloadend()
    }
  }
})

async function main(){
  const string={type:'string'},boolean={type:'boolean'}
  const {values:v,positionals:files}=parseArgs({allowPositionals:true,options:{
    out:string,recipe:string,paint:string,colors:boolean,level:string,bridge:string,approximate:boolean,cmpr:boolean,inspect:boolean,project:boolean,limit:string,mips:string
  }})
  if(files.length!==1||!v.out||!/[.](glb|tdproj)$/i.test(files[0]))
    throw Error('Usage: node tools/gx-rig.mjs INPUT.glb --out FOLDER [--inspect] [--recipe FILE] [--paint FILE] [--colors] [--level 10|5|1] [--project] [--bridge check.dll] [--limit 128] [--mips 2] [--approximate] [--cmpr]')
  const counts=v.level?[Number(v.level)]:palettes
  if(!counts.every(n=>palettes.includes(n)))throw Error('Use 10, 5 or 1 for --level.')
  const limit=Number(v.limit??128),mips=Number(v.mips??2)
  if(![32,64,128,256,512,1024].includes(limit)||!Number.isInteger(mips)||mips<0||mips>9)throw Error('Invalid texture settings.')
  const input=files[0]
  if((await stat(input)).size>256*1024*1024)throw Error('Input exceeds 256 MiB.')
  const file=new File([await readFile(input)],basename(input))
  const asset=/\.tdproj$/i.test(input)?(await openProject(file)).asset:await readAsset([file])
  let levels=v.recipe?JSON.parse(await readFile(v.recipe,'utf8')):asset.gx||newGxLevels(asset)
  checkGxLevels(asset,levels)
  // Record a full mapping for every distinct source. Mid/far edits are
  // optional, so fixes to a ten-bone mapping flow through by default.
  for(const index of new Set(levels.sources)){
    if(levels.edits[index+'/10'])continue
    const {config}=gxConfig(asset,{...levels,sources:[index,index,index]},10)
    levels={...levels,edits:{...levels.edits,[index+'/10']:config}}
  }
  if(v.paint)levels=paintGx(asset,levels,JSON.parse(await readFile(v.paint,'utf8')))
  await mkdir(v.out,{recursive:true})
  const save=(name,data)=>writeFile(join(v.out,name),data,{flag:'wx'})
  await save('mapping.json',JSON.stringify(levels,null,2)+'\n')
  if(v.project){
    asset.gx=levels
    const project=await saveProject(asset,null,{tab:4,left:0,index:levels.sources[0]})
    await save(asset.stem+'.tdproj',new Uint8Array(await project.arrayBuffer()))
  }
  if(v.inspect)return
  const report={},job={files:{},limit,mips,cmpr:!!v.cmpr,approximate:!!v.approximate,rigidJoints:{}}
  for(const count of counts){
    const model=gxAsset(asset,levels,count)
    const {owners,...stats}=model.rigidStats
    const [{name}]=gxOutputs(asset,[count],'glb')
    const binary=await exportGlb(model,0)
    await save(name,binary)
    report[name]={...stats,joints:count,clips:model.clips.map(c=>c.name)}
    if(v.colors){
      const {asset:preview,lookup}=inspectGx(model)
      const base=name.slice(0,-4)+'_owners'
      await save(base+'.glb',await exportGlb(preview,0))
      await save(base+'.json',JSON.stringify(lookup)+'\n')
    }
    console.log(name,stats.vertices,'vertices,',stats.triangles,'triangles')
    for(const warning of stats.warnings)console.warn(warning)
    if(v.bridge){
      const target=name.replace(/\.glb$/,'.dndmodel')
      job.files[target]=Buffer.from(await exportGlb(model,0,true,Infinity,!!v.approximate)).toString('base64')
      job.rigidJoints[target]=count
    }
  }
  await save('rig-report.json',JSON.stringify(report,null,2)+'\n')
  if(v.bridge){
    const jobName='compiler-job.json'
    await save(jobName,JSON.stringify(job))
    let result
    try{
      result=JSON.parse(execFileSync('dotnet',[v.bridge,v.out,join(v.out,jobName)],{encoding:'utf8'}))
    }finally{
      await unlink(join(v.out,jobName))
    }
    console.log(result.folder)
    if(result.saved.length!==counts.length)throw Error(JSON.stringify(result.failed))
  }
}

main().catch(e=>{console.error(e.message);process.exitCode=1})
