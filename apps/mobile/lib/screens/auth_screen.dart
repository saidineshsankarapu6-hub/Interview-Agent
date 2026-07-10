import 'package:flutter/material.dart';

import '../models.dart';
import '../services/backend.dart';
import '../widgets/aurora_background.dart';

class AuthScreen extends StatefulWidget {
  final void Function(AppUser user) onSignedIn;
  const AuthScreen({super.key, required this.onSignedIn});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _backend = Backend();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _register = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final user = _register
          ? await _backend.register(_email.text.trim(), _password.text, _name.text.trim())
          : await _backend.login(_email.text.trim(), _password.text);
      if (mounted) widget.onSignedIn(user);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: AuroraBackground(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      height: 66,
                      width: 66,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFFD946EF)]),
                        borderRadius: BorderRadius.circular(20),
                        boxShadow: [BoxShadow(color: const Color(0xFFD946EF).withOpacity(0.4), blurRadius: 24)],
                      ),
                      child: const Icon(Icons.mic_rounded, size: 34, color: Colors.white),
                    ),
                    const SizedBox(height: 18),
                    const Text('Interview Coach',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 6),
                    const Text(
                      'Live mock interviews, group discussions and multiplayer rooms — each scored.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white60, fontSize: 13, height: 1.4),
                    ),
                    const SizedBox(height: 26),
                    GlassCard(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(4),
                            decoration: BoxDecoration(
                              color: Colors.black.withOpacity(0.3),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Row(
                              children: [
                                _tab('Sign in', !_register, () => setState(() {
                                      _register = false;
                                      _error = null;
                                    })),
                                _tab('Register', _register, () => setState(() {
                                      _register = true;
                                      _error = null;
                                    })),
                              ],
                            ),
                          ),
                          const SizedBox(height: 16),
                          if (_register) ...[
                            _field(_name, 'Your name'),
                            const SizedBox(height: 12),
                          ],
                          _field(_email, 'Email', keyboard: TextInputType.emailAddress),
                          const SizedBox(height: 12),
                          _field(_password, 'Password (min 6 characters)', obscure: true),
                          if (_error != null) ...[
                            const SizedBox(height: 12),
                            Text(_error!, style: TextStyle(color: Colors.red.shade300, fontSize: 13)),
                          ],
                          const SizedBox(height: 18),
                          GradientButton(
                            label: _busy ? 'Please wait…' : (_register ? 'Create account' : 'Sign in'),
                            onPressed: _busy ? null : _submit,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    const Text('Your first session is free — no card required.',
                        textAlign: TextAlign.center, style: TextStyle(color: Colors.white38, fontSize: 12)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _tab(String label, bool active, VoidCallback onTap) => Expanded(
        child: GestureDetector(
          onTap: onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            padding: const EdgeInsets.symmetric(vertical: 9),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              gradient: active
                  ? const LinearGradient(colors: [Color(0xFF6366F1), Color(0xFFD946EF)])
                  : null,
              borderRadius: BorderRadius.circular(9),
            ),
            child: Text(label,
                style: TextStyle(
                    fontWeight: FontWeight.w600,
                    color: active ? Colors.white : Colors.white54,
                    fontSize: 13)),
          ),
        ),
      );

  Widget _field(TextEditingController c, String hint, {bool obscure = false, TextInputType? keyboard}) {
    return TextField(
      controller: c,
      obscureText: obscure,
      keyboardType: keyboard,
      style: const TextStyle(fontSize: 14),
      decoration: InputDecoration(
        hintText: hint,
        filled: true,
        fillColor: Colors.black.withOpacity(0.3),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: Colors.white.withOpacity(0.1))),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: Colors.white.withOpacity(0.1))),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF818CF8), width: 1.4)),
      ),
    );
  }
}
