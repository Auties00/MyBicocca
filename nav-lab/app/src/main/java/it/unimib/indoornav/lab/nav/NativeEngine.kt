package it.unimib.indoornav.lab.nav

/** JNI entry points of libnavigation_ffi (common/navigation-engine/ffi). */
internal object NativeEngine {
    init {
        System.loadLibrary("navigation_ffi")
    }

    external fun create(beaconsJson: String, walkableJson: String, seed: Long): Long
    external fun destroy(handle: Long)
    external fun pushAccel(handle: Long, tNs: Long, x: Double, y: Double, z: Double)
    external fun pushGyro(handle: Long, tNs: Long, x: Double, y: Double, z: Double)
    external fun pushGameRotation(handle: Long, tNs: Long, x: Double, y: Double, z: Double, w: Double)
    external fun pushPressure(handle: Long, tNs: Long, hpa: Double)
    external fun pushBeacon(handle: Long, tNs: Long, id: String, rssi: Double)

    /** Fills [out] (12 values: the estimate, then where to draw it) with the latest; false before the first one. */
    external fun latest(handle: Long, out: DoubleArray): Boolean
}
