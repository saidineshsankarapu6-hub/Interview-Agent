import 'dart:async';

import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';
import 'group_screen.dart';

class GroupSetupScreen extends StatefulWidget {
  final AppUser user;
  const GroupSetupScreen({super.key, required this.user});

  @override
  State<GroupSetupScreen> createState() => _GroupSetupScreenState();
}

class _GroupSetupScreenState extends State<GroupSetupScreen> {
  final _topic = TextEditingController();
  final _role = TextEditingController();
  String _difficulty = 'medium';
  final _backend = Backend();
  Timer? _warmTimer;
  List<String> _suggestions = [];
  bool _loadingTopics = false;

  @override
  void initState() {
    super.initState();
    _backend.warm();
    _warmTimer = Timer.periodic(const Duration(seconds: 8), (_) => _backend.warm());
  }

  @override
  void dispose() {
    _warmTimer?.cancel();
    _topic.dispose();
    _role.dispose();
    super.dispose();
  }

  Future<void> _suggest() async {
    setState(() => _loadingTopics = true);
    try {
      final t = await _backend.suggestTopics(_role.text.trim());
      if (mounted) setState(() => _suggestions = t);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loadingTopics = false);
    }
  }

  void _start() {
    if (_topic.text.trim().isEmpty) return;
    final ctx = GdContext(
      topic: _topic.text.trim(),
      difficulty: _difficulty,
      candidateName: widget.user.name,
    );
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => GroupScreen(ctx: ctx)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(title: const Text('Group discussion')),
        body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              "You'll join a live discussion with a moderator and three AI peers.",
              style: TextStyle(color: Colors.white70),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: kPanel
                  .map((p) => Chip(
                        avatar: CircleAvatar(backgroundColor: Color(p.color), radius: 6),
                        label: Text('${p.name} · ${p.role}', style: const TextStyle(fontSize: 12)),
                      ))
                  .toList(),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _topic,
              minLines: 2,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Topic *',
                hintText: 'e.g. Is remote work better for productivity?',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                onPressed: _loadingTopics ? null : _suggest,
                icon: const Icon(Icons.auto_awesome, size: 18),
                label: Text(_loadingTopics ? 'Thinking…' : 'Suggest topics'),
              ),
            ),
            if (_suggestions.isNotEmpty)
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _suggestions
                    .map((t) => ActionChip(
                          label: Text(t, style: const TextStyle(fontSize: 12)),
                          onPressed: () => setState(() => _topic.text = t),
                        ))
                    .toList(),
              ),
            const SizedBox(height: 16),
            TextField(
              controller: _role,
              decoration: const InputDecoration(
                labelText: 'Tailor topics to a role (optional)',
                hintText: 'e.g. Product Manager',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Intensity'),
            const SizedBox(height: 8),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'easy', label: Text('Easy')),
                ButtonSegment(value: 'medium', label: Text('Medium')),
                ButtonSegment(value: 'hard', label: Text('Hard')),
              ],
              selected: {_difficulty},
              onSelectionChanged: (s) => setState(() => _difficulty = s.first),
            ),
            const SizedBox(height: 24),
            FilledButton(
              onPressed: _start,
              style: FilledButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 16),
              ),
              child: const Text('Join discussion'),
            ),
          ],
        ),
      ),
    ));
  }
}
