// Batch conversions share TexelDolphin's importer, skin reduction, project
// writer and GLB export. No WebView or installed editor is required.
import {parseArgs} from 'node:util'
import {execFileSync} from 'node:child_process'
import {constants} from 'node:fs'
import {copyFile,mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises'
import {basename,join} from 'node:path'
import {tmpdir} from 'node:os'
import {Canvas,ImageData,createCanvas} from '@napi-rs/canvas'
import {catalog,ofKind,defaults,lookup} from '../src/ninja/catalog.js'
import {plan} from '../src/ninja/batch.js'
import {check,MiB} from '../src/ninja/binary.js'
import {textureCanvas} from '../src/ninja/textures.js'
import {ninjaAsset,exportGlb} from '../src/assets.js'
import {saveProject} from '../src/projects.js'

// Three's GLTFExporter expects browser canvases and Blob reads. Hide the
// native canvas data() method to distinguish canvases from raw pixel buffers.
Object.assign(globalThis,{
  HTMLCanvasElement:Canvas,ImageData,
  document:{createElement(tag){
    check(tag==='canvas','Unexpected browser dependency.')
    return Object.defineProperty(createCanvas(1,1),'data',{value:undefined})
  }},
  FileReader:class{
    async readAsArrayBuffer(blob){
      this.result=await blob.arrayBuffer()
      this.onloadend()
    }
  }
})

const string={type:'string'},boolean={type:'boolean'}
async function run(){
  const {values:v,positionals:paths}=parseArgs({allowPositionals:true,options:{
    list:boolean,all:boolean,recipe:string,split:string,out:string,compiler:string,format:string,limit:string,mips:string
  }})
  check(paths.length&&paths.length<=4096,'Supply 1 to 4,096 local input paths.')
  const files=[]
  let bytes=0
  for(const path of paths){
    const info=await stat(path)
    bytes+=info.size
    check(info.isFile()&&bytes<=256*MiB,'Select files totaling at most 256 MiB.')
    files.push(new File([await readFile(path)],basename(path)))
  }
  const lib=await catalog(files)
  for(const issue of lib.issues)console.warn(issue)
  const models=ofKind(lib,'model').filter(m=>!m.part)
  if(v.list){
    console.log(JSON.stringify(lib.items.map(({id,label,kind,group,sections,textures})=>({
      id,kind,label,group,sections:sections?.length,textures:textures?.length,
      config:kind==='model'?defaults(lib,lookup(lib,id,kind)):undefined
    })),null,2))
    return
  }
  const format=v.format||'tdproj',limit=v.limit||'256',mips=v.mips||'2'
  check(v.out,'Use --out DIRECTORY or --list.')
  check(['tdproj','glb','dndmodel','dndtex'].includes(format),'Unknown format.')
  check(!v.split||['groups','sections'].includes(v.split),'Use --split groups or --split sections.')
  check(!v.all||!v.recipe,'Choose --all or --recipe.')
  check(!format.startsWith('dnd')||v.compiler,'Supply --compiler PATH to DolphinDotNet.Assets.')
  check(['32','64','128','256','512','1024'].includes(limit)&&/^[0-9]$/.test(mips),'Invalid texture settings.')
  const work=await mkdtemp(join(tmpdir(),'texeldolphin-'))
  async function publish(name,data){
    const target=join(v.out,name)
    if(!format.startsWith('dnd'))return writeFile(target,data,{flag:'wx'})
    const model=format==='dndmodel',input=join(work,model?'model.glb':'texture.png'),output=join(work,name)
    await writeFile(input,data)
    execFileSync(v.compiler,[model?'model':'texture',input,output,...(model?
      ['--texture-limit',limit,'--mip-levels',mips]:mips==='1'?[]:['--mipmaps'])],{stdio:'inherit'})
    await copyFile(output,target,constants.COPYFILE_EXCL)
    await rm(output)
  }
  async function convert(name,prepare){
    try{
      await publish(name,await prepare())
      console.log(name)
    }catch(error){
      console.error(name,error.message)
      process.exitCode=1
    }
  }
  try{
    await mkdir(v.out,{recursive:true})
    if(format==='dndtex'){
      check(!v.recipe&&!v.split,'Select the input texture archives directly.')
      let count=0
      for(const bank of ofKind(lib,'texture'))if(!bank.bank)for(const item of bank.textures){
        const label=(item.name||bank.name).replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,64)
        const name=String(++count).padStart(4,'0')+'_'+label+'.dndtex'
        await convert(name,()=>textureCanvas(item).toBuffer('image/png'))
      }
      check(count,'No textures found.')
      return
    }
    const recipes=v.recipe?JSON.parse(await readFile(v.recipe,'utf8')):
      (v.all?models:models.slice(0,1)).map(m=>({model:m.id}))
    check(Array.isArray(recipes)&&recipes.length<=128,'Expected an array of up to 128 selections.')
    const configs=recipes.map(r=>({...defaults(lib,lookup(lib,r.model,'model')),...r}))
    const split=v.split==='groups'?'groups':!!v.split
    const jobs=plan(lib,configs,format,split)
    for(const {name,config} of jobs)await convert(name,async()=>{
      const asset=ninjaAsset(lib,config)
      for(const issue of asset.ninja.issues)console.warn(name,issue)
      if(format==='tdproj'){
        const project=await saveProject(asset,null,{tab:asset.clips.length?4:0,index:0,left:0})
        return new Uint8Array(await project.arrayBuffer())
      }
      const report={}
      const glb=await exportGlb(asset,0,format==='dndmodel',Infinity,false,report)
      if(report.maxDropped)console.warn(name,'Maximum discarded skin weight',report.maxDropped)
      return glb
    })
  }finally{await rm(work,{recursive:true,force:true})}
}

run().catch(error=>{console.error(error.message);process.exitCode=1})
