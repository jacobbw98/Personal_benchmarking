// raster.h — tiny software rasterizer for headless frame rendering.
#pragma once
#include "nd.h"
#include <string>
#include <vector>

struct RGB { unsigned char r, g, b; };

struct FB {
    int w = 0, h = 0;
    std::vector<RGB> px;
    std::vector<float> zbuf;
};

FB  fbMake(int w, int h);
void fbClear(FB& f, RGB c);
// Points are in camera space: +x right, +y up, +z toward viewer.
void fbTri(FB& f, const Vec3& a, const Vec3& b, const Vec3& c, RGB col);
void fbLine(FB& f, const Vec3& a, const Vec3& b, RGB col);
bool fbWritePPM(const std::string& path, const FB& f);
