import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'

// WorldLighting.Tint at 06:30, noon, 18:30 and night.
export const lighting={Morning:0xffac71,Noon:0xffffff,Sunset:0xff9860,Night:0x596c91}
export const townCamera={height:5.4,back:7.2,fov:53.54,modelHeight:1.8}
export const defaultPreview={mode:'Studio',light:'Noon',game:false,gxLimit:256,townLimit:0}

// VillagerLod.TextureAtOffset, in world units from the camera's focus.
export function textureBand(offset){
  return offset<5.8?128:offset<11.6?64:32
}

export function textureSize(size,limit){
  return Math.min(limit,Math.max(4,T.MathUtils.ceilPowerOfTwo(size)))
}

const vertexShader=`
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform vec4 factor;
  uniform bool unlit;
  varying vec4 raster;
  varying vec2 uv0, secondUV;
  void main(){
    #include <morphinstance_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    uv0 = uv;
    secondUV = uv1;
    vec4 c = factor;
    #if defined(USE_COLOR_ALPHA)
      c *= color;
    #elif defined(USE_COLOR)
      c.rgb *= color;
    #endif
    // DolphinDotNet model_graphics.c, camera-space diffuse headlight.
    float lengthN = max(length(transformedNormal), 1e-8);
    if(!unlit) c.rgb *= .25 + .75 * max(0., transformedNormal.z / lengthN);
    raster = floor(clamp(c,0.,1.) * 255.) / 255.;
  }
`

// TEV combines stored bytes without automatic sRGB decoding. Convert only
// the result for writing to the sRGB framebuffer shared with editor overlays.
const fragmentShader=`
  uniform vec3 emission, environmentRGB;
  uniform vec4 approvedTint;
  uniform float cutoff, occlusion;
  varying vec4 raster;
  varying vec2 uv0, secondUV;
  struct SamplerInfo { mat3 transform; bool second; float lastLevel; };
  uniform SamplerInfo baseInfo, aoInfo, glowInfo, alphaInfo;
  uniform sampler2D baseTex, aoTex, glowTex, alphaTex;
  vec4 sampleGX(sampler2D tex, SamplerInfo info){
    vec2 st = (info.transform * vec3(info.second ? secondUV : uv0,1.)).xy;
    vec2 p = st * vec2(textureSize(tex,0));
    vec2 delta = max(abs(dFdx(p)),abs(dFdy(p)));
    float lod = log2(max(1., max(delta.x,delta.y)));
    return textureLod(tex,st,min(info.lastLevel,lod));
  }
  vec3 bytes(vec3 c){return floor(clamp(c,0.,1.)*255.+.5)/255.;}
  void main(){
    vec4 c = raster;
    #ifdef GX_BASE
      c *= sampleGX(baseTex,baseInfo);
    #endif
    #ifdef GX_ALPHA
      c.a *= sampleGX(alphaTex,alphaInfo).g;
    #endif
    if(c.a < cutoff) discard;
    c.rgb = bytes(c.rgb);
    #ifdef GX_AO
      c.rgb = bytes(c.rgb * mix(1.,sampleGX(aoTex,aoInfo).r,occlusion));
    #endif
    vec3 glow = emission;
    #ifdef GX_GLOW
      glow *= sampleGX(glowTex,glowInfo).rgb;
    #endif
    c.rgb = bytes(bytes(c.rgb + glow) * environmentRGB);
    c.rgb = mix(c.rgb,approvedTint.rgb,approvedTint.a);
    gl_FragColor = sRGBTransferEOTF(c);
  }
`

// Each viewport owns its resampled images. The editor, brush, GLB exporter and
// other panes must keep the original Texture, source pixels and color space.
function previewTexture(source,limit,town){
  const image=source.image
  const canvas=document.createElement('canvas')
  canvas.width=textureSize(image.width,limit)
  canvas.height=textureSize(image.height,limit)
  const ctx=canvas.getContext('2d')
  const texture=new T.CanvasTexture(canvas)
  const linear=source.magFilter!==T.NearestFilter
  texture.flipY=source.flipY
  texture.wrapS=source.wrapS
  texture.wrapT=source.wrapT
  texture.magFilter=linear?T.LinearFilter:T.NearestFilter
  texture.minFilter=linear?T.LinearMipmapLinearFilter:T.NearestMipmapNearestFilter
  const short=Math.min(canvas.width,canvas.height)
  const lastLevel=Math.max(0,Math.min(town?Math.log2(short/32):1,Math.log2(short/4)))
  const info={transform:new T.Matrix3(),second:source.channel===1,lastLevel}
  let version=-1
  function refresh(){
    if(source.matrixAutoUpdate)info.transform.setUvTransform(source.offset.x,source.offset.y,
      source.repeat.x,source.repeat.y,source.rotation,source.center.x,source.center.y)
    else info.transform.copy(source.matrix)
    if(version===source.version)return
    ctx.imageSmoothingQuality='high'
    ctx.globalCompositeOperation='copy'
    ctx.drawImage(source.image,0,0,canvas.width,canvas.height)
    texture.needsUpdate=true
    version=source.version
  }
  return {texture,info,refresh}
}

