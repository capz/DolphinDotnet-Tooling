import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'

// An original test asset. The faceplate and all raised controls sample the same atlas.
export async function makeDemo() {
  const loader=new T.ImageLoader()
  const [face,paint]=await Promise.all(['face','enamel'].map(a=>loader.loadAsync(window.texelDolphinPreview?.['./'+a+'.png']||'./'+a+'.png')))
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=2048
  const c=sheet.getContext('2d')
  c.drawImage(paint,0,0,2048,2048)
  c.drawImage(face,8,8,2032,1160)
  const map=new T.CanvasTexture(sheet)
  map.colorSpace=T.SRGBColorSpace
  map.name='Radio_BaseColor'
  map.flipY=false
  const root=new T.Group()
  const materials={
    body:new T.MeshStandardMaterial({map,roughness:.48}),
    dark:new T.MeshStandardMaterial({color:0x251f1e,roughness:.59}),
    metal:new T.MeshStandardMaterial({color:0x89796e,roughness:.25}),
    rubber:new T.MeshStandardMaterial({color:0x171619,roughness:.84})
  }
  for(const [name,m] of Object.entries(materials))m.name=name
  for(let lod=0;lod<3;lod++){
    const L=new T.Group()
    L.name='Radio_LOD'+lod
    root.add(L)
    const parts={body:[],dark:[],metal:[],rubber:[]}
    const n=[48,24,16][lod],r=[3,2,1][lod]
    function add(g,kind,x,y,z,project=false) {
      if(g.index)g=g.toNonIndexed()
      g.translate(x,y,z)
      g.clearGroups()
      if(kind==='body') {
        const {position:p,uv}=g.attributes
        for(let i=0;i<uv.count;i++){
          const u=p.getX(i)/3.6+.5,v=.5-p.getY(i)/2.05
          const face=Math.floor(i*6/uv.count)
          if(project||face===4)uv.setXY(i,(8+u*2032)/2048,(8+v*1160)/2048)
          else {
            const side=face<2, top=face===2||face===3
            const d=p.getZ(i)/1.2+.5
            if(top)uv.setXY(i,.01+u*.48,(face===2?.81:.91)+d*.08)
            else if(side)uv.setXY(i,(face===0?.51:.745)+d*.22,.59+v*.39)
            else uv.setXY(i,.01+u*.48,.59+v*.205)
          }
        }
      }
      parts[kind].push(g)
    }
    function box(kind,x,y,z,w,h,d,b=.02,segments=1,angle=0,project=false) {
      const g=b?new RoundedBoxGeometry(w,h,d,segments,b):new T.BoxGeometry(w,h,d)
      add(g.rotateZ(angle),kind,x,y,z,project)
    }
    function disk(kind,x,y,z,rad,depth,segments=n) {
      add(new T.CylinderGeometry(rad,rad,depth,segments).rotateX(Math.PI/2),kind,x,y,z,true)
    }
    function rod(kind,a,b,rad) {
      const v=new T.Vector3(...a),d=new T.Vector3(...b).sub(v)
      const g=new T.CylinderGeometry(rad,rad,d.length(),Math.max(6,n/2))
      const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize())
      const center=v.lerp(new T.Vector3(...b),.5)
      add(g.applyQuaternion(q),kind,...center)
    }
    box('body',0,0,0,3.6,2.05,1.2,.19,r)
    if(lod<2)for(const d of [-1,1]){box('dark',d*1.8,0,-.335,.008,1.702,.018,0);box('dark',0,d*1.025,-.335,3.25,.006,.018,0)}
    const sx=-.875,sy=.078
    disk('dark',sx,sy,.606,.792,.027,n)
    disk('body',sx,sy,.628,.778,.035,n)
    if(lod<2)add(new T.TorusGeometry(.755,.029,6,n),'body',sx,sy,.65,true)
    box('body',.758,.412,.632,1.686,.721,.107,.049,r,0,true)
    for(const x of [.318,1.133]){
      disk('dark',x,-.447,.67,.26,.16)
      disk('body',x,-.447,.757,.25,.03)
      disk('metal',x,-.447,.782,.178,.025)
      disk('body',x,-.447,.8,.171,.02)
      if(!lod)for(let k=0;k<32;k++){
        const a=k*Math.PI/16
        box('rubber',x+.258*Math.cos(a),-.447+.258*Math.sin(a),.695,.022,.021,.124,0,1,a)
      }
    }
    for(const d of [-1,1]){
      if(lod<2)for(const y of [-.821,.832])disk('body',1.604*d,y,.607,.071,.036,n/2)
      box('rubber',d*1.25,-1.066,0,.4,.15,.78,.05)
      box('metal',d*1.17,1.067,0,.39,.09,.38,.04)
      box('metal',d*1.121,1.214,0,.141,.35,.246,.04,1,d*.4)
      disk('dark',d*1.15,1.148,.125,.043,.03,n/2)
      box('metal',d*1.013,1.36,0,.272,.14,.255,.054,1,d*-.18)
      if(lod<2)for(let k=0;k<6;k++)box('rubber',d*1.797,.4-k*.122,.095,.023,.058,.504,.011)
    }
    box('dark',0,1.4,0,1.865,.198,.285,.081,r)
    rod('metal',[1.46,1,-.169],[1.46,1.17,-.169],.097)
    rod('metal',[1.46,1.152,-.169],[1.151,1.617,-.169],.042)
    rod('metal',[1.151,1.617,-.169],[.55,1.718,-.169],.029)
    rod('dark',[.61,1.708,-.169],[.528,1.722,-.169],.048)
    for(const [name,gs] of Object.entries(parts)){
      const geo=mergeVertices(mergeGeometries(gs,false))
      geo.scale(.1,.1,.1)
      const mesh=new T.Mesh(geo,materials[name])
      mesh.name='Radio_'+name+'_'+lod
      L.add(mesh)
    }
  }
  return root
}
