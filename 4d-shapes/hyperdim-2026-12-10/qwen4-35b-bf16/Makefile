CXX ?= g++
CXXFLAGS ?= -O2 -std=c++17 -Wall -Wextra

hyperdim: src/main.cpp src/shapes.h
	$(CXX) $(CXXFLAGS) src/main.cpp -o hyperdim

run: hyperdim
	./hyperdim

clean:
	rm -f hyperdim snap_*.ppm proj_*.obj

.PHONY: run clean