const channels=[['map','base'],['aoMap','ao'],['emissiveMap','glow'],['alphaMap','alpha']]
function gxMaterial(source,sampler,approvedTint,environmentRGB){
  const defines={USE_UV1:1}
  const uniforms={
    factor:{value:new T.Vector4(...source.color.toArray(),source.opacity)},
    unlit:{value:!!source.isMeshBasicMaterial},
    cutoff:{value:Math.floor(source.alphaTest*255)/255},
    occlusion:{value:source.aoMapIntensity??1},
    emission:{value:(source.emissive?.clone()??new T.Color(0)).multiplyScalar(source.emissiveIntensity??1)},
    approvedTint,environmentRGB
  }
  for(const [key,name] of channels){
    if(!source[key]?.image)continue
    const {texture,info}=sampler(source[key])
    defines['GX_'+name.toUpperCase()]=1
    uniforms[name+'Tex']={value:texture}
    uniforms[name+'Info']={value:info}
  }
  return new T.ShaderMaterial({defines,uniforms,vertexShader,fragmentShader,
    side:source.side,vertexColors:source.vertexColors,transparent:source.transparent,
    blending:source.blending,blendSrc:source.blendSrc,blendDst:source.blendDst,
    depthWrite:source.depthWrite&&!source.transparent,visible:source.visible})
}

export function gxPreview(approvedTint,environmentRGB){
  let bindings=[],cacheKey,meshes=[],target,quad
  // Keep the Studio canvas antialiased. GX uses a single sample per pixel,
  // important at game distance where a character can be only 45 px wide.
  function present(renderer,render){
    const {width,height}=renderer.domElement
    if(!target){
      target=new T.WebGLRenderTarget(width,height,{colorSpace:T.SRGBColorSpace})
      quad=new FullScreenQuad(new T.MeshBasicMaterial({map:target.texture,depthTest:false,depthWrite:false}))
    }
    target.setSize(width,height)
    renderer.setRenderTarget(target)
    try{render()}finally{renderer.setRenderTarget(null)}
    quad.render(renderer)
  }
  const textures=new Map(),materials=new Map()
  function bind(model){
    // Snapshot the body before any editor-only overlays are attached.
    clearMaterials()
    meshes=[]
    model.traverseVisible(o=>{if(o.isMesh)meshes.push(o)})
  }
  function dispose(){
    clearMaterials()
    target?.dispose()
    quad?.material.dispose()
    quad?.dispose()
    target=quad=null
  }
  function clearMaterials(){
    bindings=[]
    materials.forEach(m=>m.dispose())
    textures.forEach(t=>t.texture.dispose())
    materials.clear()
    textures.clear()
    cacheKey=null
  }
  function prepare(town,limit){
    const key=(town?'town':'gx')+limit
    if(cacheKey===key)return
    clearMaterials()
    cacheKey=key
    function sampler(source){
      if(!textures.has(source))textures.set(source,previewTexture(source,limit,town))
      return textures.get(source)
    }
    function shader(m){
      if(!materials.has(m))materials.set(m,gxMaterial(m,sampler,approvedTint,environmentRGB))
      return materials.get(m)
    }
    meshes.forEach(mesh=>{
      const original=mesh.material
      bindings.push({mesh,original,preview:Array.isArray(original)?original.map(shader):shader(original)})
    })
  }
  function draw(renderer,town,limit,render){
    prepare(town,limit)
    textures.forEach(t=>t.refresh())
    for(const entry of bindings)entry.mesh.material=entry.preview
    try{present(renderer,render)}finally{
      for(const entry of bindings)entry.mesh.material=entry.original
    }
  }
  return {bind,dispose,draw}
}
