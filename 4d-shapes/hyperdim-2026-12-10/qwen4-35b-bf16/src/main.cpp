// main.cpp -- HYPERDIM: watch higher-dimensional objects pass through 3D space.
//
// Terminal demo: 5 ordinary 3D shapes + 10 higher-dimensional polytopes,
// rendered as wireframes with truecolor shading. A slider moves the object
// through the extra dimension(s); the bright '@' marks are the live
// cross-section where the object pierces the w=0 hyperplane (our 3D space).
//
// Build: make && ./hyperdim      Keys: see in-app help (?).
#include "shapes.h"

#include <termios.h>
#include <unistd.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <fcntl.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

static const char* RAMP = " .:-=+*#%@";  // depth -> char density (10 levels)
static const double D4 = 3.2;            // 4D perspective camera distance
static const double D3 = 5.0;            // 3D perspective camera distance
static void twrite(const void* s, size_t n) { ssize_t rc = write(STDOUT_FILENO, s, n); (void)rc; }

struct P2 { double x, y, z, w; };  // screen x,y + camera z + w' (extra-dim coord)

struct App {
    std::vector<Shape> shapes;
    int si = 5;                    // start on the Tesseract
    double slide = 0.0;            // slider: object offset along w, range [-2,2]
    double rotXW = 0.6;            // 4D XW-plane rotation angle
    double yaw = 0.5;              // 3D view angles
    double pitch = 0.35;
    double simT = 0.0;             // simulated seconds (advances only when running)
    bool orbit = true;             // auto 3D rotation
    bool sweep = false;            // auto-sweep the slider
    bool multi = false;            // echo slices at w' = -0.7, +0.7
    bool trail = true;             // ghost trail of previous frames
    bool paused = false;
    bool help = false;
    bool running = true;
    int snapN = 0;
    double fps = 30.0;
    int W = 120, H = 40;
    std::vector<char> fb;          // frame buffer: chars
    std::vector<unsigned char> fr, fg, fb2;  // frame buffer: RGB
    std::vector<P2> pv;            // projected vertices of current shape
};
static void drawHelp(App& a);

// ---------------------------------------------------------------- terminal --
static termios g_oldTermios;
static bool g_raw = false;

static void termSetup(App& a) {
    winsize ws{};
    if (ioctl(STDOUT_FILENO, TIOCGWINSZ, &ws) == 0 && ws.ws_col > 40 && ws.ws_row > 10) {
        a.W = std::min(int(ws.ws_col), 200);
        a.H = std::min(int(ws.ws_row), 60);
    }
    a.fb.assign(size_t(a.W) * a.H, ' ');
    a.fr.assign(size_t(a.W) * a.H, 0);
    a.fg.assign(size_t(a.W) * a.H, 0);
    a.fb2.assign(size_t(a.W) * a.H, 0);
    if (isatty(STDIN_FILENO) && isatty(STDOUT_FILENO)) {
        tcgetattr(STDIN_FILENO, &g_oldTermios);
        termios raw = g_oldTermios;
        cfmakeraw(&raw);
        raw.c_oflag |= OPOST;
        tcsetattr(STDIN_FILENO, TCSANOW, &raw);
        g_raw = true;
        fcntl(STDIN_FILENO, F_SETFL, fcntl(STDIN_FILENO, F_GETFL) | O_NONBLOCK);
        twrite("\x1b[?1049h\x1b[?25l\x1b[2J", 16);
    }
}

static void termRestore() {
    if (!g_raw) return;
    twrite("\x1b[?25h\x1b[?1049l", 12);
    tcsetattr(STDIN_FILENO, TCSANOW, &g_oldTermios);
    g_raw = false;
}

