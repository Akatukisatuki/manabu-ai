plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 署名の鍵は GitHub Actions が用意する（KEYSTORE_FILE などの環境変数）。無いときはデバッグ用の署名になる。
val ksFile = System.getenv("KEYSTORE_FILE")

android {
    namespace = "app.manabu.avatarcam"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.manabu.avatarcam"
        minSdk = 29
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "0.1." + (System.getenv("VERSION_CODE") ?: "1")
        ndk { abiFilters += listOf("arm64-v8a") }
    }
    signingConfigs {
        if (ksFile != null) {
            create("release") {
                storeFile = file(ksFile)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = "manabu"
                keyPassword = System.getenv("KEYSTORE_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (ksFile != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
    // 解析モデルとアバターは圧縮せずに入れる（MediaPipe がそのまま読めるように）
    androidResources { noCompress += listOf("tflite", "task", "vrm") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.all { it.environment("AVATAR_FIXTURE", System.getenv("AVATAR_FIXTURE") ?: "") } }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    val camerax = "1.4.1"
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("com.google.mediapipe:tasks-vision:0.10.21")
    val filament = "1.75.1"
    implementation("com.google.android.filament:filament-android:$filament")
    implementation("com.google.android.filament:gltfio-android:$filament")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
