import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';

class AdminScreen extends StatelessWidget {
  const AdminScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AuroraBackground(
      child: DefaultTabController(
        length: 3,
        child: Scaffold(
          backgroundColor: Colors.transparent,
          appBar: AppBar(
            title: const Text('Admin console'),
          bottom: const TabBar(
            tabs: [Tab(text: 'Payments'), Tab(text: 'Plans'), Tab(text: 'Users')],
          ),
        ),
        body: const TabBarView(
          children: [_PaymentsTab(), _PlansTab(), _UsersTab()],
        ),
      ),
    ));
  }
}

Color _statusColor(String s) =>
    s == 'approved' ? Colors.green : (s == 'rejected' ? Colors.red : Colors.amber);

/* --------------------------------- Payments --------------------------------- */
class _PaymentsTab extends StatefulWidget {
  const _PaymentsTab();
  @override
  State<_PaymentsTab> createState() => _PaymentsTabState();
}

class _PaymentsTabState extends State<_PaymentsTab> {
  final _backend = Backend();
  static const _tabs = ['pending', 'approved', 'rejected', 'all'];
  String _tab = 'pending';
  List<AdminPayment> _rows = [];
  bool _loading = true;
  int? _busyId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final r = await _backend.adminListPayments(_tab);
      if (mounted) setState(() => _rows = r);
    } catch (_) {
      if (mounted) setState(() => _rows = []);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _act(int id, bool approve) async {
    setState(() => _busyId = id);
    try {
      await _backend.adminReview(id, approve);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: SegmentedButton<String>(
            segments: _tabs
                .map((t) => ButtonSegment(value: t, label: Text(t[0].toUpperCase() + t.substring(1))))
                .toList(),
            selected: {_tab},
            onSelectionChanged: (s) {
              setState(() => _tab = s.first);
              _load();
            },
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _rows.isEmpty
                  ? Center(child: Text('No ${_tab == 'all' ? '' : _tab} payments.',
                      style: const TextStyle(color: Colors.white54)))
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                        itemCount: _rows.length,
                        itemBuilder: (_, i) => _row(_rows[i]),
                      ),
                    ),
        ),
      ],
    );
  }

  Widget _row(AdminPayment p) => Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p.userEmail, style: const TextStyle(fontWeight: FontWeight.w600)),
                        const SizedBox(height: 4),
                        Text('₹${p.amount} · ${p.credits} credits · ref ${p.txnRef}',
                            style: const TextStyle(fontSize: 13)),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: _statusColor(p.status).withOpacity(0.18),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(p.status, style: TextStyle(color: _statusColor(p.status), fontSize: 12)),
                  ),
                ],
              ),
              if (p.status == 'pending') ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton(
                        onPressed: _busyId == p.id ? null : () => _act(p.id, true),
                        style: FilledButton.styleFrom(backgroundColor: Colors.green.shade600),
                        child: Text('Approve · +${p.credits}'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: _busyId == p.id ? null : () => _act(p.id, false),
                      child: const Text('Reject'),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      );
}

/* ----------------------------------- Plans ---------------------------------- */
class _PlansTab extends StatefulWidget {
  const _PlansTab();
  @override
  State<_PlansTab> createState() => _PlansTabState();
}

class _PlansTabState extends State<_PlansTab> {
  final _backend = Backend();
  List<AdminPlan> _rows = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final r = await _backend.adminListPlans();
      if (mounted) setState(() => _rows = r);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _edit([AdminPlan? plan]) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF131A2A),
      builder: (_) => _PlanEditor(backend: _backend, plan: plan),
    );
    if (saved == true) _load();
  }

  Future<void> _delete(AdminPlan p) async {
    await _backend.adminDeletePlan(p.id);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _edit(),
        icon: const Icon(Icons.add),
        label: const Text('New plan'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(12),
                children: _rows
                    .map((p) => Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            title: Text(
                                '${p.label.isEmpty ? p.code : p.label}${p.active ? '' : '  (hidden)'}'),
                            subtitle: Text('${p.code} · ${p.credits} credits · ₹${p.amount}'),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(icon: const Icon(Icons.edit, size: 20), onPressed: () => _edit(p)),
                                IconButton(
                                    icon: const Icon(Icons.delete_outline, size: 20, color: Colors.redAccent),
                                    onPressed: () => _delete(p)),
                              ],
                            ),
                          ),
                        ))
                    .toList(),
              ),
            ),
    );
  }
}

class _PlanEditor extends StatefulWidget {
  final Backend backend;
  final AdminPlan? plan;
  const _PlanEditor({required this.backend, this.plan});
  @override
  State<_PlanEditor> createState() => _PlanEditorState();
}

