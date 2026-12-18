import test from 'node:test'
import assert from 'node:assert/strict'
import {encodeTints,decodeTints,tintCover,activeTint} from '../src/tints.js'

const tint={slot:7,name:'Dusk',color:'#A292E6',strength:35}
test('TNT1 keeps sparse slot numbers and uses the same RGB and weight as GX',()=>{
  const data=encodeTints([tint]),raw=Buffer.from(data,'base64')
  assert.equal(raw.length,128)
  assert.equal(raw.toString('ascii',0,4),'TNT1')
  assert.equal(raw.readUInt32BE(100),0xa292e659)
  assert.deepEqual(decodeTints(data),[tint])
  assert.equal(activeTint({tints:[tint],tintSlot:1}),undefined)
  raw[20]^=1
  assert.throws(()=>decodeTints(raw.toString('base64')))
})
test('Original cannot be overwritten and entries must fit fixed slots',()=>{
  for(const patch of [{slot:0},{slot:8},{name:' '},{name:'x'.repeat(13)},{strength:0},{strength:101},{color:'#GGGGGG'}])
    assert.throws(()=>encodeTints([{...tint,...patch}]))
  assert.throws(()=>encodeTints([tint,tint]))
})
test('Only fur covers follow the body color, without changing the saved fit',()=>{
  const fit={top:0,bottom:0xffffff,approved:[1,3]}
  assert.deepEqual(tintCover(fit,{...tint,strength:100}),{top:0xa292e6,bottom:0xa292e6,approved:[1,3]})
  assert.equal(fit.top,0)
})
