import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../config.dart';
import '../models.dart';
import '../services/backend.dart';
import '../services/gd_audio_view.dart';
import '../services/mic_recorder.dart';
import '../services/room_socket.dart';
import '../services/room_voice.dart';
import '../widgets/aurora_background.dart';

const _tileColors = [
  Color(0xFF818CF8), Color(0xFF34D399), Color(0xFFFCD34D), Color(0xFFF472B6),
  Color(0xFF22D3EE), Color(0xFFFB923C), Color(0xFFA78BFA), Color(0xFF4ADE80),
];
Color _colorFor(String name) {
  var h = 0;
  for (final c in name.codeUnits) {
    h = (h * 31 + c) & 0x7fffffff;
  }
  return _tileColors[h % _tileColors.length];
}

class RoomScreen extends StatefulWidget {
  final String code;
  final String name;
  const RoomScreen({super.key, required this.code, required this.name});

  @override
  State<RoomScreen> createState() => _RoomScreenState();
}

class _RoomScreenState extends State<RoomScreen> {
  final _backend = Backend();
  final _mic = MicRecorder();
  final _audio = GdAudioController();
  late final RoomSocket _sock;
  late final RoomVoice _voice;
  final _input = TextEditingController();

  Map _state = {};
  Map _you = {'name': '', 'is_host': false, 'id': ''};
  final List<RoomMsg> _messages = [];
  bool _thinking = false;
  List<Evaluation> _evals = [];
  String _summary = '';
  bool _ended = false;
  bool _voiceOn = false;
  bool _muted = false;
  bool _listening = false;
  bool _modSpeaking = false;
  String _lastSpeaker = '';
  Timer? _lastSpeakerTimer;
  bool _showCaptions = false;
  bool _showChat = false;
  String? _error;

  String get _status => (_state['status'] ?? 'lobby') as String;
  bool get _isHost => _you['is_host'] == true;

  @override
  void initState() {
    super.initState();
    _voice = RoomVoice((to, data) => _sock.rtc(to, data));
    _sock = RoomSocket(widget.code, widget.name);
    _sock.onWelcome = (you) {
      if (!mounted) return;
      setState(() => _you = you);
      _voice.setMyId((you['id'] ?? '') as String);
    };
    _sock.onState = (s) {
      if (!mounted) return;
      setState(() => _state = s);
      if (_voiceOn) {
        _voice.syncPeers((s['peers'] ?? []) as List);
      } else if (s['status'] == 'active') {
        _joinVoice();
      }
    };
    _sock.onHistory = (h) {
      if (!mounted) return;
      setState(() {
        _messages
          ..clear()
          ..addAll(h.map((e) => RoomMsg.fromJson(Map<String, dynamic>.from(e as Map))));
      });
    };
    _sock.onMessage = (m) {
      final msg = RoomMsg.fromJson(Map<String, dynamic>.from(m));
      if (mounted) setState(() => _thinking = false);
      _messages.add(msg);
      if (msg.role == 'moderator') {
        _speakModerator(msg.text);
      } else {
        _flashSpeaker(msg.speaker);
      }
      if (mounted) setState(() {});
    };
    _sock.onThinking = () {
      if (mounted) setState(() => _thinking = true);
    };
    _sock.onEnded = (evals, summary) {
      if (!mounted) return;
      setState(() {
        _thinking = false;
        _ended = true;
        _summary = summary;
        _evals = evals.map((e) => Evaluation.fromJson(Map<String, dynamic>.from(e as Map))).toList();
      });
    };
    _sock.onRtc = (from, data) {
      _voice.handleSignal(from, data);
    };
    _sock.onError = (d) {
      if (mounted) setState(() => _error = d);
    };
    _sock.connect();
  }

  @override
  void dispose() {
    _ended = true;
    _lastSpeakerTimer?.cancel();
    _sock.close();
    _voice.close();
    _mic.dispose();
    _input.dispose();
    super.dispose();
  }

