// Pixel rectangles are half-open in source and destination space. Keeping UV
// axes parallel preserves tangent-space normal orientation and mirrored charts.
export const sizes=[256,128,64,32]
export const priorities=['Minimal','Low','Normal','High','Critical']
export const preset=i=>sizes[Math.min(i,sizes.length-1)]
const area=b=>b.w*b.h
function union(a,b){
  const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y)
  return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y}
}

// Adjacent or overlapping islands may use a single transform if doing so
// doesn't cost extra pixels. Preserve each chart's original source position.
export function consolidate(charts,solidKey){
  const groups=[],solids=new Map()
  for(const chart of charts){
    const color=solidKey?.(chart)
    if(color!=null){
      let flat=solids.get(color)
      if(!flat){
        flat={...chart,flat:true,charts:[]}
        solids.set(color,flat)
        groups.push(flat)
      }
      flat.charts.push(chart)
      continue
    }
    let chosen,box,best=Infinity
    // Limit candidate searches on very fragmented meshes.
    for(let i=groups.length-1;i>=Math.max(0,groups.length-128);i--){
      const b=groups[i]
      if(b.flat||b.priority!==chart.priority)continue
      const next=union(b,chart),cost=area(next)-area(b)
      if(cost<=area(chart)&&cost<best){chosen=b;box=next;best=cost}
    }
    if(chosen){
      Object.assign(chosen,box)
      chosen.charts.push(chart)
    }else groups.push({...chart,charts:[chart]})
  }
  return groups
}

// Split free space along all four sides of a placement, keeping maximal
// empty rectangles. The shortest leftover side breaks ties deterministically.
function arrange(items,size,pad){
  const free=[{x:0,y:0,w:size,h:size}]
  const sorted=items.slice().sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)||area(b)-area(a))
  for(const item of sorted){
    const w=item.w+2*pad,h=item.h+2*pad
    let best,cost=Infinity
    for(const f of free){
      if(f.w<w||f.h<h)continue
      const score=Math.min(f.w-w,f.h-h)*size*size+area(f)
      if(score<cost){best=f;cost=score}
    }
    if(!best)return false
    const {x,y}=best
    item.x=x+pad;item.y=y+pad
    const right=x+w,bottom=y+h,added=[]
    for(let i=free.length-1;i>=0;i--){
      const f=free[i],r=f.x+f.w,b=f.y+f.h
      if(f.x>=right||f.y>=bottom||r<=x||b<=y)continue
      free.splice(i,1)
      if(f.x<x)added.push({...f,w:x-f.x})
      if(f.y<y)added.push({...f,h:y-f.y})
      if(r>right)added.push({...f,x:right,w:r-right})
      if(b>bottom)added.push({...f,y:bottom,h:b-bottom})
    }
    for(const a of added){
      if(!free.some(f=>a.x>=f.x&&a.y>=f.y&&a.x+a.w<=f.x+f.w&&a.y+a.h<=f.y+f.h))free.push(a)
    }
  }
  return true
}

// On highly fragmented atlases, combine nearby lower-priority source patches
// into coarser regions. Never combine distinct protected regions to force a fit.
function compact(groups){
  const next=[]
  for(let p=0;p<=4;p++){
    const list=groups.filter(g=>g.priority===p&&!g.flat)
    if(p===4){next.push(...list);continue}
    list.sort((a,b)=>a.y-b.y||a.x-b.x)
    for(let i=0;i<list.length;i+=2){
      const a=list[i],b=list[i+1]
      next.push(b?{...union(a,b),priority:p,charts:a.charts.concat(b.charts)}:a)
    }
  }
  return next.concat(groups.filter(g=>g.flat))
}

export function packAtlas(groups,size,minimum=8){
  if(!sizes.includes(size)||!Number.isInteger(minimum)||minimum<1||minimum>256)
    throw Error('Choose a 32–256 px atlas and a positive Critical minimum.')
  const pad=size>=128?2:1
  const factor=Math.log2(256/size)
  const weights=[.25,.5,1,1.55+factor*.15,2.1+factor*.55]
  const attempt=(list,scale,protect,side=size)=>{
    let used=0
    const items=[]
    for(const group of list){
      const {priority:p,flat,w,h}=group
      const longest=Math.max(w,h)
      // Critical first receives native texel density if it fits. If it
      // doesn't, the preview reports the loss and respects the hard floor.
      const k=p===4?Math.max(minimum/longest,protect?1:Math.min(1,scale*weights[p])):
        Math.min(1,scale*weights[p])
      const a=flat?1:Math.max(1,Math.round(w*k)),b=flat?1:Math.max(1,Math.round(h*k))
      used+=(a+pad*2)*(b+pad*2)
      if(used>side*side||Math.max(a,b)+2*pad>side)return
      items.push({group,w:a,h:b})
    }
    if(arrange(items,side,pad))return items
  }
  let list=groups,items
  // Bound the packing cost for scans with thousands of disconnected charts.
  while(list.length>1024||!(items=attempt(list,0,false))){
    const next=compact(list)
    if(next.length===list.length)throw Error('Regions cannot fit in '+size+' px. Raise the atlas size, lower the Critical minimum or mark fewer regions.')
    list=next
  }
  // A feasible layout with many one-pixel islands may spend more space on
  // gutters than on artwork. Also try coarser patches. Score the *original*
  // chart footprints, so unused space inside a combined box earns no credit.
  let best=-1,nativeFit=false
  for(;;){
    const native=attempt(list,0,true)
    if(native||!nativeFit){
      let candidate=native||attempt(list,0,false)
      let low=0,high=4
      for(let i=0;candidate&&i<22;i++){
        const scale=(low+high)/2
        const result=attempt(list,scale,!!native)
        if(result){candidate=result;low=scale}
        else high=scale
      }
      if(candidate){
        let score=0
        for(const {group,w,h} of candidate){
          const density=Math.min(1,w/group.w,h/group.h)
          for(const chart of group.charts||[group])
            score+=area(chart)*weights[chart.priority]*density
        }
        if((native&&!nativeFit)||score>best){
          best=score;items=candidate;nativeFit=!!native
        }
      }
    }
    if(list.length<2||!list[0].charts)break
    const next=compact(list)
    if(next.length===list.length)break
    list=next
  }
  list=items.map(i=>i.group)
  let retained=1,suggested=null,used=0
  for(const {group,w,h} of items){
    used+=w*h
    if(group.priority===4&&!group.flat)retained=Math.min(retained,w/group.w,h/group.h)
  }
  if(retained<1){
    for(let n=size*2;n<=16384;n*=2){
      if(attempt(list,0,true,n)){suggested=n;break}
    }
  }
  return {items,size,pad,retained,suggested,used}
}
