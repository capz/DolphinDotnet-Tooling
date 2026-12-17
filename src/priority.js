import {Box3,Triangle,Vector3} from 'three'

function face(part,fi,matrix=part.mesh.matrixWorld){
  const graph=part.graph(part.channel(fi))
  const points=graph.faces[fi].map(id=>part.mesh.getVertexPosition(id,new Vector3()).applyMatrix4(matrix))
  return new Triangle(...points)
}

function surface(parts){
  const triangles=[]
  for(const part of parts){
    for(let fi=0;fi<part.weights.length;fi++){
      if(!part.channel(fi))continue
      const tri=face(part,fi)
      triangles.push({part,fi,tri,point:tri.getMidpoint(new Vector3()),normal:tri.getNormal(new Vector3())})
    }
  }
  return triangles
}

function tree(items){
  const box=new Box3()
  for(const {tri} of items)box.expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c)
  if(items.length<=12)return {box,items}
  const {x,y,z}=box.getSize(new Vector3())
  const axis=x>=y&&x>=z?'x':y>=z?'y':'z'
  items.sort((a,b)=>a.point[axis]-b.point[axis])
  const cut=items.length>>1
  return {box,left:tree(items.slice(0,cut)),right:tree(items.slice(cut))}
}

// Nearest compatible surface in model space. Query in both directions so a
// large triangle may cover many small ones and tiny details can survive a
// decimated level. Do not copy through a thin wall onto its reverse side.
function closest(root,{point,normal},limit){
  let match,distance=limit
  const p=new Vector3()
  function visit(node){
    if(node.box.distanceToPoint(point)>distance)return
    if(node.items){
      for(const entry of node.items){
        if(normal.dot(entry.normal)<.25)continue
        const d=entry.tri.closestPointToPoint(point,p).distanceTo(point)
        if(d<distance){match=entry;distance=d}
      }
    }else{
      const left=node.left.box.distanceToPoint(point)<node.right.box.distanceToPoint(point)
      visit(left?node.left:node.right)
      visit(left?node.right:node.left)
    }
  }
  visit(root)
  return match
}

function correspond(session,a,b){
  const from=session.levels[a],to=session.levels[b]
  const links=new Map()
  function add(x,y){
    if(!x||!y)return
    if(!links.has(x.part))links.set(x.part,new Map())
    const matches=links.get(x.part)
    if(!matches.has(x.fi))matches.set(x.fi,[])
    matches.get(x.fi).push(y)
  }
  if(session.single){
    from.forEach((part,i)=>{
      for(let fi=0;fi<part.weights.length;fi++)add({part,fi},{part:to[i],fi})
    })
  }else{
    const limit=session.source.bounds.getSize(new Vector3()).length()*.055
    const one=surface(from),two=surface(to)
    const source=tree(one),target=tree(two)
    for(const entry of two)add(closest(source,entry,limit),entry)
    for(const entry of one)add(entry,closest(target,entry,limit))
  }
  return links
}

export function paintStroke(session,index,priority,linked){
  const edits=new Map()
  session.links??=new Map()
  function paint(part,fi){
    if(!edits.has(part))edits.set(part,new Map())
    const values=edits.get(part)
    if(values.has(fi))return
    values.set(fi,part.weights[fi])
    part.weights[fi]=priority
  }
  function mark(part,ids){
    for(const fi of ids)paint(part,fi)
    if(!linked)return
    for(let i=0;i<session.levels.length;i++){
      if(i===index)continue
      const key=index+'/'+i
      if(!session.links.has(key))session.links.set(key,correspond(session,index,i))
      const links=session.links.get(key).get(part)
      for(const fi of ids)for(const match of links?.get(fi)||[])paint(match.part,match.fi)
    }
  }
  function restore(undo){
    for(const [part,values] of edits)for(const [fi,old] of values)part.weights[fi]=undo?old:priority
  }
  return {mark,undo:()=>restore(true),redo:()=>restore(false),changed:()=>{
    for(const values of edits.values())for(const old of values.values())if(old!==priority)return true
    return false
  }}
}

export function pickFaces(part,hit,tool,radius){
  const fi=hit.faceIndex,channel=part.channel(fi)
  if(!channel)return []
  if(tool==='Polygon')return [fi]
  const graph=part.graph(channel)
  if(!graph.adjacent){
    graph.adjacent=graph.faces.map(()=>[])
    for(const [a,b,joined] of graph.neighbors()){
      graph.adjacent[a].push({fi:b,joined});graph.adjacent[b].push({fi:a,joined})
    }
  }
  const picked=[fi],seen=new Set(picked),closestPoint=new Vector3()
  for(let i=0;i<picked.length;i++)for(const other of graph.adjacent[picked[i]]){
    const j=other.fi
    if(seen.has(j)||part.indices[fi]!==part.indices[j])continue
    if(tool==='Island'&&!other.joined)continue
    seen.add(j)
    if(tool==='Brush'){
      const tri=face(part,j,hit.object.matrixWorld)
      if(tri.closestPointToPoint(hit.point,closestPoint).distanceTo(hit.point)>radius)continue
    }
    picked.push(j)
  }
  return picked
}
