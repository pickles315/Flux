package com.flux.mnn;

import android.os.Build;
import android.app.ActivityManager;
import android.content.Context;
import android.os.Environment;
import android.content.ContentValues;
import android.net.Uri;
import android.provider.MediaStore;
import android.os.Debug;
import android.os.StatFs;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "MnnLocal")
public class MnnLocalPlugin extends Plugin {
    private static final String MODEL_ID = "sd15-512-general-int8-v1";
    private static final String MODEL_PROFILE = "sd15-512-general-int8-v1";
    private static final String UNET_GRAPH_SHA256 =
        "3895d9101b16f99660010c87cf1413407103a237636d6a112de11a674a960d4c";
    private static final String PREBUILT_REPOSITORY = "taobao-mnn/stable-diffusion-v1-5-mnn-general";
    private static final String PREBUILT_REVISION = "56c93a62ac9d6b5d18605632b85e25f87281f317";
    private static final String SOURCE_REPOSITORY = "stable-diffusion-v1-5/stable-diffusion-v1-5";
    private static final String SOURCE_REVISION = "451f4fe16113bff5a5d2269ed5ad43b0592e9a14";
    private static final String MNN_REVISION = "7e3c6fb5225d3ccf22807ee641332669df34650d";
    private static final String MODEL_URL =
        "https://huggingface.co/moroz-ellmsha/sdai-mnn-model-archives/resolve/" +
        "5c242a99361e6ee55371e5d8dd196c8b4840b01d/sd15-512-general-int8-v1.zip?download=true";
    private static final long MODEL_ARCHIVE_BYTES = 1_154_537_931L;
    private static final long MINIMUM_FREE_BYTES = 2_500_000_000L;
    private static final long MAX_EXTRACTED_BYTES = 4_000_000_000L;
    private static final int MAX_ZIP_ENTRIES = 32;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelDownload = false;
    private volatile boolean nativeAvailable = false;
    private volatile boolean generationCancelled = false;

    private volatile int lastGenerationProgress = -1;

    private File crashReportFile() {
        return new File(getContext().getFilesDir(), "flux-crash-report.txt");
    }

    private File generationCheckpointFile() {
        return new File(getContext().getFilesDir(), "flux-generation-active.json");
    }

