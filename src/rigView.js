import * as T from 'three'
import {adjustment,applyRig,bonesOf,motionPlayer,replaceEdit,rotationOf} from './rig.js'
import {createRigEyes} from './eyeMesh.js'

const colors=['#ff6778','#99ed68','#61aeff']
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const origin=node=>new T.Vector3().setFromMatrixPosition(node.matrixWorld)

export function visibleBones(asset,index){
  const bones=bonesOf(asset.root)
  if(!asset.meshes.some(m=>m.skeleton))return bones
  const used=new Set()
  for(const mesh of asset.variants[index].list){
    for(const joint of mesh.skeleton?.bones||[]){
      for(let node=joint;node;node=node.parent)if(node.isBone)used.add(node)
    }
  }
  return bones.filter(b=>used.has(b))
}

// Draw the actual projected joints over the shaded scene. Pixel-sized
// handles stay legible on rigs imported in different units and at any zoom.
export function rigView(view,asset,bones,state){
  const canvas=view.renderer.domElement,root=view.stage.children[0]
  const eyes=asset.eyes&&createRigEyes(asset,view.stage,root)
  const overlay=document.createElement('canvas')
  overlay.className='bone-overlay'
  overlay.setAttribute('aria-hidden','true')
  canvas.after(overlay)
  const ctx=overlay.getContext('2d')
  const included=new Set(bones.map(b=>b.name))
  const joints=bonesOf(root).filter(node=>included.has(node.name))
  const originals=[],binds=new Map()
  root.traverse(node=>{
    if(node.isBone||node.parent?.isBone)originals.push([node,node.position.clone(),node.quaternion.clone()])
    if(node.isSkinnedMesh){
      binds.set(node.skeleton,node.skeleton.boneInverses)
      node.frustumCulled=false
    }
  })
  let player,handles=[],points=[],width,height
  function pose(edits){
    player?.dispose()
    for(const [node,p,q] of originals){
      node.position.copy(p);node.quaternion.copy(q);node.updateMatrix()
    }
    for(const [s,inverses] of binds)s.boneInverses=inverses
    player=motionPlayer(root,applyRig(root,asset.clips,edits,eyes?.pivots))
    seek(state.current.time)
  }
  function seek(t){
    player.seek(state.current.clip,t)
    eyes?.update(asset.eyes)
    view.render()
  }
  function project(v){
    const p=v.clone().project(view.camera)
    p.x=(1+p.x)*width/2;p.y=(1-p.y)*height/2
    return p
  }
  function segment(a,b,color,w){
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
    ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke()
  }
  function joint(p,selected){
    ctx.beginPath();ctx.arc(p.x,p.y,selected?8:5,0,Math.PI*2)
    ctx.fillStyle=selected?'#ac7bfd':'#473563';ctx.fill()
    ctx.lineWidth=selected?3:2;ctx.strokeStyle='#fffaff';ctx.stroke()
  }
  function gizmo(node,center){
    const position=origin(node),parent=node.parent.matrixWorld
    const radius=Math.min(74,height*.115)
    const worldPerPixel=2*position.distanceTo(view.camera.position)*Math.tan(T.MathUtils.degToRad(view.camera.fov/2))/height
    const {rotate,clip,edit}=state.current
    // The local XYZ controls are applied before any clip-specific offset.
    // Undo the following rotations to get the axis of each Euler component.
    const base=node.quaternion.clone()
    if(rotate){
      if(edit.scope==='all'&&clip>=0)base.multiply(rotationOf(adjustment(asset.rig,node.name,clip).rotation).invert())
      base.multiply(rotationOf(edit.rotation).invert())
    }
    for(let i=0;i<3;i++){
      const direction=new T.Vector3().setFromMatrixColumn(parent,i)
      if(rotate){
        const axis=new T.Vector3().setComponent(i,1)
        direction.copy(axis).applyQuaternion(base).transformDirection(parent)
        base.multiply(new T.Quaternion().setFromAxisAngle(axis,T.MathUtils.degToRad(edit.rotation[i])))
      }
      const scale=direction.length()
      if(!scale)continue
      direction.normalize()
      const color=colors[i]
      if(rotate){
        const u=new T.Vector3(0,0,1)
        if(Math.abs(direction.z)>.9)u.set(0,1,0)
        u.cross(direction).normalize()
        const v=direction.cross(u).normalize()
        let last
        for(let k=0;k<=72;k++){
          const a=k*Math.PI/36
          const p=project(position.clone().addScaledVector(u,radius*worldPerPixel*Math.cos(a))
            .addScaledVector(v,radius*worldPerPixel*Math.sin(a)))
          if(last){
            segment(last,p,color,2.4)
            const length=distance(p,last)
            if(length>1)handles.push({a:last,b:p,axis:i,units:5/length})
          }
          last=p
        }
      }else{
        const end=project(position.clone().addScaledVector(direction,radius*worldPerPixel))
        const size=distance(center,end)
        if(size<12)continue
        const dx=(end.x-center.x)/size,dy=(end.y-center.y)/size
        const base={x:end.x-dx*10,y:end.y-dy*10}
        segment(center,base,color,3)
        ctx.beginPath();ctx.moveTo(end.x,end.y)
        ctx.lineTo(base.x-5*dy,base.y+5*dx);ctx.lineTo(base.x+5*dy,base.y-5*dx)
        ctx.closePath();ctx.fillStyle=color;ctx.fill()
        ctx.font='bold 13px sans-serif';ctx.textAlign='center'
        ctx.fillText('XYZ'[i],end.x+dx*10,end.y+dy*10+4)
        handles.push({a:center,b:end,axis:i,units:worldPerPixel*radius/(size*scale)})
      }
    }
  }
  function draw(){
    const ratio=view.renderer.getPixelRatio()
    width=canvas.clientWidth;height=canvas.clientHeight
    if(overlay.width!==canvas.width||overlay.height!==canvas.height){
      overlay.width=canvas.width;overlay.height=canvas.height
    }
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,width,height)
    points=[];handles=[]
    const {shown,selected,playing}=state.current
    if(!shown)return
    const projected=new Map()
    for(const node of joints){
      const p=project(origin(node))
      if(p.z < -1||p.z>1)continue
      projected.set(node,p)
      points.push({p,node})
    }
    ctx.lineCap='round'
    for(const {node,p} of points){
      let parent=node.parent
      while(parent&&!projected.has(parent))parent=parent.parent
      if(!parent)continue
      const a=projected.get(parent)
      segment(a,p,'#352744bb',5)
      segment(a,p,node.name===selected?'#dcaaff':'#f3eaff',2.4)
    }
    for(const {p,node} of points)if(node.name!==selected)joint(p,false)
    const active=points.find(({node})=>node.name===selected)
    if(active){
      if(!playing&&!state.current.locked)gizmo(active.node,active.p)
      joint(active.p,true)
    }
  }
  function pick(e){
    const rect=canvas.getBoundingClientRect()
    const pos={x:e.clientX-rect.left,y:e.clientY-rect.top}
    const current=state.current
    const point=points.filter(o=>distance(pos,o.p)<8).sort((a,b)=>distance(pos,a.p)-distance(pos,b.p))[0]
    if(point){
      current.select(point.node.name)
      return {screen:true,move(){},finish(){}}
    }
    let handle,nearest=8
    for(const h of handles){
      const {a,b}=h,dx=b.x-a.x,dy=b.y-a.y
      const f=T.MathUtils.clamp(((pos.x-a.x)*dx+(pos.y-a.y)*dy)/(dx*dx+dy*dy),0,1)
      const d=distance(pos,{x:a.x+dx*f,y:a.y+dy*f})
      if(d<nearest){nearest=d;handle=h}
    }
    if(!handle)return
    const {a,b,axis,units}=handle,field=current.rotate?'rotation':'position'
    const initial=current.edit
    let edit
    return {screen:true,move(event){
      const amount=((event.clientX-e.clientX)*(b.x-a.x)+(event.clientY-e.clientY)*(b.y-a.y))/distance(a,b)*units
      if(!edit&&Math.abs(amount)<1e-8)return
      const values=initial[field].slice()
      values[axis]=initial[field][axis]+amount
      edit={...initial,[field]:values}
      current.preview(edit)
      pose(replaceEdit(asset.rig,edit))
    },finish(cancel){
      if(!edit)return
      current.preview(null)
      if(cancel)pose(asset.rig)
      else current.commit(edit)
    }}
  }
  view.setOverlay(draw)
  view.rigPick=pick
  pose(asset.rig)
  return {seek,dispose(){
    view.cancelDrag?.()
    player.dispose()
    eyes?.dispose()
    view.setOverlay(null)
    delete view.rigPick
    overlay.remove()
  }}
}
