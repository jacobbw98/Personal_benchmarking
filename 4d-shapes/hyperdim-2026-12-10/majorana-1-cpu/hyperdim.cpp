// hyperdim — a 4D object viewer in the terminal.
// 5 traditional 3D shapes + 10 4D shapes; a slider sweeps the slice plane
// through the extra dimension and a cross-section contour is drawn live.
//
// Build:  g++ -O2 -o hyperdim hyperdim.cpp -lm
// Run:    ./hyperdim            (interactive)
//         ./hyperdim --frames 20  (render 20 frames to stdout, then exit)
//         ./hyperdim --dump      (render one frame, then exit)
//         ./hyperdim --demo      (auto-demo from the start)

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>
#include <math.h>
#include <termios.h>
#include <unistd.h>
#include <vector>
#include <map>
#include <set>
#include <algorithm>
#include <time.h>
#include <fcntl.h>
#include <utility>

struct P4 { double x, y, z, w; };
static double dist4(P4 a, P4 b) {
    double dx=a.x-b.x, dy=a.y-b.y, dz=a.z-b.z, dw=a.w-b.w;
    return sqrt(dx*dx+dy*dy+dz*dz+dw*dw);
}

struct Shape {
    std::string name, desc;
    std::vector<P4> verts;
    std::vector<std::pair<int,int>> edges;
    bool flat3d; // traditional 3D shapes live at w=0
};

static const double PHI = (1.0 + sqrt(5.0)) / 2.0;

// ---------- edge-by-min-distance helper ----------
static void addEdgesByMinDistance(Shape &s, double tol) {
    std::vector<double> d;
    for (int i=0;i<(int)s.verts.size();i++)
        for (int j=i+1;j<(int)s.verts.size();j++) {
            double dd = dist4(s.verts[i], s.verts[j]);
            if (dd > 1e-9) d.push_back(dd);
        }
    if (d.empty()) return;
    double minD = d[0];
    for (double dd : d) if (dd < minD) minD = dd;
    std::vector<std::pair<int,int>> edges;
    for (int i=0;i<(int)s.verts.size();i++)
        for (int j=i+1;j<(int)s.verts.size();j++) {
            double dd = dist4(s.verts[i], s.verts[j]);
            if (dd > 1e-9 && dd <= minD * (1.0 + tol)) edges.push_back({i,j});
        }
    s.edges = edges;
}

static void pushVertex(Shape &s, double x, double y, double z, double w) {
    s.verts.push_back({x,y,z,w});
}

// ---------- permutation helpers ----------
static void permRecurse(const std::vector<int> &remaining, const std::vector<int> &cur,
                        std::vector<std::vector<int>> &res) {
    if (cur.size() == 4) { res.push_back(cur); return; }
    for (int k = 0; k < (int)remaining.size(); k++) {
        std::vector<int> nrem = remaining; nrem.erase(nrem.begin()+k);
        std::vector<int> ncur = cur; ncur.push_back(remaining[k]);
        permRecurse(nrem, ncur, res);
    }
}
static int parity(const std::vector<int> &p) {
    int c = 0;
    for (int i=0;i<4;i++) for (int j=i+1;j<4;j++) if (p[i] > p[j]) c++;
    return c % 2;
}

// ---------- 3D traditional shapes (embedded at w=0) ----------
static Shape tetrahedron() {
    Shape s; s.name="Tetrahedron"; s.desc="Regular 3-simplex"; s.flat3d=true;
    pushVertex(s, 1, 1, 1, 0); pushVertex(s, 1,-1,-1, 0);
    pushVertex(s,-1, 1,-1, 0); pushVertex(s,-1,-1, 1, 0);
    addEdgesByMinDistance(s, 0.02);
    return s;
}
static Shape cube() {
    Shape s; s.name="Cube"; s.desc="Regular hexahedron"; s.flat3d=true;
    for (int i=0;i<8;i++)
        pushVertex(s, (i&1)?1:-1, (i&2)?1:-1, (i&4)?1:-1, 0);
    addEdgesByMinDistance(s, 0.02);
    return s;
}
static Shape octahedron() {
    Shape s; s.name="Octahedron"; s.desc="Regular octahedron"; s.flat3d=true;
    pushVertex(s, 1,0,0,0); pushVertex(s,-1,0,0,0); pushVertex(s,0,1,0,0);
    pushVertex(s,0,-1,0,0); pushVertex(s,0,0,1,0); pushVertex(s,0,0,-1,0);
    addEdgesByMinDistance(s, 0.02);
    return s;
}
static Shape icosahedron() {
    Shape s; s.name="Icosahedron"; s.desc="Regular icosahedron"; s.flat3d=true;
    double f = PHI;
    pushVertex(s, 0, 1, f, 0); pushVertex(s, 0, 1,-f, 0); pushVertex(s, 0,-1, f, 0); pushVertex(s, 0,-1,-f, 0);
    pushVertex(s, 1, f, 0, 0); pushVertex(s, 1,-f, 0, 0); pushVertex(s,-1, f, 0, 0); pushVertex(s,-1,-f, 0, 0);
    pushVertex(s, f, 0, 1, 0); pushVertex(s, f, 0,-1, 0); pushVertex(s,-f, 0, 1, 0); pushVertex(s,-f, 0,-1, 0);
    addEdgesByMinDistance(s, 0.02);
    return s;
}
static Shape dodecahedron() {
    Shape s; s.name="Dodecahedron"; s.desc="Regular dodecahedron"; s.flat3d=true;
    double f = PHI, g = 1.0/PHI;
    pushVertex(s, 1, 1, 1, 0); pushVertex(s, 1, 1,-1, 0); pushVertex(s, 1,-1, 1, 0); pushVertex(s, 1,-1,-1, 0);
    pushVertex(s,-1, 1, 1, 0); pushVertex(s,-1, 1,-1, 0); pushVertex(s,-1,-1, 1, 0); pushVertex(s,-1,-1,-1, 0);
    pushVertex(s, 0, g, f, 0); pushVertex(s, 0, g,-f, 0); pushVertex(s, 0,-g, f, 0); pushVertex(s, 0,-g,-f, 0);
    pushVertex(s, g, f, 0, 0); pushVertex(s, g,-f, 0, 0); pushVertex(s,-g, f, 0, 0); pushVertex(s,-g,-f, 0, 0);
    pushVertex(s, f, 0, g, 0); pushVertex(s, f, 0,-g, 0); pushVertex(s,-f, 0, g, 0); pushVertex(s,-f, 0,-g, 0);
    addEdgesByMinDistance(s, 0.02);
    return s;
}

