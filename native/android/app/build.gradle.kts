plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ke.kenyaeye"
    compileSdk = 35

    defaultConfig {
        applicationId = "Com.devcode940.kenyanEye"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

val apiBaseUrl = providers.gradleProperty("KENYA_EYE_API_BASE_URL")
    .orElse("https://kenya-eye.vercel.app/api")
val firebaseApiKey = providers.gradleProperty("KENYA_EYE_FIREBASE_API_KEY")
    .orElse("AIzaSyBA12LOgz8Fj9BDHsVtL-dl1tZui7U0bW8")
val firebaseAppId = providers.gradleProperty("KENYA_EYE_FIREBASE_APP_ID")
    .orElse("1:684492045105:android:6d9f6d7646ca1f5e4d0e10")
val firebaseProjectId = providers.gradleProperty("KENYA_EYE_FIREBASE_PROJECT_ID")
    .orElse("kenya-eye-a3667")
val firebaseClientId = providers.gradleProperty("KENYA_EYE_FIREBASE_CLIENT_ID").orElse("")

android.defaultConfig.buildConfigField("String", "API_BASE_URL", "\"${apiBaseUrl.get()}\"")
android.defaultConfig.buildConfigField("String", "FIREBASE_API_KEY", "\"${firebaseApiKey.get()}\"")
android.defaultConfig.buildConfigField("String", "FIREBASE_APP_ID", "\"${firebaseAppId.get()}\"")
android.defaultConfig.buildConfigField("String", "FIREBASE_PROJECT_ID", "\"${firebaseProjectId.get()}\"")
android.defaultConfig.buildConfigField("String", "FIREBASE_CLIENT_ID", "\"${firebaseClientId.get()}\"")

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.android.gms:play-services-auth:21.2.0")
    testImplementation("junit:junit:4.13.2")
}
