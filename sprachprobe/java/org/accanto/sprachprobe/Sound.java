package org.accanto.sprachprobe;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaRecorder;
import android.net.Uri;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.function.BooleanSupplier;
import java.util.function.LongConsumer;
import org.accanto.sprachprobe.core.Pieces;
import org.accanto.sprachprobe.core.Resampler;

/** A voice message or the microphone → file with 16 bit, 16 kHz, mono. The file lies in the app's cache and is deleted afterwards. */
final class Sound {
  private static final long LONGEST = 20 * 60 * 2L * Pieces.RATE; // bytes
  private Sound() { }

  private static void write(OutputStream out, short[] s) throws IOException {
    byte[] b = new byte[s.length * 2];
    ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().put(s); out.write(b);
  }

  static void decode(Context c, Uri from, File to) throws IOException {
    MediaExtractor x = new MediaExtractor(); MediaCodec codec = null;
    try (OutputStream out = new BufferedOutputStream(new FileOutputStream(to))) {
      x.setDataSource(c, from, null);
      MediaFormat f = null;
      for (int i = 0; i < x.getTrackCount() && f == null; i++) if (String.valueOf(x.getTrackFormat(i).getString(MediaFormat.KEY_MIME)).startsWith("audio/")) { f = x.getTrackFormat(i); x.selectTrack(i); }
      if (f == null) throw new IOException("no sound");
      codec = MediaCodec.createDecoderByType(f.getString(MediaFormat.KEY_MIME)); codec.configure(f, null, null, 0); codec.start();
      MediaCodec.BufferInfo info = new MediaCodec.BufferInfo(); MediaFormat now = f; Resampler r = null; boolean fed = false; long written = 0; int idle = 0;
      while (written < LONGEST) {
        int in = fed ? -1 : codec.dequeueInputBuffer(10_000);
        if (in >= 0) {
          int n = x.readSampleData(codec.getInputBuffer(in), 0); fed = n < 0;
          codec.queueInputBuffer(in, 0, Math.max(0, n), Math.max(0, x.getSampleTime()), fed ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0); if (!fed) x.advance();
        }
        int at = codec.dequeueOutputBuffer(info, 10_000);
        if (at == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) now = codec.getOutputFormat();
        if (at < 0) { if (fed && ++idle > 500) throw new IOException("decoder is stuck"); continue; }
        idle = 0;
        if (info.size > 0) {
          if (r == null) r = new Resampler(now.getInteger(MediaFormat.KEY_SAMPLE_RATE));
          ByteBuffer b = codec.getOutputBuffer(at); b.position(info.offset).limit(info.offset + info.size);
          short[] mono = mono(b.slice().order(ByteOrder.nativeOrder()), now.getInteger(MediaFormat.KEY_CHANNEL_COUNT), now.containsKey(MediaFormat.KEY_PCM_ENCODING) ? now.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT);
          short[] s = r.add(mono, mono.length); write(out, s); written += s.length * 2L;
        }
        codec.releaseOutputBuffer(at, false);
        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
      }
      if (r == null) throw new IOException("empty");
      write(out, r.end());
    } catch (IllegalStateException | IllegalArgumentException | SecurityException e) { throw new IOException(e); } finally { x.release(); if (codec != null) codec.release(); }
  }
  private static short[] mono(ByteBuffer b, int channels, int encoding) throws IOException {
    boolean real = encoding == AudioFormat.ENCODING_PCM_FLOAT;
    if (!real && encoding != AudioFormat.ENCODING_PCM_16BIT) throw new IOException("format " + encoding);
    short[] out = new short[b.remaining() / (real ? 4 : 2) / channels];
    for (int i = 0; i < out.length; i++) { float sum = 0; for (int c = 0; c < channels; c++) sum += real ? b.getFloat() * 32767 : b.getShort(); out[i] = (short) Math.max(-32768, Math.min(32767, Math.round(sum / channels))); }
    return out;
  }

  /** Until `stopped`; the permission is already there. */
  @SuppressLint("MissingPermission") static void record(File to, LongConsumer seconds, BooleanSupplier stopped) throws IOException {
    int room = Math.max(Pieces.RATE, AudioRecord.getMinBufferSize(Pieces.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT));
    AudioRecord r = new AudioRecord(MediaRecorder.AudioSource.MIC, Pieces.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room);
    try (OutputStream out = new BufferedOutputStream(new FileOutputStream(to))) {
      if (r.getState() != AudioRecord.STATE_INITIALIZED) throw new IOException("microphone");
      r.startRecording(); short[] s = new short[Pieces.RATE / 10];
      for (long n = 0; !stopped.getAsBoolean() && n * 2 < LONGEST; seconds.accept(n / Pieces.RATE)) {
        int got = r.read(s, 0, s.length);
        if (got < 0) throw new IOException("microphone " + got);
        write(out, java.util.Arrays.copyOf(s, got)); n += got;
      }
    } finally { r.release(); }
  }
}
