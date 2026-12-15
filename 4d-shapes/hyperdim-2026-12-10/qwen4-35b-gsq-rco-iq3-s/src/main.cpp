// HYPERDIM — how higher-dimensional objects pass through 3D space.
// X11 + legacy OpenGL (no GLFW/GLU needed). CPU-side nD math, GL draws lines.
//
// Build:  see CMakeLists.txt (links X11 + GL from extracted .deb libs)
// Run:    ./hyperdim            (interactive demo)
//         ./hyperdim --selftest (headless geometry/math validation)
//
// Controls (also shown in-app with H):
//   1-9,0      pick shape (10 slots)      Tab   cycle all 15 shapes
//   drag       orbit camera               wheel zoom      dbl-click reset
//   slider     move object through extra dimension (or Q/E, arrows)
//   Space      auto-sweep extra dimension      V  project <-> true slice
//   R          rotation on/off          [ ]   rotation plane
//   T          ghost trail               B  breathing pulse
//   C          depth coloring            P  screenshot (PPM)
//   H          help overlay               Esc quit


#include <X11/Xlib.h>
#include <GL/gl.h>
#include <X11/keysym.h>
#include <GL/glx.h>
#include <unistd.h>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <string>
#include <vector>
#include <chrono>
#include "shapes.h"

// ---------------------------------------------------------------- constants
static const float W_MAX   = 2.4f;   // slider range for the extra dimension
static const float PERSP_F = 4.2f;   // 4D->3D perspective focal
static const float CAM_FOC = 2.6f;   // 3D->screen focal

static const char* SHAPE_SLOTS[10] = {"1","2","3","4","5","6","7","8","9","0"};

// ---------------------------------------------------------------- stroke font
// 5x7 bitmap font, one byte per row (bit4 = leftmost pixel).
struct Glyph { char c; unsigned char rows[7]; };
static const Glyph FONT[] = {
    {' ',{0,0,0,0,0,0,0}},
    {'!',{4,4,4,4,4,0,4}}, {'?',{14,17,1,2,4,0,4}}, {'.',{0,0,0,0,0,12,12}},
    {',',{0,0,0,0,12,4,8}}, {':',{0,12,12,0,12,12,0}}, {'-',{0,0,0,31,0,0,0}},
    {'+',{0,4,4,31,4,4,0}}, {'=',{0,0,31,0,31,0,0}}, {'/',{1,2,2,4,8,8,16}},
    {'%',{17,18,2,4,8,9,17}}, {'#',{10,31,10,10,31,10,0}}, {'*',{0,10,4,31,4,10,0}},
    {'(',{2,4,8,8,8,4,2}}, {')',{8,4,2,2,2,4,8}}, {'[',{30,16,16,16,16,16,30}},
    {']',{28,8,8,8,8,8,28}}, {'<',{2,4,8,16,8,4,2}}, {'>',{8,4,2,1,2,4,8}},
    {'A',{14,17,17,31,17,17,17}}, {'B',{31,17,17,31,17,17,31}},
    {'C',{14,17,16,16,16,17,14}}, {'D',{31,17,17,17,17,17,31}},
    {'E',{31,16,16,30,16,16,31}}, {'F',{31,16,16,30,16,16,16}},
    {'G',{14,17,16,23,17,17,15}}, {'H',{17,17,17,31,17,17,17}},
    {'I',{31,4,4,4,4,4,31}}, {'J',{7,2,2,2,2,18,12}},
    {'K',{17,18,20,24,20,18,17}}, {'L',{16,16,16,16,16,16,31}},
    {'M',{17,27,21,21,17,17,17}}, {'N',{17,25,21,19,17,17,17}},
    {'O',{14,17,17,17,17,17,14}}, {'P',{31,17,17,31,16,16,16}},
    {'Q',{14,17,17,17,21,18,13}}, {'R',{31,17,17,30,20,18,17}},
    {'S',{15,16,16,14,1,1,30}}, {'T',{31,4,4,4,4,4,4}},
    {'U',{17,17,17,17,17,17,14}}, {'V',{17,17,17,17,17,10,4}},
    {'W',{17,17,17,21,21,27,17}}, {'X',{17,17,10,4,10,17,17}},
    {'Y',{17,17,10,4,4,4,4}}, {'Z',{31,1,2,4,8,16,31}},
    {'0',{14,17,19,21,25,17,14}}, {'1',{4,12,4,4,4,4,14}},
    {'2',{14,17,1,2,4,8,31}}, {'3',{31,2,4,2,1,17,14}},
    {'4',{2,6,10,18,31,2,2}}, {'5',{31,16,30,1,1,17,14}},
    {'6',{6,8,16,30,17,17,14}}, {'7',{31,1,2,4,8,8,8}},
    {'8',{14,17,17,14,17,17,14}}, {'9',{14,17,17,15,1,2,12}},
};
static const unsigned char* glyphRows(char c) {
    for (const auto& g : FONT) if (g.c == c) return g.rows;
    return nullptr;
}