// ---------- 4D shapes ----------
static Shape tesseract() {
    Shape s; s.name="Tesseract (8-cell)"; s.desc="4D hypercube";
    for (int i=0;i<16;i++)
        pushVertex(s, (i&1)?1:-1, (i&2)?1:-1, (i&4)?1:-1, (i&8)?1:-1);
    for (int i=0;i<16;i++)
        for (int j=i+1;j<16;j++) {
            int diff = 0;
            if (s.verts[i].x != s.verts[j].x) diff++;
            if (s.verts[i].y != s.verts[j].y) diff++;
            if (s.verts[i].z != s.verts[j].z) diff++;
            if (s.verts[i].w != s.verts[j].w) diff++;
            if (diff == 1) s.edges.push_back({i,j});
        }
    return s;
}
static Shape simplex5() {
    Shape s; s.name="5-cell (hypertetrahedron)"; s.desc="4D simplex";
    // regular 4-simplex: pairwise-equal distances, centroid at origin
    double a = 4.0 - sqrt(5.0), b = -1.0, c = sqrt(5.0) - 1.0;
    pushVertex(s, a, b, b, b);
    pushVertex(s, b, a, b, b);
    pushVertex(s, b, b, a, b);
    pushVertex(s, b, b, b, a);
    pushVertex(s, c, c, c, c);
    for (int i=0;i<5;i++) for (int j=i+1;j<5;j++) s.edges.push_back({i,j});
    return s;
}
static Shape crosspoly16() {
    Shape s; s.name="16-cell (cross-polytope)"; s.desc="4D cross-polytope";
    for (int i=0;i<4;i++) {
        double v[4] = {0,0,0,0}; v[i] = 1;
        pushVertex(s, v[0],v[1],v[2],v[3]);
        double m[4] = {0,0,0,0}; m[i] = -1;
        pushVertex(s, m[0],m[1],m[2],m[3]);
    }
    for (int i=0;i<8;i++)
        for (int j=i+1;j<8;j++) {
            if (dist4(s.verts[i], s.verts[j]) > 1.99) continue; // antipodal
            s.edges.push_back({i,j});
        }
    return s;
}
static Shape icositetrachoron() {
    Shape s; s.name="24-cell (icositetrachoron)"; s.desc="Self-dual 4D polytope";
    for (int i=0;i<4;i++) for (int j=i+1;j<4;j++)
        for (int sa=0;sa<2;sa++) for (int sb=0;sb<2;sb++) {
            double out[4] = {0,0,0,0};
            out[i] = sa? -1:1; out[j] = sb? -1:1;
            pushVertex(s, out[0],out[1],out[2],out[3]);
        }
    addEdgesByMinDistance(s, 0.05);
    return s;
}

// even-permutation vertex sets for the 600-cell / 120-cell
static std::vector<std::vector<int>> evenPermutations() {
    std::vector<int> base = {0,1,2,3};
    std::vector<std::vector<int>> all;
    std::vector<int> path = {};
    permRecurse(base, path, all);
    std::vector<std::vector<int>> even;
    for (int i=0;i<(int)all.size();i++) if (parity(all[i]) == 0) even.push_back(all[i]);
    return even;
}

