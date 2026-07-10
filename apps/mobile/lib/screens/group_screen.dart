import 'dart:async';

import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../services/gd_audio_view.dart';
import '../services/mic_recorder.dart';
import 'report_screen.dart';

class GroupScreen extends StatefulWidget {
  final GdContext ctx;
  const GroupScreen({super.key, required this.ctx});

  @override
  State<GroupScreen> createState() => _GroupScreenState();
}

class _GroupScreenState extends State<GroupScreen> {
  final Backend _backend = Backend();
  final GdAudioController _audio = GdAudioController();
  final MicRecorder _mic = MicRecorder();
  final ScrollController _scroll = ScrollController();

  final List<GdTurn> _turns = [];
  late final DateTime _start;
  bool _active = true;
  bool _began = false;
  bool _turnBusy = false; // only one AI turn streams at a time (no overlap)
  bool _raised = false; // you raised a hand to jump in
  String _status = 'Connecting…';
  String _activeSpeaker = 'moderator';
  Completer<void>? _playbackWaiter;
  Timer? _warmTimer;

  @override
  void initState() {
    super.initState();
    _start = DateTime.now();
    _warmTimer = Timer.periodic(const Duration(seconds: 8), (_) {
      if (_active) _backend.warm();
    });
    _backend.warm();
    // The discussion starts once the hidden audio WebView is ready (_onAudioReady).
    // Fallback in case the WebView "ready" signal is missed.
    Future.delayed(const Duration(seconds: 3), () {
      if (mounted) _onAudioReady();
    });
  }

  void _onAudioReady() {
    if (_began) return;
    _began = true;
    _runGd();
  }

  void _onPlaybackComplete() {
    _playbackWaiter?.complete();
    _playbackWaiter = null;
  }

