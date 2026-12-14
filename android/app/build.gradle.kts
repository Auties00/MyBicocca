import com.google.firebase.crashlytics.buildtools.gradle.CrashlyticsExtension
import java.io.StringReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Properties
import java.util.TimeZone

// Plugins
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.android.gms.oss-licenses-plugin")
    id("com.google.devtools.ksp")
    id("com.google.dagger.hilt.android")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
}

val keystoreProperties: Properties = Properties().apply {
    val content = providers.fileContents(rootProject.layout.projectDirectory.file("keystore.properties"))
        .asText
        .orNull
    if (content != null) {
        load(StringReader(content))
    }
}

fun signingCredential(propertyKey: String, environmentKey: String): String? =
    keystoreProperties.getProperty(propertyKey) ?: providers.environmentVariable(environmentKey).orNull

// Version state lives in version.properties (committed). Read via Gradle providers without
// mutating files at configuration time so Configuration Cache, Build Cache, and UP-TO-DATE checks
// stay valid across builds. Callers can override with -PbuildNumber=N.
val versionProps: Properties = Properties().apply {
    val content = providers.fileContents(layout.projectDirectory.file("version.properties"))
        .asText
        .get()
    load(StringReader(content))
}
val appBaseVersionName: String = versionProps.getProperty("baseVersion")?.trim()
    ?: error("version.properties is missing baseVersion")

val VERSION_CODE_FLOOR = 2_000_000_000

val appVersionCode: Int = VERSION_CODE_FLOOR + appBaseVersionName.split(".")
    .map { it.toIntOrNull() ?: 0 }
    .let { (it.getOrElse(0) { 0 }) * 10_000 + (it.getOrElse(1) { 0 }) * 100 + it.getOrElse(2) { 0 } }

val nightlyBaseVersionName: String = appBaseVersionName.split(".")
    .map { it.toIntOrNull() ?: 0 }
    .toMutableList()
    .apply { if (isNotEmpty()) this[lastIndex] += 1 }
    .joinToString(".")

fun gitProvider(vararg args: String): Provider<String> = providers.exec {
    workingDir = rootDir
    commandLine("git", *args)
    isIgnoreExitValue = true
}.let { result ->
    result.result.zip(result.standardOutput.asText) { execResult, out ->
        if (execResult.exitValue == 0) out.trim() else ""
    }
}

val requestedTasks = gradle.startParameter.taskNames
val buildTaskWords = listOf("assemble", "install", "bundle", "package", "build")
val buildTaskNames = requestedTasks.filter { task ->
    buildTaskWords.any { task.contains(it, ignoreCase = true) }
}
val isNightlyRequested = requestedTasks.any { it.contains("nightly", ignoreCase = true) }
val isDebugOnlyInvocation = buildTaskNames.isNotEmpty() && buildTaskNames.all { task ->
    task.contains("debug", ignoreCase = true) &&
        listOf("demo", "nightly", "release").none { task.contains(it, ignoreCase = true) }
}
val enableAllAbiSplits: Boolean = providers.gradleProperty("enableAbiSplits")
    .map { it.toBoolean() }
    .getOrElse(
        requestedTasks.any { task ->
            val lower = task.lowercase()
            lower.contains("nightly") ||
                (lower.contains("release") && !lower.contains("demorelease") && !lower.contains("devrelease"))
        }
    )

val nightlyVersionName: String = if (isNightlyRequested) {
    val hasTag = gitProvider("rev-parse", "--verify", "--quiet", "refs/tags/$appBaseVersionName")
        .getOrElse("")
        .isNotEmpty()
    val count = if (hasTag) {
        gitProvider("rev-list", "--count", "refs/tags/$appBaseVersionName..HEAD")
            .getOrElse("")
            .toIntOrNull()
    } else {
        null
    }
    "$nightlyBaseVersionName-nightly" + (count?.let { ".$it" } ?: "")
} else {
    "$nightlyBaseVersionName-nightly"
}

val buildNumber: String = providers.gradleProperty("buildNumber")
    .orElse(providers.environmentVariable("GITHUB_RUN_NUMBER"))
    .orElse(versionProps.getProperty("buildNumber")?.trim() ?: "0")
    .get()

