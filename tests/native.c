/* Compile with the host runtime sources in DolphinDotNet/scripts/ci_model_tests.py.
   Arguments: storage root containing sd/, followed by sd:/... paths. */
#define _POSIX_C_SOURCE 200809L
#include "dnd_model_internal.h"
#include "dnd_storage.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int argc, char **argv) {
  static DndManagedHeap heap;
  static unsigned char memory[128*1024];
  assert(argc>=3);
  setenv("DND_STORAGE_ROOT", argv[1], 1);
  dnd_managed_heap_init(&heap,memory,sizeof(memory));
  assert(dnd_storage_mount(2));
  for (int k=2; k<argc; ++k) {
    DndString *path=dnd_string_from_utf8(&heap,argv[k]);
    int glb=strstr(argv[k],".glb")!=NULL;
    int model=glb? dnd_model_begin_glb(path,8<<20,0):dnd_model_begin(path,8<<20);
    assert(model);
    if(!glb) {int status; while(!(status=dnd_model_step(model))){} assert(status==1);}
    DndModel *m=dnd_model_find(model,false);
    assert(m && m->meshes && m->textures);
    int inst=dnd_model_instance(model,4<<20);
    assert(inst);
    if(m->clips) {assert(dnd_model_play(inst,0,1,0)==0);assert(dnd_model_control(inst,0,.1f)==0);}
    float v[6];assert(!dnd_model_vertex(inst,0,0,v));
    printf("%s bytes=%u native=%u meshes=%u clips=%u width=%u mips=%u\n",argv[k],m->length,m->bytes,m->meshes,m->clips,m->texture[0].width,m->texture[0].levels);
    assert(!dnd_model_instance_dispose(inst));
    assert(!dnd_model_dispose(model));
  }
}
