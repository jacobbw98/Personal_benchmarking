CXX ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra
HDRS := $(wildcard src/*.h)
SRCS := $(wildcard src/*.cpp)
OBJS := $(SRCS:src/%.cpp=build/%.o)

hyperdim: $(OBJS)
	$(CXX) $(CXXFLAGS) -o $@ $^

build/%.o: src/%.cpp $(HDRS) | build
	$(CXX) $(CXXFLAGS) -c $< -o $@

build:
	mkdir -p build

selftest: hyperdim
	./hyperdim --selftest

clean:
	rm -rf build hyperdim

.PHONY: selftest clean