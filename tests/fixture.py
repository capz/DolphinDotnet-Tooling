# blender -b --factory-startup --python tests/fixture.py -- SOURCE.glb MODEL.fbx
import bpy,sys
source,target=sys.argv[-2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
bpy.ops.export_scene.fbx(filepath=target,embed_textures=True,path_mode='COPY',add_leaf_bones=False, bake_anim=False)