static Shape hexacosichoron() {
    Shape s; s.name="600-cell (hexacosichoron)"; s.desc="Regular 4D polytope, 600 tetrahedra";
    double f = PHI, fi = 1.0/PHI;
    std::vector<std::vector<int>> even = evenPermutations();
    std::set<std::string> seen;
    auto push = [&](double x, double y, double z, double w) {
        std::string key = std::to_string(int(round(x*1000))) + "," + std::to_string(int(round(y*1000))) + "," + std::to_string(int(round(z*1000))) + "," + std::to_string(int(round(w*1000)));
        if (seen.find(key) != seen.end()) return;
        seen.insert(key);
        pushVertex(s, x,y,z,w);
    };
    // set 1: 96 even permutations of (±φ,±1,±φ⁻¹,0)
    for (int pi=0;pi<(int)even.size();pi++) {
        for (int sgn=0;sgn<8;sgn++) {
            double out[4] = {0,0,0,0};
            out[even[pi][0]] = f  * ((sgn&1)? -1:1);
            out[even[pi][1]] = 1.0 * ((sgn&2)? -1:1);
            out[even[pi][2]] = fi * ((sgn&4)? -1:1);
            out[even[pi][3]] = 0;
            push(out[0],out[1],out[2],out[3]);
        }
    }
    // set 2: 8 permutations of (±2,0,0,0)
    for (int p=0;p<4;p++) for (int sgn=0;sgn<2;sgn++) {
        double out[4] = {0,0,0,0}; out[p] = sgn? -2:2;
        push(out[0],out[1],out[2],out[3]);
    }
    // set 3: 16 permutations of (±1,±1,±1,±1)
    for (int sgn=0;sgn<16;sgn++) {
        double out[4] = { (sgn&1)?-1.0:1.0, (sgn&2)?-1.0:1.0, (sgn&4)?-1.0:1.0, (sgn&8)?-1.0:1.0 };
        push(out[0],out[1],out[2],out[3]);
    }
    addEdgesByMinDistance(s, 0.02);
    return s;
}
static Shape hecatonicosachoron() {
    Shape s; s.name="120-cell (hecatonicosachoron)"; s.desc="Regular 4D polytope, 120 dodecahedra";
    double f = PHI, fi = 1.0/PHI, f2 = PHI*PHI, fi2 = 1.0/(PHI*PHI), sq5 = sqrt(5.0);
    std::vector<std::vector<int>> even = evenPermutations();
    std::set<std::string> seen;
    auto push = [&](double x, double y, double z, double w) {
        std::string key = std::to_string(int(round(x*1000))) + "," + std::to_string(int(round(y*1000))) + "," + std::to_string(int(round(z*1000))) + "," + std::to_string(int(round(w*1000)));
        if (seen.find(key) != seen.end()) return;
        seen.insert(key);
        pushVertex(s, x,y,z,w);
    };
    // 1. 24 vectors: 2(±1,±1,0,0) and all permutations
    for (int i=0;i<4;i++) for (int j=i+1;j<4;j++)
        for (int sa=0;sa<2;sa++) for (int sb=0;sb<2;sb++) {
            double out[4] = {0,0,0,0};
            out[i] = 2.0 * (sa? -1:1); out[j] = 2.0 * (sb? -1:1);
            push(out[0],out[1],out[2],out[3]);
        }
    // 2. 64: (±√5,±1,±1,±1) and all permutations
    for (int i=0;i<4;i++) for (int sgn=0;sgn<16;sgn++) {
        double out[4] = {0,0,0,0};
        out[i] = sq5 * ((sgn&1)? -1:1);
        int bit = 1;
        for (int p=0;p<4;p++) {
            if (p == i) continue;
            out[p] = (sgn & (1<<bit))? -1:1; bit++;
        }
        push(out[0],out[1],out[2],out[3]);
    }
    // 3. 64: (±φ⁻²,±φ,±φ,±φ) and all permutations
    for (int i=0;i<4;i++) for (int sgn=0;sgn<16;sgn++) {
        double out[4] = {0,0,0,0};
        out[i] = fi2 * ((sgn&1)? -1:1);
        int bit = 1;
        for (int p=0;p<4;p++) {
            if (p == i) continue;
            out[p] = f * ((sgn & (1<<bit))? -1:1); bit++;
        }
        push(out[0],out[1],out[2],out[3]);
    }
    // 4. 64: (±φ²,±φ⁻¹,±φ⁻¹,±φ⁻¹) and all permutations
    for (int i=0;i<4;i++) for (int sgn=0;sgn<16;sgn++) {
        double out[4] = {0,0,0,0};
        out[i] = f2 * ((sgn&1)? -1:1);
        int bit = 1;
        for (int p=0;p<4;p++) {
            if (p == i) continue;
            out[p] = fi * ((sgn & (1<<bit))? -1:1); bit++;
        }
        push(out[0],out[1],out[2],out[3]);
    }
    // 5. 96: even permutations of (±φ²,±φ⁻²,±1,0)
    for (int pi=0;pi<(int)even.size();pi++)
        for (int sgn=0;sgn<8;sgn++) {
            double out[4] = {0,0,0,0};
            out[even[pi][0]] = f2  * ((sgn&1)? -1:1);
            out[even[pi][1]] = fi2 * ((sgn&2)? -1:1);
            out[even[pi][2]] = 1.0 * ((sgn&4)? -1:1);
            push(out[0],out[1],out[2],out[3]);
        }
    // 6. 96: even permutations of (±√5,±φ⁻¹,±φ,0)
    for (int pi=0;pi<(int)even.size();pi++)
        for (int sgn=0;sgn<8;sgn++) {
            double out[4] = {0,0,0,0};
            out[even[pi][0]] = sq5 * ((sgn&1)? -1:1);
            out[even[pi][1]] = fi  * ((sgn&2)? -1:1);
            out[even[pi][2]] = f   * ((sgn&4)? -1:1);
            push(out[0],out[1],out[2],out[3]);
        }
    // 7. 192: even permutations of (±2,±1,±φ,±φ⁻¹)
    for (int pi=0;pi<(int)even.size();pi++)
        for (int sgn=0;sgn<16;sgn++) {
            double out[4] = {0,0,0,0};
            out[even[pi][0]] = 2.0 * ((sgn&1)? -1:1);
            out[even[pi][1]] = 1.0 * ((sgn&2)? -1:1);
            out[even[pi][2]] = f   * ((sgn&4)? -1:1);
            out[even[pi][3]] = fi  * ((sgn&8)? -1:1);
            push(out[0],out[1],out[2],out[3]);
        }
    addEdgesByMinDistance(s, 0.02);
    return s;
}

