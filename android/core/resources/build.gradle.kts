plugins {
    alias(libs.plugins.android.library)
}

android {
    namespace = "it.attendance100.mybicocca.core.resources"
    compileSdk = 37

    defaultConfig {
        minSdk = 25
    }

    buildFeatures {
        buildConfig = false
        aidl = false
        resValues = false
        shaders = false
    }

    lint {
        checkReleaseBuilds = false
    }
}
