package com.vr2yim.rc2500tracker;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbManager;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.hoho.android.usbserial.driver.UsbSerialDriver;
import com.hoho.android.usbserial.driver.UsbSerialPort;
import com.hoho.android.usbserial.driver.UsbSerialProber;

import java.io.IOException;
import java.util.List;
import java.util.Locale;

@CapacitorPlugin(name = "UsbCiv")
public class UsbCivPlugin extends Plugin {
    private static final String ACTION_USB_PERMISSION = "com.vr2yim.rc2500tracker.USB_PERMISSION";
    private static final int IC705_VENDOR_ID = 0x0c26;
    private static final int IC705_PRODUCT_ID = 0x0036;
    private static final int IC7300_VENDOR_ID = 0x10c4;
    private static final int IC7300_PRODUCT_ID = 0xea60;

    private final Object ioLock = new Object();
    private UsbSerialPort serialPort;
    private UsbDeviceConnection connection;
    private UsbDevice connectedDevice;
    private Thread readThread;
    private volatile boolean reading = false;
    private BroadcastReceiver detachReceiver;

    @PluginMethod
    public void listDevices(PluginCall call) {
        UsbManager manager = usbManager();
        if (manager == null) {
            call.reject("這台裝置沒有 USB 服務");
            return;
        }
        JSArray devices = new JSArray();
        for (UsbSerialDriver driver : UsbSerialProber.getDefaultProber().findAllDrivers(manager)) {
            UsbDevice device = driver.getDevice();
            JSObject item = new JSObject();
            item.put("deviceId", device.getDeviceId());
            item.put("vendorId", device.getVendorId());
            item.put("productId", device.getProductId());
            item.put("deviceName", device.getDeviceName());
            item.put("portCount", driver.getPorts().size());
            item.put("ic705", isIc705(device));
            item.put("ic7300", isIc7300(device));
            item.put("radio", isRadio(device));
            devices.put(item);
        }
        JSObject result = new JSObject();
        result.put("devices", devices);
        call.resolve(result);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("目前沒有前景 Activity，無法請求 USB 權限");
            return;
        }
        activity.runOnUiThread(() -> connectOnMain(call));
    }

    @PluginMethod
    public void write(PluginCall call) {
        String hex = call.getString("hex");
        byte[] bytes;
        try {
            bytes = parseHex(hex);
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        if (bytes.length == 0) {
            call.reject("沒有可寫入的 CI-V 資料");
            return;
        }
        synchronized (ioLock) {
            if (serialPort == null) {
                call.reject("USB 尚未連線");
                return;
            }
            try {
                serialPort.write(bytes, 500);
            } catch (IOException error) {
                call.reject("USB 寫入失敗：" + error.getMessage());
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        closePort();
        call.resolve();
    }

    private void connectOnMain(PluginCall call) {
        UsbManager manager = usbManager();
        if (manager == null) {
            call.reject("這台裝置沒有 USB 服務");
            return;
        }
        int portIndex = call.getInt("portIndex", 0);
        int baudRate = call.getInt("baudRate", 19200);
        Integer deviceId = call.getInt("deviceId");
        UsbSerialDriver driver = findDriver(manager, deviceId);
        if (driver == null) {
            call.reject("找不到電台 USB 串口（IC-705 0C26:0036 或 IC-7300 10C4:EA60）");
            return;
        }
        UsbDevice device = driver.getDevice();
        // IC-7300 是單串口 CP2102，強制 Port 0。
        if (isIc7300(device)) portIndex = 0;
        if (manager.hasPermission(device)) {
            openPort(call, manager, driver, portIndex, baudRate);
            return;
        }
        requestPermission(call, manager, driver, portIndex, baudRate);
    }

    private void requestPermission(PluginCall call, UsbManager manager, UsbSerialDriver driver, int portIndex, int baudRate) {
        Context context = getContext();
        UsbDevice device = driver.getDevice();
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context receiverContext, Intent intent) {
                if (!ACTION_USB_PERMISSION.equals(intent.getAction())) return;
                unregisterQuietly(this);
                boolean granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false);
                if (!granted) {
                    call.reject("USB 權限被拒絕");
                    return;
                }
                openPort(call, manager, driver, portIndex, baudRate);
            }
        };
        IntentFilter filter = new IntentFilter(ACTION_USB_PERMISSION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            context.registerReceiver(receiver, filter);
        }
        Intent explicit = new Intent(ACTION_USB_PERMISSION).setPackage(context.getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, explicit, flags);
        manager.requestPermission(device, pending);
    }

    private void openPort(PluginCall call, UsbManager manager, UsbSerialDriver driver, int portIndex, int baudRate) {
        List<UsbSerialPort> ports = driver.getPorts();
        if (portIndex < 0 || portIndex >= ports.size()) {
            call.reject("USB 埠不存在，這台裝置有 " + ports.size() + " 個埠");
            return;
        }
        closePort();
        UsbDevice device = driver.getDevice();
        UsbDeviceConnection opened = manager.openDevice(device);
        if (opened == null) {
            call.reject("無法開啟 USB 裝置");
            return;
        }
        UsbSerialPort port = ports.get(portIndex);
        try {
            port.open(opened);
            port.setParameters(baudRate, 8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE);
            port.setDTR(true);
            port.setRTS(false);
        } catch (IOException error) {
            try {
                port.close();
            } catch (IOException ignored) {
                // 開啟失敗時盡量關掉半開的埠。
            }
            opened.close();
            call.reject("無法開啟 CI-V 串口：" + error.getMessage());
            return;
        }
        synchronized (ioLock) {
            serialPort = port;
            connection = opened;
            connectedDevice = device;
        }
        watchDetach(device);
        startReadLoop();
        JSObject result = new JSObject();
        result.put("deviceId", device.getDeviceId());
        result.put("vendorId", device.getVendorId());
        result.put("productId", device.getProductId());
        result.put("deviceName", device.getDeviceName());
        result.put("portIndex", portIndex);
        result.put("baudRate", baudRate);
        call.resolve(result);
    }

    private void startReadLoop() {
        reading = true;
        readThread = new Thread(() -> {
            byte[] buffer = new byte[1024];
            while (reading) {
                UsbSerialPort port;
                synchronized (ioLock) {
                    port = serialPort;
                }
                if (port == null) break;
                int count;
                try {
                    count = port.read(buffer, 100);
                } catch (IOException error) {
                    if (reading) notifyDisconnected("USB 串口已中斷");
                    break;
                }
                if (count > 0) {
                    JSObject payload = new JSObject();
                    payload.put("hex", toHex(buffer, count));
                    notifyListeners("usbData", payload);
                }
            }
        }, "usb-civ-read");
        readThread.start();
    }

    private void watchDetach(UsbDevice device) {
        Context context = getContext();
        detachReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context receiverContext, Intent intent) {
                if (!UsbManager.ACTION_USB_DEVICE_DETACHED.equals(intent.getAction())) return;
                UsbDevice detached = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
                if (detached == null || connectedDevice == null) return;
                if (detached.getDeviceId() != connectedDevice.getDeviceId()) return;
                notifyDisconnected("USB 裝置已拔除");
            }
        };
        IntentFilter filter = new IntentFilter(UsbManager.ACTION_USB_DEVICE_DETACHED);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(detachReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            context.registerReceiver(detachReceiver, filter);
        }
    }

    private void notifyDisconnected(String message) {
        JSObject payload = new JSObject();
        payload.put("message", message);
        notifyListeners("usbDisconnected", payload);
        closePort();
    }

    private void closePort() {
        reading = false;
        Thread thread = readThread;
        readThread = null;
        if (thread != null && thread != Thread.currentThread()) {
            thread.interrupt();
            try {
                thread.join(500);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
        }
        if (detachReceiver != null) {
            unregisterQuietly(detachReceiver);
            detachReceiver = null;
        }
        synchronized (ioLock) {
            if (serialPort != null) {
                try {
                    serialPort.close();
                } catch (IOException ignored) {
                    // 拔線時關閉可能已經失敗。
                }
            }
            serialPort = null;
            if (connection != null) connection.close();
            connection = null;
            connectedDevice = null;
        }
    }

    private void unregisterQuietly(BroadcastReceiver receiver) {
        try {
            getContext().unregisterReceiver(receiver);
        } catch (IllegalArgumentException ignored) {
            // 接收器可能已經解除註冊。
        }
    }

    private UsbSerialDriver findDriver(UsbManager manager, Integer deviceId) {
        List<UsbSerialDriver> drivers = UsbSerialProber.getDefaultProber().findAllDrivers(manager);
        if (deviceId != null) {
            for (UsbSerialDriver driver : drivers) {
                if (driver.getDevice().getDeviceId() == deviceId) return driver;
            }
            return null;
        }
        UsbSerialDriver ic705 = null;
        UsbSerialDriver ic7300 = null;
        for (UsbSerialDriver driver : drivers) {
            UsbDevice device = driver.getDevice();
            if (isIc705(device) && ic705 == null) ic705 = driver;
            if (isIc7300(device) && ic7300 == null) ic7300 = driver;
        }
        if (ic705 != null) return ic705;
        if (ic7300 != null) return ic7300;
        return null;
    }

    private static boolean isIc705(UsbDevice device) {
        return device.getVendorId() == IC705_VENDOR_ID && device.getProductId() == IC705_PRODUCT_ID;
    }

    private static boolean isIc7300(UsbDevice device) {
        return device.getVendorId() == IC7300_VENDOR_ID && device.getProductId() == IC7300_PRODUCT_ID;
    }

    private static boolean isRadio(UsbDevice device) {
        return isIc705(device) || isIc7300(device);
    }

    private UsbManager usbManager() {
        return (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
    }

    private static String toHex(byte[] data, int length) {
        StringBuilder builder = new StringBuilder(length * 2);
        for (int index = 0; index < length; index += 1) {
            builder.append(String.format(Locale.US, "%02X", data[index] & 0xff));
        }
        return builder.toString();
    }

    private static byte[] parseHex(String hex) {
        if (hex == null) return new byte[0];
        String clean = hex.replaceAll("\\s+", "");
        if ((clean.length() & 1) != 0) throw new IllegalArgumentException("十六進位長度必須是偶數");
        byte[] bytes = new byte[clean.length() / 2];
        try {
            for (int index = 0; index < bytes.length; index += 1) {
                bytes[index] = (byte) Integer.parseInt(clean.substring(index * 2, index * 2 + 2), 16);
            }
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("十六進位內容不對");
        }
        return bytes;
    }
}