static Shape hypersphere() {
    Shape s; s.name="Hypersphere (4-ball)"; s.desc="Unit 4-sphere";
    int A = 8, B = 12, C = 12;
    for (int a=0;a<=A;a++) for (int b=0;b<B;b++) for (int c=0;c<C;c++) {
        double pa = (a/(double)A) * (M_PI/2.0);
        double pb = (b/(double)B) * (2*M_PI);
        double pc = (c/(double)C) * (2*M_PI);
        pushVertex(s, cos(pa)*cos(pb), cos(pa)*sin(pb), sin(pa)*cos(pc), sin(pa)*sin(pc));
    }
    auto idx = [&](int a,int b,int c) { return a*B*C + b*C + c; };
    for (int a=0;a<=A;a++) for (int b=0;b<B;b++) for (int c=0;c<C;c++) {
        int i = idx(a,b,c);
        if (a < A) s.edges.push_back({i, idx(a+1,b,c)});
        int bm = (b+1)%B; s.edges.push_back({i, idx(a,bm,c)});
        int cm = (c+1)%C; s.edges.push_back({i, idx(a,b,cm)});
    }
    return s;
}
static Shape torus4d() {
    Shape s; s.name="4D torus"; s.desc="Product of two circles in 4-space";
    int T = 24, F = 24;
    double R = 2.2, r = 0.9;
    for (int t=0;t<T;t++) for (int f=0;f<F;f++) {
        double th = (t/(double)T) * (2*M_PI);
        double ph = (f/(double)F) * (2*M_PI);
        pushVertex(s, R*cos(th), R*sin(th), r*cos(ph), r*sin(ph));
    }
    auto idx = [&](int t,int f) { return t*F + f; };
    for (int t=0;t<T;t++) for (int f=0;f<F;f++) {
        int i = idx(t,f);
        s.edges.push_back({i, idx((t+1)%T, f)});
        s.edges.push_back({i, idx(t, (f+1)%F)});
    }
    return s;
}
static Shape hyperpyramidCube() {
    Shape s; s.name="Hyperpyramid (over cube)"; s.desc="Pyramid over the 3D cube in 4-space";
    for (int i=0;i<8;i++)
        pushVertex(s, (i&1)?1:-1, (i&2)?1:-1, (i&4)?1:-1, 0);
    pushVertex(s, 0,0,0,1.4); // apex
    for (int i=0;i<8;i++) s.edges.push_back({8, i});
    for (int i=0;i<8;i++)
        for (int j=i+1;j<8;j++) {
            int diff = 0;
            if (s.verts[i].x != s.verts[j].x) diff++;
            if (s.verts[i].y != s.verts[j].y) diff++;
            if (s.verts[i].z != s.verts[j].z) diff++;
            if (diff == 1) s.edges.push_back({i,j});
        }
    return s;
}
static Shape hyperpyramidTetra() {
    Shape s; s.name="Hyperpyramid (over tetrahedron)"; s.desc="Pyramid over the 3D tetrahedron in 4-space";
    pushVertex(s, 1, 1, 1, 0); pushVertex(s, 1,-1,-1, 0);
    pushVertex(s,-1, 1,-1, 0); pushVertex(s,-1,-1, 1, 0);
    pushVertex(s, 0,0,0,1.3); // apex
    for (int i=0;i<4;i++) s.edges.push_back({4, i});
    for (int i=0;i<4;i++) for (int j=i+1;j<4;j++) s.edges.push_back({i,j});
    return s;
}