// draw text in HUD pixel space (y measured from bottom of window)
static void drawText(int x, int y, const std::string& s, float sc,
                     float r, float g, float b) {
    glColor3f(r, g, b);
    glBegin(GL_LINES);
    int px = x;
    for (char c : s) {
        const unsigned char* rows = glyphRows(c == '>' ? '>' : c);
        if (rows) {
            for (int row = 0; row < 7; ++row) {
                int runStart = -1;
                for (int bit = 0; bit <= 5; ++bit) {
                    bool on = bit < 5 && (rows[row] >> (4 - bit)) & 1;
                    if (on && runStart < 0) runStart = bit;
                    if (!on && runStart >= 0) {
                        float yy = y - row * sc;
                        glVertex2f(px + runStart * sc, yy);
                        glVertex2f(px + bit * sc, yy);
                        runStart = -1;
                    }
                }
            }
        }
        px += 6 * (int)sc;
    }
    glEnd();
}

// ---------------------------------------------------------------- app state
struct App {
    std::vector<Shape> shapes = allShapes();
    int idx = 5;                       // start on Tesseract
    float w = 0.f;                     // slider: extra-dimension position
    bool sliceMode = false;            // V: true hyperplane cross-section
    bool autoSweep = false;            // Space
    bool rotating = true;              // R
    int planeIdx = 0;                  // [ ]
    float rotAngle = 0.f;
    bool trail = false;                // T
    bool breathe = false;              // B
    bool depthColor = true;            // C
    bool showHelp = false;             // H
    float yaw = 0.6f, pitch = 0.35f, camDist = 5.5f;
    std::deque<float> hist;            // ghost trail samples
    float histClock = 0.f;
    int winW = 1100, winH = 720;
    // interaction
    int dragMode = 0;                  // 0 none, 1 slider, 2 orbit
    int lastMX = 0, lastMY = 0;
    unsigned lastClickT = 0;
    // fps
    double fps = 0, fpsAcc = 0; int fpsN = 0;
};

static std::vector<std::pair<int,int>> planesFor(int dim) {
    std::vector<std::pair<int,int>> p = {{0,1},{0,2},{1,2}};
    if (dim >= 4) { p.push_back({0,3}); p.push_back({1,3}); p.push_back({2,3}); }
    if (dim >= 5) p.push_back({3,4});
    if (dim >= 6) p.push_back({4,5});
    if (dim >= 7) p.push_back({5,6});
    return p;
}

static const char* planeName(int a, int b) {
    static const char* names[8] = {"X","Y","Z","W","V","U","T","S"};
    static char buf[8];
    snprintf(buf, sizeof buf, "%s%s", names[a], names[b]);
    return buf;
}

// Transform: breathing on extra dims, w-translation, rotation in selected plane.
static void transformPoint(const Pt& in, int dim, float wOff, float breath,
                           float rot, int pa, int pb, Pt& out) {
    out = in;
    if (breath > 0.f) {
        for (int k = 0; k < dim; ++k)
            if (dim > 3 ? k >= 3 : k == 2) out[k] *= breath;
    }
    if (dim >= 4) out[3] += wOff;
    else out[2] += wOff;                       // 3D shapes: slider moves along Z
    float c = std::cos(rot), s = std::sin(rot);
    float a = out[pa], b = out[pb];
    out[pa] = a * c - b * s;
    out[pb] = a * s + b * c;
}

