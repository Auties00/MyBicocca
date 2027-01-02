plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.mybicocca.android.hilt)
}

android {
    namespace = "it.attendance100.mybicocca.data.demo"
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":core:database"))
    implementation(project(":core:ui"))
    implementation(project(":domain"))
    implementation(project(":data"))
    implementation(libs.mybicocca.data.api)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.coil.compose)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.zxing.core)
}
