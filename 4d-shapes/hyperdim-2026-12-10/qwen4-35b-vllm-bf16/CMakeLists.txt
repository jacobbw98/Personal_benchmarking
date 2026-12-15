# HyperDim — alternative to the Makefile; uses the raylib bundled under deps/.
cmake_minimum_required(VERSION 3.16)
project(hyperdim CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(hyperdim
    src/shapes.cpp
    src/hull.cpp
    src/slicing.cpp
    src/raster.cpp
    src/app.cpp
    src/gui.cpp
)

target_include_directories(hyperdim PRIVATE deps/raylib/include)
target_link_directories(hyperdim PRIVATE deps/raylib/lib)
target_link_libraries(hyperdim PRIVATE raylib m pthread dl)
set_target_properties(hyperdim PROPERTIES
    BUILD_RPATH "${CMAKE_CURRENT_SOURCE_DIR}/deps/raylib/lib"
    INSTALL_RPATH "${CMAKE_CURRENT_SOURCE_DIR}/deps/raylib/lib"
)