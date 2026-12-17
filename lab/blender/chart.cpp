// LP pixel centers for texture painting, not the ray bake (Blender does that).
#include <algorithm>
#include <cmath>
#include <cstdint>
extern "C" int raster(int side,int count,const float *xy,const float *depth,int *face,float *weight){
    int overlap=0;
    for(int i=0;i<count;i++){
        auto p=xy+i*6;
        int x0=std::max(0,(int)std::floor(std::min({p[0],p[2],p[4]})));
        int y0=std::max(0,(int)std::floor(std::min({p[1],p[3],p[5]})));
        int x1=std::min(side,(int)std::ceil(std::max({p[0],p[2],p[4]})));
        int y1=std::min(side,(int)std::ceil(std::max({p[1],p[3],p[5]})));
        double u=p[2]-p[0],v=p[3]-p[1],s=p[4]-p[0],t=p[5]-p[1];
        double det=u*t-s*v;
        if(std::abs(det)<1.e-10)continue;
        for(int y=y0;y<y1;y++) for(int x=x0;x<x1;x++){
            double dx=x+.5-p[0],dy=y+.5-p[1];
            double b=(dx*t-s*dy)/det,c=(u*dy-dx*v)/det,a=1-b-c;
            if(std::min({a,b,c}) < -1e-7)continue;
            int j=y*side+x;
            auto w=weight+3*j;
            if(face[j]>=0){
                if(std::min({a,b,c})>1e-5&&std::min({w[0],w[1],w[2]})>1e-5)overlap++;
                if(depth){
                    auto old=depth+3*face[j],now=depth+3*i;
                    if(old[0]*w[0]+old[1]*w[1]+old[2]*w[2]>=now[0]*a+now[1]*b+now[2]*c)continue;
                }
            }
            face[j]=i;w[0]=a;w[1]=b;w[2]=c;
        }
    }
    return overlap;
}
