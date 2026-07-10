import 'package:shared_preferences/shared_preferences.dart';

/// Persists the JWT auth token. A module-level [authToken] mirror is read by
/// [Backend] when attaching the Authorization header.
String? authToken;

class AuthStore {
  static const _key = 'ia_token';

  static Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    authToken = prefs.getString(_key);
  }

  static Future<void> save(String token) async {
    authToken = token;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, token);
  }

  static Future<void> clear() async {
    authToken = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_key);
  }
}
