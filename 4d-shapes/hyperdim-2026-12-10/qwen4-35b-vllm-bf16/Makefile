# HyperDim — higher-dimensional objects passing through 3D space.
#
#   make            build hyperdim (GUI + headless tools)
#   make selftest   build and run the geometry/render assertion suite
#   make render     render a few demo frames to frames/*.ppm (no window)
#   ./hyperdim --help
#
# The GUI needs an X11/Wayland display; --selftest and --render do not.

CXX      ?= g++
CXXFLAGS ?= -O2 -std=c++20 -Wall -Wextra
INC      := -Ideps/raylib/include
LDLIBS   := -Ldeps/raylib/lib -lraylib -lm -lpthread -ldl -Wl,-rpath,$(CURDIR)/deps/raylib/lib

CORE_SRC := src/shapes.cpp src/hull.cpp src/slicing.cpp src/raster.cpp src/app.cpp
GUI_SRC  := src/gui.cpp
OBJ      := $(CORE_SRC:.cpp=.o) $(GUI_SRC:.cpp=.o)

hyperdim: $(OBJ)
	$(CXX) $(CXXFLAGS) -o $@ $(OBJ) $(LDLIBS)

%.o: %.cpp
	$(CXX) $(CXXFLAGS) $(INC) -c -o $@ $<

selftest: hyperdim
	./hyperdim --selftest

render: hyperdim
	@mkdir -p frames
	./hyperdim --render frames/tesseract_slice.ppm  --shape 5  --mode slice  --slice 0
	./hyperdim --render frames/tesseract_proj.ppm   --shape 5  --mode project --slice 0.4
	./hyperdim --render frames/cell16_slice.ppm     --shape 7  --mode slice  --slice 0
	./hyperdim --render frames/glome_slice.ppm      --shape 10 --mode slice  --slice 0.6
	./hyperdim --render frames/hyperhelix_slice.ppm --shape 13 --mode slice  --slice 0.5
	./hyperdim --render frames/tesseract_shadow.ppm --shape 5  --mode shadow --slice 0.2
	@echo "frames written to frames/"

clean:
	rm -f $(OBJ) hyperdim frames/*.ppm

.PHONY: selftest render clean
