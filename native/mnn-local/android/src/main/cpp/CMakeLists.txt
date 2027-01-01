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

FetchContent_GetProperties(mnn)
if(NOT mnn_POPULATED)
    FetchContent_Populate(mnn)
endif()

# Defer the VAE decoder until it is needed. This avoids keeping its model
# resident during the first (memory-intensive) UNet forward on mobile.
set(MNN_STABLE_DIFFUSION_SOURCE
    "${mnn_SOURCE_DIR}/transformers/diffusion/engine/src/stable_diffusion.cpp")
file(READ "${MNN_STABLE_DIFFUSION_SOURCE}" MNN_STABLE_DIFFUSION_CONTENT)
set(MNN_VAE_LOAD_BLOCK [=[    // load vae_decoder model
    {
        std::string model_path = mModelPath + "/vae_decoder.mnn";
        // MNN_PRINT("Load %s\\n", model_path.c_str());
        mModules[2].reset(Module::load(
                                       {"latent_sample"}, {"sample"}, model_path.c_str(), runtime_manager_, &module_config));
    }]=])
set(MNN_VAE_LOAD_DEFERRED [=[    // Deferred on mobile: load the VAE only after UNet inference.]=])
string(FIND "${MNN_STABLE_DIFFUSION_CONTENT}" "${MNN_VAE_LOAD_BLOCK}" MNN_VAE_BLOCK_INDEX)
if(NOT MNN_VAE_BLOCK_INDEX EQUAL -1)
    string(REPLACE "${MNN_VAE_LOAD_BLOCK}" "${MNN_VAE_LOAD_DEFERRED}"
        MNN_STABLE_DIFFUSION_CONTENT "${MNN_STABLE_DIFFUSION_CONTENT}")
    set(MNN_VAE_DECODE_ANCHOR [=[VARP StableDiffusion::vae_decoder(VARP latent) {
    if(mMemoryMode != 1) {
        mModules[1].reset();
    }]=])
    set(MNN_VAE_DECODE_REPLACEMENT [=[VARP StableDiffusion::vae_decoder(VARP latent) {
    if(mMemoryMode != 1) {
        mModules[1].reset();
    }
    if (!mModules[2]) {
        Module::Config module_config;
        module_config.shapeMutable = false;
        std::string model_path = mModelPath + "/vae_decoder.mnn";
        mModules[2].reset(Module::load(
            {"latent_sample"}, {"sample"}, model_path.c_str(), runtime_manager_, &module_config));
        if (!mModules[2]) {
            MNN_ERROR("Failed to load VAE decoder model: %s\\n", model_path.c_str());
            return {};
        }
    }]=])
    string(FIND "${MNN_STABLE_DIFFUSION_CONTENT}" "${MNN_VAE_DECODE_ANCHOR}" MNN_VAE_DECODE_INDEX)
    if(MNN_VAE_DECODE_INDEX EQUAL -1)
        message(FATAL_ERROR "Could not locate MNN VAE decoder insertion point")
    endif()
    string(REPLACE "${MNN_VAE_DECODE_ANCHOR}" "${MNN_VAE_DECODE_REPLACEMENT}"
        MNN_STABLE_DIFFUSION_CONTENT "${MNN_STABLE_DIFFUSION_CONTENT}")
    file(WRITE "${MNN_STABLE_DIFFUSION_SOURCE}" "${MNN_STABLE_DIFFUSION_CONTENT}")
else()
    string(FIND "${MNN_STABLE_DIFFUSION_CONTENT}" "Deferred on mobile: load the VAE" MNN_VAE_ALREADY_PATCHED)
    if(MNN_VAE_ALREADY_PATCHED EQUAL -1)
        message(FATAL_ERROR "MNN VAE load block changed; refusing an unsafe partial patch")
    endif()
endif()

add_subdirectory("${mnn_SOURCE_DIR}" "${mnn_BINARY_DIR}")

add_library(flux_mnn SHARED mnn_jni.cpp)
target_include_directories(flux_mnn PRIVATE
    "${mnn_SOURCE_DIR}/include"
    "${mnn_SOURCE_DIR}/transformers/diffusion/engine/include"
)
target_link_libraries(flux_mnn PRIVATE MNN android log)