// ---------- rotation helpers ----------
static P4 rotate4dRoll(P4 p, double ang) {
    double c = cos(ang), sn = sin(ang);
    double x = p.x*c - p.w*sn;
    double w = p.x*sn + p.w*c;
    return {x, p.y, p.z, w};
}
static P4 rotateCamera(P4 p, double yaw, double pitch) {
    double cy = cos(yaw), sy = sin(yaw);
    double cp = cos(pitch), sp = sin(pitch);
    double x = p.x*cy + p.z*sy;
    double z = -p.x*sy + p.z*cy;
    double y = p.y*cp - z*sp;
    double z2 = p.y*sp + z*cp;
    return {x, y, z2, p.w};
}

// ---------- contour computation ----------
static std::vector<P4> computeContour(const Shape &s, double slice, const std::vector<P4> &rot) {
    std::vector<P4> out;
    std::set<std::string> seen;
    for (int i=0;i<(int)s.edges.size();i++) {
        auto e = s.edges[i];
        P4 A = rot[e.first], B = rot[e.second];
        double da = A.w - slice, db = B.w - slice;
        if (fabs(da) < 1e-9 && fabs(db) < 1e-9) continue;
        double t;
        if (fabs(da) < 1e-9) t = 0;
        else if (fabs(db) < 1e-9) t = 1;
        else if (da*db < 0) t = -da/(db-da);
        else continue;
        P4 p = {A.x + t*(B.x-A.x), A.y + t*(B.y-A.y), A.z + t*(B.z-A.z), slice};
        std::string key = std::to_string(int(round(p.x*1000))) + "," + std::to_string(int(round(p.y*1000))) + "," + std::to_string(int(round(p.z*1000)));
        if (seen.find(key) != seen.end()) continue;
        seen.insert(key);
        out.push_back(p);
    }
    return out;
}

// ---------- input ----------
static bool getKey(int &ch, int &seq) {
    static bool set = false;
    if (!set) {
        int flags = fcntl(0, F_GETFL);
        fcntl(0, F_SETFL, flags | O_NONBLOCK);
        set = true;
    }
    char buf[8];
    int n = read(0, buf, 8);
    if (n <= 0) return false;
    if (n == 1) { ch = (int)buf[0]; seq = 0; return true; }
    if (buf[0] == 0x1b) {
        if (n >= 3 && buf[1] == '[' && buf[2] == 'A') { ch = 100; seq = 1; return true; }
        if (n >= 3 && buf[1] == '[' && buf[2] == 'B') { ch = 100; seq = 2; return true; }
        if (n >= 3 && buf[1] == '[' && buf[2] == 'C') { ch = 100; seq = 3; return true; }
        if (n >= 3 && buf[1] == '[' && buf[2] == 'D') { ch = 100; seq = 4; return true; }
        if (n >= 2 && buf[1] == 'O' && buf[2] == 'A') { ch = 100; seq = 1; return true; }
        if (n >= 2 && buf[1] == 'O' && buf[2] == 'B') { ch = 100; seq = 2; return true; }
        if (n >= 2 && buf[1] == 'O' && buf[2] == 'C') { ch = 100; seq = 3; return true; }
        if (n >= 2 && buf[1] == 'O' && buf[2] == 'D') { ch = 100; seq = 4; return true; }
        ch = 100; seq = -1; return true;
    }
    ch = (int)buf[0]; seq = 0; return true;
}

static void setRaw(bool on) {
    static struct termios old;
    if (on) {
        if (tcgetattr(0, &old) != 0) return;
        struct termios t = old;
        t.c_lflag &= ~(ICANON | ECHO);
        t.c_cc[VMIN] = 0; t.c_cc[VTIME] = 0;
        tcsetattr(0, TCSANOW, &t);
    } else {
        tcsetattr(0, TCSANOW, &old);
    }
}

// ---------- state ----------
struct State {
    int shape;
    double yaw, pitch, roll4d;
    double slice;
    double thickness;
    double zoom;
    int palette;
    bool autoOrbit, roll4dOn, demo, paused;
    double t;
    std::vector<P4> trail;      // previous contour (3D, post-roll)
    std::vector<P4> contour;    // this frame
    double sliceArea;
    double wMin, wMax, sliceW;
};

static const int NPAL = 3;
static const int PAL[NPAL][3] = {
    {38, 36, 35},   // neon: green edges, cyan vertices, magenta contour
    {90, 97, 91},   // mono: grey, white, red
    {94, 93, 91},   // warm: yellow, yellow, red
};

static void renderFrame(State &st, const Shape &s, const std::vector<P4> &rot);

