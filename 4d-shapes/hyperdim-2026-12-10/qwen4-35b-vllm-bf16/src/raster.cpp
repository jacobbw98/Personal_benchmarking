// raster.cpp — z-buffered software rasterizer + PPM writer.
#include "raster.h"
#include <cstdio>
#include <cmath>

FB fbMake(int w, int h) {
    FB f; f.w = w; f.h = h;
    f.px.assign((size_t)w * h, RGB{0,0,0});
    f.zbuf.assign((size_t)w * h, 1e30f);
    return f;
}

void fbClear(FB& f, RGB c) {
    for (auto& p : f.px) p = c;
    for (auto& z : f.zbuf) z = 1e30f;
}

static inline void putPx(FB& f, int x, int y, float z, RGB col) {
    if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
    size_t i = (size_t)y * f.w + x;
    if (z < f.zbuf[i]) { f.zbuf[i] = z; f.px[i] = col; }
}

void fbTri(FB& f, const Vec3& a, const Vec3& b, const Vec3& c, RGB col) {
    float minX =  (float)std::floor(std::min({a[0],b[0],c[0]}));
    float maxX =  (float)std::ceil (std::max({a[0],b[0],c[0]}));
    float minY =  (float)std::floor(std::min({a[1],b[1],c[1]}));
    float maxY =  (float)std::ceil (std::max({a[1],b[1],c[1]}));
    int x0 = std::max(0, (int)minX), x1 = std::min(f.w-1, (int)maxX);
    int y0 = std::max(0, (int)minY), y1 = std::min(f.h-1, (int)maxY);
    float area = (b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1]);
    if (std::fabs(area) < 1e-12f) return;
    for (int y = y0; y <= y1; y++) {
        for (int x = x0; x <= x1; x++) {
            float px = x + 0.5f, py = y + 0.5f;
            float w0 = ((b[0]-px)*(c[1]-py) - (c[0]-px)*(b[1]-py)) / area;
            float w1 = ((c[0]-px)*(a[1]-py) - (a[0]-px)*(c[1]-py)) / area;
            float w2 = 1.0f - w0 - w1;
            if (w0 >= -1e-6f && w1 >= -1e-6f && w2 >= -1e-6f) {
                float z = w0*a[2] + w1*b[2] + w2*c[2];
                putPx(f, x, y, z, col);
            }
        }
    }
}

void fbLine(FB& f, const Vec3& a, const Vec3& b, RGB col) {
    float dx = b[0]-a[0], dy = b[1]-a[1];
    int steps = (int)std::ceil(std::max(std::fabs(dx), std::fabs(dy))) + 1;
    if (steps < 1) steps = 1;
    for (int i = 0; i <= steps; i++) {
        float t = (float)i / steps;
        float x = a[0] + dx*t, y = a[1] + dy*t, z = a[2] + (b[2]-a[2])*t;
        putPx(f, (int)std::lround(x), (int)std::lround(y), z - 0.001f, col);
    }
}

bool fbWritePPM(const std::string& path, const FB& f) {
    FILE* fp = fopen(path.c_str(), "wb");
    if (!fp) return false;
    fprintf(fp, "P6\n%d %d\n255\n", f.w, f.h);
    for (auto& p : f.px) fputc(p.r, fp), fputc(p.g, fp), fputc(p.b, fp);
    fclose(fp);
    return true;
}
