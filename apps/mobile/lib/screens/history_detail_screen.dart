import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';

class HistoryDetailScreen extends StatefulWidget {
  final int sessionId;
  const HistoryDetailScreen({super.key, required this.sessionId});

  @override
  State<HistoryDetailScreen> createState() => _HistoryDetailScreenState();
}

class _HistoryDetailScreenState extends State<HistoryDetailScreen> {
  final _backend = Backend();
  SessionDetail? _detail;
  String? _error;
  int _tab = 0; // 0 = report, 1 = transcript

  @override
  void initState() {
    super.initState();
    _backend.getSession(widget.sessionId).then((d) {
      if (mounted) setState(() => _detail = d);
    }).catchError((e) {
      if (mounted) setState(() => _error = e.toString());
    });
  }

  Color _barColor(double pct) =>
      pct >= 0.7 ? Colors.green : (pct >= 0.45 ? Colors.amber : Colors.red);

  @override
  Widget build(BuildContext context) {
    final d = _detail;
    final isGd = d?.summary.kind == 'group_discussion';
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
        title: Text(d == null
            ? 'Session'
            : isGd
                ? (d.summary.topic.isEmpty ? 'Group discussion' : d.summary.topic)
                : (d.summary.role.isEmpty ? 'Interview' : d.summary.role)),
      ),
      body: _error != null
          ? Center(child: Text(_error!, style: TextStyle(color: Colors.red.shade300)))
          : d == null
              ? const Center(child: CircularProgressIndicator())
              : Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: SegmentedButton<int>(
                        segments: const [
                          ButtonSegment(value: 0, label: Text('Report')),
                          ButtonSegment(value: 1, label: Text('Transcript')),
                        ],
                        selected: {_tab},
                        onSelectionChanged: (s) => setState(() => _tab = s.first),
                      ),
                    ),
                    Expanded(
                      child: _tab == 0 ? _reportView(d.report) : _transcriptView(d.transcript),
                    ),
                  ],
                ),
    ));
  }

  Widget _reportView(Report report) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    Text('${report.overallScore}',
                        style: TextStyle(
                            fontSize: 34,
                            fontWeight: FontWeight.bold,
                            color: Colors.indigo.shade200)),
                    const SizedBox(width: 6),
                    const Text('/ 10 overall', style: TextStyle(color: Colors.white60)),
                  ],
                ),
                const SizedBox(height: 8),
                Text(report.summary),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        _section('Competencies'),
        ...report.competencies.map((c) {
          final pct = c.score / 5;
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                        child: Text(c.name,
                            style: const TextStyle(fontWeight: FontWeight.w600))),
                    Text('${c.score}/5', style: const TextStyle(color: Colors.white60)),
                  ],
                ),
                const SizedBox(height: 4),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: pct,
                    minHeight: 6,
                    backgroundColor: Colors.white12,
                    color: _barColor(pct),
                  ),
                ),
                const SizedBox(height: 4),
                Text(c.comment, style: const TextStyle(fontSize: 12, color: Colors.white60)),
              ],
            ),
          );
        }),
        const SizedBox(height: 16),
        _section('Strengths', color: Colors.green.shade300),
        ...report.strengths.map(_bullet),
        const SizedBox(height: 16),
        _section('Areas to improve', color: Colors.amber.shade300),
        ...report.improvements.map(_bullet),
      ],
    );
  }

  Widget _transcriptView(List<Map<String, dynamic>> transcript) {
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: transcript.length,
      itemBuilder: (_, i) {
        final t = transcript[i];
        final isYou = t['role'] == 'you';
        final speaker = (t['speaker'] as String?)?.isNotEmpty == true
            ? t['speaker'] as String
            : (isYou ? 'You' : 'Interviewer');
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: RichText(
            text: TextSpan(
              style: const TextStyle(fontSize: 14, height: 1.3),
              children: [
                TextSpan(
                  text: '${speaker.toUpperCase()}  ',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 11,
                    color: isYou ? Colors.green.shade300 : Colors.indigo.shade200,
                  ),
                ),
                TextSpan(text: (t['text'] ?? '').toString()),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _section(String title, {Color? color}) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(title.toUpperCase(),
            style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.bold,
                letterSpacing: 0.5,
                color: color ?? Colors.white54)),
      );

  Widget _bullet(String s) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('•  '),
            Expanded(child: Text(s)),
          ],
        ),
      );
}