// ---------- main ----------
int main(int argc, char *argv[]) {
    bool demo = false, dump = false, frames = -1;
    for (int i=1;i<argc;i++) {
        if (strcmp(argv[i], "--frames") == 0 && i+1 < argc) frames = atoi(argv[i+1]);
        else if (strcmp(argv[i], "--dump") == 0) dump = true;
        else if (strcmp(argv[i], "--demo") == 0) demo = true;
        else if (strcmp(argv[i], "--help") == 0) {
            printf("usage: %s [--frames N | --dump | --demo]\n", argv[0]);
            printf("  --frames N   render N frames to stdout, then exit\n");
            printf("  --dump       render one frame, then exit\n");
            printf("  --demo       enable auto-demo from the start\n");
            return 0;
        }
    }

    std::vector<Shape> shapes;
    shapes.push_back(tetrahedron());
    shapes.push_back(cube());
    shapes.push_back(octahedron());
    shapes.push_back(icosahedron());
    shapes.push_back(dodecahedron());
    shapes.push_back(tesseract());
    shapes.push_back(simplex5());
    shapes.push_back(crosspoly16());
    shapes.push_back(icositetrachoron());
    shapes.push_back(hexacosichoron());
    shapes.push_back(hecatonicosachoron());
    shapes.push_back(hypersphere());
    shapes.push_back(torus4d());
    shapes.push_back(hyperpyramidCube());
    shapes.push_back(hyperpyramidTetra());

    State st = {0, 0.6, 0.35, 0.0, 0.0, 0.55, 1.0, 1, 0, 1, demo, false, 0.0, {}, {}, 0.0, 0.0, 0.0, 0.0};
    st.roll4dOn = true;

    auto doFrame = [&]() {
        st.t += 1.0/30.0;

        // ---- input ----
        int ch, seq;
        while (getKey(ch, seq)) {
            if (ch == 100) {
                if (seq == 3) st.slice = std::min(1.0, st.slice + 0.06);
                else if (seq == 4) st.slice = std::max(-1.0, st.slice - 0.06);
                else if (seq == 1) st.pitch += 0.06;
                else if (seq == 2) st.pitch -= 0.06;
            } else if (ch == ' ') st.paused = !st.paused;
            else if (ch == 'a') st.autoOrbit = !st.autoOrbit;
            else if (ch == 'r') st.roll4dOn = !st.roll4dOn;
            else if (ch == 'd') st.demo = !st.demo;
            else if (ch == 'c') st.palette = (st.palette + 1) % NPAL;
            else if (ch == '+' || ch == '=') st.thickness = std::min(1.0, st.thickness + 0.08);
            else if (ch == '-' || ch == '_') st.thickness = std::max(0.05, st.thickness - 0.08);
            else if (ch == 'n') { st.shape = (st.shape + 1) % shapes.size(); st.trail = {}; st.contour = {}; }
            else if (ch == 'p') { st.shape = (st.shape + shapes.size() - 1) % shapes.size(); st.trail = {}; st.contour = {}; }
            else if (ch == 'z') st.zoom = std::min(2.5, st.zoom + 0.15);
            else if (ch == 'x') st.zoom = std::max(0.5, st.zoom - 0.15);
            else if (ch == 'l') { st.yaw = 0.6; st.pitch = 0.35; st.roll4d = 0; st.zoom = 1.0; }
            else if (ch == 'A') st.yaw -= 0.06;
            else if (ch == 'D') st.yaw += 0.06;
            else if (ch == 'q' || ch == 'Q' || ch == 27) { setRaw(false); return 1; }
        }

        if (st.demo) {
            st.autoOrbit = true;
            st.roll4dOn = true;
            st.slice = sin(st.t * 0.45);
            st.pitch = 0.3 + 0.35 * sin(st.t * 0.3);
            st.yaw += 0.02;
            if (int(st.t / 9.0) != int((st.t - 1.0/30.0) / 9.0)) {
                st.shape = (st.shape + 1) % shapes.size();
                st.trail = {}; st.contour = {};
            }
        }
        if (st.autoOrbit && !st.paused) st.yaw += 0.022;
        if (st.roll4dOn && !st.paused) st.roll4d += 0.02;
        if (st.pitch > 1.4) st.pitch = 1.4;
        if (st.pitch < -1.4) st.pitch = -1.4;

        Shape &s = shapes[st.shape];

        // rotated vertices
        std::vector<P4> rot;
        st.wMin = 1e9; st.wMax = -1e9;
        for (int i=0;i<(int)s.verts.size();i++) {
            P4 p = rotate4dRoll(s.verts[i], st.roll4d);
            rot.push_back(p);
            if (p.w < st.wMin) st.wMin = p.w;
            if (p.w > st.wMax) st.wMax = p.w;
        }
        double span = st.wMax - st.wMin;
        st.sliceW = st.wMin + (st.slice + 1.0) * 0.5 * span;

        // trail: previous frame's contour, kept for the ghost overlay
        std::vector<P4> prevContour = st.contour;

        // contour
        if (span > 1e-6) st.contour = computeContour(s, st.sliceW, rot);
        else st.contour = {};
        st.trail = prevContour;


        renderFrame(st, s, rot);
        return 0;
    };

    if (dump) {
        setRaw(false);
        doFrame();
        return 0;
    }

    setRaw(true);

    int frame = 0;
    while (true) {
        if (frames > 0 && frame >= frames) break;
        if (doFrame() == 1) return 0;
        frame++;
        if (frames > 0 && frame >= frames) break;
        usleep(1.0/30.0 * 1e6);
    }
    setRaw(false);
    return 0;
}

