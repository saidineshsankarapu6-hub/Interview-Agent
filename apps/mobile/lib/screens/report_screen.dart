import 'package:flutter/material.dart';

import '../models.dart';
import '../widgets/aurora_background.dart';

class ReportScreen extends StatelessWidget {
  final Report report;
  const ReportScreen({super.key, required this.report});

  Color _barColor(double pct) =>
      pct >= 0.7 ? Colors.green : (pct >= 0.45 ? Colors.amber : Colors.red);

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
        title: const Text('Feedback report'),
        actions: [
          TextButton(
            // Return to the dashboard (the first route under the AuthGate).
            onPressed: () => Navigator.of(context).popUntil((r) => r.isFirst),
            child: const Text('Done'),
          ),
        ],
      ),
      body: ListView(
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
                      const Text('/ 10 overall',
                          style: TextStyle(color: Colors.white60)),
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
                      Text('${c.score}/5',
                          style: const TextStyle(color: Colors.white60)),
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
                  Text(c.comment,
                      style: const TextStyle(fontSize: 12, color: Colors.white60)),
                ],
              ),
            );
          }),
          const SizedBox(height: 16),
          _section('Strengths', color: Colors.green.shade300),
          ...report.strengths.map((s) => _bullet(s)),
          const SizedBox(height: 16),
          _section('Areas to improve', color: Colors.amber.shade300),
          ...report.improvements.map((s) => _bullet(s)),
          if (report.sampleAnswers.isNotEmpty) ...[
            const SizedBox(height: 16),
            _section('Stronger answers'),
            ...report.sampleAnswers.map((s) => Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Q: ${s.question}',
                            style: const TextStyle(
                                fontSize: 12, color: Colors.white60)),
                        const SizedBox(height: 4),
                        Text(s.suggestion),
                      ],
                    ),
                  ),
                )),
          ],
        ],
      ),
    ));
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
