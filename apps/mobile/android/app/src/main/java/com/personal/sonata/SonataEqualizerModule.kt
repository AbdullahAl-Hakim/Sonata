package com.personal.sonata

import android.content.Intent
import android.media.audiofx.AudioEffect
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class SonataEqualizerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private val BAND_FREQS_HZ = floatArrayOf(
      31f, 63f, 125f, 250f, 500f, 1000f, 2000f, 4000f, 8000f, 16000f
    )
  }

  private var dynamics: DynamicsProcessing? = null
  private var legacyEq: Equalizer? = null
  private var engineName: String = "none"
  private var currentBands: FloatArray = FloatArray(10) { 0f }
  private var isEnabled: Boolean = false

  override fun getName(): String = "SonataEqualizer"

  private fun ensureInitialized(): Boolean {
    if (dynamics != null || legacyEq != null) return true

    // Primary: Android 9+ DynamicsProcessing with true 10-band Post-EQ
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        val config = DynamicsProcessing.Config.Builder(
          DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
          2, // stereo channels
          false, 0, // preEq
          false, 0, // mbc
          true, BAND_FREQS_HZ.size, // 10-band postEq
          true // limiter to prevent clipping
        ).build()

        val dp = DynamicsProcessing(0, 0, config)
        val postEq = DynamicsProcessing.Eq(true, true, BAND_FREQS_HZ.size)
        for (i in BAND_FREQS_HZ.indices) {
          val band = DynamicsProcessing.EqBand(true, BAND_FREQS_HZ[i], 0f)
          postEq.setBand(i, band)
        }
        dp.setPostEqAllChannelsTo(postEq)

        val limiter = DynamicsProcessing.Limiter(
          true, true, 0, 1f, 60f, 10f, -1.0f, 0f
        )
        dp.setLimiterAllChannelsTo(limiter)
        dp.enabled = false

        dynamics = dp
        engineName = "dynamics-10band"
        return true
      } catch (_: Throwable) {
        try {
          dynamics?.release()
        } catch (_: Throwable) {
        }
        dynamics = null
      }
    }

    // Fallback: Standard Android hardware Equalizer (maps 10 bands to device bands)
    try {
      val eq = Equalizer(0, 0)
      eq.enabled = false
      legacyEq = eq
      engineName = "android-eq-${eq.numberOfBands}band"
      return true
    } catch (_: Throwable) {
      legacyEq = null
      engineName = "none"
      return false
    }
  }

  @ReactMethod
  fun getStatus(promise: Promise) {
    val ok = ensureInitialized()
    val map = Arguments.createMap()
    map.putBoolean("available", ok)
    map.putString("engine", engineName)
    map.putBoolean("enabled", isEnabled)
    promise.resolve(map)
  }

  @ReactMethod
  fun setBands(bandsArray: ReadableArray, enabled: Boolean, promise: Promise) {
    val ok = ensureInitialized()
    if (!ok) {
      promise.resolve(false)
      return
    }

    val next = FloatArray(10) { i ->
      if (i < bandsArray.size()) {
        bandsArray.getDouble(i).toFloat().coerceIn(-12f, 12f)
      } else {
        0f
      }
    }
    currentBands = next
    val hasNonZero = next.any { abs(it) >= 0.1f }
    val shouldEnable = enabled && hasNonZero
    isEnabled = shouldEnable

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && dynamics != null) {
        val dp = dynamics!!
        val maxBoost = next.maxOrNull() ?: 0f
        // Gentle headroom compensation prevents distortion when boosting bass/treble
        val inputGainDb = if (maxBoost > 0f) -(maxBoost * 0.35f) else 0f
        dp.setInputGainAllChannelsTo(inputGainDb)

        for (i in BAND_FREQS_HZ.indices) {
          val band = DynamicsProcessing.EqBand(true, BAND_FREQS_HZ[i], next[i])
          dp.setPostEqBandAllChannelsTo(i, band)
        }
        dp.enabled = shouldEnable
        promise.resolve(true)
        return
      }

      val eq = legacyEq
      if (eq != null) {
        val numBands = eq.numberOfBands.toInt()
        val range = eq.bandLevelRange
        val minMb = range[0].toInt()
        val maxMb = range[1].toInt()

        for (b in 0 until numBands) {
          val centerHz = eq.getCenterFreq(b.toShort()) / 1000f
          // Find closest target band in our 10-band array
          var bestIdx = 0
          var bestDist = Float.MAX_VALUE
          for (i in BAND_FREQS_HZ.indices) {
            val dist = abs(BAND_FREQS_HZ[i] - centerHz)
            if (dist < bestDist) {
              bestDist = dist
              bestIdx = i
            }
          }
          val gainDb = next[bestIdx]
          val millibels = (gainDb * 100f).roundToInt().coerceIn(minMb, maxMb)
          eq.setBandLevel(b.toShort(), millibels.toShort())
        }
        eq.enabled = shouldEnable
        promise.resolve(true)
        return
      }
    } catch (_: Throwable) {
      // Ignore transient audiofx errors
    }

    promise.resolve(false)
  }

  @ReactMethod
  fun openSystemEqualizer(promise: Promise) {
    try {
      val activity = currentActivity
      if (activity == null) {
        promise.resolve(false)
        return
      }
      val intent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL)
      intent.putExtra(AudioEffect.EXTRA_AUDIO_SESSION, 0)
      intent.putExtra(AudioEffect.EXTRA_PACKAGE_NAME, reactContext.packageName)
      intent.putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
      if (intent.resolveActivity(reactContext.packageManager) != null) {
        activity.startActivityForResult(intent, 0)
        promise.resolve(true)
      } else {
        promise.resolve(false)
      }
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  override fun invalidate() {
    super.invalidate()
    try {
      dynamics?.release()
    } catch (_: Throwable) {
    }
    try {
      legacyEq?.release()
    } catch (_: Throwable) {
    }
    dynamics = null
    legacyEq = null
  }
}
