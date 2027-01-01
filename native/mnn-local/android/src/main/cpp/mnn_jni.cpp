#include <jni.h>
#include <MNN/Interpreter.hpp>
#include <MNN/expr/ExecutorScope.hpp>
#include <diffusion/stable_diffusion.hpp>

#include <atomic>
#include <csignal>
#include <cstdint>
#include <fcntl.h>
#include <limits.h>
#include <unistd.h>
#include <memory>
#include <stdexcept>
#include <string>


#ifndef PATH_MAX
#define PATH_MAX 4096
#endif

namespace {
char crashReportPath[PATH_MAX] = {};
struct sigaction previousCrashActions[NSIG];

void writeSignalNumber(int fd, const char* label, int value) {
    char buffer[32];
    int length = 0;
    if (value < 0) {
        buffer[length++] = '-';
        value = -value;
    }
    char digits[16];
    int count = 0;
    do {
        digits[count++] = static_cast<char>('0' + (value % 10));
        value /= 10;
    } while (value > 0 && count < 15);
    while (count > 0) buffer[length++] = digits[--count];
    write(fd, label, __builtin_strlen(label));
    write(fd, buffer, static_cast<size_t>(length));
    write(fd, "\n", 1);
}

void writeSignalAddress(int fd, const void* address) {
    static const char hex[] = "0123456789abcdef";
    uintptr_t value = reinterpret_cast<uintptr_t>(address);
    char buffer[2 * sizeof(uintptr_t)];
    for (int i = static_cast<int>(sizeof(uintptr_t) * 2) - 1; i >= 0; --i) {
        buffer[i] = hex[value & 0xf];
        value >>= 4;
    }
    write(fd, "fault_address=0x", 16);
    write(fd, buffer, sizeof(buffer));
    write(fd, "\n", 1);
}

void fluxNativeCrashSignalHandler(int signalNumber, siginfo_t* info, void* context) {
    if (crashReportPath[0] != '\0') {
        int fd = open(crashReportPath, O_WRONLY | O_CREAT | O_APPEND, 0600);
        if (fd >= 0) {
            write(fd, "\n=== FLUX NATIVE CRASH ===\n", 27);
            writeSignalNumber(fd, "signal=", signalNumber);
            if (info != nullptr) {
                writeSignalNumber(fd, "signal_code=", info->si_code);
                writeSignalAddress(fd, info->si_addr);
            }
            write(fd, "Native crash captured before Android's crash handler.\n", 54);
            close(fd);
        }
    }

    const struct sigaction previous = previousCrashActions[signalNumber];
    if ((previous.sa_flags & SA_SIGINFO) != 0 && previous.sa_sigaction != nullptr) {
        previous.sa_sigaction(signalNumber, info, context);
        return;
    }
    if (previous.sa_handler != SIG_DFL && previous.sa_handler != SIG_IGN &&
        previous.sa_handler != nullptr) {
        previous.sa_handler(signalNumber);
        return;
    }

    struct sigaction defaultAction;
    sigemptyset(&defaultAction.sa_mask);
    defaultAction.sa_handler = SIG_DFL;
    defaultAction.sa_flags = 0;
    sigaction(signalNumber, &defaultAction, nullptr);
    kill(getpid(), signalNumber);
}

void installSignalHandler(int signalNumber) {
    struct sigaction action;
    sigemptyset(&action.sa_mask);
    action.sa_sigaction = fluxNativeCrashSignalHandler;
    action.sa_flags = SA_SIGINFO | SA_RESETHAND;
    sigaction(signalNumber, &action, &previousCrashActions[signalNumber]);
}
}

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
Java_com_flux_mnn_MnnLocalPlugin_installNativeCrashHandler(
    JNIEnv* env, jobject, jstring reportPath
) {
    if (reportPath == nullptr) return;
    const char* path = env->GetStringUTFChars(reportPath, nullptr);
    if (path == nullptr) return;
    size_t index = 0;
    while (path[index] != '\0' && index < sizeof(crashReportPath) - 1) {
        crashReportPath[index] = path[index];
        ++index;
    }
    crashReportPath[index] = '\0';
    env->ReleaseStringUTFChars(reportPath, path);
    installSignalHandler(SIGSEGV);
    installSignalHandler(SIGABRT);
    installSignalHandler(SIGBUS);
    installSignalHandler(SIGFPE);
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

        const auto backendAvailable = [](MNNForwardType type) {
            MNN::ScheduleConfig schedule;
            schedule.type = type;
            const auto runtimes = MNN::Interpreter::createRuntime({schedule});
            return runtimes.first.find(type) != runtimes.first.end();
        };
        auto backend = MNN_FORWARD_OPENCL;
        if (!backendAvailable(backend)) {
            backend = MNN_FORWARD_CPU;
            if (!backendAvailable(backend)) {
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
