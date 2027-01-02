plugins {
    alias(libs.plugins.mybicocca.android.library)
    alias(libs.plugins.mybicocca.android.hilt)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "it.attendance100.mybicocca.data"
}

dependencies {
    implementation(project(":core:resources"))
    implementation(project(":core:common"))
    implementation(project(":core:database"))
    implementation(project(":domain"))
    api(libs.mybicocca.data.api)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.security.crypto)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.ktor.client.okhttp)
    implementation(libs.ktor.client.content.negotiation)

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.crashlytics)
    implementation(libs.firebase.config)

    implementation(libs.mlkit.genai.speech)

    // Same-device Wireless Debugging -> WRITE_SECURE_SETTINGS (NFC-A UID emulation onboarding).
    implementation(libs.libadb.android) {
        exclude(group = "org.bouncycastle")
    }
    implementation(libs.conscrypt.android)
    implementation(libs.bouncycastle.bcpkix)
    implementation(libs.bouncycastle.bcprov)
}
