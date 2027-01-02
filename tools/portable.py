"""Bundle the GLB and FBX workspaces into one local HTML file for review."""
from pathlib import Path
import base64,re
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
page=(dist/'index.html').read_text()
def url(path,mime):
 return 'data:'+mime+';base64,'+base64.b64encode(path.read_bytes()).decode('ascii')
style=next((dist/'assets').glob('*.css')).read_text()
mime_types={'woff2':'font/woff2','webp':'image/webp'}
style=re.sub(r'url\((?:\./)?([\w-]+\.(woff2|webp))\)',lambda m:'url('+url(dist/'assets'/m[1],mime_types[m[2]])+')',style)
js=next((dist/'assets').glob('*.js')).read_text().replace('</script','<\\/script')
page=re.sub(r'<script[^>]*></script>|<link rel="stylesheet".*?>','',page)
page=page.replace('</head>','<style>'+style+'</style></head>')
images='{'+','.join('"./'+p.name+'":"'+url(p,'image/png')+'"' for p in dist.glob('*.png'))+'}'
pre='window.texelGXPreview='+images+';'
page=page.replace('</body>','<script type="module">'+pre+js+'</script></body>')
(root/'release'/'TexelGX-Preview.html').write_text(page)
