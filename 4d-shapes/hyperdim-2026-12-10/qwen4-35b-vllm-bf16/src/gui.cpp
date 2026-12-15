// gui.cpp — raylib interactive front-end: window, slider, panels, tour.
#include <raylib.h>
#include "nd.h"
#include "shapes.h"
#include "slicing.h"
#include <cmath>
#include <string>
#include <vector>

enum RenderMode { MODE_PROJECT, MODE_SLICE, MODE_SHADOW };
struct Scene {
    std::vector<Vec3> verts;
    std::vector<Edge> edges;
    std::vector<Tri>  tris;
    std::vector<double> heat;
    bool hasHeat = false;
    std::vector<Vec3> ghostVerts;
    std::vector<Edge> ghostEdges;
    std::vector<Vec3> points;
    std::string note;
};
Scene buildSceneForGUI(const Shape& s, double w, const ProjParams& pp, RenderMode mode,
                       double a1, double a2, bool ghost);

namespace {

struct GUI {
    std::vector<Shape> shapes;
    int cur = 5;                 // start on the tesseract
    RenderMode mode = MODE_SLICE;
    ProjParams::Mode projMode = ProjParams::PERSPECTIVE;
    double w = 0.0;              // extra-dimension position (the slider)
    bool sweep = false;          // auto pass-through animation
    bool rotate = true;
    bool iso = false;            // isoclinic double rotation
    bool heatOn = false;
    bool ghostOn = true;
    bool tour = false;
    bool help = false;
    double a1 = 0.4, a2 = 0.2;
    float camYaw = 0.7f, camPitch = 0.35f, camDist = 5.0f;
    bool dragging = false, sliderDrag = false;
    double tourT = 0;
    std::vector<std::vector<double>> chartCache; // per-shape measure series
    static const int CHART_N = 121;
};

Color heatColor(double t) { // t in [0,1]: blue -> cyan -> yellow -> red
    t = std::clamp(t, 0.0, 1.0);
    if (t < 0.33) { double k = t/0.33;  return { (unsigned char)(30+40*k),  (unsigned char)(80+140*k), (unsigned char)(200+40*k), 255 }; }
    if (t < 0.66) { double k = (t-0.33)/0.33; return { (unsigned char)(70+180*k), (unsigned char)(220-20*k), (unsigned char)(240-160*k), 255 }; }
    double k = (t-0.66)/0.34; return { 255, (unsigned char)(200-150*k), (unsigned char)(80-60*k), 255 };
}

Vector3 toRL(const Vec3& v) { return { (float)v[0], (float)v[1], (float)v[2] }; }

void drawWrappedText(const std::string& text, int x, int y, int maxW, int size, Color c) {
    int cx = x, cy = y;
    std::string word, line;
    auto flush = [&]() { if (!line.empty()) { DrawText(line.c_str(), cx, cy, size, c); cx = x; cy += size + 4; } };
    for (char ch : text) {
        if (ch == ' ') {
            line += word + " ";
            if (MeasureText(line.c_str(), size) > maxW) { flush(); line = word + " "; }
            else word.clear();
        } else if (ch == '\n') { line += word; flush(); word.clear(); line.clear(); }
        else word += ch;
    }
    line += word;
    flush();
}

void ensureChart(GUI& g, int idx) {
    if ((int)g.chartCache.size() <= idx) {
        g.chartCache.resize(idx + 1);
        auto& row = g.chartCache[idx];
        const Shape& s = g.shapes[idx];
        row.resize(GUI::CHART_N);
        for (int i = 0; i < GUI::CHART_N; i++) {
            double sv = -s.sliceHalfExtent + 2.0*s.sliceHalfExtent*i/(GUI::CHART_N-1);
            row[i] = sliceMeasure(s, sv);
        }
    }
}

void drawSlider(GUI& g, int x, int y, int wpx) {
    const Shape& s = g.shapes[g.cur];
    double E = s.sliceHalfExtent;
    int h = 14;
    DrawRectangleRec({ (float)x, (float)y, (float)wpx, (float)h }, { 40, 40, 56, 255 });
    DrawRectangleLinesEx({ (float)x, (float)y, (float)wpx, (float)h }, 1, { 90, 90, 120, 255 });
    double t = (g.w + E) / (2.0 * E);
    int kx = x + (int)(t * (wpx - 16));
    Color kc = s.hasExtraDim ? Color{ 90, 200, 250, 255 } : Color{ 120, 120, 130, 255 };
    DrawRectangleRec({ (float)kx, (float)(y-3), 16, (float)(h+6) }, kc);
    char buf[64];
    std::snprintf(buf, sizeof buf, "%s  w = %+.2f", s.hasExtraDim ? "EXTRA DIMENSION" : "z (no extra dim)", g.w);
    DrawText(buf, x, y - 22, 16, { 220, 220, 230, 255 });
    // interaction
    Vector2 m = GetMousePosition();
    if (IsMouseButtonPressed(MOUSE_LEFT_BUTTON) &&
        m.x >= x - 8 && m.x <= x + wpx + 8 && m.y >= y - 10 && m.y <= y + h + 10)
        g.sliderDrag = true;
    if (g.sliderDrag) {
        if (IsMouseButtonDown(MOUSE_LEFT_BUTTON)) {
            double nt = (m.x - x) / (double)(wpx - 16);
            nt = std::clamp(nt, 0.0, 1.0);
            g.w = -E + nt * 2.0 * E;
            g.sweep = false;
        } else g.sliderDrag = false;
    }
    if (IsKeyPressed(KEY_RIGHT) || IsKeyPressed(KEY_D)) { g.w = std::min(E, g.w + 0.02); g.sweep = false; }
    if (IsKeyPressed(KEY_LEFT)  || IsKeyPressed(KEY_A)) { g.w = std::max(-E, g.w - 0.02); g.sweep = false; }
}

void drawPanel(GUI& g) {
    int pw = 360;
    int sx = GetScreenWidth() - pw;
    DrawRectangleRec({ (float)sx, 0, (float)pw, (float)GetScreenHeight() }, { 22, 22, 32, 255 });
    const Shape& s = g.shapes[g.cur];
    int y = 12;
    DrawText("HYPERDIM", sx + 12, y, 22, { 120, 220, 255, 255 }); y += 30;
    DrawText(TextFormat("%s  (%s, %dD)", s.name.c_str(),
             s.kind == ShapeKind::ConvexPoly ? "polytope" :
             s.kind == ShapeKind::Curve ? "curve" :
             s.kind == ShapeKind::ParamMesh ? "4D surface" : "3D solid", s.dim),
             sx + 12, y, 15, { 255, 220, 120, 255 }); y += 24;

    // mode buttons
    const char* modeNames[3] = { "PROJECT", "SLICE", "SHADOW" };
    int bw = (pw - 24 - 16) / 3;
    for (int i = 0; i < 3; i++) {
        Rectangle r{ (float)(sx + 12 + i*(bw+8)), (float)y, (float)bw, 26 };
        bool on = (int)g.mode == i;
        DrawRectangleRec(r, on ? Color{ 60, 130, 200, 255 } : Color{ 45, 45, 62, 255 });
        DrawText(modeNames[i], (int)r.x + 8, (int)r.y + 6, 14, on ? WHITE : GRAY);
        if (CheckCollisionPointRec(GetMousePosition(), r) && IsMouseButtonPressed(MOUSE_LEFT_BUTTON))
            g.mode = (RenderMode)i;
    }
    y += 36;

    // slider
    drawSlider(g, sx + 12, y + 22, pw - 24);
    y += 64;
    char buf[96];
    std::snprintf(buf, sizeof buf, "[Space] auto-sweep %s   [P] projection", g.sweep ? "ON" : "off");
    DrawText(buf, sx + 12, y, 13, GRAY); y += 20;

    // shape list
    DrawText("SHAPES  (click / keys 1-0,[,])", sx + 12, y, 14, { 160, 160, 180, 255 }); y += 20;
    for (int i = 0; i < (int)g.shapes.size(); i++) {
        if (i == 5) { DrawText("-- higher dimensional --", sx + 12, y, 12, { 110, 110, 130, 255 }); y += 16; }
        Rectangle r{ (float)sx + 12, (float)y, (float)pw - 24, 17 };
        bool on = (i == g.cur);
        if (on) DrawRectangleRec(r, { 50, 70, 110, 255 });
        char label[64];
        std::snprintf(label, sizeof label, "%2d. %s", i + 1, g.shapes[i].name.c_str());
        DrawText(label, (int)r.x + 6, (int)r.y + 2, 13, on ? WHITE : GRAY);
        if (CheckCollisionPointRec(GetMousePosition(), r) && IsMouseButtonPressed(MOUSE_LEFT_BUTTON)) {
            g.cur = i; g.w = 0; g.tourT = 0;
        }
        y += 17;
    }
    y += 6;

    // toggles
    struct Tog { const char* label; bool* on; };
    Tog togs[] = {
        {"[C] w-heat colors", &g.heatOn}, {"[G] ghost overlay", &g.ghostOn},
        {"[R] auto-rotate", &g.rotate}, {"[I] isoclinic 4D spin", &g.iso},
        {"[T] guided tour", &g.tour}, {"[H] help", &g.help},
    };
    for (auto& t : togs) {
        DrawText(TextFormat("%s %s", *t.on ? "[x]" : "[ ]", t.label), sx + 12, y, 13,
                 *t.on ? Color{ 140, 230, 140, 255 } : GRAY);
        y += 17;
    }
    y += 4;

    // stats
    std::snprintf(buf, sizeof buf, "V=%zu  E=%zu  deg=%d  dim=%d",
                  s.verts.size(), s.edges.size(),
                  s.verts.empty() ? 0 : 2*(int)s.edges.size()/(int)s.verts.size(), s.dim);
    DrawText(buf, sx + 12, y, 13, { 180, 180, 200, 255 }); y += 17;

    // chart: slice measure vs w
    ensureChart(g, g.cur);
    auto& row = g.chartCache[g.cur];
    double mx = 0; for (double v : row) mx = std::max(mx, v);
    if (mx <= 0) mx = 1;
    int cx0 = sx + 12, cy0 = y + 78, cw = pw - 24, chh = 78;
    DrawRectangleRec({ (float)cx0, (float)(cy0 - chh), (float)cw, (float)chh }, { 30, 30, 44, 255 });
    DrawText("slice volume/area vs w", cx0 + 4, cy0 - chh - 16, 12, GRAY);
    for (int i = 0; i + 1 < GUI::CHART_N; i++) {
        double x0 = cx0 + cw * i / (double)(GUI::CHART_N - 1);
        double x1 = cx0 + cw * (i+1) / (double)(GUI::CHART_N - 1);
        double y0 = cy0 - chh * row[i] / mx;
        double y1 = cy0 - chh * row[i+1] / mx;
        DrawLine((int)x0, (int)y0, (int)x1, (int)y1, Color{ 90, 200, 250, 255 });
    }
    double t = (g.w + s.sliceHalfExtent) / (2.0 * s.sliceHalfExtent);
    int mkx = cx0 + (int)(t * cw);
    DrawLine(mkx, cy0 - chh, mkx, cy0, Color{ 255, 120, 120, 255 });
    DrawText(TextFormat("max %.3f", mx), cx0 + 4, cy0 - chh + 4, 11, GRAY);
    y = cy0 + 18;

    // live slice stats
    if (g.mode == MODE_SLICE) {
        SliceResult sr = sliceShape(s, g.w);
        std::snprintf(buf, sizeof buf, "slice: %zu pts, measure %.4f%s",
                      sr.pts.size(), sr.measure, sr.empty ? " (empty)" : "");
        DrawText(buf, sx + 12, y, 13, { 200, 230, 200, 255 }); y += 17;
    }
    if (!s.caption.empty() && y < GetScreenHeight() - 90) {
        DrawText("what you are seeing:", sx + 12, y, 12, { 150, 150, 170, 255 }); y += 16;
        drawWrappedText(s.caption, sx + 12, y, pw - 24, 12, { 190, 190, 210, 255 });
    }
}

void drawHelp() {
    int w = 760, h = 470;
    int x = (GetScreenWidth() - w) / 2, y = (GetScreenHeight() - h) / 2;
    DrawRectangleRec({ (float)x, (float)y, (float)w, (float)h }, { 18, 18, 28, 245 });
    DrawRectangleLinesEx({ (float)x, (float)y, (float)w, (float)h }, 2, { 90, 160, 220, 255 });
    const char* lines[] = {
        "HYPERDIM — how higher-dimensional objects pass through 3D space",
        "",
        "MOUSE   drag viewport: orbit camera     wheel: zoom",
        "        click shape rows / slider in the right panel",
        "1-0,[,] select shape (15 shapes: 5 traditional 3D + 10 higher-dim)",
        "SLIDER  move the object through the extra dimension (w), or auto-sweep:",
        "        Space = pass-through animation,  A/D or arrows = nudge",
        "Q/W/E   mode: PROJECT (full object) / SLICE (3D cross-section) / SHADOW",
        "P       projection geometry: perspective / orthographic / stereographic",
        "C       w-heat coloring      G ghost overlay      R auto-rotate",
        "I       isoclinic double 4D rotation      T guided tour      H this help",
        "F12     capture current view to hyperdim_capture.ppm",
        "",
        "TEN NOVEL FEATURES",
        " 1. Flatland slice engine: live 3D cross-sections morph as w moves",
        " 2. Live slice volume/area chart with position marker",
        " 3. Hyper-shadow: a 4D light casts a real 3D shadow on w=0",
        " 4. w-depth heat coloring of geometry",
        " 5. Isoclinic (two-plane) 4D rotation",
        " 6. Ghost overlay of the full body behind the slice",
        " 7. Guided tour with per-shape captions",
        " 8. Three projection geometries (perspective/ortho/stereographic)",
        " 9. Auto pass-through sweep animation (Space)",
        "10. Frame capture (F12) + headless --render mode for scripts",
        "",
        "Press H or ESC to close.",
    };
    int ly = y + 14;
    for (auto l : lines) { DrawText(l, x + 18, ly, 15, WHITE); ly += 21; }
}

} // namespace

