package com.vr2yim.rc2500tracker;

import android.Manifest;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Process;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "UsbAudioBridge",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class UsbAudioBridgePlugin extends Plugin {
    private static final int SAMPLE_RATE = 48000;

    private final Object audioLock = new Object();
    private AudioRecord rxRecord;
    private AudioTrack rxTrack;
    private AudioRecord txRecord;
    private AudioTrack txTrack;
    private Thread rxThread;
    private Thread txThread;
    private volatile boolean rxRunning = false;
    private volatile boolean txRunning = false;
    private volatile boolean monitorWanted = false;
    private volatile float monitorGain = 0.5f;

    @PluginMethod
    public void getAudioDevices(PluginCall call) {
        if (!ensureMicrophone(call, "audioPermission")) return;
        call.resolve(describeDevices());
    }

    @PluginMethod
    public void startMonitor(PluginCall call) {
        if (!ensureMicrophone(call, "audioPermission")) return;
        Double volume = call.getDouble("volume");
        if (volume != null) monitorGain = clamp(volume.floatValue());
        beginMonitor(call);
    }

    @PluginMethod
    public void stopMonitor(PluginCall call) {
        stopMonitorInternal();
        call.resolve();
    }

    @PluginMethod
    public void setMonitorVolume(PluginCall call) {
        Double volume = call.getDouble("volume");
        if (volume == null) {
            call.reject("音量必須介於 0.0 與 1.0");
            return;
        }
        monitorGain = clamp(volume.floatValue());
        call.resolve();
    }

    @PluginMethod
    public void startTxAudio(PluginCall call) {
        if (!ensureMicrophone(call, "audioPermission")) return;
        beginTx(call);
    }

    @PluginMethod
    public void stopTxAudio(PluginCall call) {
        stopTxInternal();
        if (monitorWanted) resumeMonitor();
        call.resolve();
    }

    @PermissionCallback
    private void audioPermission(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("需要麥克風權限才能使用 USB 音訊");
            return;
        }
        String method = call.getMethodName();
        if ("getAudioDevices".equals(method)) {
            call.resolve(describeDevices());
            return;
        }
        if ("startTxAudio".equals(method)) {
            beginTx(call);
            return;
        }
        Double volume = call.getDouble("volume");
        if (volume != null) monitorGain = clamp(volume.floatValue());
        beginMonitor(call);
    }

    private boolean ensureMicrophone(PluginCall call, String callback) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) return true;
        requestPermissionForAlias("microphone", call, callback);
        return false;
    }

    private void beginMonitor(PluginCall call) {
        AudioDeviceInfo usbInput = findDevice(AudioManager.GET_DEVICES_INPUTS, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET);
        AudioDeviceInfo speaker = findDevice(AudioManager.GET_DEVICES_OUTPUTS, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
        if (usbInput == null || speaker == null) {
            call.reject("為防止音訊迴授（Feedback），電台接收輸入必須為 USB Audio CODEC");
            return;
        }
        stopTxInternal();
        stopMonitorInternal();
        try {
            AudioRecord record = buildRecord(MediaRecorder.AudioSource.MIC, usbInput);
            AudioTrack track = buildTrack(speaker);
            synchronized (audioLock) {
                rxRecord = record;
                rxTrack = track;
                monitorWanted = true;
                rxRunning = true;
            }
            record.startRecording();
            track.play();
            track.setVolume(1f);
            rxThread = new Thread(() -> pump(record, track, true), "usb-audio-rx");
            rxThread.start();
            call.resolve();
        } catch (RuntimeException error) {
            stopMonitorInternal();
            call.reject(error.getMessage() == null ? "無法開始 USB 監聽" : error.getMessage());
        }
    }

    private void beginTx(PluginCall call) {
        synchronized (audioLock) {
            if (rxTrack != null) {
                rxTrack.pause();
                rxTrack.setVolume(0f);
            }
        }
        AudioDeviceInfo usbOutput = findDevice(AudioManager.GET_DEVICES_OUTPUTS, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET);
        AudioDeviceInfo mic = findDevice(AudioManager.GET_DEVICES_INPUTS, AudioDeviceInfo.TYPE_BUILTIN_MIC);
        if (usbOutput == null || mic == null) {
            if (monitorWanted) resumeMonitor();
            call.reject("為防止音訊迴授（Feedback），發射必須使用手機咪與 IC-705 的 USB 音訊輸出");
            return;
        }
        stopTxInternal();
        try {
            AudioRecord record = buildRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, mic);
            AudioTrack track = buildTrack(usbOutput);
            synchronized (audioLock) {
                txRecord = record;
                txTrack = track;
                txRunning = true;
            }
            record.startRecording();
            track.play();
            track.setVolume(1f);
            txThread = new Thread(() -> pump(record, track, false), "usb-audio-tx");
            txThread.start();
            call.resolve();
        } catch (RuntimeException error) {
            stopTxInternal();
            if (monitorWanted) resumeMonitor();
            call.reject(error.getMessage() == null ? "無法開始 USB 發射音訊" : error.getMessage());
        }
    }

    private void pump(AudioRecord record, AudioTrack track, boolean monitor) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        short[] buffer = new short[960];
        while (monitor ? rxRunning : txRunning) {
            int count = record.read(buffer, 0, buffer.length);
            if (count <= 0) continue;
            if (monitor) {
                if (txRunning) continue;
                applyGain(buffer, count, monitorGain);
            }
            track.write(buffer, 0, count, AudioTrack.WRITE_BLOCKING);
        }
    }

    private void resumeMonitor() {
        synchronized (audioLock) {
            if (rxTrack == null || !monitorWanted) return;
            rxTrack.setVolume(monitorGain);
            rxTrack.play();
        }
    }

    private void stopMonitorInternal() {
        rxRunning = false;
        monitorWanted = false;
        joinThread(rxThread);
        rxThread = null;
        synchronized (audioLock) {
            releaseRecord(rxRecord);
            releaseTrack(rxTrack);
            rxRecord = null;
            rxTrack = null;
        }
    }

    private void stopTxInternal() {
        txRunning = false;
        joinThread(txThread);
        txThread = null;
        synchronized (audioLock) {
            releaseRecord(txRecord);
            releaseTrack(txTrack);
            txRecord = null;
            txTrack = null;
        }
    }

    private AudioRecord buildRecord(int source, AudioDeviceInfo device) {
        int min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (min <= 0) throw new IllegalStateException("這台手機不支援 48000 Hz 單聲道錄音");
        AudioRecord record = new AudioRecord.Builder()
            .setAudioSource(source)
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SAMPLE_RATE)
                .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                .build())
            .setBufferSizeInBytes(min * 2)
            .build();
        if (!record.setPreferredDevice(device)) {
            record.release();
            throw new IllegalStateException("無法鎖定指定的音訊輸入");
        }
        return record;
    }

    private AudioTrack buildTrack(AudioDeviceInfo device) {
        int min = AudioTrack.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (min <= 0) throw new IllegalStateException("這台手機不支援 48000 Hz 單聲道播放");
        AudioTrack.Builder builder = new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build())
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SAMPLE_RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build())
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(min * 2);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY);
        }
        AudioTrack track = builder.build();
        if (!track.setPreferredDevice(device)) {
            track.release();
            throw new IllegalStateException("無法鎖定指定的音訊輸出");
        }
        return track;
    }

    private JSObject describeDevices() {
        JSObject result = new JSObject();
        result.put("usbInput", findDevice(AudioManager.GET_DEVICES_INPUTS, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET) != null);
        result.put("usbOutput", findDevice(AudioManager.GET_DEVICES_OUTPUTS, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET) != null);
        result.put("builtinSpeaker", findDevice(AudioManager.GET_DEVICES_OUTPUTS, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) != null);
        result.put("builtinMic", findDevice(AudioManager.GET_DEVICES_INPUTS, AudioDeviceInfo.TYPE_BUILTIN_MIC) != null);
        return result;
    }

    private AudioDeviceInfo findDevice(int direction, int... types) {
        AudioManager manager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (manager == null) return null;
        AudioDeviceInfo[] devices = manager.getDevices(direction);
        for (int type : types) {
            for (AudioDeviceInfo info : devices) {
                if (info.getType() == type) return info;
            }
        }
        return null;
    }

    private static void applyGain(short[] buffer, int count, float gain) {
        if (gain >= 0.999f) return;
        for (int index = 0; index < count; index += 1) {
            int sample = Math.round(buffer[index] * gain);
            if (sample > 32767) sample = 32767;
            if (sample < -32768) sample = -32768;
            buffer[index] = (short) sample;
        }
    }

    private static float clamp(float volume) {
        return Math.max(0f, Math.min(1f, volume));
    }

    private static void joinThread(Thread thread) {
        if (thread == null) return;
        try {
            thread.join(500);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    private static void releaseRecord(AudioRecord record) {
        if (record == null) return;
        try {
            record.stop();
        } catch (IllegalStateException ignored) {
            // 尚未 start 時 stop 會失敗。
        }
        record.release();
    }

    private static void releaseTrack(AudioTrack track) {
        if (track == null) return;
        try {
            track.pause();
            track.flush();
            track.stop();
        } catch (IllegalStateException ignored) {
            // 尚未 play 時 stop 會失敗。
        }
        track.release();
    }

    @Override
    protected void handleOnDestroy() {
        stopTxInternal();
        stopMonitorInternal();
        super.handleOnDestroy();
    }
}
