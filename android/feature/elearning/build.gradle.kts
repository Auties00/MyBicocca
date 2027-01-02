plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.elearning"
}

dependencies {
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.session)
    implementation(libs.androidx.media3.ui.compose.material3)
    implementation(libs.coil.compose)
    implementation(libs.coil.gif)
    implementation(libs.coil.svg)
    implementation(libs.telephoto.zoomable)
    implementation(libs.telephoto.zoomable.coil)
    implementation(libs.highlights)
    implementation(libs.jsoup)
}
