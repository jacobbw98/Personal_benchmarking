// main.cpp — hyperdim: higher-dimensional objects passing through 3-D space.
//
// A zero-dependency C++17 terminal demo. N-D shapes are rotated, projected to
// 3-D, and either shown as a wireframe or cut by a moving hyperplane whose 3-D
// cross-section is rendered live. The slider (Left/Right) sweeps the extra
// dimension so you watch a shape be "born", morph, and vanish inside your slice.
//
// Build:  make        Run:  ./hyperdim        Self-test:  ./hyperdim --selftest
#include "nd.h"
#include "shape.h"
#include "slice.h"
#include "render.h"

#include <termios.h>
#include <unistd.h>
#include <sys/ioctl.h>
#include <signal.h>
#include <chrono>
#include <thread>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <algorithm>
#include <cmath>

// ----- global terminal state (for cleanup on any exit path) ----------------
static termios g_origTermios;
static bool g_termRaw = false;
static void restoreTerm(){
    if (g_termRaw){ tcsetattr(STDIN_FILENO, TCSANOW, &g_origTermios); g_termRaw=false; }
    std::printf("\x1b[?25h\x1b[0m\x1b[?1049l");   // show cursor, reset, leave alt screen
    std::fflush(stdout);
}
static void onSignal(int){ restoreTerm(); std::_Exit(0); }

enum Mode { MODE_PROJ=0, MODE_SLICE=1, MODE_BOTH=2 };
static const char* modeName(Mode m){ return m==MODE_PROJ?"PROJECTION":m==MODE_SLICE?"SLICE":"BOTH"; }

struct App {
    std::vector<Shape> shapes;
    int shapeIdx = 5;            // start on the tesseract
    Mode mode = MODE_BOTH;
    bool perspective = true;
    bool fillOn = true;
    bool autoRot = true;
    bool paused = false;
    bool cinematic = false;
    bool showHelp = false;
    int  extraAxis = 3;          // 5-D slider axis: 3=W, 4=V
    double t = 0.0;              // slider position along the extra axis
    double yaw = 0.6, pitch = 0.35;
    double zoom = 6.0;
    double rotSpeed = 1.0;
    int exportCount = 0;
};

static double ndTime = 0.0;                  // N-D spin clock
static std::string g_pendingExport;          // frame-export handoff (input -> loop)
static bool g_doExport = false;

static double shapeRadius(const Shape& s){
    double R=0; for (auto&v:s.verts) R=std::max(R, len(v)); return R>0?R:1.0;
}

// ---- geometry: transform + project one N-D vertex to screen ---------------
struct Proj {
    int d, E;
    bool perspective;
    double zoom, cx, cy;
    Mat3 spin;

    V transform(const V& v0) const {
        V v = rot(v0,0,1, ndTime*0.30);
        if (d>=4){ v=rot(v,0,3,ndTime*0.50); v=rot(v,1,3,ndTime*0.35); v=rot(v,2,3,ndTime*0.25); }
        if (d>=5){ v=rot(v,0,4,ndTime*0.40); v=rot(v,3,4,ndTime*0.20); }
        return v;
    }
    V ndTo3(const V& v) const {
        if (d==3) return mkv(v[0],v[1],v[2]);
        double scale=1.0;
        if (perspective){ double dd=3.2 - v[E]; if (dd<0.25) dd=0.25; scale=3.2/dd; }
        return mkv(v[0]*scale, v[1]*scale, v[2]*scale);
    }
    // screen col,row + depth (view-space z) for a projected 3-D point
    void toScreen(const V& p3, double& col, double& row, double& depth) const {
        V view = mul3(spin, mkv(p3[0],p3[1],p3[2]));
        depth = view[2];
        col = cx + view[0]*zoom*2.0;   // x doubled: char cells are ~2:1 tall
        row = cy - view[1]*zoom;
    }
};

static void drawHelp(Frame& f);