// ------------------------------------------------------------------- color --
static void hsv(double h, double s, double v, int& r, int& g, int& b) {
    h = std::fmod(std::fabs(h), 360.0) / 60.0;
    int i = int(h) % 6;
    double f = h - std::floor(h);
    double p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    switch (i) {
        case 0: r = v*255; g = t*255; b = p*255; break;
        case 1: r = q*255; g = v*255; b = p*255; break;
        case 2: r = p*255; g = v*255; b = t*255; break;
        case 3: r = p*255; g = q*255; b = v*255; break;
        case 4: r = t*255; g = p*255; b = v*255; break;
        default: r = v*255; g = p*255; b = q*255; break;
    }
}

// extra-dim coordinate -> hue: near (large w) = warm red, far = cool blue
static double wHue(double w) { return 240.0 * (1.0 - std::min(1.0, std::max(0.0, (w + 2.2) / 4.4))); }

// ---------------------------------------------------------------- buffers --
static void cell(App& a, int x, int y, char c, int r, int g, int b) {
    if (x < 0 || y < 0 || x >= a.W || y >= a.H) return;
    size_t i = size_t(y) * a.W + x;
    a.fb[i] = c;
    a.fr[i] = (unsigned char)r;
    a.fg[i] = (unsigned char)g;
    a.fb2[i] = (unsigned char)b;
}

static void text(App& a, int x, int y, const std::string& s, int r, int g, int b) {
    for (size_t i = 0; i < s.size(); ++i)
        cell(a, x + int(i), y, s[i], r, g, b);
}

// depth-normalised (0=near .. 1=far) -> char + brightness
static void depthStyle(double zn, char& c, double& val) {
    zn = std::min(1.0, std::max(0.0, zn));
    c = RAMP[std::min(9, int(zn * 9.99))];
    val = 1.0 - 0.72 * zn;
}

static void line(App& a, double x0, double y0, double x1, double y1,
                 double w0, double w1, double z0, double z1, double zspan, double dim) {
    double dist = std::hypot(x1 - x0, y1 - y0);
    int steps = std::max(2, int(dist * 1.6));
    for (int i = 0; i <= steps; ++i) {
        double t = double(i) / steps;
        double x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        double w = w0 + (w1 - w0) * t, z = z0 + (z1 - z0) * t;
        char c; double val;
        depthStyle((z / zspan) * 0.5 + 0.5, c, val);
        if (c == ' ') c = '.';
        int r, g, b;
        hsv(wHue(w), 0.85, val * dim, r, g, b);
        cell(a, int(std::lround(x)), int(std::lround(y)), c, r, g, b);
    }
}

// bright marker where an edge crosses a slice plane w'=plane
static void sliceMark(App& a, double x0, double y0, double x1, double y1,
                      double w0, double w1, double plane, double hueOff) {
    if ((w0 - plane) * (w1 - plane) > 0 || w0 == w1) return;
    double t = (plane - w0) / (w1 - w0);
    double x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    int r, g, b;
    hsv(wHue(plane) + hueOff, 0.25, 1.0, r, g, b);
    cell(a, int(std::lround(x)), int(std::lround(y)), '@', r, g, b);
}

