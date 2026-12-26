import React,{useEffect,useRef,useState} from 'react'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {ViewHelper} from 'three/addons/helpers/ViewHelper.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {ArrowsOutCardinal,ArrowsClockwise,FrameCorners,Polygon,SelectionAll} from '@phosphor-icons/react'
import {scopedScene} from './assets'
import {ModelBrush} from './FeatherBrush'
import {viewportInput} from './viewportInput'
import {activeTint,tintValues,tintCover} from './tints.js'
import {defaultPreview,gxPreview,lighting,textureBand,townCamera} from './gxPreview'
import {PreviewControls} from './PreviewControls'
import {createEyeMesh} from './eyeMesh.js'

export function displayPositions(mesh){
  const {position}=mesh.geometry.attributes
  if(!mesh.isSkinnedMesh&&!mesh.morphTargetInfluences)return position
  const attr=new T.Float32BufferAttribute(new Float32Array(position.count*3),3)
  const point=new T.Vector3()
  for(let i=0;i<position.count;i++){
    mesh.getVertexPosition(i,point)
    attr.setXYZ(i,point.x,point.y,point.z)
  }
  return attr
}

function studio(canvas,asset,slot,onBand) {
  const textureSheet=asset.ninja?.config.model===''
  const previewLod=slot==='a'||slot==='b'||slot==='thumbnail'||slot==='tints'
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.02,120)
  const axes=slot!=='thumbnail'?new ViewHelper(camera,{
    offsetWidth:128,offsetHeight:128,
    getBoundingClientRect:()=>{
      const r=canvas.getBoundingClientRect(),dim=128*renderer.getPixelRatio()
      return {left:r.left,top:r.bottom-dim*r.height/canvas.height,right:r.left+dim*r.width/canvas.width,bottom:r.bottom}
    }
  }):null
  if(axes){
    axes.setLabels('X','Y','Z')
    axes.setLabelStyle('bold 26px Arial','#15151d',16)
    axes.scale.setScalar(.87)
  }
  const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
  const env=pmrem.fromScene(room,0,.1,100,{size:64})
  room.dispose();pmrem.dispose()
  scene.environment=env.texture
  scene.environmentIntensity=.31
  scene.background=new T.Color(0x555562)
  const light=(color,power,x,y,z)=>{
    const l=new T.DirectionalLight(color,power);l.position.set(x,y,z);scene.add(l);return l
  }
  light(0xfff1de,2.1,-3,6,4)
  light(0xe4eeff,.69,4,3,2)
  light(0xffeed9,1.5,2,4,-4)
  scene.add(new T.HemisphereLight(0xfffaff,0x92899d,.58))
  const size=asset.bounds.getSize(new T.Vector3())
  const center=asset.bounds.getCenter(new T.Vector3()),scale=3.6/Math.max(size.x,size.y,size.z)
  const extent=size.multiplyScalar(scale)
  const stage=new T.Group()
  stage.scale.setScalar(scale)
  stage.position.copy(center).multiplyScalar(-scale)
  scene.add(stage)
  const ground=new T.Mesh(new T.PlaneGeometry(200,200),new T.ShaderMaterial({
    uniforms:{dims:{value:new T.Vector2(Math.max(.45,extent.x/2),Math.max(.35,extent.z/2))}},
    vertexShader:`varying vec3 w; void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader:`varying vec3 w; uniform vec2 dims;
    void main(){
      vec2 p=w.xz/dims;
      vec2 d=max(abs(p)-vec2(.71,.61),vec2(0));
      float ao=.5*exp(-dot(d,d)*9.)+.36*exp(-dot(d,d)*.62);
      float noise=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*.008;
      vec3 color=mix(vec3(.091,.091,.119),vec3(.145,.141,.174),exp(-.034*dot(w.xz,w.xz)));
      gl_FragColor=vec4((color+noise)*(1.-ao),1.);
      #include <colorspace_fragment>
    }`
  }))
  ground.rotation.x=-Math.PI/2
  ground.position.y=-extent.y/2-.012
  scene.add(ground)
  const overlay=new T.MeshBasicMaterial({wireframe:true,color:0xfff5ec,transparent:true,opacity:.37,depthWrite:false})
  let model,wire=false,highlight,clearDecoration,drawOverlay,eyes
  const uniform={value:new T.Vector4()},materials=new Map()
  const environmentRGB={value:new T.Color(0xffffff)}
  stage.userData.environmentRGB=environmentRGB
  const gx=gxPreview(uniform,environmentRGB)
  let settings=defaultPreview,band=128,focusDistance=0
  const unit=Math.max(.001,extent.y/townCamera.modelHeight)
  function configure(next){
    const town=next.mode==='AnimalTown'
    if(next.mode==='Studio')gx.dispose()
    settings=next
    environmentRGB.value.setHex(town?lighting[next.light]:0xffffff,T.NoColorSpace)
    camera.fov=town&&next.game?townCamera.fov:26
    camera.updateProjectionMatrix()
  }
  function setTint(tint){
    uniform.value.fromArray(tintValues(tint)).multiplyScalar(1/255)
    if(eyes)eyes.update(tintCover(asset.eyes,tint))
  }
  function previewMaterial(source){
    if(materials.has(source))return materials.get(source)
    const preview=textureSheet?new T.MeshBasicMaterial({map:source.map,side:source.side,
      color:source.color,transparent:source.transparent,opacity:source.opacity}):source.clone()
    preview.onBeforeCompile=shader=>{
      shader.uniforms.approvedTint=uniform
      shader.fragmentShader='uniform vec4 approvedTint;\n'+shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        '#include <colorspace_fragment>\n gl_FragColor.rgb=mix(gl_FragColor.rgb,approvedTint.rgb,approvedTint.a);')
    }
    materials.set(source,preview)
    return preview
  }
  function releaseMaterials(){
    materials.forEach(m=>m.dispose())
    materials.clear()
  }
  function select(index,brush,decorate){
    releaseMaterials()
    clearDecoration?.()
    highlight?.geometry.dispose()
    highlight?.material.dispose()
    highlight=null
    stage.clear()
    model=scopedScene(asset,index)
    model.traverse(o=>{if(o.isLight||o.isCamera)o.visible=false})
    if(previewLod||slot==='rig'||slot==='eyes')model.traverse(o=>{
      if(o.isMesh)o.material=Array.isArray(o.material)?o.material.map(previewMaterial):previewMaterial(o.material)
    })
    brush?.display(model)
    gx.bind(model)
    clearDecoration=decorate?.(model)
    stage.add(model)
    // Keep the eye mesh separate from the model used for editing and export.
    if(previewLod&&asset.eyes){
      eyes??=createEyeMesh(asset,environmentRGB)
      stage.add(eyes.mesh)
    }
    setTint(activeTint(asset))
  }
  function mark(selection){
    if(highlight){
      highlight.removeFromParent()
      highlight.geometry.dispose()
      highlight.material.dispose()
      highlight=null
    }
    if(!selection?.ids.size)return
    const {mesh,ids,faces,edge,polygons}=selection
    model.traverseVisible(o=>{
      if(!o.isMesh||o.geometry!==mesh.geometry)return
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',displayPositions(mesh))
      const opts={color:0xbe8aff,depthWrite:false,transparent:true}
      if(edge.length){
        geo.setIndex(edge)
        highlight=new T.LineSegments(geo,new T.LineBasicMaterial({...opts,depthTest:false}))
      }else if(!polygons&&ids.size<=8){
        geo.setIndex(Array.from(ids))
        highlight=new T.Points(geo,new T.PointsMaterial({...opts,size:7,sizeAttenuation:false,depthTest:false}))
      }else{
        geo.setIndex(polygons?[...polygons].flatMap(i=>faces[i]):faces.filter(f=>f.every(id=>ids.has(id))).flat())
        highlight=new T.Mesh(geo,new T.MeshBasicMaterial({...opts,opacity:.32,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}))
      }
      highlight.renderOrder=10
      highlight.raycast=()=>{}
      o.add(highlight)
    })
  }
  const focus=new T.Vector3()
  function fit(zoom=1){
    if(settings.mode==='AnimalTown'&&settings.game){
      focus.set(0,-extent.y/2,0)
      camera.position.set(0,townCamera.height*unit,townCamera.back*unit).add(focus)
      focusDistance=camera.position.distanceTo(focus)
      camera.lookAt(focus)
      return
    }
    focus.set(0,0,0)
    const limit=Math.max((extent.x+.26*extent.z)/camera.aspect,extent.y+.2*extent.z)
    const dist=(limit*1.009/(2*Math.tan(13*Math.PI/180))+extent.z*.32)*zoom
    focusDistance=dist
    if(textureSheet)camera.position.set(0,0,dist*1.14)
    else camera.position.set(.44,.16,1).normalize().multiplyScalar(dist)
    camera.lookAt(0,0,0);camera.updateProjectionMatrix()
  }
  function drawScene(){
    renderer.render(scene,camera)
    if(wire){
      ground.visible=false;scene.background=null;scene.overrideMaterial=overlay
      renderer.autoClear=false;renderer.render(scene,camera)
      renderer.autoClear=true;scene.overrideMaterial=null;scene.background=new T.Color(0x555562)
    }
  }
  function render(){
    const town=settings.mode==='AnimalTown'
    ground.visible=!textureSheet&&(settings.mode==='Studio'||(town&&!settings.game))
    if(settings.mode==='Studio')drawScene()
    else{
      // One isolated villager has no player distance. Use zoom beyond the
      // initial framing as an offset from the focused player, in world units.
      if(town){
        const next=textureBand((camera.position.distanceTo(focus)-focusDistance)/unit)
        if(band!==next){band=next;onBand(band)}
      }
      const limit=town?(settings.townLimit||band):settings.gxLimit
      gx.draw(renderer,town,limit,drawScene)
    }
    if(axes){
      renderer.autoClear=false;axes.render(renderer);renderer.autoClear=true
    }
    drawOverlay?.()
  }
  return {renderer,camera,axes,fit,focus,configure,select,render,setTint,mark,stage,setOverlay:fn=>drawOverlay=fn,setWire:v=>wire=v,
    dispose:()=>{gx.dispose();releaseMaterials();clearDecoration?.();eyes?.dispose();axes?.dispose();ground.geometry.dispose();ground.material.dispose();overlay.dispose();env.dispose();renderer.dispose()}}
}

export function Viewport({asset,index,choose,slot,views,rev,wire,setWire,onPick,selection,onTextureDrag,stopTextureDrag,brush,decorate,brushRadius,children,tint,studioOnly=false}){
  const canvas=useRef(),viewer=useRef(),[pan,setPan]=useState(false)
  const [settings,setSettings]=useState(()=>studioOnly?defaultPreview:views.previews?.[slot]??defaultPreview)
  const [automatic,setAutomatic]=useState(128)
  const game=settings.mode==='AnimalTown'&&settings.game
  function configure(patch){
    const next={...settings,...patch}
    views.previews??={}
    views.previews[slot]=next
    setSettings(next)
  }
  const ring=useRef()
  const info=useRef()
  info.current={index,wire,onPick,onTextureDrag,brush,settings,game}
  const mapping=!!onTextureDrag
  useEffect(()=>{
    const el=canvas.current
    const s=studio(el,asset,slot,setAutomatic),controls=new OrbitControls(s.camera,el)
    // A tall villager starts at 18 units with the game lens. Allow the
    // distance slider to reach the far texture band without hitting the clip plane.
    controls.minDistance=.2;controls.maxDistance=s.camera.far*.9
    controls.mouseButtons.RIGHT=T.MOUSE.PAN
    const v=viewer.current={...s,controls,reset(){
      s.fit();controls.target.copy(s.focus)
      controls.update();s.render()
    },zoom(ratio){
      s.camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);controls.update()
    }}
    let syncing=false
    v.copy=source=>{
      syncing=true
      controls.target.copy(source.controls.target)
      // Linked panes can have different lenses. Match subject magnification.
      const lens=f=>Math.tan(T.MathUtils.degToRad(f/2))
      s.camera.position.copy(source.camera.position).sub(controls.target)
        .multiplyScalar(lens(source.camera.fov)/lens(s.camera.fov)).add(controls.target)
      controls.update();s.render();syncing=false
    }
    const change=()=>{
      s.render()
      if(!syncing&&views.linked&&(slot==='a'||slot==='b'))views[slot==='a'?'b':'a']?.copy(v)
    }
    v.resize=()=>{
      const w=el.clientWidth,h=el.clientHeight
      if(!w||!h)return
      v.cancelDrag?.()
      const {game}=info.current
      s.renderer.setPixelRatio(game?1:Math.min(window.devicePixelRatio,2))
      s.renderer.setSize(game?640:w,game?480:h,false)
      s.camera.aspect=game?4/3:w/h
      v.game=game
      v.reset()
    }
    views[slot]=v
    s.select(info.current.index)
    s.setWire(info.current.wire)
    s.configure(info.current.settings)
    v.resize()
    controls.addEventListener('change',change)
    const obs=new ResizeObserver(v.resize);obs.observe(el)
    const disconnect=viewportInput(el,v,info)
    return ()=>{
      obs.disconnect();disconnect();controls.dispose();s.dispose()
      // Browsing can replace dozens of canvases before garbage collection.
      if(!el.isConnected)s.renderer.forceContextLoss()
      delete views[slot]
    }
  },[asset,slot,views])
  useEffect(()=>{
    const v=viewer.current
    v.configure(settings)
    if(game!==v.game)v.resize()
    else v.render()
  },[settings,game])
  useEffect(()=>{
    viewer.current.cancelDrag()
    if(mapping)setPan(false)
  },[mapping,index])
  useEffect(()=>{viewer.current.select(index,brush,decorate);viewer.current.render()},[index,rev,brush,brush?.original,brush?.shared,selection?.mesh.geometry,decorate])
  useEffect(()=>{
    if(slot==='tints'){viewer.current.setTint(tint);viewer.current.render()}
  },[tint,index,rev,slot])
  useEffect(()=>{if(brush)viewer.current.render()},[brush,brush?.version])
  useEffect(()=>{viewer.current.mark(selection);viewer.current.render()},[selection,index,rev])
  useEffect(()=>{viewer.current.setWire(wire);viewer.current.render()},[wire])
  useEffect(()=>{viewer.current.controls.mouseButtons.LEFT=pan?T.MOUSE.PAN:T.MOUSE.ROTATE},[pan])
  return <section className="viewport">
    <div className={'view-surface'+(game?' game-surface':'')}>
    <canvas ref={canvas} aria-label={'3D view '+slot} style={{cursor:brush||brushRadius?'crosshair':mapping||pan?'move':'grab'}}
      onPointerMove={e=>{if(ring.current){
        const r=e.currentTarget.getBoundingClientRect()
        Object.assign(ring.current.style,{left:e.clientX-r.left+'px',top:e.clientY-r.top+'px',display:e.altKey?'none':'block'})
      }}} onPointerLeave={()=>{if(ring.current)ring.current.style.display='none'}}/>
    {!!brushRadius&&<i className="paint-ring" ref={ring} style={{width:2*brushRadius,height:2*brushRadius}}/>}
    {brush&&viewer.current&&<ModelBrush brush={brush} view={viewer.current}/>}
    </div>
    <div className="overlay">
    {choose&&<select aria-label={'Level of detail '+slot} value={index} onChange={e=>choose(+e.target.value)}>
      {asset.variants.map((l,i)=><option key={i} value={i}>{l.label}</option>)}
    </select>}
    {children}
    {!studioOnly&&<select className="preview-mode" aria-label={'Preview mode '+slot} value={settings.mode}
      onChange={e=>configure({mode:e.target.value})}>
      <option>Studio</option><option>GameCube GX</option><option>AnimalTown</option>
    </select>}
    <div className="tools">
      <button title="Pan with left mouse" className={pan?'on':''} onClick={()=>{if(stopTextureDrag?.()!==false)setPan(true)}}><ArrowsOutCardinal/></button>
      <button title="Orbit with left mouse" onClick={()=>{stopTextureDrag?.();setPan(false)}}><ArrowsClockwise/></button>
      <button title="Toggle wireframe" className={wire?'on':''} onClick={()=>setWire(!wire)}><Polygon/></button>
      <button title="Frame model" onClick={()=>viewer.current.reset()}><FrameCorners/></button>
    </div></div>
    {!studioOnly&&<PreviewControls {...{slot,settings,automatic}} change={configure}/>}
  </section>
}

export function useThumbnails(asset,rev,scale=1){
  const [images,setImages]=useState([])
  useEffect(()=>{
    const run=setTimeout(()=>{
      const canvas=document.createElement('canvas'),s=studio(canvas,asset,'thumbnail')
      s.renderer.setPixelRatio(1);s.renderer.setSize(230*scale,194*scale,false);s.camera.aspect=230/194
      s.fit(1.1)
      setImages(asset.variants.map((v,i)=>{
        s.select(i);s.render();return canvas.toDataURL('image/jpeg',.92)
      }))
      s.dispose();s.renderer.forceContextLoss()
    },180)
    return ()=>clearTimeout(run)
  },[asset,rev,scale])
  return images
}

export function Filmstrip({asset,index,choose,rev}){
  const images=useThumbnails(asset,rev)
  return <div className="filmstrip">
    {asset.variants.map((v,i)=><button key={i} className={index===i?'current':''} aria-pressed={index===i} onClick={()=>choose(i)}>
      {images[i]&&<img src={images[i]} alt=""/>}<span>{v.label}<small>{Math.round(v.tris).toLocaleString('en-US')} tris</small></span>
    </button>)}
  </div>
}
