"""Build a pair of adjacent GLB quads with distant UV charts and verify saved copies."""
from io import BytesIO
import json
import struct
import math
from PIL import Image

POSITIONS=struct.pack('<24f', *[a for x in (-1,0) for a in (x,-1,0,x+1,-1,0,x+1,1,0,x,1,0)])

def encode_panel(image,levels=1):
    png=BytesIO()
    image.save(png,format='PNG')
    uv = [n/512 for n in (32,448,224,448,224,64,32,64,288,448,480,448,480,64,288,64)]
    pieces = [POSITIONS,struct.pack('<16f',*uv),struct.pack('<12H',0,1,2,0,2,3,4,5,6,4,6,7),png.getvalue()]
    views = [{'buffer':0,'byteOffset':sum(map(len,pieces[:i])),'byteLength':len(p)} for i,p in enumerate(pieces)]
    data = b''.join(pieces)
    doc = {'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0,'name':'Painted panel'}],
           'meshes':[{'primitives':[{'attributes':{'POSITION':0,'TEXCOORD_0':1},'indices':2,'material':0}]}],
           'materials':[{'pbrMetallicRoughness':{'metallicFactor':0,'baseColorTexture':{'index':0}}}],
           'textures':[{'source':0}],'images':[{'bufferView':3,'mimeType':'image/png'}],
           'buffers':[{'byteLength':len(data)}], 'bufferViews':views,
           'accessors':[{'bufferView':0,'componentType':5126,'count':8,'type':'VEC3','min':[-1,-1,0],'max':[1,1,0]},
                        {'bufferView':1,'componentType':5126,'count':8,'type':'VEC2'},
                        {'bufferView':2,'componentType':5123,'count':12,'type':'SCALAR'}]}
    if levels>1:
        doc['nodes']=[{'mesh':0,'name':f'Painted_panel_LOD{i}'} for i in range(levels)]
        doc['scenes'][0]['nodes']=list(range(levels))
    def chunk(tag, b, pad):
        b += pad*((-len(b))%4)
        return struct.pack('<I4s',len(b),tag)+b
    body = chunk(b'JSON',json.dumps(doc).encode(),b' ')+chunk(b'BIN\0',data,b'\0')
    return struct.pack('<4sII',b'glTF',2,len(body)+12)+body, pieces[1]

def check_glb(data,uv,expected):
    end = 20 + struct.unpack_from('<I',data,12)[0]
    doc = json.loads(data[20:end])
    def view(index):
        v = doc['bufferViews'][index]
        start = end+8+v.get('byteOffset',0)
        return data[start:start+v['byteLength']]
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    assert view(doc['accessors'][attrs['POSITION']]['bufferView']) == POSITIONS
    assert view(doc['accessors'][attrs['TEXCOORD_0']]['bufferView']) == uv
    tex = Image.open(BytesIO(view(doc['images'][0]['bufferView']))).convert('RGBA')
    assert tex.size == expected.size and tex.tobytes() == expected.tobytes()

def painted_panel(levels=1):
    image=Image.new('RGB',(512,512),(22,34,46))
    pixels=image.load()
    for v in range(384):
        y=v+64
        for x in range(384):
            u=32+x if x<192 else 96+x
            d=min(x,383-x,v,383-v)
            f=.5 if x<192 else -.5
            noise=round(2.4*math.sin(v*.7)+1.4*math.sin(v*.27+x*.6)+2*math.cos(x*3+v*.93))
            if 140<v<215:noise=0
            color=(round(51+42*f)+noise,round(138+30*f)+noise,round(151+8*f)+noise)
            if d<14:color=(24,56,71)
            elif d<21:color=(130,208,211)
            elif 84<=v<100 or 108<=v<114:color=(243,209,127)
            elif 275<=v<300:color=(251,174,70) if x<192 else (25,55,72)
            if (min(x,383-x)-40)**2+(min(v,383-v)-40)**2 < 11**2:
                color=(24,56,71)
            pixels[u,y]=color
            if x==191:pixels[u+1,y]=pixels[u+2,y]=color
            if x==192:pixels[u-1,y]=pixels[u-2,y]=color
    return encode_panel(image,levels)
