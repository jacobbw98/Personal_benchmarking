// render.h — truecolor ANSI character-grid framebuffer + drawing primitives.
#pragma once
#include <string>
#include <vector>
#include <cstdint>
#include "slice.h"

struct Frame {
    int cols=0, rows=0;
    std::vector<char> ch;
    std::vector<uint32_t> fg;   // 0xRRGGBB
    std::vector<uint32_t> bg;

    void resize(int c, int r){ cols=c; rows=r; ch.assign((size_t)c*r,' '); fg.assign((size_t)c*r,0); bg.assign((size_t)c*r,0); }
    void clear(){ std::fill(ch.begin(),ch.end(),' '); std::fill(bg.begin(),bg.end(),0u); }
    void put(int x,int y,char c,uint32_t f){ if(x<0||y<0||x>=cols||y>=rows)return; size_t i=(size_t)y*cols+x; ch[i]=c; fg[i]=f; }
    void putBG(int x,int y,char c,uint32_t f,uint32_t b){ if(x<0||y<0||x>=cols||y>=rows)return; size_t i=(size_t)y*cols+x; ch[i]=c; fg[i]=f; bg[i]=b; }
    void line(int x0,int y0,int x1,int y1,char c,uint32_t f);
    void fillPoly(const std::vector<P2>& pts,char fc,uint32_t ff,uint32_t fb);
    void text(int x,int y,const std::string& s,uint32_t f);
    std::string toANSI() const;
};

// Shading ramps: t in [0,1] (0 = far/cool, 1 = near/warm).
char     rampChar(double t);
uint32_t rampColor(double t);