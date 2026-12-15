// slice.h — hyperplane cross-sections and 2-D convex hull.
#pragma once
#include <vector>
#include "nd.h"

// A point on screen plus a depth value used for shading.
struct P2 { double x, y, depth; };

// Intersect every edge of `verts` with the hyperplane coord[axis] == t.
// Returns the intersection points (full N-D coords, with coord[axis]==t).
std::vector<V> sliceEdges(const std::vector<V>& verts,
                          const std::vector<std::pair<int,int>>& edges,
                          int axis, double t);

// Andrew's monotone-chain convex hull of 2-D points (CCW, no duplicate/collinear runs).
std::vector<P2> convexHull2D(std::vector<P2> pts);

// Shoelace area and perimeter of a closed polygon.
double polygonArea(const std::vector<P2>& poly);
double polygonPerimeter(const std::vector<P2>& poly);