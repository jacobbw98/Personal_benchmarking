// shape.h — the shape catalog: 5 traditional 3-D objects + 10 higher-dimensional ones.
#pragma once
#include <string>
#include <vector>
#include "nd.h"

struct Shape {
    std::string name;
    std::string note;          // one-line construction / trivia shown in the HUD
    int dim = 3;               // 3, 4 or 5
    bool convex = true;        // convex => hyperplane slice fill via convex hull is exact
    std::vector<V> verts;
    std::vector<std::pair<int,int>> edges;
};

// All 15 shapes. Index order is the on-screen order (1..9,0 then cycle).
std::vector<Shape> buildShapes();

// Sanity checks used by --selftest (returns "" on success, else first failure).
std::string selfTestShapes();