// Fixed-frame calibration target. All model parsing, skinning, shading, TEV
// programming, texture upload and presentation come from DolphinDotNet.
#include <gccore.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include "dnd_draw.h"
#include "dnd_graphics.h"
#include "dnd_model_internal.h"

extern unsigned char _binary_model_dndmodel_start[],_binary_model_dndmodel_end[];
static void fail(const char *where) {
    SYS_Report("TEXEL ERROR %s\n",where);
    abort();
}
#define CHECK(call) do { if ((call)<0) fail(#call); } while (0)

// There is no managed runtime, storage service or scheduler in this test.
void dnd_async_require_application_thread(void) {}
void dnd_async_enter_critical(void) {}
void dnd_async_leave_critical(void) {}
bool dnd_exception_pending(void) {return false;}
void dnd_exception_throw(DndExceptionKind kind,const char *message) {fail(message);}

static DndArray *array(unsigned n) {
    DndArray *a=calloc(1,sizeof(*a)+4*n);
    a->length=n;a->element_size=4;
    return a;
}
static void bounds(int token,float lo[3],float hi[3]) {
    DndInstance *in=dnd_instance_find(token);
    for(int k=0;k<3;k++){lo[k]=INFINITY;hi[k]=-INFINITY;}
    for(unsigned m=0;m<in->model->meshes;m++) {
        DndMesh *mesh=in->model->mesh+m;
        const float *matrix=in->global+16*mesh->node;
        for(unsigned v=0;v<mesh->vertices;v++){
            float point[6];
            CHECK(dnd_model_vertex(token,m,v,point));
            for(int k=0;k<3;k++){
                float x=mesh->skin>=0?point[k]:matrix[k]*point[0]+matrix[k+4]*point[1]+matrix[k+8]*point[2]+matrix[k+12];
                lo[k]=fminf(lo[k],x);hi[k]=fmaxf(hi[k],x);
            }
        }
    }
}

int main(void) {
    PAD_Init();
    SYS_Report("TEXEL INIT\n");
    dnd_graphics_init();
    SYS_Report("TEXEL VIDEO\n");
    int model=dnd_model_begin_data(_binary_model_dndmodel_start,
        _binary_model_dndmodel_end-_binary_model_dndmodel_start,8<<20);
    int token=dnd_model_instance(model,8<<20);
    if(model<=0||token<=0)fail("model load");
    DndArray *view=array(16),*projection=array(16),*world=array(16),*camera=array(13);
    float lo[3],hi[3];
    bounds(token,lo,hi);
    SYS_Report("TEXEL BOUNDS\n");
    float w=hi[0]-lo[0],h=hi[1]-lo[1],z=hi[2]-lo[2];
    float scale=3.6f/fmaxf(w,fmaxf(h,z));
    float limit=fmaxf((w+.26f*z)*.75f,h+.2f*z);
    float distance=scale*(limit*1.009f/(2*tanf(13*M_PI/180))+.32f*z);
    const float r=distance/sqrtf(1+.44f*.44f+.16f*.16f);
    float settings[]={.44f*r,.16f*r,r,0,0,0,0,1,0,26,4.f/3,.02f,120};
    float town[]={0,5.4f,7.2f,0,0,0,0,1,0,53.54f,4.f/3,.1f,60};
    float *matrix=(float*)world->data;
    dnd_model_identity(matrix);

    // A reference without the test palette stays on Original.
    int has_second=dnd_model_tint(token,2)==0;
    for(unsigned frame=0;;frame++){
        unsigned viewIndex=(frame/120)%(has_second?4:2);
        int game=has_second?(viewIndex>=2):viewIndex;
        int slot=has_second && viewIndex%2 ? 2 : 0;
        if(frame%120==0){
            float factor=game?1.8f/h:scale;
            for(int k=0;k<3;k++){
                matrix[5*k]=factor;
                matrix[12+k]=-(game&&k==1?lo[k]:(hi[k]+lo[k])*.5f)*factor;
            }
            memcpy(camera->data,game?town:settings,sizeof settings);
            CHECK(dnd_model_camera(camera,view,projection));
        }
        CHECK(dnd_model_tint(token,slot));
        CHECK(dnd_device_begin(85/255.f,85/255.f,98/255.f,1));
        CHECK(dnd_model_frame_begin(view,projection));
        CHECK(dnd_model_draw(token,world));
        CHECK(dnd_model_frame_end());
        CHECK(dnd_device_end());
        if(frame%120==6)SYS_Report("TEXEL FRAME %d %d\n",game,slot);
    }
}
int dnd_async_app_wait_begin(void){return 0;}
void dnd_async_app_wait_end(int context) {}
void dnd_debug_heartbeat_tick(uint64_t now,int net,int link){}
void dnd_console_render(void){}
void dnd_fs_close(int handle) {}
bool dnd_aram_memory_usage(uint32_t *used,uint32_t *total){return false;}
int dnd_np_link(void){return 0;}
int dnd_np_snapshot(uint32_t *ip,uint32_t *mask,uint32_t *gateway,int *dhcp){return 0;}