// 4D->3D perspective on the w axis (only for dim >= 4).
static void perspectiveW(const Pt& q, int dim, float (&o)[3]) {
    if (dim >= 4) {
        float d = q[3];
        if (d > PERSP_F - 0.6f) d = PERSP_F - 0.6f;
        if (d < -(PERSP_F - 0.6f)) d = -(PERSP_F - 0.6f);
        float sc = PERSP_F / (PERSP_F - d);
        o[0] = q[0] * sc; o[1] = q[1] * sc; o[2] = q[2] * sc;
    } else {
        o[0] = q[0]; o[1] = q[1]; o[2] = q[2];
    }
}

// Orbit camera -> NDC. Returns view depth for coloring.
static float camera(const float p[3], float yaw, float pitch, float dist,
                    float aspect, float& nx, float& ny) {
    float cy = std::cos(yaw), sy = std::sin(yaw);
    float x1 = p[0] * cy - p[2] * sy;
    float z1 = p[0] * sy + p[2] * cy;
    float cp = std::cos(pitch), sp = std::sin(pitch);
    float y1 = p[1] * cp - z1 * sp;
    float z2 = p[1] * sp + z1 * cp;
    float vz = z2 + dist;
    if (vz < 0.4f) vz = 0.4f;
    float sc = CAM_FOC / vz;
    nx = x1 * sc * aspect;
    ny = y1 * sc;
    return z2;
}