// F12 capture: render the current view through the headless rasterizer.
namespace { GUI* g_guiPtr = nullptr; }

bool captureCurrentFrame(const std::string& path) {
    if (!g_guiPtr) return false;
    GUI& g = *g_guiPtr;
    ProjParams pp;
    pp.mode = g.projMode;
    pp.dist = 4.0;
    Scene sc = buildSceneForGUI(g.shapes[g.cur], g.w, pp, g.mode, g.a1, g.a2, false);
    extern void renderScenePPMExport(const Scene&, const std::string&, int, int);
    renderScenePPMExport(sc, path, 1280, 720);
    return true;
}

void runGUI(int argc, char** argv) {
    (void)argc; (void)argv;
    GUI g;
    g.shapes = buildShapes();
    g.chartCache.resize(g.shapes.size());

    g_guiPtr = &g;
    SetConfigFlags(FLAG_MSAA_4X_HINT);
    InitWindow(1440, 860, "HyperDim — higher dimensions through 3D space");
    SetTargetFPS(60);
    SetExitKey(KEY_NULL);

    while (!WindowShouldClose()) {
        float dt = GetFrameTime();
        if (g.rotate) { g.a1 += dt * 0.5; g.a2 += dt * (g.iso ? 0.83 : 0.13); }
        if (g.sweep) {
            double E = g.shapes[g.cur].sliceHalfExtent;
            g.w = E * std::sin((float)GetTime() * 0.9);
        }
        if (g.tour) {
            g.tourT += dt;
            if (g.tourT > 9.0) {
                g.tourT = 0;
                g.cur = (g.cur + 1) % (int)g.shapes.size();
                g.w = 0;
                g.mode = g.shapes[g.cur].hasExtraDim ? MODE_SLICE : MODE_PROJECT;
            }
        }
        if (IsKeyPressed(KEY_H)) g.help = !g.help;
        if (g.help && IsKeyPressed(KEY_ESCAPE)) g.help = false;

        // shape hotkeys
        for (int k = 0; k < 10; k++)
            if (IsKeyPressed(KEY_ONE + k)) { g.cur = k; g.w = 0; }
        if (IsKeyPressed(KEY_ZERO)) { g.cur = 9; g.w = 0; }
        if (IsKeyPressed(KEY_RIGHT_BRACKET)) { g.cur = (g.cur + 1) % (int)g.shapes.size(); g.w = 0; }
        if (IsKeyPressed(KEY_LEFT_BRACKET)) { g.cur = (g.cur + (int)g.shapes.size() - 1) % (int)g.shapes.size(); g.w = 0; }
        if (IsKeyPressed(KEY_Q)) g.mode = MODE_PROJECT;
        if (IsKeyPressed(KEY_W)) g.mode = MODE_SLICE;
        if (IsKeyPressed(KEY_E)) g.mode = MODE_SHADOW;
        if (IsKeyPressed(KEY_P)) {
            g.projMode = (ProjParams::Mode)(((int)g.projMode + 1) % 3);
        }
        if (IsKeyPressed(KEY_C)) g.heatOn = !g.heatOn;
        if (IsKeyPressed(KEY_G)) g.ghostOn = !g.ghostOn;
        if (IsKeyPressed(KEY_R)) g.rotate = !g.rotate;
        if (IsKeyPressed(KEY_I)) g.iso = !g.iso;
        if (IsKeyPressed(KEY_T)) { g.tour = !g.tour; g.tourT = 0; }
        if (IsKeyPressed(KEY_SPACE)) g.sweep = !g.sweep;
        if (IsKeyPressed(KEY_F12)) {
            // capture via the headless rasterizer (always works, no GL needed)
            extern bool captureCurrentFrame(const std::string& path);
            captureCurrentFrame("hyperdim_capture.ppm");
        }

        // camera
        int pw = 360;
        Vector2 m = GetMousePosition();
        if (IsMouseButtonPressed(MOUSE_LEFT_BUTTON) && m.x < GetScreenWidth() - pw) g.dragging = true;
        if (g.dragging) {
            if (IsMouseButtonDown(MOUSE_LEFT_BUTTON)) {
                Vector2 d = GetMouseDelta();
                g.camYaw += d.x * 0.008f;
                g.camPitch = std::clamp(g.camPitch + d.y * 0.008f, -1.5f, 1.5f);
            } else g.dragging = false;
        }
        float wheel = GetMouseWheelMove();
        if (wheel != 0) g.camDist = std::clamp(g.camDist - wheel * 0.4f, 1.5f, 20.0f);

        // build the scene
        ProjParams pp;
        pp.mode = g.projMode;
        pp.dist = 4.0;
        pp.scale = 1.0;
        const Shape& s = g.shapes[g.cur];
        Scene sc = buildSceneForGUI(s, g.w, pp, g.mode, g.a1, g.a2, g.ghostOn);

        // draw
        BeginDrawing();
        ClearBackground({ 12, 12, 18, 255 });
        {
            Camera3D cam;
            cam.position = { g.camDist * std::cos(g.camPitch) * std::sin(g.camYaw),
                             g.camDist * std::sin(g.camPitch),
                             g.camDist * std::cos(g.camPitch) * std::cos(g.camYaw) };
            cam.target = { 0, 0, 0 };
            cam.up = { 0, 1, 0 };
            cam.fovy = 50.0f;
            BeginMode3D(cam);
            DrawGrid(10, 1.0f);

            // ghost context wireframe
            for (auto& e : sc.ghostEdges)
                DrawLine3D(toRL(sc.ghostVerts[e.a]), toRL(sc.ghostVerts[e.b]),
                           Color{ 70, 70, 95, 200 });

            // heat range for coloring
            double hmin = 1e30, hmax = -1e30;
            if (g.heatOn && sc.hasHeat && !sc.heat.empty()) {
                for (double h : sc.heat) { hmin = std::min(hmin, h); hmax = std::max(hmax, h); }
                if (hmax - hmin < 1e-9) hmax = hmin + 1;
            }
            auto vcol = [&](size_t i) {
                if (g.heatOn && sc.hasHeat && !sc.heat.empty()) {
                    double t = (sc.heat[i] - hmin) / (hmax - hmin);
                    Color c = heatColor(t); c.a = 235; return c;
                }
                return Color{ 110, 200, 240, 235 };
            };

            // filled triangles
            Vec3 light{ {0.45f, 0.7f, 0.55f} };
            light = light.normalized();
            for (auto& t : sc.tris) {
                Vec3 a = sc.verts[t.a], b = sc.verts[t.b], c = sc.verts[t.c];
                Vec3 n = cross(b - a, c - a).normalized();
                double lam = std::fabs(n.dot(light));
                unsigned char gg = (unsigned char)(60 + 160 * lam);
                Color fill{ (unsigned char)(gg/2), gg, (unsigned char)(gg*3/4), 220 };
                DrawTriangle3D(toRL(a), toRL(b), toRL(c), fill);
            }
            // wireframe
            for (auto& e : sc.edges) {
                Color c = (g.heatOn && sc.hasHeat && (size_t)e.a < sc.heat.size() && (size_t)e.b < sc.heat.size())
                        ? Color{ (unsigned char)(128 + 100*vcol(e.a).r/255), 230, 255, 255 }
                        : Color{ 235, 235, 245, 255 };
                DrawLine3D(toRL(sc.verts[e.a]), toRL(sc.verts[e.b]), c);
            }
            // point sprites
            for (auto& p : sc.points)
                DrawSphere(toRL(p), 0.035f, Color{ 255, 200, 80, 255 });
            EndMode3D();
        }

        drawPanel(g);

        // caption bar
        DrawRectangleRec({ 0, (float)GetScreenHeight() - 46, (float)(GetScreenWidth() - pw), 46 },
                         { 18, 18, 28, 230 });
        const char* modeStr = g.mode == MODE_PROJECT ? "PROJECT" :
                              g.mode == MODE_SLICE ? "SLICE" : "SHADOW";
        const char* projStr = g.projMode == ProjParams::PERSPECTIVE ? "perspective" :
                              g.projMode == ProjParams::ORTHO ? "orthographic" : "stereographic";
        DrawText(TextFormat("[%s | %s | w=%+.2f%s]  %s", modeStr, projStr, g.w,
                 g.sweep ? " | sweeping" : "", sc.note.empty() ? s.name.c_str() : sc.note.c_str()),
                 12, GetScreenHeight() - 34, 15, { 200, 210, 230, 255 });
        DrawFPS(GetScreenWidth() - pw - 90, 8);

        if (g.help) drawHelp();
        EndDrawing();
    }
    CloseWindow();
}
