package com.tapaid.app

import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.ParcelUuid
import java.util.UUID

class TapAidBleManager(
    private val context: Context,
    private val onConnectionChanged: (connected: Boolean, deviceName: String) -> Unit,
    private val onTelemetrySample: (SensorSample) -> Unit,
    private val onAlertEventJson: (String) -> Unit
) {
    companion object {
        val SERVICE_UUID: UUID = UUID.fromString("4fafc201-1fb5-459e-8fcc-c5c9c331914b")
        val TELEMETRY_CHAR_UUID: UUID = UUID.fromString("beb5483e-36e1-4688-b7f5-ea07361b26a8")
        val ALERT_EVENT_CHAR_UUID: UUID = UUID.fromString("cba1d466-344c-4be3-ab3f-189f80dd7518")
        val NVS_CONFIG_CHAR_UUID: UUID = UUID.fromString("d2912856-56f3-4d62-a2a0-48b9e6c1e210")
        val CONTROL_CMD_CHAR_UUID: UUID = UUID.fromString("e9a01b22-8f12-4c11-9b34-70d91a54f001")
        val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    }

    private val bluetoothManager =
        context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
    private val adapter: BluetoothAdapter? = bluetoothManager.adapter
    private var activeGatt: BluetoothGatt? = null

    @SuppressLint("MissingPermission")
    fun scanAndConnect() {
        val scanner = adapter?.bluetoothLeScanner ?: return
        val filter = ScanFilter.Builder()
            .setServiceUuid(ParcelUuid(SERVICE_UUID))
            .build()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()

        scanner.startScan(listOf(filter), settings, object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                scanner.stopScan(this)
                connectDevice(result.device)
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun connectDevice(device: BluetoothDevice) {
        activeGatt = device.connectGatt(context, false, object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    onConnectionChanged(true, device.name ?: "TapAid-ESP32")
                    gatt.discoverServices()
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    onConnectionChanged(false, "Not paired")
                }
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                val service = gatt.getService(SERVICE_UUID) ?: return
                enableNotification(gatt, service.getCharacteristic(TELEMETRY_CHAR_UUID))
                enableNotification(gatt, service.getCharacteristic(ALERT_EVENT_CHAR_UUID))
            }

            override fun onCharacteristicChanged(
                gatt: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                value: ByteArray
            ) {
                when (characteristic.uuid) {
                    TELEMETRY_CHAR_UUID -> runCatching {
                        onTelemetrySample(TapAidBlePacketDecoder.decode(value))
                    }
                    ALERT_EVENT_CHAR_UUID -> onAlertEventJson(value.decodeToString())
                }
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun enableNotification(gatt: BluetoothGatt, char: BluetoothGattCharacteristic?) {
        if (char == null) return
        gatt.setCharacteristicNotification(char, true)
        val descriptor = char.getDescriptor(CCCD_UUID) ?: return
        descriptor.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        gatt.writeDescriptor(descriptor)
    }

    @SuppressLint("MissingPermission")
    fun sendCancelAlert() {
        val char = activeGatt?.getService(SERVICE_UUID)?.getCharacteristic(CONTROL_CMD_CHAR_UUID)
            ?: return
        char.value = "CANCEL_ALERT".encodeToByteArray()
        activeGatt?.writeCharacteristic(char)
    }

    @SuppressLint("MissingPermission")
    fun syncNvsConfig(jsonBytes: ByteArray) {
        val char = activeGatt?.getService(SERVICE_UUID)?.getCharacteristic(NVS_CONFIG_CHAR_UUID)
            ?: return
        char.value = jsonBytes
        activeGatt?.writeCharacteristic(char)
    }

    @SuppressLint("MissingPermission")
    fun disconnect() {
        activeGatt?.disconnect()
        activeGatt?.close()
        activeGatt = null
        onConnectionChanged(false, "Not paired")
    }
}
