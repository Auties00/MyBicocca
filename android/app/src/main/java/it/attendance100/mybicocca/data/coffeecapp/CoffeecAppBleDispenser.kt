package it.attendance100.mybicocca.data.coffeecapp

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import dagger.hilt.android.qualifiers.ApplicationContext
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.repository.CoffeecAppBluetoothUnavailableException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The offline vending-machine handshake: find the machine's peripheral, connect, negotiate a
 * 512-byte MTU, record the transaction server-side, then write the literal `OK` (or `KO`) to the
 * vendor characteristic. The machine dispenses against the recorded offline transaction.
 */
@Singleton
class CoffeecAppBleDispenser @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    fun isBluetoothEnabled(): Boolean =
        context.getSystemService(BluetoothManager::class.java)?.adapter?.isEnabled == true

    fun hasPermissions(): Boolean = requiredPermissions().all {
        context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    fun requiredPermissions(): List<String> = buildList {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            add(Manifest.permission.BLUETOOTH_SCAN)
            add(Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }

    /**
     * Authorises [qr]'s machine. [recordTransaction] runs after the GATT link is up and before
     * the write; if it throws, `KO` is written (best effort) and the exception is rethrown.
     */
    @SuppressLint("MissingPermission")
    suspend fun authorize(
        qr: OfflineDispenserQr,
        recordTransaction: suspend () -> Unit,
    ) = withContext(Dispatchers.IO) {
        if (!hasPermissions()) {
            throw CoffeecAppBluetoothUnavailableException("Bluetooth permission is missing.")
        }
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
            ?: throw CoffeecAppBluetoothUnavailableException("This device has no Bluetooth adapter.")
        if (!adapter.isEnabled) {
            throw CoffeecAppBluetoothUnavailableException("Bluetooth is turned off.")
        }
        val scanner = adapter.bluetoothLeScanner
            ?: throw CoffeecAppBluetoothUnavailableException("Bluetooth LE scanning is unavailable.")

        val device = findMachine(scanner, qr.machineId)
        val connection = CompletableDeferred<BluetoothGatt>()
        val mtu = CompletableDeferred<Int>()
        val services = CompletableDeferred<Boolean>()

        val gattCallback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    connection.complete(gatt)
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                    if (!connection.isCompleted) {
                        connection.completeExceptionally(
                            CoffeecAppBluetoothUnavailableException("Could not connect to the machine (status $status)."),
                        )
                    }
                    runCatching { gatt.close() }
                }
            }

            override fun onMtuChanged(gatt: BluetoothGatt, changedMtu: Int, status: Int) {
                if (!mtu.isCompleted) mtu.complete(if (status == BluetoothGatt.GATT_SUCCESS) changedMtu else -1)
            }

            override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
                if (!services.isCompleted) services.complete(status == BluetoothGatt.GATT_SUCCESS)
            }
        }

        val gatt = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
            ?: throw CoffeecAppBluetoothUnavailableException("Could not open a GATT connection.")

        try {
            withTimeout(20_000) { connection.await() }
        } catch (error: Throwable) {
            runCatching { gatt.disconnect() }
            runCatching { gatt.close() }
            if (error is CancellationException && !currentCoroutineContext().isActive) throw error
            throw if (error is CoffeecAppBluetoothUnavailableException) error
            else CoffeecAppBluetoothUnavailableException("Could not connect to the machine.", error)
        }

        try {
            if (!gatt.requestMtu(512)) {
                throw CoffeecAppBluetoothUnavailableException("The machine rejected the MTU request.")
            }
            val negotiated = try {
                withTimeout(10_000) { mtu.await() }
            } catch (error: TimeoutCancellationException) {
                throw CoffeecAppBluetoothUnavailableException("Could not negotiate the machine's MTU.", error)
            }
            if (negotiated <= 0) {
                throw CoffeecAppBluetoothUnavailableException("Could not negotiate the machine's MTU.")
            }

            if (!gatt.discoverServices()) {
                throw CoffeecAppBluetoothUnavailableException("Could not start service discovery.")
            }
            val discovered = try {
                withTimeout(10_000) { services.await() }
            } catch (error: TimeoutCancellationException) {
                throw CoffeecAppBluetoothUnavailableException("Could not read the machine's services.", error)
            }
            if (!discovered) {
                throw CoffeecAppBluetoothUnavailableException("Could not read the machine's services.")
            }

            val characteristic = gatt.getService(SERVICE_UUID)
                ?.getCharacteristic(CHARACTERISTIC_UUID)
                ?: throw CoffeecAppBluetoothUnavailableException(
                    "The machine did not expose its control characteristic.",
                )

            try {
                recordTransaction()
                write(gatt, characteristic, "OK")
            } catch (error: Throwable) {
                runCatching { write(gatt, characteristic, "KO") }
                throw error
            }
        } finally {
            runCatching { gatt.disconnect() }
            runCatching { gatt.close() }
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun findMachine(
        scanner: android.bluetooth.le.BluetoothLeScanner,
        machineId: String,
    ): BluetoothDevice {
        val found = CompletableDeferred<BluetoothDevice?>()
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val advertisedName = result.scanRecord?.deviceName ?: result.device.name
                if (advertisedName == machineId) {
                    found.complete(result.device)
                    runCatching { scanner.stopScan(this) }
                }
            }

            override fun onScanFailed(errorCode: Int) {
                found.completeExceptionally(
                    CoffeecAppBluetoothUnavailableException("Bluetooth scan failed (code $errorCode)."),
                )
            }
        }
        val filter = ScanFilter.Builder()
            .setServiceUuid(ParcelUuid(SERVICE_UUID))
            .build()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        return try {
            scanner.startScan(listOf(filter), settings, callback)
            withTimeout(20_000) { found.await() }
                ?: throw CoffeecAppBluetoothUnavailableException(
                    "No machine named \"$machineId\" was found nearby.",
                )
        } catch (error: Throwable) {
            if (error is CancellationException && !currentCoroutineContext().isActive) throw error
            throw if (error is CoffeecAppBluetoothUnavailableException) error
            else CoffeecAppBluetoothUnavailableException("The machine was not found in time.", error)
        } finally {
            runCatching { scanner.stopScan(callback) }
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun write(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8)
        val writeType = BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val result = gatt.writeCharacteristic(characteristic, bytes, writeType)
            if (result != 0) {
                throw CoffeecAppBluetoothUnavailableException("Could not send $value to the machine (code $result).")
            }
        } else {
            @Suppress("DEPRECATION")
            characteristic.writeType = writeType
            @Suppress("DEPRECATION")
            characteristic.value = bytes
            @Suppress("DEPRECATION")
            if (!gatt.writeCharacteristic(characteristic)) {
                throw CoffeecAppBluetoothUnavailableException("Could not send $value to the machine.")
            }
        }
        // writeWithoutResponse has no completion callback worth waiting for.
        delay(250)
    }

    private companion object {
        val SERVICE_UUID: UUID = UUID.fromString("e92a2ece-1440-4ede-9c6c-68b82ea22a00")
        val CHARACTERISTIC_UUID: UUID = UUID.fromString("e92a2ece-1440-4ede-9c6c-68b82ea22a01")
    }
}
