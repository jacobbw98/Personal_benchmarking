CXX := g++
CXXFLAGS := -O2 -std=c++17 -Wall

hyperdim: hyperdim.cpp
	$(CXX) $(CXXFLAGS) -o $@ $< -lm

clean:
	rm -f hyperdim

.PHONY: clean
