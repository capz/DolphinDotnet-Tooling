import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

// Three's FBXLoader normally discards the original type when constructing Groups.
// Keep authored child order for unnamed LODs, even for non-sequential object IDs.
export default defineConfig({
  base:'./',
  server:{allowedHosts:['terminal.local']},
  build:{chunkSizeWarningLimit:1600},
  optimizeDeps:{exclude:['three/addons/loaders/FBXLoader.js']},
  plugins:[react(),{
    name:'fbx-lod-metadata', enforce:'pre',
    transform(src,id) {
      if(!id.split('?')[0].endsWith('/FBXLoader.js'))return
      const mark='model.ID = id;'
      if(!src.includes(mark))throw Error('Recheck FBX loader integration.')
      // Blender can store a packed PNG under the .fbm directory name.
      src=src.replace("const extension = fileName.slice( fileName.lastIndexOf( '.' ) + 1 ).toLowerCase();",`
        let extension = fileName.slice( fileName.lastIndexOf( '.' ) + 1 ).toLowerCase();
        if (content instanceof ArrayBuffer) {
          const head = new Uint8Array(content,0,Math.min(4,content.byteLength))
          if(head[0]===137&&head[1]===80&&head[2]===78&&head[3]===71)extension='png'
          if(head[0]===255&&head[1]===216&&head[2]===255)extension='jpg'
        }
      `)
      src=src.replace('sceneGraph = sceneGraph.children[ 0 ];', `
        sceneGraph.children[0].userData.unitScaleFactor = sceneGraph.userData.unitScaleFactor
        sceneGraph = sceneGraph.children[0];
      `)
      return src.replace(mark,mark+`
        const type = node.attrType;
        const lod = type === 'LodGroup' || type === 'LODGroup' || relationships.children.some(
          ch => /lodgroup/i.test(fbxTree.Objects.NodeAttribute?.[ch.ID]?.attrType || ''));
        if(lod) model.userData.lodOrder = relationships.children.filter(ch=>modelNodes[ch.ID]).map(ch=>ch.ID);
      `)
    }
  }]
})
