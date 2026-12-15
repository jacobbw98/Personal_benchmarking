// slicing.h — cross-sections through the extra dimension.
#pragma once
#include "shapes.h"
#include <vector>

struct SliceResult {
    std::vector<Vec3> pts;                       // slice vertices (3D)
    std::vector<std::pair<int,int>> outline;     // true cross-section segments
    std::vector<Tri> tris;                       // fill (hull / analytic)
    bool empty = true;
    double measure = 0;                          // volume if filled 3D, else area
};

SliceResult sliceShape(const Shape& s, double w);

// Volume/area of the slice at w (for the live chart). 0 when empty.
double sliceMeasure(const Shape& s, double w);
