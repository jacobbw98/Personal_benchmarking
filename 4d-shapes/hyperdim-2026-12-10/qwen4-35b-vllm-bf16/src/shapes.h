// shapes.h — the shape library: 5 traditional 3D shapes + 10 higher-dim.
#pragma once
#include "nd.h"
#include <string>
#include <vector>
#include <functional>

enum class ShapeKind {
    SolidMesh3,   // traditional 3D triangle mesh (cube, sphere, torus, ...)
    ConvexPoly,   // convex polytope given by vertices; edges = min-distance pairs
    ParamMesh,    // parametric surface mesh living in 4D (glome, torus, ...)
    Curve,        // 1D curve in 4D (hyperhelix)
};

struct Shape {
    std::string name;
    std::string caption;      // shown in guided-tour mode
    int dim = 3;              // 3, 4 or 5
    ShapeKind kind = ShapeKind::SolidMesh3;
    bool convex = false;      // slice & silhouette via convex hull
    bool hasExtraDim = false; // slider actually moves through an extra dimension

    // geometry (verts hold up to 5 coords; unused entries are 0)
    std::vector<std::array<double,5>> verts;
    std::vector<Edge> edges;              // wireframe
    std::vector<Tri> tris;                // surface triangles (mesh kinds)
    int sliceAxis = 3;                    // axis the slider moves/slices along

    // analytic slice generator for special shapes (fills `out`); returns false
    // when the slice is empty. out.verts are 3D points already in the slice
    // hyperplane's local frame (x,y,z of the remaining axes).
    std::function<bool(double, std::vector<Vec3>&, std::vector<Edge>&, std::vector<Tri>&)> analytic;
    double sliceHalfExtent = 1.0;         // slider range is [-E, E]
};

std::vector<Shape> buildShapes();
const Shape& shapeAt(const std::vector<Shape>& shapes, int i);
