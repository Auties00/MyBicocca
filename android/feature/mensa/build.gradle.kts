plugins {
    alias(libs.plugins.mybicocca.android.feature)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "it.attendance100.mybicocca.feature.mensa"
}

dependencies {
    implementation(project(":data"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.animation.graphics)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.androidx.vectordrawable.seekable)
    implementation(libs.coil.compose)
    implementation(libs.kotlinx.serialization.json)
}
