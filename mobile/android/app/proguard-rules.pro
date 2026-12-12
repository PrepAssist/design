# Add project specific ProGuard rules here.
# React Native
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-dontwarn com.facebook.react.**
-dontwarn com.facebook.hermes.**

# Firebase & Google Sign-In
-keep class com.google.firebase.** { *; }
-keep class io.invertase.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn io.invertase.firebase.**
-dontwarn com.google.android.gms.**

# Nitro Modules & Reanimated / Worklets
-keep class com.margelo.nitro.** { *; }
-dontwarn com.margelo.nitro.**
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.worklets.** { *; }

# App Native Modules
-keep class com.prepassist.app.ShareIntentModule { *; }
-keep class com.prepassist.app.ShareIntentPackage { *; }

# Notifee
-keep class io.invertase.notifee.** { *; }
-dontwarn io.invertase.notifee.**

# React Native IAP / Billing
-keep class com.dooboolab.reactnativeiap.** { *; }
-dontwarn com.dooboolab.reactnativeiap.**

# Razorpay Checkout
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.razorpay.** { *; }
-dontwarn com.razorpay.**

# Singular SDK
-keep class com.singular.sdk.** { *; }
-keep public class com.android.installreferrer.** { *; }
-keep public class com.google.android.gms.ads.identifier.** { *; }
-dontwarn com.singular.sdk.**

# OkHttp / Okio / Kotlin
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class kotlin.** { *; }
-dontwarn kotlin.**
-keep class com.reactnativecommunity.asyncstorage.** { *; }
-keepattributes *Annotation*
-keepattributes SourceFile,LineNumberTable
-keep public class * extends java.lang.Exception
-keep class co.apptailor.googlesignin.** { *; }
-keep class com.android.billingclient.** { *; }
-keep @com.facebook.proguard.annotations.DoNotStrip class * { *; }
-keepclassmembers class * {
  @com.facebook.proguard.annotations.DoNotStrip *;
}

# react-native-pdf / pdfium
-keep class com.shockwave.** { *; }
-keepclassmembers class com.shockwave.** { *; }