    private void installJavaCrashHandler() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                File report = crashReportFile();
                try (FileOutputStream stream = new FileOutputStream(report, true);
                     PrintWriter writer = new PrintWriter(new OutputStreamWriter(stream, StandardCharsets.UTF_8))) {
                    writer.println("\n=== FLUX JAVA CRASH ===");
                    writer.println("Time: " + new java.util.Date());
                    writer.println("Thread: " + thread.getName());
                    writer.println("Device: " + Build.MANUFACTURER + " " + Build.MODEL);
                    writer.println("Android: " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")");
                    Runtime runtime = Runtime.getRuntime();
                    writer.println("Java memory: free=" + runtime.freeMemory() + " total=" + runtime.totalMemory() + " max=" + runtime.maxMemory());
                    writer.println("Native heap: allocated=" + Debug.getNativeHeapAllocatedSize() + " free=" + Debug.getNativeHeapFreeSize() + " size=" + Debug.getNativeHeapSize());
                    writer.println("Last local generation progress: " + lastGenerationProgress + "%");
                    writer.println("Exception:");
                    error.printStackTrace(writer);
                    writer.flush();
                    stream.getFD().sync();
                }
            } catch (Throwable ignored) { }
            if (previous != null) previous.uncaughtException(thread, error);
            else {
                android.os.Process.killProcess(android.os.Process.myPid());
                System.exit(10);
            }
        });
    }

    private void writeGenerationCheckpoint(int progress) {
        lastGenerationProgress = progress;
        File target = generationCheckpointFile();
        File temporary = new File(target.getParentFile(), target.getName() + ".tmp");
        try {
            Runtime runtime = Runtime.getRuntime();
            JSONObject checkpoint = new JSONObject();
            checkpoint.put("time", System.currentTimeMillis());
            checkpoint.put("progress", progress);
            checkpoint.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            checkpoint.put("android", Build.VERSION.RELEASE);
            checkpoint.put("freeMemoryBytes", runtime.freeMemory());
            checkpoint.put("totalMemoryBytes", runtime.totalMemory());
            checkpoint.put("maxMemoryBytes", runtime.maxMemory());
            checkpoint.put("nativeHeapAllocatedBytes", Debug.getNativeHeapAllocatedSize());
            checkpoint.put("nativeHeapFreeBytes", Debug.getNativeHeapFreeSize());
            checkpoint.put("nativeHeapSizeBytes", Debug.getNativeHeapSize());
            checkpoint.put("processPssKb", Debug.getPss());
            ActivityManager activityManager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (activityManager != null) {
                ActivityManager.MemoryInfo memoryInfo = new ActivityManager.MemoryInfo();
                activityManager.getMemoryInfo(memoryInfo);
                checkpoint.put("systemAvailableMemoryBytes", memoryInfo.availMem);
                checkpoint.put("systemTotalMemoryBytes", memoryInfo.totalMem);
                checkpoint.put("systemLowMemory", memoryInfo.lowMemory);
            }
            byte[] bytes = checkpoint.toString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream output = new FileOutputStream(temporary)) {
                output.write(bytes);
                output.getFD().sync();
            }
            if (target.exists() && !target.delete()) throw new IOException("Could not update generation checkpoint.");
            if (!temporary.renameTo(target)) throw new IOException("Could not save generation checkpoint.");
        } catch (Exception error) {
            android.util.Log.w("FluxMnn", "Could not save generation checkpoint", error);
        }
    }

    private void clearGenerationCheckpoint() {
        File checkpoint = generationCheckpointFile();
        if (checkpoint.exists() && !checkpoint.delete()) {
            android.util.Log.w("FluxMnn", "Could not clear generation checkpoint");
        }
        lastGenerationProgress = -1;
    }

    private File modelDirectory() {
        return new File(getContext().getFilesDir(), "models/" + MODEL_ID);
    }

    @Override
    public void load() {
        super.load();
        installJavaCrashHandler();
        for (String abi : Build.SUPPORTED_ABIS) {
            if ("arm64-v8a".equals(abi)) {
                try {
                    System.loadLibrary("flux_mnn");
                    nativeAvailable = true;
                    installNativeCrashHandler(crashReportFile().getAbsolutePath());
                } catch (UnsatisfiedLinkError error) {
                    android.util.Log.e("FluxMnn", "Could not load local inference library", error);
                }
                break;
            }
        }
    }

    @PluginMethod
    public void getModelStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", nativeAvailable);
        File directory = modelDirectory();
        result.put("exists", directory.exists());
        result.put("modelSizeBytes", MODEL_ARCHIVE_BYTES);
        try {
            result.put("installed", isModelInstalled());
        } catch (Exception error) {
            result.put("installed", false);
            result.put("error", error.getMessage() == null ? "The installed model is invalid." : error.getMessage());
        }
        call.resolve(result);
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        synchronized (this) {
            if (downloading) {
                call.reject("A model download is already in progress.");
                return;
            }
            downloading = true;
        }
        cancelDownload = false;
        executor.execute(() -> {
            try {
                downloadAndInstallModel();
                JSObject result = new JSObject();
                result.put("installed", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Model download failed." : error.getMessage());
            } finally {
                synchronized (this) {
                    downloading = false;
                }
            }
        });
    }

    private volatile boolean downloading = false;

    @PluginMethod
    public void cancelModelDownload(PluginCall call) {
        cancelDownload = true;
        call.resolve();
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        executor.execute(() -> {
            try {
                deleteTree(modelDirectory());
                JSObject result = new JSObject();
                result.put("installed", false);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Could not remove the local model." : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        if (!nativeAvailable) {
            call.reject("On-device generation is available only in the arm64 Android app.");
            return;
        }
        try {
            if (!isModelInstalled()) {
                call.reject("Download the on-device model in Settings before generating.");
                return;
            }
        } catch (Exception error) {
            call.reject("The on-device model failed integrity checks: " +
                (error.getMessage() == null ? "repair or download it again in Settings." : error.getMessage()));
            return;
        }
        final String prompt = call.getString("prompt", "").trim();
        final int steps = call.getInt("steps", 20);
        final int seed = call.getInt("seed", (int) (System.currentTimeMillis() & 0x7fffffff));
        if (prompt.isEmpty() || prompt.length() > 1200 || steps < 1 || steps > 50 || seed < 0) {
            call.reject("Enter a prompt of 1 to 1,200 characters and use 1 to 50 steps.");
            return;
        }

        writeGenerationCheckpoint(0);
        executor.execute(() -> {
            File output = new File(getContext().getCacheDir(), "flux-local-" + System.nanoTime() + ".png");
            generationCancelled = false;
            try {
                int backend = generateNative(modelDirectory().getAbsolutePath(), prompt, output.getAbsolutePath(), steps, seed);
                if (generationCancelled || !output.isFile() || output.length() == 0) {
                    throw new IOException("Local inference did not produce an image.");
                }
                byte[] image;
                try (FileInputStream input = new FileInputStream(output)) {
                    image = new byte[(int) output.length()];
                    int offset = 0;
                    while (offset < image.length) {
                        int read = input.read(image, offset, image.length - offset);
                        if (read < 0) throw new IOException("Could not read the generated image.");
                        offset += read;
                    }
                }
                JSObject result = new JSObject();
                result.put("imageBase64", Base64.encodeToString(image, Base64.NO_WRAP));
                result.put("mimeType", "image/png");
                result.put("width", 512);
                result.put("height", 512);
                result.put("steps", steps);
                result.put("backend", backend == 1 ? "OpenCL" : "CPU");
                clearGenerationCheckpoint();
                call.resolve(result);
            } catch (Exception error) {
                clearGenerationCheckpoint();
                call.reject(error.getMessage() == null ? "Local image generation failed." : error.getMessage());
            } finally {
                if (output.exists() && !output.delete()) {
                    android.util.Log.w("FluxMnn", "Could not remove temporary image: " + output.getName());
                }
            }
        });
    }

    @PluginMethod
    public void cancelGeneration(PluginCall call) {
        generationCancelled = true;
        if (nativeAvailable) cancelNative();
        call.resolve();
    }

    private void onNativeProgress(int progress) {
        writeGenerationCheckpoint(progress);
        JSObject event = new JSObject();
        event.put("progress", Math.max(0, Math.min(100, progress)));
        notifyListeners("generationProgress", event);
    }

    private boolean isModelInstalled() throws Exception {
        File directory = modelDirectory();
        if (!directory.exists()) return false;
        JSONObject manifest = readManifest(directory);
        if (!nativeAvailable || !MODEL_PROFILE.equals(manifest.optString("profile")) ||
            !"3.6.2".equals(manifest.optString("runtimeVersion")) ||
            !MNN_REVISION.equals(manifest.optString("runtimeRevision")) ||
            !PREBUILT_REPOSITORY.equals(manifest.optString("prebuiltRepository")) ||
            !PREBUILT_REVISION.equals(manifest.optString("prebuiltRevision")) ||
            !SOURCE_REPOSITORY.equals(manifest.optString("sourceRepository")) ||
            !SOURCE_REVISION.equals(manifest.optString("sourceRevision")) ||
            manifest.optInt("schemaVersion") != 1 || manifest.optInt("width") != 512 ||
            manifest.optInt("height") != 512) return false;
        JSONArray files = manifest.getJSONArray("files");
        if (files.length() != 9) return false;
        Set<String> found = new HashSet<>();
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.getJSONObject(i);
            String path = item.getString("path");
            if (path.isEmpty() || path.contains("/") || path.contains("\\") || !found.add(path)) return false;
            if (path.equals("unet.mnn") && !UNET_GRAPH_SHA256.equalsIgnoreCase(item.getString("sha256"))) return false;
            File file = new File(directory, path);
            if (!file.isFile() || file.length() != item.getLong("size")) return false;
        }
        for (String required : new String[] {
            "text_encoder.mnn", "text_encoder.mnn.weight", "unet.mnn", "unet.mnn.weight",
            "vae_decoder.mnn", "vae_decoder.mnn.weight", "tokenizer.mtok", "LICENSE", "NOTICE.md"
        }) {
            if (!found.contains(required)) return false;
        }
        return true;
    }

    private void downloadAndInstallModel() throws Exception {
        lastProgressBytes = 0;
        File parent = new File(getContext().getFilesDir(), "models");
        if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not create model storage.");
        File[] staleDownloads = parent.listFiles((dir, name) -> name.startsWith(".sd15-download-"));
        if (staleDownloads == null) throw new IOException("Could not inspect model storage.");
        for (File stale : staleDownloads) deleteTree(stale);
        StatFs storage = new StatFs(getContext().getFilesDir().getAbsolutePath());
        if (storage.getAvailableBytes() < MINIMUM_FREE_BYTES) {
            throw new IOException("Free at least 2.5 GB of device storage before downloading this model.");
        }
        File staging = new File(parent, ".sd15-download-" + System.nanoTime());
        if (!staging.mkdirs()) throw new IOException("Could not create temporary model storage.");
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(MODEL_URL).openConnection();
            connection.setConnectTimeout(30000);
            connection.setReadTimeout(60000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "Flux-Android/1.0");
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) {
                throw new IOException("Model host returned HTTP " + status + ".");
            }
            if (!"https".equalsIgnoreCase(connection.getURL().getProtocol())) {
                throw new IOException("Model download redirects must use HTTPS.");
            }
            long declaredLength = connection.getContentLengthLong();
            if (declaredLength > 0 && declaredLength != MODEL_ARCHIVE_BYTES) {
                throw new IOException("Model archive size changed; download was stopped for safety.");
            }

            final long[] received = {0};
            CountingInputStream counted = new CountingInputStream(new BufferedInputStream(connection.getInputStream())) {
                @Override
                protected void onBytesRead() throws IOException {
                    received[0] = getCount();
                    if (received[0] > MODEL_ARCHIVE_BYTES) {
                        throw new IOException("Model download exceeded the pinned archive size.");
                    }
                    if (cancelDownload) throw new IOException("Model download cancelled.");
                    if (received[0] - lastProgressBytes >= 2_000_000 || received[0] == MODEL_ARCHIVE_BYTES) {
                        lastProgressBytes = received[0];
                        JSObject event = new JSObject();
                        event.put("receivedBytes", received[0]);
                        event.put("totalBytes", MODEL_ARCHIVE_BYTES);
                        event.put("progress", (int) (received[0] * 100 / MODEL_ARCHIVE_BYTES));
                        notifyListeners("modelDownloadProgress", event);
                    }
                }
            };
            try (ZipInputStream zip = new ZipInputStream(counted)) {
                extractArchive(zip, staging);
                while (zip.getNextEntry() != null) {
                    throw new IOException("Unexpected data after the model archive.");
                }
                byte[] trailer = new byte[8192];
                while (counted.read(trailer) != -1) { }
            }
            if (received[0] != MODEL_ARCHIVE_BYTES) {
                throw new IOException("Model download was incomplete; retry the download.");
            }
            validateModelDirectory(staging);
            activateModel(staging, parent);
            JSObject event = new JSObject();
            event.put("receivedBytes", MODEL_ARCHIVE_BYTES);
            event.put("totalBytes", MODEL_ARCHIVE_BYTES);
            event.put("progress", 100);
            notifyListeners("modelDownloadProgress", event);
        } finally {
            if (connection != null) connection.disconnect();
            deleteTree(staging);
        }
    }

    private long lastProgressBytes = 0;

    private void extractArchive(ZipInputStream zip, File destination) throws Exception {
        byte[] buffer = new byte[64 * 1024];
        Set<String> extracted = new HashSet<>();
        long total = 0;
        int entries = 0;
        ZipEntry entry;
        while ((entry = zip.getNextEntry()) != null) {
            if (++entries > MAX_ZIP_ENTRIES) throw new IOException("Model archive contains too many files.");
            String name = entry.getName();
            if (entry.isDirectory()) {
                zip.closeEntry();
                continue;
            }
            if (name.isEmpty() || name.contains("/") || name.contains("\\") || name.equals(".") ||
                name.equals("..") || !extracted.add(name)) {
                throw new IOException("Model archive contains an invalid path.");
            }
            File output = new File(destination, name);
            try (BufferedOutputStream stream = new BufferedOutputStream(new FileOutputStream(output))) {
                int count;
                while ((count = zip.read(buffer)) != -1) {
                    if (cancelDownload) throw new IOException("Model download cancelled.");
                    total += count;
                    if (total > MAX_EXTRACTED_BYTES) throw new IOException("Model archive is larger than expected.");
                    stream.write(buffer, 0, count);
                }
            }
            zip.closeEntry();
        }
        if (extracted.isEmpty()) throw new IOException("The model archive was empty.");
    }

    private void validateModelDirectory(File directory) throws Exception {
        JSONObject manifest = readManifest(directory);
        if (manifest.optInt("schemaVersion") != 1 ||
            !MODEL_PROFILE.equals(manifest.optString("profile")) ||
            !"3.6.2".equals(manifest.optString("runtimeVersion")) ||
            !MNN_REVISION.equals(manifest.optString("runtimeRevision")) ||
            !PREBUILT_REPOSITORY.equals(manifest.optString("prebuiltRepository")) ||
            !PREBUILT_REVISION.equals(manifest.optString("prebuiltRevision")) ||
            !SOURCE_REPOSITORY.equals(manifest.optString("sourceRepository")) ||
            !SOURCE_REVISION.equals(manifest.optString("sourceRevision")) ||
            manifest.optInt("width") != 512 || manifest.optInt("height") != 512) {
            throw new IOException("This model bundle is not compatible with the Flux runtime.");
        }
        JSONArray files = manifest.getJSONArray("files");
        if (files.length() != 9) throw new IOException("Model manifest file list is not the expected profile.");
        Map<String, JSONObject> expected = new HashMap<>();
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.getJSONObject(i);
            String path = item.getString("path");
            String digest = item.getString("sha256");
            if (path.isEmpty() || path.contains("/") || path.contains("\\") ||
                !digest.matches("[a-fA-F0-9]{64}") || item.getLong("size") < 0 ||
                expected.put(path, item) != null) {
                throw new IOException("Model manifest contains invalid file entries.");
            }
        }

        File[] contents = directory.listFiles();
        if (contents == null || contents.length != expected.size() + 1) {
            throw new IOException("Model bundle file list did not match its manifest.");
        }
        for (File file : contents) {
            if (file.getName().equals("manifest.json")) continue;
            JSONObject specification = expected.get(file.getName());
            if (specification == null || !file.isFile() || file.length() != specification.getLong("size") ||
                !sha256(file).equalsIgnoreCase(specification.getString("sha256"))) {
                throw new IOException("Model integrity check failed for " + file.getName() + ".");
            }
        }
        for (String required : new String[] {
            "text_encoder.mnn", "text_encoder.mnn.weight", "unet.mnn", "unet.mnn.weight",
            "vae_decoder.mnn", "vae_decoder.mnn.weight", "tokenizer.mtok", "LICENSE", "NOTICE.md"
        }) {
            if (!expected.containsKey(required)) throw new IOException("Required model file is missing: " + required);
        }
        if (!UNET_GRAPH_SHA256.equalsIgnoreCase(expected.get("unet.mnn").getString("sha256"))) {
            throw new IOException("Model UNet graph did not match the pinned MNN profile.");
        }
    }

    private JSONObject readManifest(File directory) throws Exception {
        File manifestFile = new File(directory, "manifest.json");
        if (!manifestFile.isFile() || manifestFile.length() > 1024 * 1024) {
            throw new IOException("Model manifest is missing or invalid.");
        }
        String manifestText;
        try (FileInputStream input = new FileInputStream(manifestFile)) {
            byte[] bytes = new byte[(int) manifestFile.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int read = input.read(bytes, offset, bytes.length - offset);
                if (read < 0) throw new IOException("Model manifest is incomplete.");
                offset += read;
            }
            manifestText = new String(bytes, StandardCharsets.UTF_8);
        }
        return new JSONObject(manifestText);
    }

    private String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[1024 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder result = new StringBuilder();
        for (byte value : digest.digest()) result.append(String.format("%02x", value & 0xff));
        return result.toString();
    }

    private void activateModel(File staging, File parent) throws IOException {
        File target = modelDirectory();
        File backup = new File(parent, ".sd15-previous-" + System.nanoTime());
        if (target.exists() && !target.renameTo(backup)) {
            throw new IOException("Could not safely replace the existing model.");
        }
        if (!staging.renameTo(target)) {
            if (backup.exists() && !backup.renameTo(target)) {
                throw new IOException("Model activation failed and the prior model could not be restored.");
            }
            throw new IOException("Could not activate the verified model.");
        }
        deleteTree(backup);
    }

    private void deleteTree(File file) throws IOException {
        if (!file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children == null) throw new IOException("Could not inspect model storage.");
            for (File child : children) deleteTree(child);
        }
        if (!file.delete()) throw new IOException("Could not clean temporary model files.");
    }

    private abstract static class CountingInputStream extends FilterInputStream {
        private long count;
        protected CountingInputStream(InputStream input) { super(input); }
        protected long getCount() { return count; }
        protected abstract void onBytesRead() throws IOException;
        @Override
        public int read() throws IOException {
            int value = super.read();
            if (value >= 0) { count++; onBytesRead(); }
            return value;
        }
        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int amount = super.read(buffer, offset, length);
            if (amount > 0) { count += amount; onBytesRead(); }
            return amount;
        }
    }


    @PluginMethod
    public void getPendingCrashReport(PluginCall call) {
        try {
            File reportFile = crashReportFile();
            File checkpointFile = generationCheckpointFile();
            StringBuilder report = new StringBuilder();
            if (reportFile.isFile() && reportFile.length() > 0 && reportFile.length() < 512 * 1024) {
                try (FileInputStream input = new FileInputStream(reportFile)) {
                    byte[] bytes = new byte[(int) reportFile.length()];
                    int offset = 0;
                    while (offset < bytes.length) {
                        int count = input.read(bytes, offset, bytes.length - offset);
                        if (count < 0) break;
                        offset += count;
                    }
                    report.append(new String(bytes, 0, offset, StandardCharsets.UTF_8));
                }
            }
            if (checkpointFile.isFile()) {
                try (FileInputStream input = new FileInputStream(checkpointFile)) {
                    byte[] bytes = new byte[(int) Math.min(checkpointFile.length(), 16 * 1024)];
                    int count = input.read(bytes);
                    if (count > 0) {
                        JSONObject checkpoint = new JSONObject(new String(bytes, 0, count, StandardCharsets.UTF_8));
                        report.append("\n\n=== LOCAL GENERATION WAS INTERRUPTED ===\n");
                        report.append("Last recorded progress: ").append(checkpoint.optInt("progress", 0)).append("%\n");
                        report.append("Checkpoint time: ").append(new java.util.Date(checkpoint.optLong("time"))).append("\n");
                        report.append("Device: ").append(checkpoint.optString("device", Build.MODEL)).append("\n");
                        report.append("Android: ").append(checkpoint.optString("android", Build.VERSION.RELEASE)).append("\n");
                        report.append("Memory at last checkpoint: free=")
                            .append(checkpoint.optLong("freeMemoryBytes")).append(" total=")
                            .append(checkpoint.optLong("totalMemoryBytes")).append(" max=")
                            .append(checkpoint.optLong("maxMemoryBytes")).append(" bytes\n");
                        report.append("Native heap at last checkpoint: allocated=")
                            .append(checkpoint.optLong("nativeHeapAllocatedBytes")).append(" free=")
                            .append(checkpoint.optLong("nativeHeapFreeBytes")).append(" size=")
                            .append(checkpoint.optLong("nativeHeapSizeBytes")).append(" bytes\n");
                        report.append("Process PSS: ").append(checkpoint.optLong("processPssKb")).append(" KB\n");
                        report.append("System available memory: ").append(checkpoint.optLong("systemAvailableMemoryBytes"))
                            .append(" bytes; total: ").append(checkpoint.optLong("systemTotalMemoryBytes"))
                            .append(" bytes; low-memory flag: ").append(checkpoint.optBoolean("systemLowMemory")).append("\n");
                        report.append("Android may have terminated Flux during local inference (for example, due to memory pressure). The checkpoint cannot prove the exact cause.\n");
                    }
                }
            }
            JSObject result = new JSObject();
            result.put("available", report.length() > 0);
            result.put("report", report.toString());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not read the saved crash report: " +
                (error.getMessage() == null ? "unknown error" : error.getMessage()));
        }
    }

    @PluginMethod
    public void exportCrashReport(PluginCall call) {
        try {
            File reportFile = crashReportFile();
            File checkpointFile = generationCheckpointFile();
            StringBuilder report = new StringBuilder();
            if (reportFile.isFile() && reportFile.length() > 0 && reportFile.length() < 512 * 1024) {
                try (FileInputStream input = new FileInputStream(reportFile)) {
                    byte[] bytes = new byte[(int) reportFile.length()];
                    int offset = 0;
                    while (offset < bytes.length) {
                        int count = input.read(bytes, offset, bytes.length - offset);
                        if (count < 0) break;
                        offset += count;
                    }
                    report.append(new String(bytes, 0, offset, StandardCharsets.UTF_8));
                }
            }
            if (checkpointFile.isFile()) {
                try (FileInputStream input = new FileInputStream(checkpointFile)) {
                    byte[] bytes = new byte[(int) Math.min(checkpointFile.length(), 16 * 1024)];
                    int count = input.read(bytes);
                    if (count > 0) {
                        JSONObject checkpoint = new JSONObject(new String(bytes, 0, count, StandardCharsets.UTF_8));
                        report.append("\n\n=== LOCAL GENERATION WAS INTERRUPTED ===\n");
                        report.append("Last recorded progress: ").append(checkpoint.optInt("progress", 0)).append("%\n");
                        report.append("Checkpoint time: ").append(new java.util.Date(checkpoint.optLong("time"))).append("\n");
                        report.append("Device: ").append(checkpoint.optString("device", Build.MODEL)).append("\n");
                        report.append("Android: ").append(checkpoint.optString("android", Build.VERSION.RELEASE)).append("\n");
                        report.append("Memory at last checkpoint: free=").append(checkpoint.optLong("freeMemoryBytes"))
                            .append(" total=").append(checkpoint.optLong("totalMemoryBytes"))
                            .append(" max=").append(checkpoint.optLong("maxMemoryBytes")).append(" bytes\n");
                        report.append("Native heap at last checkpoint: allocated=").append(checkpoint.optLong("nativeHeapAllocatedBytes"))
                            .append(" free=").append(checkpoint.optLong("nativeHeapFreeBytes"))
                            .append(" size=").append(checkpoint.optLong("nativeHeapSizeBytes")).append(" bytes\n");
                        report.append("Process PSS: ").append(checkpoint.optLong("processPssKb")).append(" KB\n");
                        report.append("System available memory: ").append(checkpoint.optLong("systemAvailableMemoryBytes"))
                            .append(" bytes; total: ").append(checkpoint.optLong("systemTotalMemoryBytes"))
                            .append(" bytes; low-memory flag: ").append(checkpoint.optBoolean("systemLowMemory")).append("\n");
                        report.append("Android may have terminated Flux during local inference; the checkpoint cannot prove the exact cause.\n");
                    }
                }
            }
            if (report.length() == 0) throw new IOException("There is no saved crash report to export.");
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, "Flux-crash-report.txt");
            values.put(MediaStore.Downloads.MIME_TYPE, "text/plain");
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("Android could not create the report in Downloads.");
            try (java.io.OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                if (output == null) throw new IOException("Android could not open the report in Downloads.");
                output.write(report.toString().getBytes(StandardCharsets.UTF_8));
                output.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.Downloads.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, ready, null, null);
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("uri", uri.toString());
            result.put("fileName", "Flux-crash-report.txt");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not export the crash report: " +
                (error.getMessage() == null ? "unknown error" : error.getMessage()));
        }
    }

    @PluginMethod
    public void clearCrashReport(PluginCall call) {
        File report = crashReportFile();
        File checkpoint = generationCheckpointFile();
        boolean cleared = (!report.exists() || report.delete()) &&
                          (!checkpoint.exists() || checkpoint.delete());
        if (cleared) call.resolve();
        else call.reject("Could not clear the saved crash report.");
    }

    private native void installNativeCrashHandler(String reportPath);
    private native int generateNative(String modelDirectory, String prompt, String outputPath, int steps, int seed);
    private native void cancelNative();
}
