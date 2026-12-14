package it.attendance100.mybicocca.core.version

/**
 * Runtime metadata populated by the `:app` module from its generated `BuildConfig`.
 *
 * Feature, data, and domain modules read this instead of referencing `BuildConfig` or
 * `MyBicoccaActivity` directly so they stay decoupled from the application shell.
 */
object AppBuildInfo {
    @Volatile
    private var initialized = false

    @Volatile
    private var _isDebug: Boolean = false

    @Volatile
    private var _buildType: String = "release"

    @Volatile
    private var _applicationId: String = "it.attendance100.mybicocca"

    @Volatile
    private var _versionName: String = "0.0.0"

    @Volatile
    private var _versionCode: Int = 1

    @Volatile
    private var _nightlyIdentifier: String = ""

    @Volatile
    private var _commitSha: String = ""

    @Volatile
    private var _telemetryUrl: String = ""

    const val MAIN_ACTIVITY_CLASS_NAME: String = "it.attendance100.mybicocca.MyBicoccaActivity"

    val isDebug: Boolean
        get() {
            ensureInitialized()
            return _isDebug
        }

    val buildType: String
        get() {
            ensureInitialized()
            return _buildType
        }

    val applicationId: String
        get() {
            ensureInitialized()
            return _applicationId
        }

    val versionName: String
        get() {
            ensureInitialized()
            return _versionName
        }

    val versionCode: Int
        get() {
            ensureInitialized()
            return _versionCode
        }

    val nightlyIdentifier: String
        get() {
            ensureInitialized()
            return _nightlyIdentifier
        }

    val commitSha: String
        get() {
            ensureInitialized()
            return _commitSha
        }

    val telemetryUrl: String
        get() {
            ensureInitialized()
            return _telemetryUrl
        }

    fun initialize(
        isDebug: Boolean,
        buildType: String,
        applicationId: String,
        versionName: String,
        versionCode: Int,
        nightlyIdentifier: String,
        commitSha: String,
        telemetryUrl: String,
    ) {
        _isDebug = isDebug
        _buildType = buildType
        _applicationId = applicationId
        _versionName = versionName
        _versionCode = versionCode
        _nightlyIdentifier = nightlyIdentifier
        _commitSha = commitSha
        _telemetryUrl = telemetryUrl
        initialized = true
    }

    private fun ensureInitialized() {
        if (initialized) return
        synchronized(this) {
            if (initialized) return
            // Fallback for pure-JVM unit tests in :app that exercise data/domain classes
            // without instantiating MyBicoccaApplication.
            runCatching {
                val cls = Class.forName("it.attendance100.mybicocca.BuildConfig")
                _isDebug = cls.getField("DEBUG").getBoolean(null)
                _buildType = cls.getField("BUILD_TYPE").get(null) as? String ?: _buildType
                _applicationId = cls.getField("APPLICATION_ID").get(null) as? String ?: _applicationId
                _versionName = cls.getField("VERSION_NAME").get(null) as? String ?: _versionName
                _versionCode = cls.getField("VERSION_CODE").getInt(null)
                _nightlyIdentifier = cls.getField("NIGHTLY_IDENTIFIER").get(null) as? String ?: _nightlyIdentifier
                _commitSha = cls.getField("COMMIT_SHA").get(null) as? String ?: _commitSha
                _telemetryUrl = cls.getField("TELEMETRY_URL").get(null) as? String ?: _telemetryUrl
            }
            initialized = true
        }
    }
}
