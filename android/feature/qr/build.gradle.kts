plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.mybicocca.android.compose)
}

android {
    namespace = "it.attendance100.mybicocca.feature.qr"
}

dependencies {
    implementation(project(":core:resources"))
    implementation(project(":core:ui"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.play.services.mlkit.barcode)
}
