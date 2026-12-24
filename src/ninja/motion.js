import * as T from 'three'
import {check} from './binary.js'

export const radians=Math.PI/32768
export function orientation(angles,flags){
  const [x,y,z]=angles.map(a=>a*radians)
  return new T.Quaternion().setFromEuler(new T.Euler(x,y,z,flags&32?'XYZ':'ZYX'))
}

export function motion({data:r,header:h,relative,label},nodes,{fps,euler},budget){
  const table=r.u32(h),frames=r.u32(h+4),mask=r.u16(h+8),mode=r.u16(h+10)
  check(fps>0&&fps<=240&&[0,8,16].includes(euler),'Invalid timing options.')
  check(frames>0&&frames<=60000&&mask&&!(mask&~0x2007)&&!((mask&2)&&(mask&8192)),'Unsupported motion channels.')
  const types=[1,2,8192,4].filter(bit=>bit&mask)
  check(!(mode&~79)&&(!(mode&15)||(mode&15)===types.length),'Unsupported motion interpolation or channel count.')
  const targets=nodes.filter(n=>!(n.flags&64)),row=types.length*8,end=table+row*targets.length
  check(relative?table>=12:end===h,'Motion does not match this skeleton.')
  r.range(table,end-table)
  budget.ops-=targets.length*types.length
  check(budget.ops>=0,'Too many motion channels.')
  const entries=[]
  for(const [i,node] of targets.entries())for(const [j,type] of types.entries()){
    const at=table+i*row+j*4,p=r.u32(at),count=r.u32(at+row/2)
    if(!count)continue
    const stride=type===2?(euler||8):type===8192?20:16
    check(count<=60001&&(!relative||p>=end),'Invalid motion key table.')
    r.range(p,count*stride)
    entries.push({node,type,p,count,stride})
  }
  check(entries.length,'Empty motion.')
  const offsets=[...new Set(entries.map(e=>e.p))].sort((a,b)=>a-b)
  if(relative)check(offsets[0]-end<row,'Motion has extra target rows.')
  const next=new Map(offsets.map((p,i)=>[p,Math.min(offsets[i+1]??r.size,p<table?table:r.size)]))
  // Compact and full Euler keys use the same channel flag. Infer
  // width from non-overlapping data spans, never from angle magnitudes.
  if(!euler){
    const rotations=entries.filter(e=>e.type===2)
    if(rotations.every(e=>e.p+16*e.count<=next.get(e.p)))
      for(const entry of rotations)entry.stride=16
  }
  const tracks=[]
  for(const {node,type,p,count,stride} of entries){
    check(p+count*stride<=next.get(p),'Overlapping key data. Check Euler key size.')
    const rotating=type===2||type===8192,times=[],values=[]
    let previous=-1,angles,last
    function add(frame,v){
      check(--budget.keys>=0,'Animation key budget exceeded.')
      times.push(frame/fps)
      if(rotating){
        check(v.lengthSq()>1e-12,'Invalid rotation.')
        v.normalize()
        if(last&&v.dot(last)<0)v.set(-v.x,-v.y,-v.z,-v.w)
        last=v
        values.push(...v.toArray())
      }else values.push(...v)
    }
    for(let i=0;i<count;i++){
      const k=p+stride*i,frame=stride===8?r.u16(k):r.u32(k)
      check(frame<=frames&&frame>previous,'Invalid motion frames. Check Euler key size.')
      if(type===2){
        const b=[1,2,3].map(d=>stride===8?r.i16(k+d*2):r.i32(k+d*4))
        if(angles&&stride===8)for(let j=0;j<3;j++)
          b[j]+=65536*Math.round((angles[j]-b[j])/65536)
        // Preserve multi-turn Euler segments when the editor uses quaternion slerp.
        const steps=angles?Math.max(1,...b.map((v,j)=>Math.ceil(Math.abs(v-angles[j])/1024))):1
        check(steps<=60000,'Excessive rotation.')
        for(let s=1;s<=steps;s++){
          const t=s/steps,a=angles?angles.map((v,j)=>v+(b[j]-v)*t):b
          add(previous+(frame-previous)*t,orientation(a,node.flags))
        }
        angles=b
      }else if(type===8192)add(frame,new T.Quaternion(...r.xyz(k+8),r.float(k+4)))
      else add(frame,r.xyz(k+4))
      previous=frame
    }
    // GLB has no separate duration field. Retain the final held pose.
    if(previous<frames){
      times.push(frames/fps)
      values.push(...values.slice(rotating?-4:-3))
    }
    const Track=rotating?T.QuaternionKeyframeTrack:T.VectorKeyframeTrack
    tracks.push(new Track(node.bone.name+'.'+(rotating?'quaternion':type===1?'position':'scale'),times,values))
  }
  return new T.AnimationClip(label,frames/fps,tracks)
}
