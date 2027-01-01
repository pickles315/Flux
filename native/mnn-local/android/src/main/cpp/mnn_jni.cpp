#include <jni.h>
#include <MNN/Interpreter.hpp>
#include <MNN/expr/ExecutorScope.hpp>
#include <diffusion/stable_diffusion.hpp>

#include <atomic>
#include <memory>
#include <stdexcept>
#include <string>

namespace {
std::atomic<bool> cancelled{false};

std::string fromJava(JNIEnv* env, jstring value) {
    if (value == nullptr) throw std::invalid_argument("Missing native inference input");
    const char* chars = env->GetStringUTFChars(value, nullptr);
    if (chars == nullptr) throw std::runtime_error("Could not read native inference input");
    std::string result(chars);
    env->ReleaseStringUTFChars(value, chars);
    return result;
}

void throwJava(JNIEnv* env, const char* message) {
    jclass exception = env->FindClass("java/lang/IllegalStateException");
    if (exception != nullptr) env->ThrowNew(exception, message);
}
}

extern "C" JNIEXPORT void JNICALL
Java_com_flux_mnn_MnnLocalPlugin_cancelNative(JNIEnv*, jobject) {
    cancelled.store(true);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_flux_mnn_MnnLocalPlugin_generateNative(
    JNIEnv* env,
    jobject owner,
    jstring modelDirectory,
    jstring promptValue,
    jstring outputPathValue,
    jint steps,
    jint seed
) {
    try {
        cancelled.store(false);
        if (steps < 1 || steps > 50 || seed < 0) {
            throw std::invalid_argument("Unsupported local generation settings");
        }

        const auto modelPath = fromJava(env, modelDirectory);
        const auto prompt = fromJava(env, promptValue);
        const auto outputPath = fromJava(env, outputPathValue);

        auto backend = MNN_FORWARD_OPENCL;
        MNN::ScheduleConfig schedule;
        schedule.type = backend;
        auto available = MNN::Interpreter::createRuntime({schedule});
        if (available.first.find(backend) == available.first.end()) {
            backend = MNN_FORWARD_CPU;
            schedule.type = backend;
            available = MNN::Interpreter::createRuntime({schedule});
            if (available.first.find(backend) == available.first.end()) {
                throw std::runtime_error("Neither OpenCL nor CPU inference is available");
            }
        }

        MNN::BackendConfig backendConfig;
        MNN::Express::ExecutorScope scope(
            MNN::Express::Executor::newExecutor(backend, backendConfig, 4)
        );
        std::unique_ptr<MNN::DIFFUSION::Diffusion> diffusion(
            MNN::DIFFUSION::Diffusion::createDiffusion(
                modelPath, MNN::DIFFUSION::STABLE_DIFFUSION_1_5, backend, 0
            )
        );
        if (!diffusion || !diffusion->load()) {
            throw std::runtime_error("The local Stable Diffusion model could not be loaded");
        }

        jclass ownerClass = env->GetObjectClass(owner);
        const jmethodID progress = env->GetMethodID(ownerClass, "onNativeProgress", "(I)V");
        if (progress == nullptr) throw std::runtime_error("Local generation progress callback is unavailable");
        const auto onProgress = [env, owner, progress](int value) {
            if (cancelled.load()) throw std::runtime_error("Local generation cancelled");
            env->CallVoidMethod(owner, progress, static_cast<jint>(value));
            if (env->ExceptionCheck()) throw std::runtime_error("Could not report local generation progress");
        };

        if (!diffusion->run(prompt, outputPath, steps, seed, onProgress) || cancelled.load()) {
            throw std::runtime_error(cancelled.load() ? "Local generation cancelled" : "Local generation failed");
        }
        return backend == MNN_FORWARD_OPENCL ? 1 : 0;
    } catch (const std::exception& error) {
        throwJava(env, error.what());
    } catch (...) {
        throwJava(env, "Unknown local inference error");
    }
    return -1;
}
