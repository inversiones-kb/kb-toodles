# Toodles (Android)

The web app in a WebView plus what a browser cannot do. Prototype (2027-01-02): a foreground service keeps the voice
call listening in the background, with Pausar / Seguir / Colgar in the notification. Web changes arrive by deploying the
web; the APK only changes when this folder does.

- Build: `./gradlew :app:assembleDebug` (JDK 22, see `gradle.properties`; `-PappOrigin=https://...` for another address).
- Install: `adb install -r app/build/outputs/apk/debug/app-debug.apk`, or copy the APK to the phone and open it.
- It finds the call screen by its button labels (`VoiceCall.tsx`): renaming one needs the same change in `MainActivity.kt`.
- Not in the prototype: web push notifications (a WebView has none), choosing photos or files, widget.