  void _flashSpeaker(String name) {
    _lastSpeakerTimer?.cancel();
    if (mounted) setState(() => _lastSpeaker = name);
    _lastSpeakerTimer = Timer(const Duration(milliseconds: 2500), () {
      if (mounted) setState(() => _lastSpeaker = '');
    });
  }

  Future<void> _speakModerator(String text) async {
    try {
      final b64 = await _backend.tts(text);
      if (b64.isNotEmpty) {
        if (mounted) setState(() => _modSpeaking = true);
        _audio.playChunk(b64);
        _audio.endTurn();
      }
    } catch (_) {}
  }

  Future<void> _joinVoice() async {
    final ok = await _voice.start();
    if (!ok) {
      if (mounted) setState(() => _error = 'Mic unavailable — grant permission to talk. You can still type.');
      return;
    }
    if (mounted) setState(() => _voiceOn = true);
    await _voice.syncPeers((_state['peers'] ?? []) as List);
  }

  // Push-to-talk: record ONE deliberate utterance, transcribe it, contribute it.
  // (Continuous open-mic fought WebRTC for the mic and fed Whisper background
  // noise/echo, so the AI saw hallucinated text and peers heard degraded voice.)
  Future<void> _recordOne() async {
    if (_listening || _status != 'active') return;
    if (mounted) setState(() => _listening = true);
    try {
      final path = await _mic.recordAnswer(requireSpeech: true);
      if (path != null) {
        final text = await _backend.transcribe(path);
        if (text.trim().isNotEmpty) _sock.contribute(text.trim());
      }
    } catch (_) {}
    if (mounted) setState(() => _listening = false);
  }

  void _toggleMute() {
    setState(() => _muted = !_muted);
    _voice.setMuted(_muted);
  }

  void _send() {
    final t = _input.text.trim();
    if (t.isEmpty) return;
    _sock.contribute(t);
    _input.clear();
  }