// ---- draw one full frame --------------------------------------------------
static void renderFrame(Frame& f, App& app, double fps){
    const Shape& s = app.shapes[app.shapeIdx];
    int d = s.dim;
    int E = (d>=4) ? (d==5 ? app.extraAxis : 3) : -1;
    double R = shapeRadius(s);
    if (E<0) app.t = 0.0;
    app.t = std::max(-R*1.05, std::min(R*1.05, app.t));

    Proj P;
    P.d=d; P.E=(E<0?3:E); P.perspective=app.perspective;
    P.zoom=app.zoom;
    P.cx = f.cols*0.5; P.cy = 3 + (f.rows-6)*0.5;
    P.spin = mul3(rotX(app.pitch), rotY(app.yaw));

    int n=(int)s.verts.size();
    std::vector<double> col(n), row(n), dep(n);
    double dmin=1e300, dmax=-1e300;
    for (int i=0;i<n;++i){
        V v = P.transform(s.verts[i]);
        if (app.mode==MODE_PROJ && E>=0) v[E] += app.t;   // fly through the dimension
        V p3 = P.ndTo3(v);
        P.toScreen(p3, col[i], row[i], dep[i]);
        dmin=std::min(dmin,dep[i]); dmax=std::max(dmax,dep[i]);
    }
    double drange = (dmax-dmin)>1e-9 ? (dmax-dmin) : 1.0;
    auto shade=[&](double dp){ return (dp-dmin)/drange; };

    // wireframe (ghosted in BOTH mode so the bright slice stands out)
    bool ghost = (app.mode==MODE_BOTH);
    uint32_t wireFg = ghost ? 0x2a3550u : 0x9fd0fffu;
    char wireCh   = ghost ? '.' : '#';
    for (auto& e : s.edges){
        double t01 = 0.5*(shade(dep[e.first])+shade(dep[e.second]));
        uint32_t c = ghost ? wireFg : rampColor(0.25+0.75*t01);
        f.line((int)col[e.first],(int)row[e.first],(int)col[e.second],(int)row[e.second], wireCh, c);
    }

    // hyperplane cross-section at extra-coord == t
    double area=0, perim=0; int hullN=0, ptsN=0;
    if (E>=0 && app.mode!=MODE_PROJ){
        std::vector<V> pts = sliceEdges(s.verts, s.edges, E, app.t);
        ptsN=(int)pts.size();
        std::vector<P2> sp; sp.reserve(ptsN);
        for (auto& p : pts){ V p3=P.ndTo3(p); double c,r,dp; P.toScreen(p3,c,r,dp); sp.push_back({c,r,dp}); }
        if (s.convex && ptsN>=3){
            std::vector<P2> hull = convexHull2D(sp);
            hullN=(int)hull.size();
            if (hullN>=3){
                area=polygonArea(hull); perim=polygonPerimeter(hull);
                if (app.fillOn) f.fillPoly(hull, '#', rampColor(0.55), 0x101426u);
                for (int i=0;i<hullN;++i){
                    const P2& a=hull[i]; const P2& b=hull[(i+1)%hullN];
                    f.line((int)a.x,(int)a.y,(int)b.x,(int)b.y,'*',0xffe08au);
                }
            }
        }
        for (auto& p : sp) f.put((int)p.x,(int)p.y,'o',0x66f0ffu);  // intersection points
    }

    // ---- HUD ----
    uint32_t bright=0xffffffu, dim=0x8899aau, accent=0x7fdcffu;
    f.text(0,0," "+s.name, bright);
    { char b[64]; std::snprintf(b,sizeof b,"  [%s]%s", d==3?"3-D":d==4?"4-D":"5-D",
        E>=0?(app.extraAxis==4?", axis V":", axis W"):""); f.text((int)s.name.size()+2,0,b,dim); }
    f.text(0,1," "+s.note, dim);
    { char b[160]; std::snprintf(b,sizeof b,
        " view=%s  proj=%s  V=%d E=%d  slice@%s=%+.2f  pts=%d hull=%d  area=%.1f per=%.1f  fps=%.0f",
        modeName(app.mode), app.perspective?"persp":"ortho", n,(int)s.edges.size(),
        E<0?"-":(app.extraAxis==4?"V":"W"), app.t, ptsN, hullN, area, perim, fps);
      f.text(0,2,b,accent); }

    // slider bar (the extra-dimension control)
    int bw = std::max(10, f.cols-24);
    int pos = (int)((app.t + R*1.05)/(2.1*R) * (bw-1));
    pos = std::max(0,std::min(bw-1,pos));
    {
        std::string bar(bw,'-'); bar[pos]='@';
        char val[32]; std::snprintf(val,sizeof val,"%+.3f",app.t);
        std::string label = std::string(E<0?"(3-D object: no extra dimension) ":"extra dim ")+
                            (E<0?"-":std::string(app.extraAxis==4?"V":"W"))+" = "+val;
        f.text(1,f.rows-2, label, accent);
        f.text(1,f.rows-1, "["+bar+"]", E<0?dim:0x9fe8fffu);
    }
    f.text(1,f.rows-3, "L/R=dim  U/D=pitch  ,/.=yaw  v=view  r=spin  [ ]=speed  c=cine  o=proj  f=fill  a=axis  x=save  h=help  q=quit", dim);

    if (app.cinematic) f.text(std::max(0,f.cols-12),0,"<CINE>",0xffd24au);
    if (app.showHelp) drawHelp(f);
}

