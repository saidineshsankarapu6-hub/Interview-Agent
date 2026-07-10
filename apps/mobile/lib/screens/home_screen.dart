import 'package:flutter/material.dart';

import '../models.dart';
import '../services/auth_store.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';
import 'admin_screen.dart';
import 'group_setup_screen.dart';
import 'history_detail_screen.dart';
import 'room_setup_screen.dart';
import 'setup_screen.dart';
import 'subscribe_screen.dart';

class HomeScreen extends StatefulWidget {
  final AppUser user;
  final VoidCallback onSignedOut;
  const HomeScreen({super.key, required this.user, required this.onSignedOut});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _backend = Backend();
  List<SessionSummary> _sessions = [];
  Entitlement? _entitlement;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh() async {
    try {
      final results = await Future.wait([_backend.listSessions(), _backend.getEntitlement()]);
      if (mounted) {
        setState(() {
          _sessions = results[0] as List<SessionSummary>;
          _entitlement = results[1] as Entitlement;
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _signOut() async {
    await AuthStore.clear();
    widget.onSignedOut();
  }

  Future<void> _remove(int id) async {
    setState(() => _sessions = _sessions.where((s) => s.id != id).toList());
    await _backend.deleteSession(id);
  }

  Future<void> _startMode(Widget setup) async {
    if (_entitlement != null && !_entitlement!.canStart) {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SubscribeScreen()));
    } else {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => setup));
    }
    _refresh();
  }

  String _fmtDuration(double sec) {
    final m = (sec / 60).round();
    return m <= 0 ? '<1 min' : '$m min';
  }

  String _fmtDate(String iso) {
    final d = DateTime.tryParse(iso)?.toLocal();
    if (d == null) return '';
    return '${d.day}/${d.month} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final avg = _sessions.isEmpty
        ? '—'
        : (_sessions.fold<double>(0, (a, s) => a + s.overallScore) / _sessions.length).toStringAsFixed(1);
    final e = _entitlement;
    final total = (e?.credits ?? 0) + (e?.freeLeft ?? 0);

    return Scaffold(
      body: AuroraBackground(
        child: SafeArea(
          child: RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Row(
                  children: [
                    Container(
                      height: 44,
                      width: 44,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFFD946EF)]),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: const Icon(Icons.mic_rounded, size: 24, color: Colors.white),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Welcome back', style: TextStyle(color: Colors.white54, fontSize: 13)),
                          Text(
                            widget.user.name.isNotEmpty ? widget.user.name : widget.user.email,
                            style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    ),
                    if (e?.isAdmin ?? false)
                      IconButton(
                        tooltip: 'Admin',
                        icon: const Icon(Icons.admin_panel_settings_outlined),
                        onPressed: () => Navigator.of(context)
                            .push(MaterialPageRoute(builder: (_) => const AdminScreen())),
                      ),
                    IconButton(tooltip: 'Sign out', icon: const Icon(Icons.logout, size: 20), onPressed: _signOut),
                  ],
                ),
                const SizedBox(height: 14),
                GlassCard(
                  onTap: (e?.isAdmin ?? false)
                      ? null
                      : () async {
                          await Navigator.of(context)
                              .push(MaterialPageRoute(builder: (_) => const SubscribeScreen()));
                          _refresh();
                        },
                  child: Row(
                    children: [
                      const Text('🎟️', style: TextStyle(fontSize: 22)),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text((e?.isAdmin ?? false) ? 'Admin — unlimited' : '$total interview${total == 1 ? '' : 's'} left',
                                style: const TextStyle(fontWeight: FontWeight.bold)),
                            Text(
                              (e?.isAdmin ?? false)
                                  ? 'Unlimited access'
                                  : (e?.freeLeft ?? 0) > 0
                                      ? '${e?.freeLeft} free trial + ${e?.credits} credits'
                                      : '${e?.credits ?? 0} credits · tap to top up',
                              style: const TextStyle(color: Colors.white54, fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                      if (!(e?.isAdmin ?? false))
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFFD946EF)]),
                            borderRadius: BorderRadius.circular(9),
                          ),
                          child: const Text('Buy credits', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                _modeCard(
                  emoji: '🎙️',
                  title: 'Mock Interview',
                  subtitle: 'A 1-on-1 voice interview tailored to your role, JD & resume.',
                  colors: const [Color(0xFF6366F1), Color(0xFF7C3AED)],
                  onTap: () => _startMode(SetupScreen(user: widget.user)),
                ),
                const SizedBox(height: 12),
                _modeCard(
                  emoji: '👥',
                  title: 'Group Discussion',
                  subtitle: 'Debate a topic with an AI moderator and three AI peers.',
                  colors: const [Color(0xFFD946EF), Color(0xFFDB2777)],
                  onTap: () => _startMode(GroupSetupScreen(user: widget.user)),
                ),
                const SizedBox(height: 12),
                _modeCard(
                  emoji: '🔗',
                  title: 'Live Group Room',
                  subtitle: 'Host a real multiplayer discussion with live voice over a link.',
                  colors: const [Color(0xFF10B981), Color(0xFF0D9488)],
                  onTap: () => _startMode(RoomSetupScreen(user: widget.user)),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    _stat('Sessions', '${_sessions.length}'),
                    const SizedBox(width: 10),
                    _stat('Avg score', avg == '—' ? '—' : '$avg / 10'),
                  ],
                ),
                const SizedBox(height: 20),
                const Text('RECENT SESSIONS',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, letterSpacing: 0.5, color: Colors.white54)),
                const SizedBox(height: 8),
                if (_loading)
                  const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
                else if (_sessions.isEmpty)
                  const GlassCard(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'No sessions yet. Start your first interview or discussion above.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white54),
                    ),
                  )
                else
                  ..._sessions.map(_sessionTile),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _modeCard({
    required String emoji,
    required String title,
    required String subtitle,
    required List<Color> colors,
    required VoidCallback onTap,
  }) {
    return GlassCard(
      onTap: onTap,
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Container(
            height: 50,
            width: 50,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: colors, begin: Alignment.topLeft, end: Alignment.bottomRight),
              borderRadius: BorderRadius.circular(14),
              boxShadow: [BoxShadow(color: colors.last.withOpacity(0.4), blurRadius: 16, offset: const Offset(0, 6))],
            ),
            child: Text(emoji, style: const TextStyle(fontSize: 22)),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold)),
                const SizedBox(height: 3),
                Text(subtitle, style: const TextStyle(color: Colors.white60, fontSize: 12.5, height: 1.3)),
              ],
            ),
          ),
          const Icon(Icons.arrow_forward_ios, color: Colors.white30, size: 15),
        ],
      ),
    );
  }

  Widget _stat(String label, String value) => Expanded(
        child: GlassCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              Text(label, style: const TextStyle(color: Colors.white54, fontSize: 12)),
            ],
          ),
        ),
      );

  Widget _sessionTile(SessionSummary s) {
    final isGd = s.kind == 'group_discussion';
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: GlassCard(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        onTap: () => Navigator.of(context)
            .push(MaterialPageRoute(builder: (_) => HistoryDetailScreen(sessionId: s.id))),
        child: Row(
          children: [
            Container(
              height: 40,
              width: 40,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white.withOpacity(0.06), borderRadius: BorderRadius.circular(12)),
              child: Text(isGd ? '👥' : '🎙️', style: const TextStyle(fontSize: 18)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isGd ? (s.topic.isEmpty ? 'Group discussion' : s.topic) : (s.role.isEmpty ? 'Interview' : s.role),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                  ),
                  Text('${_fmtDate(s.createdAt)} · ${_fmtDuration(s.elapsedSeconds)} · ${s.difficulty}',
                      style: const TextStyle(color: Colors.white54, fontSize: 11.5)),
                ],
              ),
            ),
            Text(s.overallScore.toStringAsFixed(0),
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.indigo.shade200)),
            IconButton(
              icon: const Icon(Icons.close, size: 16),
              color: Colors.white30,
              onPressed: () => _remove(s.id),
            ),
          ],
        ),
      ),
    );
  }
}