// ---------------------------------------------------------------- rendering
static void render(App& app, float t, double dt) {
    const Shape& sh = app.shapes[app.idx];
    const int dim = sh.dim;
    auto planes = planesFor(dim);
    auto& pl = planes[app.planeIdx % planes.size()];
    float breath = app.breathe ? 1.f + 0.35f * std::sin(2.2f * t) : 1.f;
    float aspect = (float)app.winH / (float)app.winW;
    int cutAxis = dim >= 4 ? 3 : 2;

    glClearColor(0.04f, 0.04f, 0.07f, 1.f);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    glHint(GL_LINE_SMOOTH_HINT, GL_NICEST);
    glEnable(GL_LINE_SMOOTH);

    // ---- scene pass (NDC, y up)
    glViewport(0, 0, app.winW, app.winH);
    glMatrixMode(GL_PROJECTION); glLoadIdentity();
    glOrtho(-1, 1, -1, 1, -1, 1);
    glMatrixMode(GL_MODELVIEW); glLoadIdentity();

    // transformed + projected vertices (project mode) or segment list (slice)
    std::vector<std::array<float,3>> proj(sh.v.size());
    for (size_t i = 0; i < sh.v.size(); ++i) {
        Pt q;
        transformPoint(sh.v[i], dim, app.sliceMode ? 0.f : app.w, breath,
                       app.rotAngle, pl.first, pl.second, q);
        float o[3];
        perspectiveW(q, dim, o);
        proj[i] = {o[0], o[1], o[2]};
    }

    auto edgeColor = [&](float depth) {
        if (!app.depthColor) return std::array<float,3>{0.55f, 0.85f, 1.f};
        float u = std::max(0.f, std::min(1.f, (depth + 1.6f) / 3.2f));
        return std::array<float,3>{0.25f + 0.75f * u, 0.55f + 0.1f * u, 1.f - 0.8f * u};
    };

    // ghost trail: past slider positions
    if (app.trail && !app.hist.empty()) {
        glLineWidth(1.f);
        size_t k = 0;
        for (float hw : app.hist) {
            float alpha = 0.05f * (float)(k + 1);
            glColor4f(0.5f, 0.7f, 1.f, alpha);
            glBegin(GL_LINES);
            for (auto& e : sh.e) {
                Pt qa, qb; float oa[3], ob[3];
                transformPoint(sh.v[e.first], dim, hw, breath, app.rotAngle,
                               pl.first, pl.second, qa);
                transformPoint(sh.v[e.second], dim, hw, breath, app.rotAngle,
                               pl.first, pl.second, qb);
                perspectiveW(qa, dim, oa); perspectiveW(qb, dim, ob);
                float nx1, ny1, nx2, ny2;
                camera(oa, app.yaw, app.pitch, app.camDist, aspect, nx1, ny1);
                camera(ob, app.yaw, app.pitch, app.camDist, aspect, nx2, ny2);
                glVertex2f(nx1, ny1); glVertex2f(nx2, ny2);
            }
            glEnd();
            ++k;
        }
    }

    if (app.sliceMode) {
        // faint full-object context
        glLineWidth(1.f);
        glColor4f(0.5f, 0.6f, 0.9f, 0.08f);
        glBegin(GL_LINES);
        for (auto& e : sh.e) {
            float nx1, ny1, nx2, ny2;
            camera(proj[e.first].data(), app.yaw, app.pitch, app.camDist, aspect, nx1, ny1);
            camera(proj[e.second].data(), app.yaw, app.pitch, app.camDist, aspect, nx2, ny2);
            glVertex2f(nx1, ny1); glVertex2f(nx2, ny2);
        }
        glEnd();

        // true cross-section at the cut plane
        float s = app.w;
        int segs = 0;
        glLineWidth(2.2f);
        glBegin(GL_LINES);
        for (auto& e : sh.e) {
            Pt qa, qb;
            transformPoint(sh.v[e.first], dim, 0.f, breath, app.rotAngle,
                           pl.first, pl.second, qa);
            transformPoint(sh.v[e.second], dim, 0.f, breath, app.rotAngle,
                           pl.first, pl.second, qb);
            float da = qa[cutAxis] - s, db = qb[cutAxis] - s;
            if (da * db >= 0.f) continue;
            float tt = da / (da - db);
            Pt m;
            for (int k = 0; k < dim; ++k) m[k] = qa[k] + tt * (qb[k] - qa[k]);
            for (int k = cutAxis + 1; k < dim; ++k) m[k] = 0.f;  // drop higher dims
            m[cutAxis] = 0.f;
            float o[3] = {m[0], m[1], m[2]};
            float nx1, ny1, nx2, ny2;
            camera(o, app.yaw, app.pitch, app.camDist, aspect, nx1, ny1);
            // second endpoint: same point -> draw tiny marker as segment to itself+eps
            (void)nx2; (void)ny2;
            glColor3f(1.f, 0.75f, 0.2f);
            glVertex2f(nx1, ny1);
            glVertex2f(nx1 + 0.004f, ny1 + 0.004f);
            ++segs;
        }
        glEnd();
        if (segs == 0)
            ; // HUD notes "no cross-section"
    } else {
        // project mode: wireframe with depth coloring
        glLineWidth(1.8f);
        glBegin(GL_LINES);
        for (auto& e : sh.e) {
            float nx1, ny1, nx2, ny2, d1, d2;
            d1 = camera(proj[e.first].data(), app.yaw, app.pitch, app.camDist, aspect, nx1, ny1);
            d2 = camera(proj[e.second].data(), app.yaw, app.pitch, app.camDist, aspect, nx2, ny2);
            auto c1 = edgeColor(d1), c2 = edgeColor(d2);
            glColor3f(c1[0], c1[1], c1[2]); glVertex2f(nx1, ny1);
            glColor3f(c2[0], c2[1], c2[2]); glVertex2f(nx2, ny2);
        }
        glEnd();
    }

    // ---- HUD pass (pixels, y up from bottom)
    glViewport(0, 0, app.winW, app.winH);
    glMatrixMode(GL_PROJECTION); glLoadIdentity();
    glOrtho(0, app.winW, 0, app.winH, -1, 1);
    glMatrixMode(GL_MODELVIEW); glLoadIdentity();

    const float sc = 2.f;
    int lx = 16, ly = app.winH - 20;
    drawText(lx, ly, "HYPERDIM - HIGHER DIMENSIONS THROUGH 3D SPACE", sc, 0.9f, 0.95f, 1.f);
    ly -= 22;
    char buf[128];
    snprintf(buf, sizeof buf, "SHAPE %s  (%s, %dD)", SHAPE_SLOTS[app.idx % 10],
             sh.name.c_str(), dim);
    drawText(lx, ly, buf, sc, 1.f, 0.8f, 0.3f); ly -= 18;
    snprintf(buf, sizeof buf, "VERTS %zu   EDGES %zu", sh.v.size(), sh.e.size());
    drawText(lx, ly, buf, sc, 0.7f, 0.8f, 0.9f); ly -= 18;
    snprintf(buf, sizeof buf, "MODE %s   AXIS %s",
             app.sliceMode ? "SLICE (TRUE CROSS-SECTION)" : "PROJECT (PERSPECTIVE)",
             dim >= 4 ? "W" : "Z");
    drawText(lx, ly, buf, sc, 0.7f, 0.8f, 0.9f); ly -= 18;
    snprintf(buf, sizeof buf, "POSITION %+.2f   %s", app.w,
             app.autoSweep ? "[AUTO-SWEEP]" : "[SLIDER / Q E]");
    drawText(lx, ly, buf, sc, 0.7f, 0.8f, 0.9f); ly -= 18;
    snprintf(buf, sizeof buf, "ROTATION %s PLANE %s   [R] [%s]",
             app.rotating ? "ON" : "OFF", planeName(pl.first, pl.second),
             app.rotating ? "ON" : "OFF");
    drawText(lx, ly, buf, sc, 0.6f, 0.7f, 0.85f); ly -= 18;
    snprintf(buf, sizeof buf, "TRAIL %s  BREATH %s  DEPTH-COLOR %s   [T][B][C]",
             app.trail ? "ON" : "OFF", app.breathe ? "ON" : "OFF",
             app.depthColor ? "ON" : "OFF");
    drawText(lx, ly, buf, sc, 0.6f, 0.7f, 0.85f);
    if (app.sliceMode) {
        // count cross-section segments for the HUD
        int segs = 0;
        for (auto& e : sh.e) {
            Pt qa, qb;
            transformPoint(sh.v[e.first], dim, 0.f, breath, app.rotAngle,
                           pl.first, pl.second, qa);
            transformPoint(sh.v[e.second], dim, 0.f, breath, app.rotAngle,
                           pl.first, pl.second, qb);
            float da = qa[cutAxis] - app.w, db = qb[cutAxis] - app.w;
            if (da * db < 0.f) ++segs;
        }
        snprintf(buf, sizeof buf, "CROSS-SECTION SEGMENTS: %d", segs);
        drawText(lx, 120, buf, sc, 1.f, 0.75f, 0.25f);
    }

    // FPS top-right
    snprintf(buf, sizeof buf, "%d FPS", (int)app.fps);
    int tw = (int)strlen(buf) * 6 * (int)sc;
    drawText(app.winW - tw - 16, app.winH - 20, buf, sc, 0.5f, 0.9f, 0.5f);

    // ---- slider
    int trackY = 44, x0 = 90, x1 = app.winW - 90;
    glColor3f(0.35f, 0.4f, 0.55f);
    glLineWidth(3.f);
    glBegin(GL_LINES);
    glVertex2f(x0, trackY); glVertex2f(x1, trackY);
    for (int i = 0; i <= 8; ++i) {           // ticks
        int tx = x0 + (x1 - x0) * i / 8;
        glVertex2f(tx, trackY - 5); glVertex2f(tx, trackY + 5);
    }
    glEnd();
    float frac = (app.w + W_MAX) / (2 * W_MAX);
    int knobX = x0 + (int)(frac * (x1 - x0));
    glColor3f(1.f, 0.7f, 0.2f);
    glLineWidth(4.f);
    glBegin(GL_LINES);
    glVertex2f(knobX, trackY - 14); glVertex2f(knobX, trackY + 14);
    glEnd();
    drawText(x0, trackY + 22, "EXTRA DIMENSION", sc, 0.8f, 0.85f, 1.f);
    snprintf(buf, sizeof buf, "%+.2f", app.w);
    drawText(knobX - 12, trackY - 34, buf, sc, 1.f, 0.7f, 0.2f);

    // ---- help overlay
    if (app.showHelp) {
        glColor4f(0.05f, 0.05f, 0.1f, 0.88f);
        glBegin(GL_QUADS);
        glVertex2f(60, 60); glVertex2f(app.winW - 60, 60);
        glVertex2f(app.winW - 60, app.winH - 60); glVertex2f(60, app.winH - 60);
        glEnd();
        const char* lines[] = {
            "HYPERDIM CONTROLS",
            "1-9,0  SELECT SHAPE     TAB  CYCLE ALL 15",
            "DRAG   ORBIT CAMERA     WHEEL ZOOM    DBLCLICK RESET",
            "SLIDER OR Q/E/ARROWS  MOVE THROUGH EXTRA DIMENSION",
            "SPACE  AUTO-SWEEP       V  PROJECT <-> TRUE SLICE",
            "R ROTATE   [ ] ROTATION PLANE",
            "T GHOST TRAIL   B BREATHING   C DEPTH COLOR",
            "P SCREENSHOT (PPM)   H HELP   ESC QUIT",
            "",
            "SLICE MODE CUTS THE OBJECT AT THE SLIDER POSITION",
            "AND DRAWS ITS TRUE 3D CROSS-SECTION.",
        };
        int yy = app.winH - 100;
        for (const char* l : lines) {
            drawText(90, yy, l, 2.4f, 0.85f, 0.9f, 1.f);
            yy -= 34;
        }
    }
}

