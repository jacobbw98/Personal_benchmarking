// hull.h — small robust 3D convex hull (incremental face-list algorithm).
// Used for: polytope slices, convex-body silhouettes, shadow fills.
#pragma once
#include "nd.h"
#include <vector>

struct HullFace {
    std::vector<int> verts;   // vertex indices, CCW seen from outside
};

struct HullResult {
    std::vector<Vec3> pts;    // hull vertices (subset or all of input, deduped)
    std::vector<HullFace> faces;
    double volume = 0;        // enclosed volume (0 if degenerate)
    double area = 0;          // total surface area
};

// Computes the convex hull of `pts`. Points that are strictly inside or on a
// face are dropped from the hull vertex list. Degenerate inputs (all coplanar)
// return an empty hull.
HullResult convexHull3D(const std::vector<Vec3>& pts);

// Volume + area of a triangle soup (indices into pts).
double meshVolumeArea(const std::vector<Vec3>& pts, const std::vector<Tri>& tris,
                      double& area);
