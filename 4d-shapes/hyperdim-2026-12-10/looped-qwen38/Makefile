CXX ?= g++
CXXFLAGS = -O2 -std=c++17 -Wall

hyperdim: main.cpp
	$(CXX) $(CXXFLAGS) -o $@ $<

test: hyperdim
	./hyperdim --selftest

clean:
	rm -f hyperdim slice.ppm

.PHONY: test clean