static void drawHelp(Frame& f){
    const char* lines[] = {
        "H Y P E R D I M  -  higher dimensions through 3-D space",
        "",
        "  shape     1..9,0 select (0=10th)   n / p  next / prev shape",
        "  slider    Left/Right move through the extra dimension",
        "            [ / ]  spin speed down/up (see motion)",
        "  view      v cycle projection / slice / both",
        "            o perspective vs orthographic   f toggle slice fill",
        "            , . yaw    Up/Down pitch        + - zoom",
        "  motion    r auto-spin on/off   , . also yaw   space pause",
        "            c cinematic autopilot (sweeps the slider for you)",
        "  5-D only  a switch slider axis between W and V",
        "  other     x save frame (.ans) + slice data   h help   q quit",
        "",
        "  10 novel features: live hyperplane cross-section (hull-filled);",
        "  dual ghost+slice view; W/V axis switcher; auto N-D spin;",
        "  depth-cued truecolor shading; live telemetry HUD; shoelace",
        "  section area+perimeter readout; cinematic autopilot; ANSI-frame",
        "  + slice-geometry export; help overlay & shape metadata cards.",
        "",
        "  A 4-D object meets your 3-D world as a changing 3-D slice -",
        "  exactly as a 3-D object meets a 2-D being as a changing outline.",
        "",
        "                    press h to close",
    };
    int nl=(int)(sizeof(lines)/sizeof(*lines));
    int w=0; for (auto*l:lines) w=std::max(w,(int)std::strlen(l));
    int x0=std::max(0,(f.cols-w)/2), y0=std::max(1,(f.rows-nl)/2);
    for (int i=0;i<nl;++i)
        f.text(x0, y0+i, lines[i], i==0?0xffe08au:0xcfe8fffu);
}