// ------------------------------------------------------------------ render --
static void render(App& a, double dt) {
    const Shape& sh = a.shapes[a.si];
    // fade previous frame (ghost trail)
    if (a.trail)
        for (size_t i = 0; i < a.fb.size(); ++i) {
            a.fr[i] = unsigned(a.fr[i] * 0.45);
            a.fg[i] = unsigned(a.fg[i] * 0.45);
            a.fb2[i] = unsigned(a.fb2[i] * 0.45);
        }
    else
        std::fill(a.fb.begin(), a.fb.end(), ' ');

    int cx = a.W / 2, cy = (a.H - 3) / 2 + 1;
    double scale = std::min(a.W * 0.16, (a.H - 6) * 0.42);
    double cyaw = std::cos(a.yaw), syaw = std::sin(a.yaw);
    double cp = std::cos(a.pitch), sp = std::sin(a.pitch);
    double ca = std::cos(a.rotXW), sa = std::sin(a.rotXW);

    // project every vertex: XW-rotate -> slide along w -> 4D perspective ->
    // 3D view rotation -> 3D perspective
    a.pv.assign(sh.v.size(), P2{});
    double zmin = 1e9, zmax = -1e9;
    for (size_t i = 0; i < sh.v.size(); ++i) {
        const auto& p = sh.v[i];
        double x = p[0], w = p.size() > 3 ? p[3] : 0.0;
        double xr = x * ca - w * sa;                 // rotation in the XW plane
        double wr = (x * sa + w * ca) + a.slide;     // + slider offset
        double k4 = D4 / (D4 - wr);
        double X = xr * k4;
        double Y = p[1] * k4;
        double Z = (p.size() > 2 ? p[2] : 0.0) * k4;
        if (sh.dim >= 5) {                            // 5th dim: gentle ZW-ish tilt
            double u = p[4];
            double ku = 1.0 + 0.25 * u;
            X *= ku; Y *= ku; Z *= ku;
        }
        double x1 = X * cyaw + Z * syaw;              // yaw about Y
        double z1 = -X * syaw + Z * cyaw;
        double y1 = Y * cp - z1 * sp;                 // pitch about X
        double z2 = Y * sp + z1 * cp;
        double k3 = D3 / (D3 - z2);
        a.pv[i] = P2{cx + x1 * k3 * scale, cy - y1 * k3 * scale * 0.5, z2, wr};
        zmin = std::min(zmin, z2); zmax = std::max(zmax, z2);
    }
    double zspan = std::max(1e-6, zmax - zmin);

    // reference grid on the w=0 hyperplane ("our 3D space"), no 4D perspective
    for (int g = -3; g <= 3; ++g) {
        double u = g * 0.45;
        for (int s = 0; s < 24; ++s) {
            double t0 = -1.35 + 2.7 * s / 24.0, t1 = -1.35 + 2.7 * (s + 1) / 24.0;
            for (int axis = 0; axis < 2; ++axis) {
                double ax = axis ? u : t0, az = axis ? t0 : u;
                double bx = axis ? u : t1, bz = axis ? t1 : u;
                auto prj = [&](double px, double pz, double& sx, double& sy) {
                    double x1 = px * cyaw + pz * syaw;
                    double z1 = -px * syaw + pz * cyaw;
                    double y1 = -z1 * sp;
                    double z2 = z1 * cp;
                    double k3 = D3 / (D3 - z2);
                    sx = cx + x1 * k3 * scale;
                    sy = cy - y1 * k3 * scale * 0.5;
                };
                double sx0, sy0, sx1, sy1;
                prj(ax, az, sx0, sy0); prj(bx, bz, sx1, sy1);
                line(a, sx0, sy0, sx1, sy1, 0, 0, 0, 0, zspan, 0.16);
            }
        }
    }

    // wireframe edges
    double planes[3] = {0.0, -0.7, 0.7};
    for (auto& [ea, eb] : sh.e) {
        const P2& A = a.pv[ea]; const P2& B = a.pv[eb];
        line(a, A.x, A.y, B.x, B.y, A.w, B.w, A.z, B.z, zspan, 0.85);
        for (int pi = 0; pi < (a.multi ? 3 : 1); ++pi)
            sliceMark(a, A.x, A.y, B.x, B.y, A.w, B.w, planes[pi], pi * 120.0);
    }

    // vertex dots
    for (auto& p : a.pv) {
        char c; double val;
        depthStyle((p.z / zspan) * 0.5 + 0.5, c, val);
        int r, g, b;
        hsv(wHue(p.w), 0.6, std::min(1.0, val + 0.25), r, g, b);
        cell(a, int(std::lround(p.x)), int(std::lround(p.y)), '+', r, g, b);
    }

    // ---- HUD ----
    char buf[256];
    std::snprintf(buf, sizeof buf,
        " HYPERDIM  [%d/%d] %s  dim=%d  V=%zu E=%zu  w=%+.2f  %s%s%s  %.0f fps ",
        a.si + 1, int(a.shapes.size()), sh.name.c_str(), sh.dim, sh.v.size(), sh.e.size(),
        a.slide,
        a.paused ? "PAUSED" : "", a.sweep ? " SWEEP" : "", a.multi ? " ECHO" : "", a.fps);
    text(a, 0, 0, buf, 220, 220, 120);
    text(a, 0, 1, " " + sh.desc, 130, 130, 150);

    // ---- slider ----
    int sw = a.W - 2;
    int pos = int((a.slide + 2.0) / 4.0 * (sw - 1));
    std::string bar(sw, '-');
    bar[pos] = 'O';
    text(a, 0, a.H - 2, " W|[" + bar + "]  <-- / --> move object through the extra dimension",
         90, 200, 255);
    text(a, 0, a.H - 1,
         " TAB shape  1-9,0 quick  SPACE pause  . step  o sweep  m echo  t trail  r orbit"
         "  ^/v rotate4D  s snapshot  ? help  q quit", 110, 110, 110);

    if (a.help) drawHelp(a);

    // ---- flush to terminal ----
    std::string out;
    out.reserve(size_t(a.W) * a.H * 4);
    out += "\x1b[H";
    int pr = -1, pg = -1, pb = -1;
    for (int y = 0; y < a.H; ++y) {
        out += "\x1b[" + std::to_string(y + 1) + ";1H";
        for (int x = 0; x < a.W; ++x) {
            size_t i = size_t(y) * a.W + x;
            int r = a.fr[i], g = a.fg[i], b = a.fb2[i];
            if (r != pr || g != pg || b != pb) {
                out += "\x1b[38;2;" + std::to_string(r) + ";" + std::to_string(g) +
                       ";" + std::to_string(b) + "m";
                pr = r; pg = g; pb = b;
            }
            out += a.fb[i];
        }
    }
    out += "\x1b[0m";
    twrite(out.data(), out.size());
    (void)dt;
}

