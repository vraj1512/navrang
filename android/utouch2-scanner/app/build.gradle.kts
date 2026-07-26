plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val apiBase = providers.gradleProperty("NAVRANG_API_BASE")
    .orElse("https://api.nj.zexus.co/api")
val approvedRegion = providers.gradleProperty("SEUIC_APPROVED_REGION").orElse("")
val verificationPower = providers.gradleProperty("SEUIC_VERIFY_POWER").orElse("10")
val tidByteLength = providers.gradleProperty("SEUIC_TID_BYTE_LENGTH").orElse("12")
val scanTimeoutMillis = providers.gradleProperty("SEUIC_INVENTORY_TIMEOUT_MS").orElse("100")
val batchTallyEnabled = providers.gradleProperty("SEUIC_BATCH_TALLY_ENABLED").orElse("true")

android {
    namespace = "com.navrang.rfidscanner"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.navrang.rfidscanner"
        minSdk = 30
        targetSdk = 35
        versionCode = 5
        versionName = "1.1.2"

        buildConfigField("String", "API_BASE_URL", "\"${apiBase.get()}\"")
        buildConfigField("String", "SEUIC_APPROVED_REGION", "\"${approvedRegion.get()}\"")
        buildConfigField("int", "SEUIC_VERIFY_POWER", verificationPower.get())
        buildConfigField("int", "SEUIC_TID_BYTE_LENGTH", tidByteLength.get())
        buildConfigField("int", "SEUIC_INVENTORY_TIMEOUT_MS", scanTimeoutMillis.get())
        manifestPlaceholders["seuicApprovedRegion"] = approvedRegion.get()
        manifestPlaceholders["seuicVerificationPower"] = verificationPower.get()
        manifestPlaceholders["seuicTidByteLength"] = tidByteLength.get()
        manifestPlaceholders["seuicScanTimeoutMillis"] = scanTimeoutMillis.get()
        manifestPlaceholders["seuicBatchTallyEnabled"] = batchTallyEnabled.get()
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            // Keep the first device-validation build unminified. The OEM implementation lives
            // in a system shared library and its shrinker behavior is not documented.
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    testOptions { unitTests.isReturnDefaultValues = true }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.10.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("com.google.android.material:material:1.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-moshi:2.11.0")
    implementation("com.squareup.moshi:moshi-kotlin:1.15.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")
    implementation("io.coil-kt:coil:2.7.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // Compile-time signatures only. UTouch2 supplies the real implementation as
    // the required com.seuic.uhf system shared library.
    compileOnly(files("libs/uhf.jar"))

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("androidx.arch.core:core-testing:2.2.0")
    androidTestImplementation("androidx.test:core-ktx:1.6.1")
    androidTestImplementation("androidx.test.ext:junit-ktx:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
}
