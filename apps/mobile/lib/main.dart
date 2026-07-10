import 'package:flutter/material.dart';

import 'models.dart';
import 'screens/auth_screen.dart';
import 'screens/home_screen.dart';
import 'services/auth_store.dart';
import 'services/backend.dart';
import 'theme.dart';

void main() => runApp(const InterviewApp());

class InterviewApp extends StatelessWidget {
  const InterviewApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Interview Coach',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(),
      home: const AuthGate(),
    );
  }
}

/// Decides the landing screen: resolves any stored token to a user, otherwise
/// shows sign-in.
class AuthGate extends StatefulWidget {
  const AuthGate({super.key});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  final _backend = Backend();
  bool _loading = true;
  AppUser? _user;

  @override
  void initState() {
    super.initState();
    _boot();
  }

  Future<void> _boot() async {
    await AuthStore.load();
    if (authToken != null) {
      try {
        _user = await _backend.fetchMe();
      } catch (_) {
        await AuthStore.clear(); // stale/invalid token
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                height: 72,
                width: 72,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [AppColors.indigo, AppColors.fuchsia],
                  ),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: const Icon(Icons.mic_rounded, size: 38, color: Colors.white),
              ),
              const SizedBox(height: 20),
              const Text('Interview Coach',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 16),
              const SizedBox(
                height: 22,
                width: 22,
                child: CircularProgressIndicator(strokeWidth: 2.4),
              ),
            ],
          ),
        ),
      );
    }
    if (_user == null) {
      return AuthScreen(onSignedIn: (u) => setState(() => _user = u));
    }
    return HomeScreen(user: _user!, onSignedOut: () => setState(() => _user = null));
  }
}
