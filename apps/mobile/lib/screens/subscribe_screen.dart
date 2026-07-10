import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';

class SubscribeScreen extends StatefulWidget {
  const SubscribeScreen({super.key});

  @override
  State<SubscribeScreen> createState() => _SubscribeScreenState();
}

class _SubscribeScreenState extends State<SubscribeScreen> {
  final _backend = Backend();
  final _txn = TextEditingController();
  List<Plan> _plans = [];
  int _credits = 0;
  String? _selected;
  BillingInfo? _info;
  PaymentReq? _pending;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _backend.getEntitlement().then((e) {
      if (!mounted) return;
      setState(() {
        _plans = e.plans;
        _credits = e.credits;
        _selected ??= e.plans
            .firstWhere((p) => p.tag == 'Popular', orElse: () => e.plans.isNotEmpty ? e.plans.first : const Plan('', 0, 0, '', ''))
            .id;
      });
      if (_selected != null && _selected!.isNotEmpty) _loadInfo();
    }).catchError((_) {});
    _backend.myPaymentRequests().then((rs) {
      if (!mounted) return;
      final p = rs.where((r) => r.status == 'pending');
      if (p.isNotEmpty) setState(() => _pending = p.first);
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _txn.dispose();
    super.dispose();
  }

  Future<void> _loadInfo() async {
    if (_selected == null) return;
    setState(() => _info = null);
    try {
      final info = await _backend.getBillingInfo(_selected!);
      if (mounted) setState(() => _info = info);
    } catch (_) {}
  }

  Future<void> _submit() async {
    if (_selected == null) return;
    if (_txn.text.trim().length < 3) {
      setState(() => _error = 'Enter the UPI reference / UTR number from your payment app.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final pr = await _backend.submitPayment(_selected!, _txn.text.trim());
      if (mounted) setState(() => _pending = pr);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Plan? get _plan {
    for (final p in _plans) {
      if (p.id == _selected) return p;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(title: const Text('Buy interview credits')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('You have $_credits credit${_credits == 1 ? '' : 's'} left.',
                style: const TextStyle(color: Colors.white70)),
            const SizedBox(height: 4),
            const Text('Each interview or group discussion uses 1 credit.',
                style: TextStyle(color: Colors.white38, fontSize: 13)),
            const SizedBox(height: 16),
            if (_pending != null) _pendingCard() else ..._payContent(),
          ],
        ),
      ),
    );
  }

  Widget _pendingCard() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.amber.withOpacity(0.08),
        border: Border.all(color: Colors.amber.withOpacity(0.4)),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        children: [
          const Text('⏳', style: TextStyle(fontSize: 32)),
          const SizedBox(height: 8),
          Text('Payment under review',
              style: TextStyle(fontWeight: FontWeight.bold, color: Colors.amber.shade200)),
          const SizedBox(height: 6),
          Text(
            'We received reference ${_pending!.txnRef} for ${_pending!.credits} credits (₹${_pending!.amount}). '
            'An admin will verify it shortly and your credits will be added automatically.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white70),
          ),
          const SizedBox(height: 16),
          FilledButton.tonal(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Back to dashboard'),
          ),
        ],
      ),
    );
  }

  List<Widget> _payContent() {
    final info = _info;
    return [
      // Plan picker
      Row(
        children: _plans.map((p) {
          final active = p.id == _selected;
          return Expanded(
            child: Padding(
              padding: const EdgeInsets.only(right: 8),
              child: InkWell(
                onTap: () {
                  setState(() => _selected = p.id);
                  _loadInfo();
                },
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: active ? const Color(0x336366F1) : const Color(0xFF131A2A),
                    border: Border.all(color: active ? const Color(0xFF6366F1) : Colors.white12),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (p.tag.isNotEmpty)
                        Text(p.tag, style: const TextStyle(fontSize: 10, color: Color(0xFFF9A8D4))),
                      Text('₹${p.amount}',
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
                      Text('${p.credits} interviews',
                          style: const TextStyle(fontSize: 12, color: Colors.white70)),
                    ],
                  ),
                ),
              ),
            ),
          );
        }).toList(),
      ),
      const SizedBox(height: 20),
      // QR
      Center(
        child: (info != null && info.qrDataUrl.contains(','))
            ? Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
                child: Image.memory(base64Decode(info.qrDataUrl.split(',').last), width: 190, height: 190),
              )
            : Container(
                width: 210,
                height: 210,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: Colors.white10, borderRadius: BorderRadius.circular(16)),
                child: const Text('Loading QR…', style: TextStyle(color: Colors.white38)),
              ),
      ),
      const SizedBox(height: 12),
      Center(
        child: Text('Pay ₹${_plan?.amount ?? ''} for ${_plan?.credits ?? ''} credits',
            style: const TextStyle(fontWeight: FontWeight.w600)),
      ),
      const SizedBox(height: 8),
      Center(
        child: InkWell(
          onTap: info == null
              ? null
              : () {
                  Clipboard.setData(ClipboardData(text: info.upiId));
                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('UPI ID copied')));
                },
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              border: Border.all(color: Colors.white24),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(info?.upiId ?? '…', style: const TextStyle(fontFamily: 'monospace', fontSize: 14)),
                const SizedBox(width: 8),
                const Icon(Icons.copy, size: 15, color: Colors.white54),
              ],
            ),
          ),
        ),
      ),
      const SizedBox(height: 20),
      _step(1, 'Scan the QR (or use the UPI ID) and pay ₹${_plan?.amount ?? ''}.'),
      _step(2, 'Copy the UPI reference / UTR number from your payment app.'),
      _step(3, 'Paste it below — we verify it and add your credits.'),
      const SizedBox(height: 16),
      TextField(
        controller: _txn,
        decoration: const InputDecoration(
          labelText: 'UPI reference / UTR number',
          border: OutlineInputBorder(),
        ),
      ),
      if (_error != null) ...[
        const SizedBox(height: 6),
        Text(_error!, style: TextStyle(color: Colors.red.shade300, fontSize: 12)),
      ],
      const SizedBox(height: 14),
      SizedBox(
        width: double.infinity,
        child: FilledButton(
          onPressed: _busy ? null : _submit,
          style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
          child: Text(_busy ? 'Submitting…' : "I've paid — submit for verification"),
        ),
      ),
    ];
  }

  Widget _step(int n, String text) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            CircleAvatar(
              radius: 12,
              backgroundColor: const Color(0xFF6366F1),
              child: Text('$n', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(text, style: const TextStyle(color: Colors.white70))),
          ],
        ),
      );
}
