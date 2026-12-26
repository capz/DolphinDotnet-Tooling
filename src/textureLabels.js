import {Box3,Matrix4} from 'three'

// Keep dimensions in screen space, out of the texture pixels and exports.
// The imported canvas already holds the selected mip, even for a sparse bank.
export function textureLabels(view){
  const canvas=view.renderer.domElement,layer=document.createElement('div')
  layer.className='texture-sizes'
  canvas.after(layer)
  const labels=[]
  view.stage.children[0].traverseVisible(mesh=>{
    const image=mesh.material?.map?.image
    if(!image||!mesh.geometry.boundingBox)return
    const tag=document.createElement('span')
    tag.textContent=image.width+' × '+image.height
    layer.append(tag)
    labels.push({mesh,tag})
  })
  for(const entry of labels)entry.width=entry.tag.offsetWidth

  const camera=new Matrix4(),transform=new Matrix4(),bounds=new Box3()
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    camera.multiplyMatrices(view.camera.projectionMatrix,view.camera.matrixWorldInverse)
    for(const {mesh,tag,width} of labels){
      transform.multiplyMatrices(camera,mesh.matrixWorld)
      const {min,max}=bounds.copy(mesh.geometry.boundingBox).applyMatrix4(transform)
      tag.hidden=min.z>1||max.z< -1||min.x>=1||max.x<=-1||min.y>=1||max.y<=-1
      if(tag.hidden)continue
      const scale=Math.min(1,(max.x-min.x)*w/2/(width+16))
      const x=Math.round(Math.max(0,(1+min.x)*w/2)+8*scale)
      const y=Math.round(Math.max(0,(1-max.y)*h/2)+8*scale)
      tag.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
    }
  }
  view.setOverlay(draw)
  view.render()
  return ()=>{view.setOverlay(null);layer.remove()}
}
