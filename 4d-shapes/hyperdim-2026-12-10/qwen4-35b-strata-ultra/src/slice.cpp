// slice.cpp — edge/hyperplane intersection + convex hull.
#include "slice.h"
#include <algorithm>
#include <cmath>

std::vector<V> sliceEdges(const std::vector<V>& verts,
                          const std::vector<std::pair<int,int>>& edges,
                          int axis, double t) {
    std::vector<V> out;
    for (auto& e : edges) {
        const V& a = verts[e.first];
        const V& b = verts[e.second];
        double da = a[axis] - t, db = b[axis] - t;
        if (std::abs(da) < 1e-12) { out.push_back(a); continue; }   // vertex on plane
        if (da * db < 0) {                                          // edge crosses plane
            double s = da / (da - db);
            out.push_back(lerp(a, b, s));
        }
    }
    return out;
}

static double cross(const P2& O, const P2& A, const P2& B) {
    return (A.x-O.x)*(B.y-O.y) - (A.y-O.y)*(B.x-O.x);
}

std::vector<P2> convexHull2D(std::vector<P2> pts) {
    if (pts.size() < 3) return pts;
    std::sort(pts.begin(), pts.end(), [](const P2&a, const P2&b){
        return a.x < b.x || (a.x == b.x && a.y < b.y);
    });
    // remove duplicates
    pts.erase(std::unique(pts.begin(), pts.end(), [](const P2&a, const P2&b){
        return std::abs(a.x-b.x)<1e-12 && std::abs(a.y-b.y)<1e-12;
    }), pts.end());
    int n = (int)pts.size();
    if (n < 3) return pts;
    std::vector<P2> h; h.reserve(2*n);
    for (int i=0;i<n;++i) {
        while (h.size()>=2 && cross(h[h.size()-2], h[h.size()-1], pts[i]) <= 1e-12) h.pop_back();
        h.push_back(pts[i]);
    }
    int lower = (int)h.size() + 1;
    for (int i=n-2;i>=0;--i) {
        while ((int)h.size()>=lower && cross(h[h.size()-2], h[h.size()-1], pts[i]) <= 1e-12) h.pop_back();
        h.push_back(pts[i]);
    }
    h.pop_back();
    return h;
}

double polygonArea(const std::vector<P2>& poly) {
    double s = 0;
    int n = (int)poly.size();
    for (int i=0;i<n;++i) {
        const P2& a = poly[i];
        const P2& b = poly[(i+1)%n];
        s += a.x*b.y - b.x*a.y;
    }
    return std::abs(s) * 0.5;
}

double polygonPerimeter(const std::vector<P2>& poly) {
    double s = 0;
    int n = (int)poly.size();
    for (int i=0;i<n;++i) {
        const P2& a = poly[i];
        const P2& b = poly[(i+1)%n];
        s += std::hypot(b.x-a.x, b.y-a.y);
    }
    return s;
}