static void takeScreenshot(App& app) {
    std::vector<unsigned char> px(3 * app.winW * app.winH);
    glReadPixels(0, 0, app.winW, app.winH, GL_RGB, GL_UNSIGNED_BYTE, px.data());
    // flip vertically (GL origin is bottom-left)
    std::vector<unsigned char> row(3 * app.winW);
    for (int y = 0; y < app.winH / 2; ++y) {
        unsigned char* a = px.data() + (size_t)y * 3 * app.winW;
        unsigned char* b = px.data() + (size_t)(app.winH - 1 - y) * 3 * app.winW;
        std::swap_ranges(a, a + 3 * app.winW, b);
    }
    FILE* f = fopen("hyperdim_shot.ppm", "wb");
    if (!f) { fprintf(stderr, "screenshot: cannot open file\n"); return; }
    fprintf(f, "P6\n%d %d\n255\n", app.winW, app.winH);
    fwrite(px.data(), 1, px.size(), f);
    fclose(f);
    fprintf(stderr, "screenshot saved: hyperdim_shot.ppm\n");
}

// ---------------------------------------------------------------- self-test
static int selfTest() {
    auto shapes = allShapes();
    struct Expect { const char* name; int dim, v, e; };
    Expect exp[] = {
        {"Sphere",3,240,440},{"Cube",3,8,12},{"Tetrahedron",3,4,6},
        {"Cylinder",3,54,72},{"Torus",3,288,576},
        {"Tesseract",4,16,32},{"5-cell",4,5,10},{"16-cell",4,8,24},
        {"24-cell",4,24,96},{"Penteract",5,32,80},{"5-simplex",5,6,15},
        {"5-orthoplex",5,10,40},{"Hexeract",6,64,192},{"6-simplex",6,7,21},
        {"7-cube",7,128,448},
    };
    int fails = 0;
    if (shapes.size() != 15) { printf("FAIL: shape count %zu != 15\n", shapes.size()); ++fails; }
    for (auto& ex : exp) {
        const Shape* found = nullptr;
        for (auto& s : shapes) if (s.name == ex.name) found = &s;
        if (!found) { printf("FAIL: missing %s\n", ex.name); ++fails; continue; }
        bool ok = found->dim == ex.dim && (int)found->v.size() == ex.v
                  && (int)found->e.size() == ex.e;
        printf("%-12s %dD  V=%3zu E=%4zu  %s\n", found->name.c_str(), found->dim,
               found->v.size(), found->e.size(), ok ? "OK" : "MISMATCH");
        if (!ok) ++fails;
    }
    // pipeline sweep: every shape, both modes, w from -2.4..2.4
    for (auto& sh : shapes) {
        auto planes = planesFor(sh.dim);
        for (float wv = -W_MAX; wv <= W_MAX + 1e-3f; wv += 0.3f) {
            for (int pi = 0; pi < (int)planes.size(); ++pi) {
                for (bool slice : {false, true}) {
                    for (auto& v : sh.v) {
                        Pt q;
                        transformPoint(v, sh.dim, slice ? 0.f : wv, 1.2f,
                                       0.7f, planes[pi].first, planes[pi].second, q);
                        for (int k = 0; k < sh.dim; ++k)
                            if (!std::isfinite(q[k])) {
                                printf("FAIL: non-finite vertex in %s\n", sh.name.c_str());
                                return 1;
                            }
                    }
                    if (slice) {
                        int cutAxis = sh.dim >= 4 ? 3 : 2;
                        int segs = 0;
                        for (auto& e : sh.e) {
                            Pt qa, qb;
                            transformPoint(sh.v[e.first], sh.dim, 0.f, 1.f, 0.3f,
                                           planes[pi].first, planes[pi].second, qa);
                            transformPoint(sh.v[e.second], sh.dim, 0.f, 1.f, 0.3f,
                                           planes[pi].first, planes[pi].second, qb);
                            if ((qa[cutAxis] - wv) * (qb[cutAxis] - wv) < 0.f) ++segs;
                        }
                        if (segs == 0 && std::fabs(wv) < 0.9f) {
                            printf("FAIL: %s slice at %+.1f produced no segments\n",
                                   sh.name.c_str(), wv);
                            ++fails;
                        }
                    }
                }
            }
        }
    }
    // camera + perspective sanity
    float p[3] = {1.f, 0.5f, -0.2f}, nx, ny;
    float d = camera(p, 0.6f, 0.35f, 5.5f, 0.65f, nx, ny);
    if (!std::isfinite(nx) || !std::isfinite(ny) || !std::isfinite(d)) {
        printf("FAIL: camera produced non-finite output\n"); ++fails;
    }
    printf(fails ? "SELFTEST FAILED (%d)\n" : "SELFTEST PASSED\n", fails);
    return fails ? 1 : 0;
}