// Android config
android {
    signingConfigs {
        create("release") {
            val storePath = signingCredential("storeFile", "KEYSTORE_FILE")
            if (storePath != null) {
                storeFile = rootProject.file(storePath)
                storePassword = signingCredential("storePassword", "KEYSTORE_PASSWORD")
                keyAlias = signingCredential("keyAlias", "KEY_ALIAS")
                keyPassword = signingCredential("keyPassword", "KEY_PASSWORD")
            }
        }
    }
    namespace = "it.attendance100.mybicocca"
    compileSdk = 37

    defaultConfig {
        applicationId = "it.attendance100.mybicocca"
        minSdk = 25
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appBaseVersionName
        manifestPlaceholders["buildNumber"] = buildNumber

        val commitSha: String = providers.environmentVariable("GITHUB_SHA")
            .map { it.take(7) }
            .orElse(gitProvider("rev-parse", "--short=7", "HEAD"))
            .getOrElse("")
        buildConfigField("String", "NIGHTLY_IDENTIFIER", "\"\"")
        buildConfigField("String", "COMMIT_SHA", "\"$commitSha\"")
        buildConfigField("String", "TELEMETRY_URL", "\"\"")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
        aidl = false
        resValues = false
        shaders = false
    }

    lint {
        checkReleaseBuilds = false
    }

    buildTypes {
        val telemetryUrl = "https://web.mybicocca.it/relay/x/telemetry"
        val isCi = providers.environmentVariable("GITHUB_ACTIONS").orNull == "true"
        val nightlyIdentifier = if (isCi && isNightlyRequested) {
            val epochSeconds = gitProvider("show", "-s", "--format=%ct", "HEAD").orNull?.toLongOrNull()
            val tz = TimeZone.getTimeZone("Europe/Rome")
            val format = SimpleDateFormat("dd MMM yyyy, HH:mm")
            format.timeZone = tz
            format.format(Date((epochSeconds ?: (System.currentTimeMillis() / 1000L)) * 1000L))
        } else {
            ""
        }

        debug {
            isCrunchPngs = false
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        release {
            buildConfigField("String", "TELEMETRY_URL", "\"$telemetryUrl\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
        }
        create("demo") {
            initWith(getByName("debug"))
            versionNameSuffix = "-demo"
            matchingFallbacks += listOf("debug")
            isCrunchPngs = false
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("demoRelease") {
            initWith(getByName("release"))
            versionNameSuffix = "-demo"
            buildConfigField("String", "TELEMETRY_URL", "\"\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("devRelease") {
            initWith(getByName("release"))
            versionNameSuffix = "-dev"
            buildConfigField("String", "TELEMETRY_URL", "\"\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
            configure<CrashlyticsExtension> {
                mappingFileUploadEnabled = false
            }
        }
        create("nightly") {
            initWith(getByName("release"))
            versionNameSuffix = "-nightly"
            buildConfigField("String", "NIGHTLY_IDENTIFIER", "\"$nightlyIdentifier\"")
            buildConfigField("String", "TELEMETRY_URL", "\"$telemetryUrl\"")
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.getByName("release").takeIf { it.storeFile != null }
                ?: signingConfigs.getByName("debug")
        }
    }

    sourceSets {
        listOf("debug", "release", "nightly", "devRelease").forEach {
            getByName(it).java.directories.add("src/live/java")
            getByName(it).kotlin.directories.add("src/live/java")
        }
        // The golden fixtures the web app's tests read too, so both implementations are held to the same files.
        getByName("test").resources.directories.add("$rootDir/../common/fixtures")
        // The exported Room schemas, so the migration tests can build each older database.
        getByName("test").resources.directories.add("$projectDir/schemas")
        getByName("demoRelease").apply {
            java.directories.add("src/demo/java")
            kotlin.directories.add("src/demo/java")
            assets.directories.add("src/demo/assets")
            manifest.srcFile("src/demo/AndroidManifest.xml")
        }
    }

    splits {
        abi {
            val allAbis = listOf("armeabi-v7a", "arm64-v8a", "x86", "x86_64")
            reset()
            when {
                isDebugOnlyInvocation -> {
                    isEnable = true
                    val deviceAbis = providers.gradleProperty("android.injected.build.abi").orNull
                        ?.split(',')?.map(String::trim)?.filter { it in allAbis }
                    include(*deviceAbis.orEmpty().ifEmpty { listOf("arm64-v8a") }.toTypedArray())
                    isUniversalApk = false
                }
                enableAllAbiSplits -> {
                    isEnable = true
                    include(*allAbis.toTypedArray())
                    isUniversalApk = true
                }
                else -> {
                    // demo, demoRelease, devRelease only need a single universal APK.
                    isEnable = false
                    isUniversalApk = true
                }
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
            excludes += "/META-INF/LICENSE.md"
            excludes += "/META-INF/LICENSE-notice.md"
            excludes += "/META-INF/NOTICE.md"
            excludes += "/META-INF/versions/9/OSGI-INF/MANIFEST.MF"
            excludes += "DebugProbesKt.bin"
        }
    }

    androidResources {
        noCompress += listOf("pmtiles", "gz")
        localeFilters += listOf("it", "en")
    }

    testOptions {
        unitTests {
            isReturnDefaultValues = true
            isIncludeAndroidResources = true
        }
    }
}

tasks.withType<Test>().configureEach {
    maxHeapSize = "2g"
    jvmArgs("-XX:MaxMetaspaceSize=1g")
    maxParallelForks = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)
    forkEvery = 40
}

tasks.register("printNightlyVersion") {
    val version = nightlyVersionName
    doLast { println(version) }
}

androidComponents {
    beforeVariants(selector().withBuildType("demo")) { builder ->
        builder.hostTests[com.android.build.api.variant.HostTestBuilder.UNIT_TEST_TYPE]?.enable = true
    }
    onVariants { variant ->
        val isNightly = variant.buildType == "nightly"
        val fileVersion = if (isNightly) nightlyVersionName else appBaseVersionName

        variant.outputs.forEach { variantOutput ->
            val output = variantOutput as com.android.build.api.variant.impl.VariantOutputImpl
            if (isNightly) output.versionName.set(fileVersion)

            val abi = output.filters.find { it.filterType.toString() == "ABI" }?.identifier
            val newName = if (abi != null) {
                "mybicocca-$abi-v$fileVersion.apk"
            } else {
                "mybicocca-universal-v$fileVersion.apk"
            }
            output.outputFileName = newName
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

// Dependencies
dependencies {
    implementation("it.attendance100.mybicocca.data.remote:data-api:0.1")

    // Android & Compose
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.10.0")
    implementation("androidx.activity:activity-compose:1.12.2")
    implementation("androidx.core:core-splashscreen:1.2.0")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation(platform("androidx.compose:compose-bom:2026.03.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.compose.material3:material3:1.5.0-alpha19")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation-graphics")
    implementation("androidx.vectordrawable:vectordrawable-seekable:1.0.0")

    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")

    // Hilt
    implementation("com.google.dagger:hilt-android:2.59.2")
    ksp("com.google.dagger:hilt-android-compiler:2.59.2")
    implementation("androidx.hilt:hilt-navigation-compose:1.3.0")

    // Room
    implementation("androidx.room:room-runtime:2.8.4")
    implementation("androidx.room:room-ktx:2.8.4")
    ksp("androidx.room:room-compiler:2.8.4")

    // ViewModel + Lifecycle
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")

    // WorkManager
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("androidx.hilt:hilt-work:1.2.0")
    ksp("androidx.hilt:hilt-compiler:1.2.0")

    // DataStore
    implementation("androidx.datastore:datastore-preferences:1.1.4")

    // Unit Test dependencies
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
    testImplementation("io.mockk:mockk:1.14.2")
    testImplementation("io.ktor:ktor-client-mock:3.3.3")
    testImplementation("app.cash.turbine:turbine:1.2.0")
    testImplementation("com.google.truth:truth:1.4.4")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core-ktx:1.6.1")
    testImplementation("androidx.room:room-testing:2.8.4")
    testImplementation("com.google.dagger:hilt-android-testing:2.59.2")
    testImplementation(platform("androidx.compose:compose-bom:2026.03.01"))
    testImplementation("androidx.compose.ui:ui-test-junit4")
    kspTest("com.google.dagger:hilt-android-compiler:2.59.2")

    // Android Test dependencies
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.03.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("io.mockk:mockk-android:1.14.2")
    androidTestImplementation("com.google.truth:truth:1.4.4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")

    // Navigation 3
    implementation("androidx.navigation3:navigation3-runtime:1.2.0")
    implementation("androidx.navigation3:navigation3-ui:1.2.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-navigation3:2.10.0")
    implementation("com.google.android.gms:play-services-oss-licenses:17.3.0")
    implementation("androidx.biometric:biometric:1.1.0")

    // Haze for badge blur
    implementation("dev.chrisbanes.haze:haze:1.7.1")
    implementation("dev.chrisbanes.haze:haze-materials:1.7.1")

    // Kotlinx Serialization
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")

    // ML Kit GenAI (Gemini Nano on supported devices): voice dictation.
    implementation("com.google.mlkit:genai-speech-recognition:1.0.0-alpha1")

    // Ktor (compile-classpath engine & plugin for app-side GitHub Releases client)
    implementation("io.ktor:ktor-client-okhttp:3.3.3")
    implementation("io.ktor:ktor-client-content-negotiation:3.3.3")

    // Firebase
    implementation(platform("com.google.firebase:firebase-bom:34.16.0"))
    implementation("com.google.firebase:firebase-crashlytics")
    implementation("com.google.firebase:firebase-config")

    // MapLibre
    implementation("org.maplibre.gl:android-sdk:13.2.0")
    implementation("org.maplibre.gl:android-plugin-annotation-v9:3.0.2")

    // Media3
    val media3 = "1.10.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-session:$media3")
    implementation("androidx.media3:media3-ui-compose-material3:$media3")

    // In-app file viewer
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("io.coil-kt:coil-gif:2.7.0")
    implementation("io.coil-kt:coil-svg:2.7.0")
    implementation("me.saket.telephoto:zoomable:0.19.0")
    implementation("me.saket.telephoto:zoomable-image-coil:0.19.0")
    implementation("dev.snipme:highlights:1.1.0")

    // Custom Tabs
    implementation("androidx.browser:browser:1.9.0")

    // CameraX + unbundled Play Services ML Kit barcode
    val cameraX = "1.4.2"
    implementation("androidx.camera:camera-core:$cameraX")
    implementation("androidx.camera:camera-camera2:$cameraX")
    implementation("androidx.camera:camera-lifecycle:$cameraX")
    implementation("androidx.camera:camera-view:$cameraX")
    implementation("com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1")

    // Filament 3D engine + glTF loader (onboarding parametric 3D phone rig)
    val filament = "1.72.1"
    implementation("com.google.android.filament:filament-android:$filament")
    implementation("com.google.android.filament:gltfio-android:$filament")

    // Same-device Wireless Debugging -> WRITE_SECURE_SETTINGS (NFC-A UID emulation onboarding).
    implementation("com.github.MuntashirAkon:libadb-android:3.1.1") {
        exclude(group = "org.bouncycastle")
    }
    implementation("org.conscrypt:conscrypt-android:2.5.3")
    implementation("org.bouncycastle:bcpkix-jdk18on:1.81")
    implementation("org.bouncycastle:bcprov-jdk18on:1.81")
    implementation("org.lsposed.hiddenapibypass:hiddenapibypass:6.1")
    // QR codes of calendar folder share links
    implementation("com.google.zxing:core:3.5.3")
}

tasks.withType<Test>().matching { it.name == "testDemoUnitTest" }.configureEach {
    filter.includeTestsMatching("it.attendance100.mybicocca.demo.*")
}

configurations.matching { it.name.endsWith("UnitTestRuntimeClasspath") }.configureEach {
    exclude(group = "org.conscrypt", module = "conscrypt-android")
}

tasks.register("demoCheck") {
    group = "verification"
    description = "Assembles the demo build and checks the screenshot catalogue against the app's routes."
    dependsOn("assembleDemo", "testDemoUnitTest")
}
