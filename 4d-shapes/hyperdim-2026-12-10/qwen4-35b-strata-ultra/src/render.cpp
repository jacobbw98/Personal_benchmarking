// render.cpp — framebuffer implementation.
#include "render.h"
#include <algorithm>
#include <cmath>
#include <cstdio>

char rampChar(double t){
    static const char* r = ".'`^:;-~+=*#%@";
    if (t<0) t=0;
    if (t>1) t=1;
    return r[(int)(t*(sizeof(r)-2))];
}

uint32_t rampColor(double t){
    if (t<0) t=0;
    if (t>1) t=1;
    // cool (deep blue) -> cyan -> white -> amber -> hot red
    struct Stop { double t; int r,g,b; };
    Stop stops[] = {
        {0.00,  20,  20,  90},
        {0.30,  30, 120, 200},
        {0.55, 220, 230, 240},
        {0.78, 250, 190,  70},
        {1.00, 255,  70,  40},
    };
    for (int i=1;i<5;++i) if (t<=stops[i].t){
        double f=(t-stops[i-1].t)/(stops[i].t-stops[i-1].t);
        auto L=[f](int a,int b){ return (int)(a+(b-a)*f); };
        return ((uint32_t)L(stops[i-1].r,stops[i].r)<<16)|((uint32_t)L(stops[i-1].g,stops[i].g)<<8)|(uint32_t)L(stops[i-1].b,stops[i].b);
    }
    return 0xffffffu;
}

void Frame::line(int x0,int y0,int x1,int y1,char c,uint32_t f){
    // Work in a virtual grid with doubled horizontal resolution so that shallow
    // lines stay contiguous across tall character cells.
    int vx0=x0*2, vy0=y0, vx1=x1*2, vy1=y1;
    int dx=std::abs(vx1-vx0), dy=std::abs(vy1-vy0);
    int sx=vx0<vx1?1:-1, sy=vy0<vy1?1:-1;
    int err=dx-dy;
    int vx=vx0, vy=vy0;
    while (true){
        put(vx/2, vy, c, f);
        if (vx==vx1 && vy==vy1) break;
        int e2=2*err;
        if (e2>-dy){ err-=dy; vx+=sx; }
        if (e2< dx){ err+=dx; vy+=sy; }
    }
}

void Frame::fillPoly(const std::vector<P2>& pts,char fc,uint32_t ff,uint32_t fb){
    int n=(int)pts.size();
    if (n<3) return;
    double ymin=1e300, ymax=-1e300;
    for (auto&p:pts){ ymin=std::min(ymin,p.y); ymax=std::max(ymax,p.y); }
    int y0=(int)std::floor(ymin), y1=(int)std::ceil(ymax);
    std::vector<double> xs;
    for (int y=y0;y<=y1;++y){
        double yc=y+0.5;
        xs.clear();
        for (int i=0;i<n;++i){
            const P2& a=pts[i]; const P2& b=pts[(i+1)%n];
            if ((a.y<=yc && b.y>yc) || (b.y<=yc && a.y>yc)){
                double t=(yc-a.y)/(b.y-a.y);
                xs.push_back(a.x+(b.x-a.x)*t);
            }
        }
        std::sort(xs.begin(),xs.end());
        for (size_t k=0;k+1<xs.size();k+=2){
            int xa=(int)std::ceil(xs[k]), xb=(int)std::floor(xs[k+1]);
            for (int x=xa;x<=xb;++x) putBG(x,y,fc,ff,fb);
        }
    }
}

void Frame::text(int x,int y,const std::string& s,uint32_t f){
    for (size_t i=0;i<s.size();++i) put(x+(int)i,y,s[i],f);
}

std::string Frame::toANSI() const {
    std::string out;
    out.reserve((size_t)cols*rows*4 + 64);
    out += "\x1b[H";                 // cursor home (full redraw)
    uint32_t curFg=0xFFFFFFFFu, curBg=0xFFFFFFFFu;
    for (int y=0;y<rows;++y){
        if (y) out += "\r\n";
        for (int x=0;x<cols;++x){
            size_t i=(size_t)y*cols+x;
            if (fg[i]!=curFg || bg[i]!=curBg){
                char buf[48];
                int n=std::snprintf(buf,sizeof buf,"\x1b[38;2;%d;%d;%dm\x1b[48;2;%d;%d;%dm",
                    (int)((fg[i]>>16)&255),(int)((fg[i]>>8)&255),(int)(fg[i]&255),
                    (int)((bg[i]>>16)&255),(int)((bg[i]>>8)&255),(int)(bg[i]&255));
                out.append(buf,n);
                curFg=fg[i]; curBg=bg[i];
            }
            out += ch[i];
        }
        out += "\x1b[0K";            // clear to end of line
    }
    out += "\x1b[0m";
    return out;
}