static void drawHelp(App& a) {
    const char* lines[] = {
        "+================ HYPERDIM -- 10 novel features ================",
        "| 1. W-slider: move any higher-dim object through the extra     |",
        "|    dimension; bright @ marks = live cross-section through     |",
        "|    the w=0 hyperplane (our 3D space).                         |",
        "| 2. Auto-sweep (o): slider oscillates, object passes back      |",
        "|    and forth forever.                                         |",
        "| 3. Truecolor hue = position in the extra dimension            |",
        "|    (warm = near, cool = far).                                 |",
        "| 4. Depth char-ramp shading ( .:-=+*#%@ ).                     |",
        "| 5. Ghost trail of previous frames (t).                        |",
        "| 6. Auto-orbit 3D view (r) + manual 4D XW rotation (^ / v).    |",
        "| 7. Multi-plane echo (m): three slice planes at once.          |",
        "| 8. Live HUD: fps, vertex/edge counts, slider value.           |",
        "| 9. Snapshot (s): writes PPM frame + OBJ of projected verts.   |",
        "| 10. Pause/step (SPACE / .), quick-select 1-9,0, TAB roulette. |",
        "+---------------------------------------------------------------+",
    };
    int y0 = std::max(2, a.H / 2 - 8);
    for (int i = 0; i < 15; ++i) {
        int x0 = std::max(0, (a.W - 57) / 2);
        text(a, x0, y0 + i, lines[i], 255, 255, 200);
    }
}

// --------------------------------------------------------------- snapshot --
static void snapshot(App& a) {
    const Shape& sh = a.shapes[a.si];
    char name[64];
    std::snprintf(name, sizeof name, "snap_%03d.ppm", ++a.snapN);
    FILE* f = std::fopen(name, "w");
    if (f) {
        std::fprintf(f, "P3\n%d %d\n255\n", a.W, a.H);
        for (int y = 0; y < a.H; ++y)
            for (int x = 0; x < a.W; ++x) {
                size_t i = size_t(y) * a.W + x;
                std::fprintf(f, "%d %d %d ", a.fr[i], a.fg[i], a.fb2[i]);
            }
        std::fclose(f);
    }
    std::snprintf(name, sizeof name, "proj_%03d.obj", a.snapN);
    FILE* o = std::fopen(name, "w");
    if (o) {
        std::fprintf(o, "# HYPERDIM projection of %s (dim=%d, w=%+.2f)\n",
                     sh.name.c_str(), sh.dim, a.slide);
        for (auto& p : a.pv) std::fprintf(o, "v %.4f %.4f %.4f\n", p.x, p.y, p.z);
        for (auto& [ea, eb] : sh.e) std::fprintf(o, "l %d %d\n", ea + 1, eb + 1);
        std::fclose(o);
    }
    std::fprintf(stderr, "\x1b[2K\x1b[%d;1Hsaved %s + proj_%03d.obj\n", a.H - 1, name, a.snapN);
}