  @override
  void dispose() {
    _active = false;
    _warmTimer?.cancel();
    _mic.dispose();
    _scroll.dispose();
    super.dispose();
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

  double get _elapsed => DateTime.now().difference(_start).inMilliseconds / 1000.0;

  // The server's director decides who speaks next; we stream each AI turn,
  // open the mic when the moderator invites you, and let you jump in any time.
  Future<void> _runGd() async {
    if (!_active) return;
    if (_raised) {
      _raised = false;
      await _listen();
      return;
    }
    if (_turnBusy) return; // one AI turn at a time (no overlap)
    _turnBusy = true;

    _setStatus('Thinking…');
    var agentIdx = -1;
    var curWho = 'moderator';
    var curName = '';

    GdTurnResult res;
    try {
      res = await _backend.streamGdTurn(
        ctx: widget.ctx,
        history: List.of(_turns),
        turnIndex: _turns.length,
        elapsedSeconds: _elapsed,
        onMeta: (sid, name) {
          curWho = sid;
          curName = name;
          if (mounted) setState(() => _activeSpeaker = sid);
        },
        onChunk: (textSoFar, audioBase64) {
          if (!_active) return;
          final turn = GdTurn(role: 'agent', speaker: curName, speakerId: curWho, text: textSoFar);
          if (agentIdx < 0) {
            _turns.add(turn);
            agentIdx = _turns.length - 1;
            _setStatus('Speaking…');
          } else {
            _turns[agentIdx] = turn;
          }
          if (audioBase64.isNotEmpty) _audio.playChunk(audioBase64);
          if (mounted) setState(() {});
          _scrollToEnd();
        },
      );
    } catch (e) {
      _turnBusy = false;
      if (_active) _setStatus('Error: $e');
      return;
    }
    if (!_active) {
      _turnBusy = false;
      return;
    }

    _playbackWaiter = Completer<void>();
    _audio.endTurn();
    await _playbackWaiter!.future.timeout(const Duration(seconds: 90), onTimeout: () {});
    _turnBusy = false;
    if (!_active) return;

    if (res.done) {
      _finish();
      return;
    }
    // Moderator called on you, or you raised a hand mid-turn -> your turn now.
    if (_raised || res.inviteCandidate) {
      _raised = false;
      await _listen();
      return;
    }
    await _runGd();
  }

  Future<void> _listen() async {
    if (!_active) return;
    setState(() => _activeSpeaker = 'you');
    _setStatus('Listening… speak now');
    _backend.warm();

    String? path;
    try {
      path = await _mic.recordAnswer();
    } catch (e) {
      if (_active) _setStatus('Mic: $e');
    }
    if (!_active) return;

    if (path != null) {
      _setStatus('Transcribing…');
      try {
        final text = await _backend.transcribe(path);
        if (text.trim().isNotEmpty) {
          _turns.add(GdTurn(role: 'you', speaker: 'You', speakerId: 'you', text: text));
          if (mounted) setState(() {});
          _scrollToEnd();
        }
      } catch (e) {
        if (_active) _setStatus('Transcribe: $e');
      }
    }
    if (!_active) return;
    // Whether or not you spoke, the discussion carries on.
    await _runGd();
  }

  /// Raise a hand to jump into the discussion at any moment.
  void _raiseHand() {
    if (!_active) return;
    if (_status.startsWith('Listening') || _status.startsWith('Transcribing')) return;
    if (_turnBusy) {
      _raised = true;
      _audio.stop();
      _backend.cancelStream();
      if (_playbackWaiter != null && !_playbackWaiter!.isCompleted) {
        _playbackWaiter!.complete(); // the loop then opens your mic
        _playbackWaiter = null;
      }
    } else {
      _listen();
    }
  }

  Future<void> _finish() async {
    _active = false;
    _audio.stop();
    await _mic.cancel();
    _setStatus('Scoring your discussion…');
    try {
      final report =
          await _backend.fetchGdReport(widget.ctx.topic, widget.ctx.candidateName, _turns);
      _backend.saveSession({
        'kind': 'group_discussion',
        'topic': widget.ctx.topic,
        'difficulty': widget.ctx.difficulty,
        'transcript': _turns.map((t) => t.toJson()).toList(),
        'report': report.raw,
        'elapsed_seconds': _elapsed,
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

  bool _isTalking(String id) {
    if (id != _activeSpeaker) return false;
    if (id == 'you') return _status.startsWith('Listening');
    return _status == 'Speaking…';
  }

  @override
  Widget build(BuildContext context) {
    final members = [...kPanel, const PanelMember('you', 'You', 'Participant', 0xFF34D399)];
    return Scaffold(
      backgroundColor: const Color(0xFF0A0E18),
      body: Stack(
        children: [
          // Hidden audio engine (1x1, top-left) — plays the GD voices reliably.
          SizedBox(
            width: 1,
            height: 1,
            child: GdAudioView(
              controller: _audio,
              onReady: _onAudioReady,
              onComplete: _onPlaybackComplete,
            ),
          ),
          SafeArea(
            child: Column(
          children: [
            // Header
            Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                    decoration: BoxDecoration(
                      color: Colors.black.withOpacity(0.5),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(_status, style: const TextStyle(fontWeight: FontWeight.w500)),
                  ),
                  const Spacer(),
                  FilledButton.tonal(
                    onPressed: _active ? _finish : null,
                    style: FilledButton.styleFrom(
                      backgroundColor: Colors.red.shade400.withOpacity(0.2),
                      foregroundColor: Colors.red.shade200,
                    ),
                    child: const Text('Leave'),
                  ),
                ],
              ),
            ),
            // Meeting grid
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: GridView.count(
                  crossAxisCount: 2,
                  childAspectRatio: 1.15,
                  mainAxisSpacing: 10,
                  crossAxisSpacing: 10,
                  physics: const NeverScrollableScrollPhysics(),
                  children: members.map((m) => _tile(m, _isTalking(m.id))).toList(),
                ),
              ),
            ),
            // Transcript + actions
            Container(
              margin: const EdgeInsets.all(10),
              constraints: const BoxConstraints(maxHeight: 210),
              decoration: BoxDecoration(
                color: Colors.black.withOpacity(0.45),
                borderRadius: BorderRadius.circular(16),
              ),
              padding: const EdgeInsets.all(12),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Expanded(
                    child: _turns.isEmpty
                        ? const Center(
                            child: Text('The discussion will appear here…',
                                style: TextStyle(color: Colors.white38, fontSize: 13)))
                        : ListView.builder(
                            controller: _scroll,
                            itemCount: _turns.length,
                            itemBuilder: (_, i) {
                              final t = _turns[i];
                              final isYou = t.role == 'you';
                              final color = isYou
                                  ? Colors.green.shade300
                                  : Color(panelMember(t.speakerId)?.color ?? 0xFFA5B4FC);
                              return Padding(
                                padding: const EdgeInsets.symmetric(vertical: 4),
                                child: RichText(
                                  text: TextSpan(
                                    style: const TextStyle(fontSize: 14, height: 1.3),
                                    children: [
                                      TextSpan(
                                        text:
                                            '${(t.speaker.isEmpty ? (isYou ? "YOU" : "PANEL") : t.speaker).toUpperCase()}  ',
                                        style: TextStyle(
                                            fontWeight: FontWeight.bold, fontSize: 11, color: color),
                                      ),
                                      TextSpan(text: t.text),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
                  ),
                  if (_active && _status.startsWith('Listening'))
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text('🎙️ Listening — speak now, pause when done',
                          style: TextStyle(color: Color(0xFF6EE7B7), fontWeight: FontWeight.w500)),
                    )
                  else if (_active && !_status.startsWith('Transcribing'))
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _raiseHand,
                          icon: const Icon(Icons.front_hand, size: 18),
                          label: const Text('Jump in to speak'),
                          style: FilledButton.styleFrom(backgroundColor: Colors.green.shade600),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
        ],
      ),
    );
  }

  Widget _tile(PanelMember m, bool talking) {
    final color = Color(m.color);
    final active = m.id == _activeSpeaker;
    return Container(
      decoration: BoxDecoration(
        color: const Color(0xFF131A2A),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: active ? color : Colors.white10, width: active ? 2 : 1),
        boxShadow: talking
            ? [BoxShadow(color: color.withOpacity(0.45), blurRadius: 18, spreadRadius: 1)]
            : null,
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            height: 64,
            width: 64,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
              boxShadow:
                  talking ? [BoxShadow(color: color.withOpacity(0.7), blurRadius: 16)] : null,
            ),
            child: Text(
              m.name.isNotEmpty ? m.name[0] : '?',
              style: const TextStyle(
                  fontSize: 26, fontWeight: FontWeight.bold, color: Color(0xFF0B0F1A)),
            ),
          ),
          const SizedBox(height: 8),
          Text(m.name, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
          Text(m.role, style: const TextStyle(color: Colors.white38, fontSize: 11)),
          const SizedBox(height: 6),
          SizedBox(height: 16, child: talking ? _SpeakingBars(color: color) : _mutedMic()),
        ],
      ),
    );
  }

  Widget _mutedMic() => const Icon(Icons.mic_none, size: 15, color: Colors.white24);
}

/// Animated equalizer bars shown under the active speaker.
class _SpeakingBars extends StatefulWidget {
  final Color color;
  const _SpeakingBars({required this.color});

  @override
  State<_SpeakingBars> createState() => _SpeakingBarsState();
}

class _SpeakingBarsState extends State<_SpeakingBars> with SingleTickerProviderStateMixin {
  late final AnimationController _c =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 700))
        ..repeat(reverse: true);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (_, __) {
        return Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: List.generate(4, (i) {
            final phase = (_c.value + i * 0.22) % 1.0;
            final v = 1 - (2 * (phase - 0.5)).abs(); // triangle 0..1
            return Container(
              width: 3,
              height: 4 + 12 * v,
              margin: const EdgeInsets.symmetric(horizontal: 1.5),
              decoration: BoxDecoration(
                color: widget.color,
                borderRadius: BorderRadius.circular(2),
              ),
            );
          }),
        );
      },
    );
  }
}
