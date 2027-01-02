plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "it.attendance100.mybicocca.domain"
}

dependencies {
    implementation(project(":core:resources"))
    implementation(project(":core:common"))
    implementation(libs.androidx.annotation)
    implementation(libs.javax.inject)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.serialization.json)
}
