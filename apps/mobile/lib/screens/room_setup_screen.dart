import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';
import 'room_screen.dart';

class RoomSetupScreen extends StatefulWidget {
  final AppUser user;
  const RoomSetupScreen({super.key, required this.user});

  @override
  State<RoomSetupScreen> createState() => _RoomSetupScreenState();
}

class _RoomSetupScreenState extends State<RoomSetupScreen> {
  final _backend = Backend();
  final _topic = TextEditingController();
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;
  List<String> _ideas = [];
  bool _loadingIdeas = false;

  @override
  void dispose() {
    _topic.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final room = await _backend.createRoom(_topic.text.trim());
      if (mounted) {
        Navigator.of(context).pushReplacement(MaterialPageRoute(
          builder: (_) => RoomScreen(code: room.code, name: widget.user.name.isEmpty ? 'Host' : widget.user.name),
        ));
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _ideasFn() async {
    setState(() => _loadingIdeas = true);
    try {
      final t = await _backend.suggestTopics('');
      if (mounted) setState(() => _ideas = t);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loadingIdeas = false);
    }
  }

  Future<void> _join() async {
    final code = _code.text.trim().toUpperCase();
    if (code.isEmpty) return;
    final name = TextEditingController(text: widget.user.name);
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Your display name'),
        content: TextField(controller: name, decoration: const InputDecoration(hintText: 'Name')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Join')),
        ],
      ),
    );
    if (ok == true && mounted) {
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => RoomScreen(code: code, name: name.text.trim().isEmpty ? 'Guest' : name.text.trim()),
      ));
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(title: const Text('Live group room')),
        body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'Host a real group discussion — invite friends with a code/link, an AI moderator runs '
            'it, and everyone is evaluated at the end.',
            style: TextStyle(color: Colors.white70),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Create a room', style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _topic,
                    minLines: 2,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      hintText: 'Discussion topic (optional)…',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton.icon(
                      onPressed: _loadingIdeas ? null : _ideasFn,
                      icon: const Icon(Icons.auto_awesome, size: 18),
                      label: Text(_loadingIdeas ? 'Thinking…' : 'Suggest topics'),
                    ),
                  ),
                  if (_ideas.isNotEmpty)
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: _ideas
                          .map((t) => ActionChip(
                                label: Text(t, style: const TextStyle(fontSize: 12)),
                                onPressed: () => setState(() => _topic.text = t),
                              ))
                          .toList(),
                    ),
                  if (_error != null) ...[
                    const SizedBox(height: 6),
                    Text(_error!, style: TextStyle(color: Colors.red.shade300, fontSize: 12)),
                  ],
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: _busy ? null : _create,
                      child: Text(_busy ? 'Creating…' : 'Create room & get invite'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Join with a code', style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _code,
                          textCapitalization: TextCapitalization.characters,
                          decoration: const InputDecoration(hintText: 'ROOM CODE', border: OutlineInputBorder()),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.tonal(onPressed: _join, child: const Text('Join')),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    ));
  }
}
