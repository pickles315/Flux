cmake_minimum_required(VERSION 3.22.1)
project(flux_mnn_local LANGUAGES C CXX)

include(FetchContent)
FetchContent_Declare(mnn
    URL https://github.com/alibaba/MNN/archive/7e3c6fb5225d3ccf22807ee641332669df34650d.tar.gz
    URL_HASH SHA256=01dcdce39072b70188079a1dca0600e782c8dd0fcf2ad77f610bab264166a0cf
)

set(MNN_BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_FOR_ANDROID_COMMAND ON CACHE BOOL "" FORCE)
set(MNN_SEP_BUILD OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_LLM ON CACHE BOOL "" FORCE)
set(MNN_BUILD_DIFFUSION ON CACHE BOOL "" FORCE)
set(MNN_BUILD_OPENCV ON CACHE BOOL "" FORCE)
set(MNN_IMGCODECS ON CACHE BOOL "" FORCE)
set(MNN_LOW_MEMORY ON CACHE BOOL "" FORCE)
set(MNN_OPENCL ON CACHE BOOL "" FORCE)
set(MNN_OPENMP OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_DEMO OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_TEST OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_CONVERTER OFF CACHE BOOL "" FORCE)
set(MNN_BUILD_LLM_OMNI OFF CACHE BOOL "" FORCE)
set(MNN_LLM_BUILD_DEMO OFF CACHE BOOL "" FORCE)
set(LLM_SUPPORT_HTTP_RESOURCE OFF CACHE BOOL "" FORCE)

FetchContent_MakeAvailable(mnn)

add_library(flux_mnn SHARED mnn_jni.cpp)
target_include_directories(flux_mnn PRIVATE
    "${mnn_SOURCE_DIR}/include"
    "${mnn_SOURCE_DIR}/transformers/diffusion/engine/include"
)
target_link_libraries(flux_mnn PRIVATE MNN android log)