// ------------------------------------------------------------------ input --
static void handleKey(App& a, char c) {
    switch (c) {
        case 'q': case 3: a.running = false; break;
        case '1': case '2': case '3': case '4': case '5':
        case '6': case '7': case '8': case '9': case '0': {
            int n = c == '0' ? 10 : c - '1';
            if (n < int(a.shapes.size())) a.si = n;
            break;
        }
        case '\t': a.si = (a.si + 1) % int(a.shapes.size()); break;
        case ' ': a.paused = !a.paused; break;
        case '.': a.simT += 1.0 / 30.0; break;  // single step while paused
        case 'o': a.sweep = !a.sweep; break;
        case 'm': a.multi = !a.multi; break;
        case 't': a.trail = !a.trail; break;
        case 'r': a.orbit = !a.orbit; break;
        case 's': snapshot(a); break;
        case '?': case 'h': a.help = !a.help; break;
        case 'c': case 'C':  // recentre camera
            a.yaw = 0.5; a.pitch = 0.35; a.rotXW = 0.6; break;
        default: break;
    }
}

static void pollInput(App& a) {
    char buf[64];
    fd_set fds;
    FD_ZERO(&fds);
    FD_SET(STDIN_FILENO, &fds);
    timeval tv{0, 0};
    if (select(STDIN_FILENO + 1, &fds, nullptr, nullptr, &tv) <= 0) return;
    ssize_t n = read(STDIN_FILENO, buf, sizeof buf);
    if (n <= 0) { a.running = false; return; }  // EOF (e.g. piped input)
    for (ssize_t i = 0; i < n; ++i) {
        if (buf[i] == 0x1b && i + 2 < n && buf[i + 1] == '[') {
            switch (buf[i + 2]) {
                case 'C': a.slide = std::min(2.0, a.slide + 0.06); a.sweep = false; break;
                case 'D': a.slide = std::max(-2.0, a.slide - 0.06); a.sweep = false; break;
                case 'A': a.rotXW += 0.1; break;
                case 'B': a.rotXW -= 0.1; break;
            }
            i += 2;
        } else {
            handleKey(a, buf[i]);
        }
    }
}

// -------------------------------------------------------------------- main --
int main() {
    App a;
    a.shapes = gen::all();
    termSetup(a);

    auto tPrev = std::chrono::steady_clock::now();
    while (a.running) {
        auto tNow = std::chrono::steady_clock::now();
        double dt = std::chrono::duration<double>(tNow - tPrev).count();
        tPrev = tNow;
        dt = std::min(std::max(dt, 1.0 / 240.0), 0.5);
        a.fps = a.fps * 0.92 + (1.0 / dt) * 0.08;

        pollInput(a);
        if (!a.paused) {
            a.simT += dt;
            if (a.sweep) a.slide = 1.9 * std::sin(a.simT * 0.7);
            if (a.orbit) a.yaw += dt * 0.45;
        }
        render(a, dt);

        // ~30 fps
        fd_set fds;
        FD_ZERO(&fds);
        FD_SET(STDIN_FILENO, &fds);
        timeval tv{};
        tv.tv_sec = 0;
        tv.tv_usec = 33000;
        select(STDIN_FILENO + 1, &fds, nullptr, nullptr, &tv);
    }
    termRestore();
    return 0;
}