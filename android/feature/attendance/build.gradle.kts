plugins {
    alias(libs.plugins.mybicocca.android.feature)
}

android {
    namespace = "it.attendance100.mybicocca.feature.attendance"
}

dependencies {
    implementation(project(":feature:qr"))
}