// ---------- rendering ----------
static const int COLS = 96;
static const int ROWS = 34;

static void renderFrame(State &st, const Shape &s, const std::vector<P4> &rot) {
    std::vector<char> screen(COLS * ROWS);
    std::vector<int> fg(COLS * ROWS, 0);
    std::vector<bool> bold(COLS * ROWS, false);
    for (int i=0;i<COLS*ROWS;i++) screen[i] = ' ';

    auto put = [&](int x, int y, char ch, int f, bool b) {
        if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return;
        int i = y*COLS + x;
        if (screen[i] != ' ' && !b) return;
        screen[i] = ch; fg[i] = f; bold[i] = b;
    };
    auto drawLine = [&](double x0, double y0, double x1, double y1, int f, bool b) {
        double dx = x1-x0, dy = y1-y0;
        int steps = (int)(fabs(dx) > fabs(dy) ? fabs(dx) : fabs(dy));
        if (steps <= 0) { put((int)x0, (int)y0, '*', f, b); return; }
        for (int i=0;i<=steps;i++) {
            double t = i/(double)steps;
            put((int)(x0 + dx*t), (int)(y0 + dy*t), '.', f, b);
        }
    };

    // projection
    struct Rpt { double x,y,z; double sx,sy; double depth; int vi; bool vis; };
    std::vector<Rpt> r(rot.size());
    double camDist = 6.0;
    double sc = 14.0 * st.zoom;
    for (int i=0;i<(int)rot.size();i++) {
        P4 p = rotateCamera(rot[i], st.yaw, st.pitch);
        double depth = camDist - p.z;
        if (depth < 1.0) depth = 1.0;
        double persp = camDist / depth;
        Rpt o;
        o.x = p.x; o.y = p.y; o.z = p.z;
        o.sx = 48 + p.x * sc * persp;
        o.sy = 17 - p.y * sc * persp;
        o.depth = depth;
        o.vi = i;
        o.vis = fabs(rot[i].w - st.sliceW) < st.thickness;
        r[i] = o;
    }

    int edgeColor = PAL[st.palette][0], vertColor = PAL[st.palette][1], contourColor = PAL[st.palette][2];

    // depth-sorted edges
    struct Edge { int a, b; double depth; bool vis; };
    std::vector<Edge> edges;
    for (int i=0;i<(int)s.edges.size();i++) {
        int a = s.edges[i].first, b = s.edges[i].second;
        bool va = r[a].vis, vb = r[b].vis;
        double depth = (r[a].depth + r[b].depth) / 2.0;
        bool vis = va && vb;
        edges.push_back({a, b, depth, vis});
    }
    std::sort(edges.begin(), edges.end(), [&](const Edge &e1, const Edge &e2) { return e1.depth > e2.depth; });

    // fog: fade by depth
    auto fog = [&](double depth) {
        // depth 4.5..7.5 -> brightness 1.0..0.25
        double t = (depth - 4.5) / 3.0;
        if (t < 0) t = 0; if (t > 1) t = 1;
        return 1.0 - 0.75 * t;
    };

    // draw edges (faint if not fully visible but inside 1.5x slab)
    for (int i=0;i<(int)edges.size();i++) {
        auto &e = edges[i];
        if (!e.vis) {
            // faint edge if both endpoints within 1.6x thickness
            bool va = fabs(rot[e.a].w - st.sliceW) < st.thickness * 1.6;
            bool vb = fabs(rot[e.b].w - st.sliceW) < st.thickness * 1.6;
            if (!va || !vb) continue;
            drawLine(r[e.a].sx, r[e.a].sy, r[e.b].sx, r[e.b].sy, edgeColor, false);
            continue;
        }
        drawLine(r[e.a].sx, r[e.a].sy, r[e.b].sx, r[e.b].sy, edgeColor, false);
    }

    // vertices
    std::vector<int> vi(r.size());
    for (int i=0;i<(int)vi.size();i++) vi[i] = i;
    std::sort(vi.begin(), vi.end(), [&](int a, int b) { return r[a].depth > r[b].depth; });
    for (int i=0;i<(int)vi.size();i++) {
        int idx = vi[i];
        if (!r[idx].vis) continue;
        char ch = 'o';
        put((int)r[idx].sx, (int)r[idx].sy, ch, vertColor, false);
    }

    // shared helper: project a 3D contour and sort it around its centroid
    auto projectContour = [&](const std::vector<P4> &pts, std::vector<std::pair<double,double>> &out, std::vector<P4> &out3d) {
        out.clear();
        out3d.clear();
        if (pts.size() < 3) return;
        int n = (int)pts.size();
        double cx = 0, cy = 0;
        std::vector<std::pair<double,double>> proj;
        for (int i=0;i<n;i++) {
            P4 p = rotateCamera(pts[i], st.yaw, st.pitch);
            double depth = camDist - p.z;
            if (depth < 1.0) depth = 1.0;
            double persp = camDist / depth;
            double sc2 = 14.0 * st.zoom;
            double sx = 48 + p.x * sc2 * persp, sy = 17 - p.y * sc2 * persp;
            proj.push_back({sx, sy});
            cx += sx; cy += sy;
        }
        cx /= n; cy /= n;
        std::vector<int> idx(n);
        for (int i=0;i<n;i++) idx[i] = i;
        std::sort(idx.begin(), idx.end(), [&](int a, int b) {
            return atan2(proj[a].second - cy, proj[a].first - cx) < atan2(proj[b].second - cy, proj[b].first - cx);
        });
        out.clear();
        out3d.clear();
        for (int i=0;i<n;i++) {
            out.push_back(proj[idx[i]]);
            out3d.push_back(pts[idx[i]]);
        }
    };

    // trail ghost (previous contour)
    if (!st.trail.empty() && st.trail.size() >= 3) {
        std::vector<std::pair<double,double>> tp;
        std::vector<P4> tp3d;
        projectContour(st.trail, tp, tp3d);
        int n = (int)tp.size();
        if (n >= 3) {
            for (int i=0;i<n;i++) {
                int j = (i+1)%n;
                drawLine(tp[i].first, tp[i].second, tp[j].first, tp[j].second, 90, false);
            }
        }
    }

    // contour (current) — the slice cross-section polygon
    st.sliceArea = 0.0;
    if (st.contour.size() >= 3) {
        std::vector<std::pair<double,double>> proj;
        std::vector<P4> sorted3d;
        projectContour(st.contour, proj, sorted3d);
        int n = (int)proj.size();
        if (n >= 3) {
            double ax = 0, ay = 0, az = 0;
            for (int k=0;k<n;k++) {
                int j = (k+1)%n;
                P4 a = sorted3d[k], b = sorted3d[j];
                ax += a.y*b.z - a.z*b.y;
                ay += a.z*b.x - a.x*b.z;
                az += a.x*b.y - a.y*b.x;
                drawLine(proj[k].first, proj[k].second, proj[j].first, proj[j].second, contourColor, true);
            }
            st.sliceArea = 0.5 * sqrt(ax*ax + ay*ay + az*az);
            for (int k=0;k<n;k++) {
                put((int)proj[k].first, (int)proj[k].second, '#', contourColor, true);
            }
        }
    }

    // w-density histogram (10 bins)
    std::vector<int> bins(10, 0);
    double span = st.wMax - st.wMin;
    if (span > 1e-6) {
        for (int i=0;i<(int)rot.size();i++) {
            int b = (int)((rot[i].w - st.wMin) / span * 9);
            if (b < 0) b = 0; if (b > 9) b = 9;
            bins[b]++;
        }
    }
    int maxBin = 1;
    for (int i=0;i<10;i++) if (bins[i] > maxBin) maxBin = bins[i];
    const char *histGlyphs = "..:+*#";
    std::string hist = "w |";
    for (int i=0;i<10;i++) {
        int g = (int)((bins[i] * (strlen(histGlyphs)-1)) / maxBin);
        hist += histGlyphs[g];
    }
    // marker for current slice position
    std::string histM = hist;
    int markerBin = (int)((st.slice + 1.0) / 2.0 * 9);
    if (markerBin < 0) markerBin = 0; if (markerBin > 9) markerBin = 9;
    histM[3 + markerBin] = '|';

    // slider bar
    int barW = 56;
    int pos = (int)((st.slice + 1.0) / 2.0 * (barW-1));
    if (pos < 0) pos = 0; if (pos > barW-1) pos = barW-1;
    std::string bar = "[";
    for (int i=0;i<barW;i++) bar += (i == pos ? '|' : '=');
    bar += "]";

    // title
    printf("\033[2J\033[H");
    printf("\033[1m\033[38;5;96m  4D EXPLORER — %s\033[0m  \033[38;5;97m%s\033[0m\n", s.name.c_str(), s.desc.c_str());

    for (int y=0;y<ROWS;y++) {
        for (int x=0;x<COLS;x++) {
            int i = y*COLS + x;
            int f = fg[i];
            if (f == 0) { printf("%c", screen[i]); continue; }
            if (bold[i]) printf("\033[1m");
            printf("\033[38;5;%dm%c\033[0m", f, screen[i]);
        }
        printf("\n");
    }

    // slider + stats
    double areaStr = st.sliceArea;
    printf("\033[38;5;95m  slice %s  w=%+.2f  thick=%.2f  area=%.2f  span=%.2f  verts=%d edges=%d\033[0m\n",
            bar.c_str(), st.sliceW, st.thickness, areaStr, span, (int)s.verts.size(), (int)s.edges.size());
    printf("\033[38;5;94m  %s\033[0m  \033[38;5;97m(extra-dimension density; | = slice)\033[0m\n", histM.c_str());

    // controls legend
    printf("\033[38;5;97m  ←/→ slice  ↑/↓ pitch  A/D yaw  +/- thickness  z/x zoom  space pause  a orbit  r 4D-roll  d demo  c palette  n/p shape  l reset  q quit\033[0m\n");
}
