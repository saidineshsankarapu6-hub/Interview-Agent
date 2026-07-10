import 'dart:async';

import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

/// Records one spoken answer and auto-stops on silence (VAD), like the web app.
/// Returns the file path, or null if there wasn't enough real speech (noise).
class MicRecorder {
  final AudioRecorder _rec = AudioRecorder();

  // Tunables (dBFS: 0 = loudest, more negative = quieter).
  static const double _speechDb = -42; // above this counts as speech (low, so quiet voices register)
  static const int _minSpeechMs = 300; // need this much detected speech to accept
  static const int _captureMs = 1500; // ...OR this much recording -> accept anyway (VAD-miss safety net)
  static const int _silenceMs = 1600; // pause after speech => done
  static const int _maxMs = 25000; // give up after this

  Future<bool> hasPermission() => _rec.hasPermission();

  Future<String?> recordAnswer({bool requireSpeech = false}) async {
    if (!await _rec.hasPermission()) {
      throw Exception('Microphone permission denied');
    }
    final dir = await getTemporaryDirectory();
    final path = '${dir.path}/answer_${DateTime.now().millisecondsSinceEpoch}.m4a';

    await _rec.start(
      const RecordConfig(
        encoder: AudioEncoder.aacLc,
        sampleRate: 16000,
        numChannels: 1,
      ),
      path: path,
    );

    final completer = Completer<String?>();
    var speechMs = 0;
    var silenceMs = 0;
    final start = DateTime.now();
    Timer? timer;

    Future<void> finish() async {
      timer?.cancel();
      final out = await _rec.stop();
      final elapsed = DateTime.now().difference(start).inMilliseconds;
      // Accept if we heard real speech OR (unless requireSpeech) the clip is
      // long enough that the user clearly spoke. Push-to-talk rooms set
      // requireSpeech so a tap with no speech isn't fed to Whisper (which
      // otherwise hallucinates / loops on silence + room echo).
      final ok = speechMs >= _minSpeechMs || (!requireSpeech && elapsed >= _captureMs);
      if (!completer.isCompleted) completer.complete(ok ? out : null);
    }

    timer = Timer.periodic(const Duration(milliseconds: 150), (_) async {
      final amp = await _rec.getAmplitude();
      if (amp.current > _speechDb) {
        speechMs += 150;
        silenceMs = 0;
      } else if (speechMs > 0) {
        silenceMs += 150;
      }
      final elapsed = DateTime.now().difference(start).inMilliseconds;
      if (speechMs >= _minSpeechMs && silenceMs >= _silenceMs) {
        await finish();
      } else if (elapsed >= _maxMs) {
        await finish();
      }
    });

    return completer.future;
  }

  /// Force-stop early (e.g. user tapped stop). Returns path if there was speech.
  Future<void> cancel() async {
    if (await _rec.isRecording()) await _rec.stop();
  }

  void dispose() => _rec.dispose();
}
