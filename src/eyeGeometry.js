// Port of AnimalTown.Eyes/PolygonEyes.cs. The eye vertices below are in
// thousandths of the normalized, front-facing bind pose height.
import {catalog} from './eyeProfile.js'
const knots=[-1,-.8660254,-.5,0,.5,.8660254,1]
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
function arc(u){
  const a=Math.abs(u)
  return a<=.5?1-.2679492*a:a<=.8660254?1.3660254-a:Math.max(0,(1-a)*3.732051)
}
const rgb=n=>[n>>16,n>>8&255,n&255]
const ink=[53,24,17],dark=[32,22,26],white=[255,255,255]

export function eyeTriangles(p,look,index,gaze,open,emit,cover=true){
  const {style,iris}=catalog[look]
  const [w,h,upper,tilt,irisX,irisY,pupil,inset,rise,shine,glints,lid,lashes,,bend]=style
  const side=index?-1:1,eye=p.eyes[index],size=eye.size
  const width=size*w/100,height=size*h/100
  const base=u=>size*bend*.01*(.65-u*u)*(1-open)+open*height*tilt*.01*u
  const roof=u=>base(u)-height*upper*.01*open*arc(u)
  function point(x,y,layer,color){
    const u=x/p.width,v=y/p.height
    const z=eye.depth+(p.inward+p.curve*u)*u+p.down*v+2.5*layer
    return [side*(x-eye.x),eye.y-y,z,color]
  }
  let top,bottom
  function triangle(a,b,c){emit(a);emit(index?c:b);emit(index?b:c)}
  function column(i,end,a,b){
    if(i>0){
      if(i!==1||!end)triangle(top,a,bottom)
      if(i!==end)triangle(bottom,a,b)
    }
    top=a;bottom=b
  }
  if(cover){
    const a=rgb(p.top),b=rgb(p.bottom)
    const officer=[[-98,-4,-4],[-77,-53,65],[-36,-66,88],[10,-70,53],[78,-68,11],[102,-59,-1],[110,-18,-18]]
    knots.forEach((u,i)=>{
      const outer=Math.max(0,-u)*p.outer
      const dy=p.height*Math.sqrt(Math.max(0,1-u**4))
      const [x,t,bottom]=p.host===11?officer[i].map((n,j)=>n*(j?p.height/68:p.width/96)):
        [p.width*u-outer,-.35*outer-dy,-.35*outer+dy]
      column(i,6,point(x,t,0,a),point(x,bottom,0,b))
    })
  }
  function oval(layer,cx,cy,rx,ry,a,b,steps=6){
    for(let i=0;i<=steps;i++){
      const t=knots[i*6/steps],dx=clamp(cx+rx*t,-width,width),u=dx/width
      const mid=base(u),dy=height*open*arc(u)
      let low=mid+dy,high=mid-upper*.01*dy
      if(layer!==1){
        const extent=ry*arc(t)
        const end=clamp(cy+extent,high,low)
        high=clamp(cy-extent,high,low)
        low=end
      }
      column(i,steps,point(dx,high,layer,a),point(dx,low,layer,b))
    }
  }
  if(open>0){
    oval(1,0,0,width,height,[255,251,244],[255,242,224])
    const rx=width*irisX*.01,ry=height*irisY*.01
    const x=width*(inset*.01+.29*side*gaze),y=-height*rise*.01
    oval(2,x,y,rx,ry,iris.map(n=>n>>2),iris)
    oval(3,x,y-ry*.08,rx*pupil*.01,ry*pupil*.01,dark,dark)
    const r=Math.min(rx,ry)*shine*.01
    if(glints>0)oval(4,x+rx*.27,y-ry*.42,r,r,white,white,3)
    if(glints>1)oval(4,x-rx*.38,y+ry*.29,r*.54,r*.54,white,white,2)
  }
  const weight=size*Math.max(lid,13*(1-open))*.01
  knots.forEach((u,i)=>{
    const x=width*u,y=roof(u)
    column(i,0,point(x,y-weight*.70,5,ink),point(x,y+weight*.30,5,ink))
  })
  for(let i=0;i<lashes;i++){
    const u=-.98+i*.12,v=u+.16,lift=size*(.09+.23*open)
    triangle(point(width*u,roof(u)+weight*.12,5,ink),point(width*u-lift*.75,roof(u)-lift,5,ink),point(width*v,roof(v),5,ink))
  }
}

export function opening(look,ms,gaze){
  const rest=catalog[look].style[13]
  const target=rest===0&&gaze!==0?.55:rest*.01
  const t=ms%4100
  return target*(t<3850?1:t<3930?(3930-t)/80:t<3980?0:Math.min(1,(t-3980)/120))
}