// ---- input ----------------------------------------------------------------
static void readInput(App& app, int& quit){
    char buf[256];
    std::vector<char> in;
    ssize_t k;
    if ((k=::read(STDIN_FILENO,buf,sizeof buf))>0) in.assign(buf,buf+k);
    for (size_t i=0;i<in.size();++i){
        char c=in[i];
        if (c==27 && i+2<in.size() && in[i+1]=='['){
            char d=in[i+2]; i+=2;
            if (d=='C') app.t += 0.06;            // Right: forward through the dimension
            else if (d=='D') app.t -= 0.06;       // Left
            else if (d=='B') app.pitch -= 0.08;   // Down
            else if (d=='A') app.pitch += 0.08;   // Up
            continue;
        }
        switch(c){
            case 'q': case 3: quit=1; break;
            case '1': case '2': case '3': case '4': case '5':
            case '6': case '7': case '8': case '9':
                app.shapeIdx=c-'1'; app.t=0; break;
            case '0': app.shapeIdx=9; app.t=0; break;
            case 'n': app.shapeIdx=(app.shapeIdx+1)%(int)app.shapes.size(); app.t=0; break;
            case 'p': app.shapeIdx=(app.shapeIdx+(int)app.shapes.size()-1)%(int)app.shapes.size(); app.t=0; break;
            case 'v': app.mode=(Mode)((app.mode+1)%3); break;
            case 'o': app.perspective=!app.perspective; break;
            case 'f': app.fillOn=!app.fillOn; break;
            case 'r': app.autoRot=!app.autoRot; break;
            case ' ': app.paused=!app.paused; break;
            case 'c': app.cinematic=!app.cinematic; break;
            case 'a': if (app.shapes[app.shapeIdx].dim==5) app.extraAxis=(app.extraAxis==3?4:3); break;
            case 'h': app.showHelp=!app.showHelp; break;
            case ',': app.yaw-=0.1; break;
            case '.': app.yaw+=0.1; break;
            case '[': app.rotSpeed=std::max(0.0,app.rotSpeed-0.25); break;
            case ']': app.rotSpeed=std::min(4.0,app.rotSpeed+0.25); break;
            case '+': case '=': app.zoom=std::min(20.0,app.zoom*1.15); break;
            case '-': app.zoom=std::max(1.5,app.zoom/1.15); break;
            case 'x':
                app.exportCount++;
                { char fn[64]; std::snprintf(fn,sizeof fn,"hyperdim_frame_%03d.ans",app.exportCount);
                  g_pendingExport=fn; g_doExport=true; }
                break;
            default: break;
        }
    }
}

