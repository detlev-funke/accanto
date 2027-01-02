// Bridge between Java (Native.java) and the Parakeet part of whisper.cpp.
#include <jni.h>
#include <string>
#include "parakeet.h"

static void quiet(ggml_log_level, const char *, void *) {} // nothing that was said belongs in a log

#define PROBE(type, name) extern "C" JNIEXPORT type JNICALL Java_org_accanto_sprachprobe_core_Native_##name

PROBE(jlong, open)(JNIEnv * env, jclass, jstring path) {
  parakeet_log_set(quiet, nullptr);
  auto params = parakeet_context_default_params();
  params.use_gpu = false;
  const char * p = env->GetStringUTFChars(path, nullptr);
  auto * ctx = parakeet_init_from_file_with_params(p, params);
  env->ReleaseStringUTFChars(path, p);
  return (jlong) ctx;
}

// 16 kHz, mono, −1…1. → UTF-8; null if it failed
PROBE(jbyteArray, hear)(JNIEnv * env, jclass, jlong at, jfloatArray sound, jint threads) {
  auto * ctx = (parakeet_context *) at;
  auto params = parakeet_full_default_params(PARAKEET_SAMPLING_GREEDY);
  params.n_threads = threads;
  params.no_context = true; // every piece stands on its own
  const jsize n = env->GetArrayLength(sound);
  jfloat * s = env->GetFloatArrayElements(sound, nullptr);
  const int failed = parakeet_full(ctx, params, s, n);
  env->ReleaseFloatArrayElements(sound, s, JNI_ABORT);
  if (failed) return nullptr;
  std::string text;
  for (int i = 0; i < parakeet_full_n_segments(ctx); i++) text += parakeet_full_get_segment_text(ctx, i);
  jbyteArray out = env->NewByteArray((jsize) text.size());
  env->SetByteArrayRegion(out, 0, (jsize) text.size(), (const jbyte *) text.data());
  return out;
}

PROBE(void, close)(JNIEnv *, jclass, jlong at) { parakeet_free((parakeet_context *) at); }
