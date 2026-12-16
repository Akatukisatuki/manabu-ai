plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 署名の鍵は GitHub Actions が用意する（KEYSTORE_FILE などの環境変数）。無いときは署名なしのデバッグ版だけ作る。
val ksFile = System.getenv("KEYSTORE_FILE")

android {
    namespace = "app.manabu.ai"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.manabu.ai"
        minSdk = 28
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("VERSION_CODE") ?: "1")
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
            if (ksFile != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    // llama-server を「ライブラリ」として入れ、端末上で実行できる場所に展開させる
    packaging { jniLibs { useLegacyPackaging = true } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.documentfile:documentfile:1.0.1")
}