// ---- main -----------------------------------------------------------------
int main(int argc, char** argv){
    auto shapes = buildShapes();

    if (argc>1 && !std::strcmp(argv[1],"--selftest")){
        std::string err = selfTestShapes();
        if (!err.empty()){ std::fprintf(stderr,"SELFTEST FAIL: %s\n",err.c_str()); return 1; }
        // slice sanity: tesseract (index 5) sliced at w=0 must give a real section
        Shape& tet=shapes[5];
        auto pts=sliceEdges(tet.verts,tet.edges,3,0.0);
        std::vector<P2> sp; for(auto&p:pts) sp.push_back({p[0],p[1],p[3]});
        auto hull=convexHull2D(sp);
        if (pts.empty()||hull.size()<3){ std::fprintf(stderr,"SELFTEST FAIL: tesseract slice empty\n"); return 1; }
        std::printf("SELFTEST OK: 15 shapes; tesseract@w=0 -> %zu slice pts, %zu hull verts, area=%.2f\n",
                    pts.size(),hull.size(),polygonArea(hull));
        return 0;
    }
    if (argc>1 && !std::strcmp(argv[1],"--snap")){
        // --snap OUT.ans [shapeIdx] [t] : headless single-frame render (verification)
        Frame f; f.resize(100,30); f.clear();
        App app; app.shapes=shapes;
        int si = argc>3?std::atoi(argv[3]):5;
        app.shapeIdx=std::max(0,std::min((int)shapes.size()-1,si));
        if (argc>4) app.t=std::atof(argv[4]);
        ndTime=0.7;
        renderFrame(f,app,60.0);
        std::string out=(argc>2)?argv[2]:"hyperdim_snap.ans";
        std::string ansi=f.toANSI();
        if (FILE* fo=std::fopen(out.c_str(),"wb")){
            std::fwrite(ansi.data(),1,ansi.size(),fo); std::fclose(fo);
            std::printf("wrote %s (%s)\n",out.c_str(),shapes[app.shapeIdx].name.c_str());
            return 0;
        }
        std::perror("fopen"); return 1;
    }

    signal(SIGINT,onSignal); signal(SIGTERM,onSignal);

    // raw mode + alternate screen
    if (tcgetattr(STDIN_FILENO,&g_origTermios)==0){
        termios raw=g_origTermios;
        raw.c_lflag &= ~(ICANON|ECHO);
        raw.c_cc[VMIN]=0; raw.c_cc[VTIME]=0;
        tcsetattr(STDIN_FILENO,TCSANOW,&raw);
        g_termRaw=true;
    }
    std::printf("\x1b[?1049h\x1b[?25l\x1b[2J"); std::fflush(stdout);

    App app; app.shapes=shapes;
    Frame f;
    auto lastStart=std::chrono::steady_clock::now();
    double fps=60.0; int quit=0;
    while(!quit){
        auto t0=std::chrono::steady_clock::now();
        double dt=std::chrono::duration<double>(t0-lastStart).count(); lastStart=t0;

        // window size (track resizes)
        struct winsize ws{}; int cols=100,rows=30;
        if (ioctl(STDOUT_FILENO,TIOCGWINSZ,&ws)==0 && ws.ws_col>0){ cols=ws.ws_col; rows=ws.ws_row; }
        cols=std::max(40,std::min(220,cols)); rows=std::max(14,std::min(60,rows));
        if (f.cols!=cols||f.rows!=rows) f.resize(cols,rows);

        readInput(app,quit);
        if (quit) break;

        // advance animation
        if (app.autoRot && !app.paused) ndTime += dt*app.rotSpeed;
        if (app.cinematic && !app.paused){
            double R=shapeRadius(app.shapes[app.shapeIdx]);
            app.yaw += dt*0.5;
            app.t += dt*0.9*R;                       // sweep through the dimension
            if (app.t>R*1.05) app.t=-R*1.05;
        }

        f.clear();
        renderFrame(f,app,fps);
        std::string frame=f.toANSI();
        std::fwrite(frame.data(),1,frame.size(),stdout); std::fflush(stdout);

        if (g_doExport){
            g_doExport=false;
            if (FILE* fo=std::fopen(g_pendingExport.c_str(),"wb")){
                std::string a=f.toANSI(); std::fwrite(a.data(),1,a.size(),fo); std::fclose(fo);
                const Shape& s=app.shapes[app.shapeIdx];
                int E=(s.dim>=4)?(s.dim==5?app.extraAxis:3):-1;
                char sn[80]; std::snprintf(sn,sizeof sn,"hyperdim_slice_%03d.txt",app.exportCount);
                if (FILE* fs=std::fopen(sn,"wb")){
                    std::fprintf(fs,"shape=%s dim=%d axis=%d t=%+.4f\n",s.name.c_str(),s.dim,E,app.t);
                    if (E>=0){
                        auto pts=sliceEdges(s.verts,s.edges,E,app.t);
                        std::fprintf(fs,"slice_points=%zu\n",pts.size());
                        for(auto&p:pts) std::fprintf(fs,"%.6f %.6f %.6f %.6f %.6f\n",p[0],p[1],p[2],p[3],p[4]);
                    }
                    std::fclose(fs);
                }
            }
        }

        // ~30 fps
        double elapsed=std::chrono::duration<double>(std::chrono::steady_clock::now()-t0).count();
        fps = elapsed>0 ? 0.9*fps+0.1*(1.0/std::max(elapsed,1e-4)) : fps;
        double budget=1.0/30.0-elapsed;
        if (budget>0) std::this_thread::sleep_for(std::chrono::duration<double>(budget));
    }
    restoreTerm();
    return 0;
}