  void _copyLink() {
    Clipboard.setData(ClipboardData(text: '${AppConfig.webBase}/?room=${widget.code}'));
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invite link copied')));
  }

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        body: Stack(
          children: [
            SizedBox(
              width: 1,
              height: 1,
              child: GdAudioView(
                controller: _audio,
                onComplete: () {
                  if (mounted) setState(() => _modSpeaking = false);
                },
              ),
            ),
            SafeArea(child: _ended ? _results() : (_status == 'lobby' ? _lobby() : _meeting())),
          ],
        ),
      ),
    );
  }

  Widget _header() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('LIVE ROOM · ${widget.code}',
                      style: const TextStyle(fontSize: 11, letterSpacing: 1, color: Colors.white54)),
                  Text((_state['topic'] ?? 'Loading…') as String,
                      maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                ],
              ),
            ),
            TextButton.icon(onPressed: _copyLink, icon: const Icon(Icons.link, size: 16), label: const Text('Invite')),
          ],
        ),
      );

  Widget _lobby() {
    return Column(
      children: [
        _header(),
        Expanded(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('👋', style: TextStyle(fontSize: 44)),
                  const SizedBox(height: 8),
                  const Text('Waiting in the lobby', style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 4),
                  const Text('Share the code, then the host starts the discussion.',
                      textAlign: TextAlign.center, style: TextStyle(color: Colors.white54)),
                  const SizedBox(height: 18),
                  SelectableText(widget.code,
                      style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, letterSpacing: 8)),
                  const SizedBox(height: 14),
                  OutlinedButton.icon(onPressed: _copyLink, icon: const Icon(Icons.copy), label: const Text('Copy invite link')),
                  const SizedBox(height: 16),
                  if (_isHost)
                    GradientButton(label: 'Start discussion', onPressed: () => _sock.start())
                  else
                    const Text('Waiting for the host to start…', style: TextStyle(color: Colors.white54)),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _meeting() {
    final participants = ((_state['participants'] ?? []) as List).cast<String>();
    final lastMod = _messages.where((m) => m.role == 'moderator').isEmpty
        ? null
        : _messages.lastWhere((m) => m.role == 'moderator');
    return Column(
      children: [
        _header(),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text(_error!, style: TextStyle(color: Colors.red.shade300, fontSize: 12)),
          ),
        Expanded(
          child: GridView.count(
            padding: const EdgeInsets.all(12),
            crossAxisCount: 2,
            childAspectRatio: 1.05,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            children: [
              _tile('David', 'Moderator', const Color(0xFFA5B4FC), _modSpeaking || _thinking, isMod: true),
              ...participants.map((p) => _tile(
                    p,
                    p == _you['name'] ? 'You' : (p == _state['host'] ? 'Host' : 'Participant'),
                    _colorFor(p),
                    _lastSpeaker == p,
                    muted: p == _you['name'] && _muted,
                  )),
            ],
          ),
        ),
        if (lastMod != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: GlassCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              radius: 24,
              child: Text.rich(TextSpan(children: [
                TextSpan(text: 'David: ', style: TextStyle(color: Colors.indigo.shade200, fontWeight: FontWeight.bold)),
                TextSpan(text: lastMod.text),
              ]), textAlign: TextAlign.center, maxLines: 3, overflow: TextOverflow.ellipsis),
            ),
          ),
        if (_showChat)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _input,
                    decoration: const InputDecoration(hintText: 'Type a point…', border: OutlineInputBorder(), isDense: true),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: _send, child: const Text('Send')),
              ],
            ),
          ),
        if (_showCaptions)
          Container(
            constraints: const BoxConstraints(maxHeight: 150),
            margin: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: ListView(
              reverse: true,
              children: _messages.reversed
                  .map((m) => Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Text.rich(TextSpan(children: [
                          TextSpan(
                            text: '${m.role == 'moderator' ? 'David' : m.speaker}: ',
                            style: TextStyle(
                                color: m.role == 'moderator' ? Colors.indigo.shade200 : Colors.white54,
                                fontWeight: FontWeight.bold,
                                fontSize: 12),
                          ),
                          TextSpan(text: m.text, style: const TextStyle(fontSize: 13)),
                        ])),
                      ))
                  .toList(),
            ),
          ),
        _controlBar(),
      ],
    );
  }

  Widget _controlBar() {
    return Padding(
      padding: const EdgeInsets.all(10),
      child: Wrap(
        alignment: WrapAlignment.center,
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          _speakBtn(),
          if (_voiceOn)
            _ctrl(_muted ? Icons.mic_off : Icons.mic, _muted ? 'Unmute' : 'Mute', _toggleMute, danger: _muted)
          else
            _ctrl(Icons.volume_up, 'Join audio', _joinVoice, primary: true),
          _ctrl(Icons.closed_caption, 'Captions', () => setState(() => _showCaptions = !_showCaptions), active: _showCaptions),
          _ctrl(Icons.chat_bubble_outline, 'Chat', () => setState(() => _showChat = !_showChat), active: _showChat),
          if (_isHost) ...[
            _ctrl(Icons.smart_toy_outlined, 'Moderator', () => _sock.askModerator()),
            _ctrl(Icons.stop_circle_outlined, 'End', () => _sock.end(), amber: true),
          ],
          _ctrl(Icons.call_end, 'Leave', () => Navigator.of(context).popUntil((r) => r.isFirst), danger: true),
        ],
      ),
    );
  }

  // The primary push-to-talk action: tap, speak one point, it auto-stops on
  // silence and gets transcribed + sent to the AI moderator.
  Widget _speakBtn() {
    final busy = _listening;
    return InkWell(
      onTap: (busy || _status != 'active') ? null : _recordOne,
      borderRadius: BorderRadius.circular(28),
      child: Container(
        height: 48,
        padding: const EdgeInsets.symmetric(horizontal: 18),
        decoration: BoxDecoration(
          gradient: busy ? null : const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFF8B5CF6)]),
          color: busy ? Colors.green.shade500 : null,
          borderRadius: BorderRadius.circular(28),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(busy ? Icons.graphic_eq : Icons.mic, size: 20, color: Colors.white),
            const SizedBox(width: 8),
            Text(busy ? 'Listening…' : 'Tap to speak',
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
          ],
        ),
      ),
    );
  }

  Widget _ctrl(IconData icon, String label, VoidCallback onTap,
      {bool active = false, bool danger = false, bool primary = false, bool amber = false}) {
    Color bg;
    if (danger) {
      bg = Colors.red.shade600;
    } else if (amber) {
      bg = Colors.amber.shade700;
    } else if (primary) {
      bg = const Color(0xFF6366F1);
    } else if (active) {
      bg = Colors.white.withOpacity(0.18);
    } else {
      bg = Colors.white.withOpacity(0.07);
    }
    return Tooltip(
      message: label,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(28),
        child: Container(
          height: 48,
          width: 48,
          decoration: BoxDecoration(color: bg, shape: BoxShape.circle),
          child: Icon(icon, size: 22, color: Colors.white),
        ),
      ),
    );
  }

  Widget _tile(String name, String sub, Color color, bool speaking, {bool isMod = false, bool muted = false}) {
    return GlassCard(
      padding: EdgeInsets.zero,
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          boxShadow: speaking
              ? [BoxShadow(color: color.withOpacity(0.55), blurRadius: 26, spreadRadius: 1)]
              : null,
          border: Border.all(color: speaking ? color : Colors.transparent, width: 2),
        ),
        child: Stack(
          children: [
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    height: 64,
                    width: 64,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: color,
                      shape: BoxShape.circle,
                      boxShadow: speaking ? [BoxShadow(color: color.withOpacity(0.7), blurRadius: 18)] : null,
                    ),
                    child: Text(isMod ? '🤖' : (name.isEmpty ? '?' : name[0].toUpperCase()),
                        style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold, color: Color(0xFF0B0F1A))),
                  ),
                  const SizedBox(height: 8),
                  Text(name, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                  Text(sub, style: const TextStyle(color: Colors.white54, fontSize: 11)),
                ],
              ),
            ),
            if (muted) const Positioned(right: 8, top: 8, child: Icon(Icons.mic_off, size: 16, color: Colors.white70)),
          ],
        ),
      ),
    );
  }

  Widget _results() {
    final ranked = [..._evals]..sort((a, b) => b.score.compareTo(a.score));
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const SizedBox(height: 8),
        const Text('Discussion results', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
        if (_summary.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(_summary, style: const TextStyle(color: Colors.white70)),
        ],
        const SizedBox(height: 14),
        ...ranked.asMap().entries.map((e) {
          final i = e.key;
          final ev = e.value;
          final isYou = ev.name == _you['name'];
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: GlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text('${i == 0 ? '🏆 ' : ''}${ev.name}${isYou ? '  (you)' : ''}',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                      ),
                      Text('${ev.score}/10',
                          style: TextStyle(fontWeight: FontWeight.bold, color: Colors.indigo.shade200)),
                    ],
                  ),
                  if (ev.strengths.isNotEmpty)
                    Text('+ ${ev.strengths}', style: TextStyle(color: Colors.green.shade300, fontSize: 12)),
                  if (ev.improvement.isNotEmpty)
                    Text('→ ${ev.improvement}', style: TextStyle(color: Colors.amber.shade300, fontSize: 12)),
                ],
              ),
            ),
          );
        }),
        const SizedBox(height: 12),
        GradientButton(
          label: 'Leave room',
          onPressed: () => Navigator.of(context).popUntil((r) => r.isFirst),
        ),
      ],
    );
  }
}