class _PlanEditorState extends State<_PlanEditor> {
  late final TextEditingController _code, _credits, _amount, _label, _tag, _sort;
  bool _active = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final p = widget.plan;
    _code = TextEditingController(text: p?.code ?? '');
    _credits = TextEditingController(text: (p?.credits ?? 50).toString());
    _amount = TextEditingController(text: (p?.amount ?? 499).toString());
    _label = TextEditingController(text: p?.label ?? '');
    _tag = TextEditingController(text: p?.tag ?? '');
    _sort = TextEditingController(text: (p?.sort ?? 0).toString());
    _active = p?.active ?? true;
  }

  @override
  void dispose() {
    for (final c in [_code, _credits, _amount, _label, _tag, _sort]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final body = {
        'code': _code.text.trim(),
        'credits': int.tryParse(_credits.text) ?? 0,
        'amount': int.tryParse(_amount.text) ?? 0,
        'label': _label.text.trim(),
        'tag': _tag.text.trim(),
        'active': _active,
        'sort': int.tryParse(_sort.text) ?? 0,
      };
      await widget.backend.adminSavePlan(body, id: widget.plan?.id);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
          left: 16, right: 16, top: 16, bottom: MediaQuery.of(context).viewInsets.bottom + 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(widget.plan == null ? 'New plan' : 'Edit plan',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          TextField(
            controller: _code,
            enabled: widget.plan == null,
            decoration: const InputDecoration(labelText: 'Code (e.g. p50)', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: _num(_credits, 'Credits')),
            const SizedBox(width: 10),
            Expanded(child: _num(_amount, 'Amount ₹')),
          ]),
          const SizedBox(height: 10),
          TextField(controller: _label, decoration: const InputDecoration(labelText: 'Label', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: TextField(controller: _tag, decoration: const InputDecoration(labelText: 'Tag', border: OutlineInputBorder()))),
            const SizedBox(width: 10),
            Expanded(child: _num(_sort, 'Sort')),
          ]),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Active (shown to users)'),
            value: _active,
            onChanged: (v) => setState(() => _active = v),
          ),
          if (_error != null) Text(_error!, style: TextStyle(color: Colors.red.shade300, fontSize: 12)),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
          ),
        ],
      ),
    );
  }

  Widget _num(TextEditingController c, String label) => TextField(
        controller: c,
        keyboardType: TextInputType.number,
        decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
      );
}

/* ----------------------------------- Users ---------------------------------- */
class _UsersTab extends StatefulWidget {
  const _UsersTab();
  @override
  State<_UsersTab> createState() => _UsersTabState();
}

class _UsersTabState extends State<_UsersTab> {
  final _backend = Backend();
  final _q = TextEditingController();
  List<AdminUser> _rows = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final r = await _backend.adminListUsers(_q.text.trim());
      if (mounted) setState(() => _rows = r);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _grant(AdminUser u) async {
    final ctrl = TextEditingController(text: '50');
    final result = await showDialog<List<dynamic>>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('Grant credits to ${u.email}'),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(labelText: 'Credits'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          TextButton(
              onPressed: () => Navigator.pop(context, [int.tryParse(ctrl.text) ?? 0, 'set']),
              child: const Text('Set to')),
          FilledButton(
              onPressed: () => Navigator.pop(context, [int.tryParse(ctrl.text) ?? 0, 'add']),
              child: const Text('Add')),
        ],
      ),
    );
    if (result != null) {
      await _backend.adminGrant(u.id, result[0] as int, result[1] as String);
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            controller: _q,
            onChanged: (_) => _load(),
            decoration: const InputDecoration(
              labelText: 'Search by email or name',
              prefixIcon: Icon(Icons.search),
              border: OutlineInputBorder(),
            ),
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _rows.isEmpty
                  ? const Center(child: Text('No users.', style: TextStyle(color: Colors.white54)))
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                        itemCount: _rows.length,
                        itemBuilder: (_, i) {
                          final u = _rows[i];
                          return Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              title: Text('${u.email}${u.isAdmin ? '  · admin' : ''}',
                                  maxLines: 1, overflow: TextOverflow.ellipsis),
                              subtitle: Text('${u.name.isEmpty ? '—' : u.name} · ${u.sessions} sessions'),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text('${u.credits}',
                                      style: TextStyle(
                                          fontWeight: FontWeight.bold, color: Colors.indigo.shade200)),
                                  const SizedBox(width: 8),
                                  OutlinedButton(onPressed: () => _grant(u), child: const Text('Grant')),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
        ),
      ],
    );
  }
}
