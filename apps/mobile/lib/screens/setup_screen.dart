import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';
import 'interview_screen.dart';

class SetupScreen extends StatefulWidget {
  final AppUser user;
  const SetupScreen({super.key, required this.user});

  @override
  State<SetupScreen> createState() => _SetupScreenState();
}

class _SetupScreenState extends State<SetupScreen> {
  final _role = TextEditingController();
  final _jd = TextEditingController();
  String _difficulty = 'medium';
  final _backend = Backend();
  Timer? _warmTimer;

  String _resumeText = '';
  String _resumeName = '';
  bool _uploading = false;
  String? _resumeError;

  @override
  void initState() {
    super.initState();
    _backend.warm();
    _warmTimer = Timer.periodic(const Duration(seconds: 8), (_) => _backend.warm());
    // Prefill any previously uploaded resume.
    _backend.getResume().then((r) {
      if (r.text.isNotEmpty && mounted) {
        setState(() {
          _resumeText = r.text;
          _resumeName = r.filename;
        });
      }
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _warmTimer?.cancel();
    _role.dispose();
    _jd.dispose();
    super.dispose();
  }

  Future<void> _pickResume() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'docx', 'txt', 'md'],
      withData: false,
    );
    final path = result?.files.single.path;
    if (path == null) return;
    setState(() {
      _uploading = true;
      _resumeError = null;
    });
    try {
      final info = await _backend.uploadResume(path);
      if (mounted) {
        setState(() {
          _resumeText = info.text;
          _resumeName = info.filename;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _resumeError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  void _start() {
    if (_role.text.trim().isEmpty) return;
    final ctx = InterviewContext(
      role: _role.text.trim(),
      jd: _jd.text.trim(),
      resume: _resumeText.trim(),
      difficulty: _difficulty,
      candidateName: widget.user.name,
    );
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => InterviewScreen(ctx: ctx)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(title: const Text('Mock interview')),
        body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'The agent tailors its questions to the role, job description, and your resume.',
              style: TextStyle(color: Colors.white70),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _role,
              decoration: const InputDecoration(
                labelText: 'Role *',
                hintText: 'e.g. Senior Backend Engineer',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Difficulty'),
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
            const SizedBox(height: 16),
            TextField(
              controller: _jd,
              minLines: 3,
              maxLines: 5,
              decoration: const InputDecoration(
                labelText: 'Job description',
                hintText: 'Paste the JD…',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Your resume'),
            const SizedBox(height: 8),
            _resumeBox(),
            if (_resumeError != null) ...[
              const SizedBox(height: 6),
              Text(_resumeError!, style: TextStyle(color: Colors.red.shade300, fontSize: 12)),
            ],
            const SizedBox(height: 24),
            FilledButton(
              onPressed: _start,
              style: FilledButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 16),
              ),
              child: const Text('Start interview'),
            ),
            const SizedBox(height: 8),
            const Text(
              'Your resume is saved to your account, so you only upload it once.',
              style: TextStyle(color: Colors.white38, fontSize: 12),
            ),
          ],
        ),
      ),
    ));
  }

  Widget _resumeBox() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        border: Border.all(color: Colors.white24, style: BorderStyle.solid),
        borderRadius: BorderRadius.circular(10),
      ),
      child: _resumeName.isNotEmpty
          ? Row(
              children: [
                const Text('📄  '),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(_resumeName, maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text('${_resumeText.length} characters loaded',
                          style: const TextStyle(color: Colors.white54, fontSize: 12)),
                    ],
                  ),
                ),
                OutlinedButton(
                  onPressed: _uploading ? null : _pickResume,
                  child: Text(_uploading ? '…' : 'Replace'),
                ),
              ],
            )
          : Center(
              child: TextButton.icon(
                onPressed: _uploading ? null : _pickResume,
                icon: const Icon(Icons.upload_file),
                label: Text(_uploading ? 'Reading…' : 'Upload resume (PDF, DOCX, TXT)'),
              ),
            ),
    );
  }
}