// ---------------------------------------------------------------- X11 main
static Atom wmDelete;

int main(int argc, char** argv) {
    if (argc > 1 && std::string(argv[1]) == "--selftest") return selfTest();

    Display* dpy = XOpenDisplay(nullptr);
    if (!dpy) { fprintf(stderr, "cannot open X display\n"); return 1; }
    int scr = DefaultScreen(dpy);
    Window root = RootWindow(dpy, scr);

    int attribs[] = {GLX_RGBA, GLX_DOUBLEBUFFER, True, GLX_RED_SIZE, 8,
                     GLX_GREEN_SIZE, 8, GLX_BLUE_SIZE, 8, None};
    XVisualInfo* vi = glXChooseVisual(dpy, scr, attribs);
    if (!vi) { fprintf(stderr, "no GL visual\n"); return 1; }

    Colormap cmap = XCreateColormap(dpy, root, vi->visual, AllocNone);
    XSetWindowAttributes swa{};
    swa.colormap = cmap;
    swa.event_mask = ExposureMask | KeyPressMask | ButtonPressMask |
                     ButtonReleaseMask | PointerMotionMask | StructureNotifyMask;
    App app;
    Window win = XCreateWindow(dpy, root, 0, 0, app.winW, app.winH, 0,
                               vi->depth, InputOutput, vi->visual,
                               CWColormap | CWEventMask, &swa);
    wmDelete = XInternAtom(dpy, "WM_DELETE_WINDOW", False);
    XSetWMProtocols(dpy, win, &wmDelete, 1);
    XStoreName(dpy, win, "HYPERDIM - higher dimensions through 3D space");
    XMapWindow(dpy, win);

    GLXContext ctx = glXCreateContext(dpy, vi, nullptr, True);
    if (!ctx) { fprintf(stderr, "no GL context\n"); return 1; }
    glXMakeCurrent(dpy, win, ctx);

    auto t0 = std::chrono::steady_clock::now();
    double prevT = 0;
    bool running = true;
    while (running) {
        while (XPending(dpy)) {
            XEvent ev;
            XNextEvent(dpy, &ev);
            switch (ev.type) {
            case ClientMessage:
                if ((Atom)ev.xclient.data.l[0] == wmDelete) running = false;
                break;
            case ConfigureNotify:
                app.winW = ev.xconfigure.width;
                app.winH = ev.xconfigure.height;
                break;
            case KeyPress: {
                KeySym ks = XLookupKeysym(&ev.xkey, 0);
                char c = (char)ev.xkey.keycode; (void)c;
                if (ks >= XK_1 && ks <= XK_9) app.idx = ks - XK_1;
                else if (ks == XK_0) app.idx = 9;
                else if (ks == XK_Tab) app.idx = (app.idx + 1) % (int)app.shapes.size();
                else if (ks == XK_space) app.autoSweep = !app.autoSweep;
                else if (ks == XK_v) app.sliceMode = !app.sliceMode;
                else if (ks == XK_r) app.rotating = !app.rotating;
                else if (ks == XK_t) app.trail = !app.trail;
                else if (ks == XK_b) app.breathe = !app.breathe;
                else if (ks == XK_c) app.depthColor = !app.depthColor;
                else if (ks == XK_h) app.showHelp = !app.showHelp;
                else if (ks == XK_p) takeScreenshot(app);
                else if (ks == XK_bracketleft) {
                    auto pl = planesFor(app.shapes[app.idx].dim);
                    app.planeIdx = (app.planeIdx + (int)pl.size() - 1) % (int)pl.size();
                } else if (ks == XK_bracketright) {
                    auto pl = planesFor(app.shapes[app.idx].dim);
                    app.planeIdx = (app.planeIdx + 1) % (int)pl.size();
                } else if (ks == XK_q || ks == XK_Left) app.w -= 0.1f;
                else if (ks == XK_e || ks == XK_Right) app.w += 0.1f;
                else if (ks == XK_Escape) running = false;
                if (app.w > W_MAX) app.w = W_MAX;
                if (app.w < -W_MAX) app.w = -W_MAX;
                break;
            }
            case ButtonPress: {
                int mx = ev.xbutton.x, my = ev.xbutton.y;
                int pyFromBottom = app.winH - my;
                unsigned now = ev.xbutton.time;
                if (now - app.lastClickT < 300) {   // double click: reset camera
                    app.yaw = 0.6f; app.pitch = 0.35f; app.camDist = 5.5f;
                }
                app.lastClickT = now;
                if (ev.xbutton.button == 4) app.camDist = std::max(2.5f, app.camDist - 0.4f);
                else if (ev.xbutton.button == 5) app.camDist = std::min(12.f, app.camDist + 0.4f);
                else if (ev.xbutton.button == 1) {
                    if (pyFromBottom < 80 && mx > 60 && mx < app.winW - 60)
                        app.dragMode = 1;
                    else
                        app.dragMode = 2;
                    app.lastMX = mx; app.lastMY = my;
                }
                break;
            }
            case ButtonRelease:
                if (ev.xbutton.button == 1) app.dragMode = 0;
                break;
            case MotionNotify: {
                int mx = ev.xmotion.x, my = ev.xmotion.y;
                if (app.dragMode == 1) {
                    int x0 = 90, x1 = app.winW - 90;
                    float frac = (float)(mx - x0) / (float)(x1 - x0);
                    frac = std::max(0.f, std::min(1.f, frac));
                    app.w = (frac * 2 - 1) * W_MAX;
                    app.autoSweep = false;
                } else if (app.dragMode == 2) {
                    app.yaw += (mx - app.lastMX) * 0.008f;
                    app.pitch += (my - app.lastMY) * 0.008f;
                    if (app.pitch > 1.5f) app.pitch = 1.5f;
                    if (app.pitch < -1.5f) app.pitch = -1.5f;
                }
                app.lastMX = mx; app.lastMY = my;
                break;
            }
            default: break;
            }
        }

        auto now = std::chrono::steady_clock::now();
        double t = std::chrono::duration<double>(now - t0).count();
        double dt = t - prevT; prevT = t;
        if (dt > 0) {
            app.fpsAcc += 1.0 / dt; ++app.fpsN;
            if (app.fpsN >= 30) { app.fps = app.fpsAcc / app.fpsN; app.fpsAcc = 0; app.fpsN = 0; }
        }
        if (app.rotating) app.rotAngle += 0.6f * (float)dt;
        if (app.autoSweep) app.w = W_MAX * std::sin(0.7f * (float)t);

        app.histClock += (float)dt;
        if (app.histClock > 0.09f) {
            app.histClock = 0;
            app.hist.push_back(app.w);
            while (app.hist.size() > 10) app.hist.pop_front();
        }

        render(app, (float)t, dt);
        glXSwapBuffers(dpy, win);
        usleep(6000);
    }

    glXMakeCurrent(dpy, None, nullptr);
    glXDestroyContext(dpy, ctx);
    XCloseDisplay(dpy);
    return 0;
}