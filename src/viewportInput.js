import {Raycaster} from 'three'

// Capture texture and rig gestures before OrbitControls handles pointerdown.
// All other gestures, including Alt+drag and drags on the background, stay
// with the existing camera controls.
export function viewportInput(canvas, view, info) {
  const {controls,camera,axes,stage}=view
  const caster=new Raycaster()
  let press,drag
  function ray(e) {
    const box=canvas.getBoundingClientRect()
    caster.setFromCamera({
      x:2*(e.clientX-box.left)/box.width-1,
      y:1-2*(e.clientY-box.top)/box.height
    },camera)
    return caster
  }
  function hit(e) {
    const meshes=[]
    stage.traverseVisible(o=>{if(o.isMesh)meshes.push(o)})
    return ray(e).intersectObjects(meshes,false)[0]
  }
  function axis(e) {
    axes.center.copy(controls.target)
    if(!axes.handleClick(e))return false
    axes.update(1)
    controls.update()
    view.render()
    return true
  }
  function down(e) {
    if(drag||!e.isPrimary||e.button!==0)return
    press={id:e.pointerId,x:e.clientX,y:e.clientY}
    if(view.rigPick&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
      const gesture=view.rigPick(e)
      if(gesture){
        press=null
        controls.enabled=false
        canvas.setPointerCapture(e.pointerId)
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,gesture}
        return
      }
    }
    const {onTextureDrag}=info.current
    if(!onTextureDrag||e.altKey||e.ctrlKey||e.metaKey)return
    if(axis(e)){press=null;return}
    const picked=hit(e)
    if(!picked)return
    if(document.activeElement?.matches('.transform-value input'))document.activeElement.blur()
    const gesture=onTextureDrag(picked,e.shiftKey,view)
    press=null
    if(!gesture){if(info.current.brush)e.stopImmediatePropagation();return}
    // Let the canvas take focus away from inputs so Ctrl+Z goes to history.
    controls.enabled=false
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,gesture}
  }
  function move(e) {
    if(!drag){
      if(info.current.brush&&!e.buttons)info.current.brush.hover(hit(e),view)
      return
    }
    if(drag.id!==e.pointerId)return
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<2)return
    drag.moved=true
    if(drag.gesture.screen)drag.gesture.move(e)
    else if(info.current.brush||drag.gesture.useHit)drag.gesture.move(caster,hit(e))
    else drag.gesture.move(ray(e))
  }
  function finish(cancel) {
    if(!drag)return
    const {id,gesture}=drag
    drag=null
    controls.enabled=true
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
    gesture.finish(cancel)
  }
  function up(e) {
    if(drag?.id===e.pointerId){
      move(e)
      finish(false)
      return
    }
    const start=press
    press=null
    if(!start||start.id!==e.pointerId||Math.hypot(e.clientX-start.x,e.clientY-start.y)>4)return
    if(axis(e)||!info.current.onPick||e.altKey)return
    const picked=hit(e)
    if(picked)info.current.onPick(picked,e.shiftKey)
  }
  function cancel(e) {
    if(e?.pointerId!=null && e.pointerId!==drag?.id)return
    press=null
    finish(true)
  }
  function key(e) {
    if(!drag)return
    if(e.key==='Escape')cancel()
    if(e.ctrlKey||e.metaKey)e.preventDefault()
  }
  const events=new AbortController()
  const {signal}=events
  canvas.addEventListener('pointerdown',down,{capture:true,signal})
  canvas.addEventListener('pointermove',move,{signal})
  canvas.addEventListener('pointerleave',()=>info.current.brush?.hover(null),{signal})
  canvas.addEventListener('pointerup',up,{signal})
  canvas.addEventListener('pointercancel',cancel,{signal})
  canvas.addEventListener('lostpointercapture',cancel,{signal})
  window.addEventListener('blur',cancel,{signal})
  window.addEventListener('keydown',key,{capture:true,signal})
  view.cancelDrag=cancel
  return ()=>{events.abort();cancel()}
}
