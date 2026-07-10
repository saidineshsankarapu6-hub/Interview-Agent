import 'dart:async';

import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../services/mic_recorder.dart';
import '../widgets/avatar_view.dart';
import 'report_screen.dart';

class InterviewScreen extends StatefulWidget {
  final InterviewContext ctx;
  const InterviewScreen({super.key, required this.ctx});

  @override
  State<InterviewScreen> createState() => _InterviewScreenState();
}

class _InterviewScreenState extends State<InterviewScreen> {
  final AvatarController _avatar = AvatarController();
  final Backend _backend = Backend();
  final MicRecorder _mic = MicRecorder();
  final ScrollController _scroll = ScrollController();

  final List<Turn> _turns = [];
  int _qAsked = 0;
  late final DateTime _start;
  bool _active = true;
  bool _began = false;
  String _status = 'Connecting…';
  Completer<void>? _playbackWaiter;
  Timer? _warmTimer;

  @override
  void initState() {
    super.initState();
    _start = DateTime.now();
    _warmTimer = Timer.periodic(const Duration(seconds: 8), (_) {
      if (_active) _backend.warm();
    });
  }

  @override
  void dispose() {
    _active = false;
    _warmTimer?.cancel();
    _mic.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onAvatarReady() {
    if (_began) return;
    _began = true;
    _backend.warm();
    _runAgentTurn(const []);
  }

  void _onPlaybackComplete() {
    _playbackWaiter?.complete();
    _playbackWaiter = null;
  }

  void _setStatus(String s) {
    if (mounted) setState(() => _status = s);
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(_scroll.position.maxScrollExtent,
            duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
      }
    });
  }

  Future<void> _runAgentTurn(List<Turn> history) async {
    if (!_active) return;
    _setStatus('Thinking…');
    _avatar.setMode('thinking');
    var agentIdx = -1;
    final elapsed = DateTime.now().difference(_start).inMilliseconds / 1000.0;

    TurnResult res;
    try {
      res = await _backend.streamTurn(
        ctx: widget.ctx,
        history: history,
        questionNumber: _qAsked,
        elapsedSeconds: elapsed,
        onChunk: (textSoFar, audioBase64) {
          if (!_active) return;
          if (agentIdx < 0) {
            _turns.add(Turn('agent', textSoFar));
            agentIdx = _turns.length - 1;
            _avatar.setMode('speaking');
            _setStatus('Speaking…');
          } else {
            _turns[agentIdx] = Turn('agent', textSoFar);
          }
          if (audioBase64.isNotEmpty) _avatar.playChunk(audioBase64);
          if (mounted) setState(() {});
          _scrollToEnd();
        },
      );
    } catch (e) {
      if (_active) _setStatus('Error: $e');
      _avatar.setMode('idle');
      return;
    }
    if (!_active) return;

    // Wait for the avatar to finish speaking everything we queued.
    _playbackWaiter = Completer<void>();
    _avatar.endTurn();
    await _playbackWaiter!.future
        .timeout(const Duration(seconds: 90), onTimeout: () {});
    if (!_active) return;

    if (res.done) {
      _finish();
      return;
    }
    _qAsked++;
    await _listen();
  }

  Future<void> _listen() async {
    if (!_active) return;
    _avatar.setMode('listening');
    _setStatus('Listening… pause when done');
    _backend.warm();

    String? path;
    try {
      path = await _mic.recordAnswer();
    } catch (e) {
      if (_active) _setStatus('Mic: $e');
      _avatar.setMode('idle');
      return;
    }
    if (!_active) return;

    if (path == null) {
      _avatar.setMode('idle');
      _setStatus('Tap Answer to respond');
      return;
    }

    _setStatus('Transcribing…');
    String text;
    try {
      text = await _backend.transcribe(path);
    } catch (e) {
      if (_active) _setStatus('Transcribe: $e');
      _avatar.setMode('idle');
      return;
    }
    if (!_active) return;

    if (text.trim().isEmpty) {
      _avatar.setMode('idle');
      _setStatus('Tap Answer to respond');
      return;
    }

    _turns.add(Turn('you', text));
    if (mounted) setState(() {});
    _scrollToEnd();
    await _runAgentTurn(List.of(_turns));
  }

  /// Barge-in: stop the interviewer mid-sentence and start listening for the
  /// answer right away (the mobile equivalent of the web's Space / Interrupt).
  void _interrupt() {
    if (!_active) return;
    _avatar.stop(); // stop playback + clear the audio queue
    _backend.cancelStream(); // close the WS if it's still streaming this turn
    if (_playbackWaiter != null && !_playbackWaiter!.isCompleted) {
      _playbackWaiter!.complete(); // unblock the playback wait -> loop continues
      _playbackWaiter = null;
    }
  }

  Future<void> _finish() async {
    _active = false;
    _avatar.stop();
    await _mic.cancel();
    _setStatus('Generating feedback…');
    try {
      final report = await _backend.fetchReport(widget.ctx, _turns);
      final elapsed = DateTime.now().difference(_start).inMilliseconds / 1000.0;
      // Persist to the user's history (non-fatal if it fails).
      _backend.saveSession({
        'kind': 'interview',
        'role': widget.ctx.role,
        'difficulty': widget.ctx.difficulty,
        'jd': widget.ctx.jd,
        'resume': widget.ctx.resume,
        'transcript': _turns.map((t) => t.toJson()).toList(),
        'report': report.raw,
        'elapsed_seconds': elapsed,
      }).catchError((_) {});
      if (mounted) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => ReportScreen(report: report)),
        );
      }
    } catch (e) {
      if (mounted) _setStatus('Report failed: $e');
    }
  }

  bool get _idle =>
      _status == 'Tap Answer to respond' || _status.startsWith('Mic') ||
      _status.startsWith('Transcribe');

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          Positioned.fill(
            child: AvatarView(
              controller: _avatar,
              onReady: _onAvatarReady,
              onPlaybackComplete: _onPlaybackComplete,
            ),
          ),
          // Top bar: status + End
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                    decoration: BoxDecoration(
                      color: Colors.black.withOpacity(0.55),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(_status,
                        style: const TextStyle(fontWeight: FontWeight.w500)),
                  ),
                  const Spacer(),
                  FilledButton.tonal(
                    onPressed: _active ? _finish : null,
                    child: const Text('End'),
                  ),
                ],
              ),
            ),
          ),
          // Bottom: transcript + Answer
          Align(
            alignment: Alignment.bottomCenter,
            child: SafeArea(
              child: Container(
                margin: const EdgeInsets.all(10),
                constraints: const BoxConstraints(maxHeight: 280),
                decoration: BoxDecoration(
                  color: Colors.black.withOpacity(0.5),
                  borderRadius: BorderRadius.circular(16),
                ),
                padding: const EdgeInsets.all(12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Expanded(
                      child: ListView.builder(
                        controller: _scroll,
                        itemCount: _turns.length,
                        itemBuilder: (_, i) {
                          final t = _turns[i];
                          final isAgent = t.role == 'agent';
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            child: RichText(
                              text: TextSpan(
                                style: const TextStyle(fontSize: 14, height: 1.3),
                                children: [
                                  TextSpan(
                                    text: isAgent ? 'INTERVIEWER  ' : 'YOU  ',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 11,
                                      color: isAgent
                                          ? Colors.indigo.shade200
                                          : Colors.green.shade300,
                                    ),
                                  ),
                                  TextSpan(text: t.text),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    if (_active && _status == 'Speaking…')
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _interrupt,
                          icon: const Icon(Icons.mic, size: 18),
                          label: const Text('Interrupt & answer'),
                          style: FilledButton.styleFrom(
                            backgroundColor: Colors.amber.shade700,
                            foregroundColor: Colors.black,
                          ),
                        ),
                      ),
                    if (_active && _idle)
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: _listen,
                          child: const Text('🎤  Answer'),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
