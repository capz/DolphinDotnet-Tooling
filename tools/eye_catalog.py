"""Generate the editor's static eye tables from an AnimalTown checkout with the eye study."""
import json,re,struct,sys
from pathlib import Path

root=Path(sys.argv[1])
def rows(file):
    text=(root/'game/AnimalTown.Eyes'/file).read_text()
    return [[int(v,0) for v in group.split(',')] for group in re.findall(r'new\(([\dA-Fa-fx, -]+)\),?\s*//',text)]

def catalog(key):
    text=(root/'shared/AnimalTown.Domain/VillagerAppearance.cs').read_text()
    return json.loads('['+re.search(key+r'=\{([^}]+)',text)[1]+']')

models=catalog('Models')
names=catalog('Names')
faces=rows('EyeCatalog.cs')
surfaces=rows('EyeSurface.cs')
colors=rows('IrisColor.cs')
assert len(faces)==44 and len(surfaces)==len(models)==22 and len(colors)==8
data=[]
for i,key in enumerate(models):
    stem={'fox':'Meshy_AI_Rigged_Fox_All_Animations','cat':'villager_mainecoon','spaniel':'villager_cockerspaniel'}.get(key,'villager_'+key)
    b=(root/'assets/models/villagers'/(stem+'.glb')).read_bytes()
    nodes=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])['nodes']
    fit=surfaces[i]
    joints=[nodes[j]['name'] for j in fit[4:6]]
    style=faces[i+22]
    data.append(dict(key=key,name={'spaniel':'Spaniel','pugofficer':'Pug officer','foxjacket':'Jacket fox'}.get(key,names[i]),
        stem=stem,face=faces[i],surface=fit[:4],joints=joints,blend=fit[6] if len(fit)>6 else 0,
        style=style,iris=colors[style[-1]]))
Path(__file__).resolve().parents[1].joinpath('src/eyeCatalog.json').write_text('[\n'+',\n'.join('  '+json.dumps(v) for v in data)+'\n]\n')
