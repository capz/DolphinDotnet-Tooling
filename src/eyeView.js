import * as T from 'three'
import {applyRig,bonesOf,motionPlayer} from './rig.js'
import {catalog} from './eyeProfile.js'
import {eyeTriangles,opening} from './eyeGeometry.js'

const point=(x,y,z)=>new T.Vector3(x,y,z)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const round=(n,min,max)=>Math.round(T.MathUtils.clamp(n,min,max))
export function place(p,index,fields){
  return {...p,eyes:p.eyes.map((e,i)=>p.mirror||i===index?{...e,...fields}:e)}
}

// Match AnimalTown.Tools.Prepare. Skinned positions already use the joint
// palette, so applying the skinned mesh node a second time changes the fit.
function bounds(asset){
  const box=new T.Box3()
  for(const mesh of asset.meshes){
    const g=mesh.geometry
    if(!g.boundingBox)g.computeBoundingBox()
    box.union(mesh.isSkinnedMesh?g.boundingBox:g.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
  }
  return box
}

export function eyeView(view,asset,state){
  const {stage,camera,controls}=view,root=stage.children[0]
  const player=motionPlayer(root,applyRig(root,asset.clips,asset.rig))
  const box=bounds(asset),center=box.getCenter(point()),unit=(box.max.y-box.min.y)/1000||.001
  const toModel=new T.Matrix4().makeScale(unit,unit,unit).setPosition(center.x,box.min.y,center.z)
  const toWorld=stage.matrixWorld.clone().multiply(toModel),inverse=stage.matrixWorld.clone().invert()
  const bones=new Map(bonesOf(root).map(b=>[b.name,{node:b,bind:b.matrixWorld.clone().invert().multiply(toWorld)}]))
  const geometry=new T.BufferGeometry(),color=new T.Color()
  const positions=new T.Float32BufferAttribute(new Float32Array(384*3),3)
  const colors=new T.Float32BufferAttribute(new Float32Array(384*3),3)
  geometry.setAttribute('position',positions)
  geometry.setAttribute('color',colors)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  mesh.frustumCulled=false
  stage.add(mesh)
  const canvas=view.renderer.domElement,overlay=document.createElement('canvas')
  overlay.className='bone-overlay'
  overlay.setAttribute('aria-hidden','true')
  canvas.after(overlay)
  const ctx=overlay.getContext('2d')
  const transform=new T.Matrix4()
  let handles=[],width,height,frameId,clipTime=0,clock=0,blinkAt=-1000,previous=-1
  const fit=()=>state.current.p
  function frame(){
    const p=fit()
    if(!p||state.current.angle==='Full body'){view.reset();return}
    const portrait=catalog[p.host].face[5]
    const target=point(0,catalog[p.host].face[1],0).applyMatrix4(toWorld)
    const span=portrait*unit*stage.scale.x/Math.min(1,camera.aspect)
    const distance=span/(2*Math.tan(T.MathUtils.degToRad(camera.fov/2)))+unit*stage.scale.x*150
    controls.target.copy(target)
    camera.position.copy(target)
    camera.position[state.current.angle==='Side'?'x':'z']+=distance
    camera.updateProjectionMatrix()
    controls.update()
    view.render()
  }
  function project(x,y,z){
    const v=point(x,y,z).applyMatrix4(transform).project(camera)
    v.x=(1+v.x)*width/2;v.y=(1-v.y)*height/2
    return v
  }
  function guide(x,y,r,fill){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2)
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    ctx.stroke()
  }
  function draw(){
    const {p,original,playing,side}=state.current
    width=canvas.clientWidth;height=canvas.clientHeight
    if(overlay.width!==canvas.width||overlay.height!==canvas.height){
      overlay.width=canvas.width;overlay.height=canvas.height
    }
    const ratio=view.renderer.getPixelRatio()
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,width,height)
    handles=[]
    if(!p||original||playing||!mesh.visible)return
    if(p.mirror){
      const a=project(0,p.eyes[0].y-175,p.eyes[0].depth),b=project(0,p.eyes[0].y+175,p.eyes[0].depth)
      ctx.strokeStyle='#d5bcfaaa';ctx.lineWidth=1.5;ctx.setLineDash([6,6])
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([])
    }
    p.eyes.forEach(({x,y,depth,size},i)=>{
      const sign=i?1:-1,c=project(x*sign,y,depth)
      if(c.z>1||c.z< -1)return
      const axis=k=>project(x*sign+(k===0?sign:0),y+(k===1?1:0),depth+(k===2?1:0)).sub(c)
      const dx=axis(0),dy=axis(1),dz=axis(2)
      const r=Math.max(9,1.14*size*Math.hypot(dy.x,dy.y))
      const handlesAt=[]
      ctx.strokeStyle=p.mirror||side===i?'#d4b1ff':'#c3b4cd88';ctx.lineWidth=2
      guide(c.x,c.y,r)
      for(const [a,b] of [[1,0],[0,1],[-1,0],[0,-1]]){
        const h={x:c.x+a*r,y:c.y+b*r}
        handlesAt.push(h);guide(h.x,h.y,4.6,'#fff')
      }
      handles.push({i,c,r,dx,dy,dz,handlesAt})
    })
  }
  function pick(e){
    const box=canvas.getBoundingClientRect()
    const pos={x:e.clientX-box.left,y:e.clientY-box.top}
    const hit=handles.filter(h=>distance(pos,h.c)<=h.r+9).sort((a,b)=>a.c.z-b.c.z)[0]
    if(!hit)return
    const {i,c,r,dx,dy,dz,handlesAt}=hit
    const {p,select,preview,commit}=state.current
    const eye=p.eyes[i],scale=handlesAt.some(h=>distance(pos,h)<10)
    const det=a=>a.x*dy.y-a.y*dy.x
    const depth=Math.abs(det(dz))>Math.abs(det(dx)),axis=depth?dz:dx
    select(i)
    let next=null
    return {screen:true,move(event){
      const x=event.clientX-e.clientX,y=event.clientY-e.clientY
      let fields
      if(scale){
        const d=distance({x:pos.x+x,y:pos.y+y},c)-distance(pos,c)
        fields={size:round(eye.size*(1+d/r),1,250)}
      }else{
        if(Math.abs(det(axis))<1e-8)return
        const shift=(x*dy.y-y*dy.x)/det(axis)
        fields={y:round(eye.y+(axis.x*y-axis.y*x)/det(axis),0,1000)}
        if(depth)fields.depth=round(eye.depth+shift,-500,500)
        else fields.x=round(eye.x+shift,0,500)
      }
      next=place(p,i,fields)
      preview(next)
    },finish(cancel){
      preview(null)
      if(next&&!cancel)commit(next)
    }}
  }
  function render(){
    const {p,clip,look,original,gaze}=state.current
    if(clip!==previous){clipTime=0;previous=clip}
    player.seek(clip,clipTime)
    const primary=bones.get(p?.joint),second=bones.get(p?.other)
    mesh.visible=!!(p&&!original&&primary)
    if(mesh.visible){
      transform.multiplyMatrices(primary.node.matrixWorld,primary.bind)
      if(second&&p.blend){
        const other=second.node.matrixWorld.clone().multiply(second.bind)
        const a=transform.elements,b=other.elements
        for(let i=0;i<16;i++)a[i]+=(b[i]-a[i])*p.blend*.01
      }
      const local=inverse.clone().multiply(transform)
      const elapsed=performance.now()-blinkAt
      const open=opening(look,elapsed<250?3850+elapsed:clock,gaze)
      let n=0
      function add([x,y,z,rgb]){
        const v=point(x,y,z).applyMatrix4(local)
        positions.setXYZ(n,v.x,v.y,v.z)
        color.setRGB(rgb[0]/255,rgb[1]/255,rgb[2]/255,T.SRGBColorSpace)
        colors.setXYZ(n++,color.r,color.g,color.b)
      }
      eyeTriangles(p,look,0,gaze,open,add)
      eyeTriangles(p,look,1,gaze,open,add)
      geometry.setDrawRange(0,n)
      positions.needsUpdate=colors.needsUpdate=true
    }
    view.render()
  }
  let last=0
  function tick(now){
    const {playing,clip}=state.current
    const dt=last?Math.min(100,now-last):0
    last=now
    if(playing){
      const duration=asset.clips[clip]?.duration
      if(duration)clipTime=(clipTime+dt/1000)%duration
      clock+=dt
    }
    render()
    if(playing||now-blinkAt<250)frameId=requestAnimationFrame(tick)
    else last=frameId=0
  }
  function refresh(){
    render()
    if(!frameId&&(state.current.playing||performance.now()-blinkAt<250))frameId=requestAnimationFrame(tick)
  }
  view.rigPick=pick
  view.setOverlay(draw)
  const observer=new ResizeObserver(frame)
  observer.observe(canvas)
  refresh()
  return {frame,refresh,blink(){blinkAt=performance.now();refresh()},dispose(){
    observer.disconnect();view.cancelDrag?.();cancelAnimationFrame(frameId)
    delete view.rigPick;view.setOverlay(null);player.dispose()
    overlay.remove();mesh.removeFromParent();geometry.dispose();mesh.material.dispose()
  }}
}
