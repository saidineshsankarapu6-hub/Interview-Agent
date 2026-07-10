import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:web_socket_channel/io.dart';

import '../config.dart';
import '../models.dart';
import 'auth_store.dart';

/// A browser-like User-Agent so Cloudflare's Browser Integrity Check (error 1010)
/// doesn't block the native app's requests.
const _ua =
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const _headers = {'User-Agent': _ua};

/// Headers with the auth bearer token attached when signed in.
Map<String, String> _authHeaders({bool json = false}) {
  final h = <String, String>{..._headers};
  if (authToken != null) h['Authorization'] = 'Bearer $authToken';
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

String _errDetail(http.Response r) {
  try {
    final d = jsonDecode(r.body);
    if (d is Map && d['detail'] != null) return d['detail'].toString();
  } catch (_) {}
  return 'HTTP ${r.statusCode}';
}

class TurnResult {
  final String text;
  final bool done;
  const TurnResult(this.text, this.done);
}

class GdTurnResult {
  final String text;
  final bool done;
  final String speakerId;
  final String name;
  final bool inviteCandidate;
  const GdTurnResult(this.text, this.done, this.speakerId, this.name,
      {this.inviteCandidate = false});
}

class Backend {
  /// The WebSocket currently streaming a turn, so the UI can interrupt it.
  IOWebSocketChannel? _activeChannel;

  /// Stop the in-progress streamed turn (barge-in / interrupt). The stream's
  /// onDone then completes the turn with whatever was already received.
  void cancelStream() {
    try {
      _activeChannel?.sink.close();
    } catch (_) {}
    _activeChannel = null;
  }

  /// Fire-and-forget warm-up so Groq (esp. Orpheus TTS) stays hot.
  void warm() {
    http.post(Uri.parse('${AppConfig.apiBase}/api/warm'), headers: _headers).ignore();
  }

  // --- Auth -----------------------------------------------------------------
  Future<AppUser> register(String email, String password, String name) =>
      _auth('/api/auth/register', {'email': email, 'password': password, 'name': name});

  Future<AppUser> login(String email, String password) =>
      _auth('/api/auth/login', {'email': email, 'password': password});

  Future<AppUser> _auth(String path, Map<String, dynamic> body) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}$path'),
      headers: _authHeaders(json: true),
      body: jsonEncode(body),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    final j = jsonDecode(r.body) as Map<String, dynamic>;
    await AuthStore.save(j['token'] as String);
    return AppUser.fromJson(j['user'] as Map<String, dynamic>);
  }

  Future<AppUser> fetchMe() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/auth/me'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return AppUser.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  // --- Billing / subscription ----------------------------------------------
  Future<Entitlement> getEntitlement() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/billing/entitlement'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return Entitlement.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  Future<BillingInfo> getBillingInfo(String planId) async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/billing/info?plan=$planId'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return BillingInfo.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  Future<PaymentReq> submitPayment(String planId, String txnRef) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/billing/request'),
      headers: _authHeaders(json: true),
      body: jsonEncode({'plan_id': planId, 'txn_ref': txnRef}),
    );
    if (r.statusCode != 201) throw Exception(_errDetail(r));
    return PaymentReq.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  Future<List<PaymentReq>> myPaymentRequests() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/billing/requests'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body) as List)
        .map((e) => PaymentReq.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  // --- Admin ----------------------------------------------------------------
  Future<List<AdminPayment>> adminListPayments(String status) async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/admin/payments?status=$status'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body) as List)
        .map((e) => AdminPayment.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> adminReview(int id, bool approve) async {
    final action = approve ? 'approve' : 'reject';
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/admin/payments/$id/$action'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
  }

  Future<List<AdminPlan>> adminListPlans() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/admin/plans'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body) as List)
        .map((e) => AdminPlan.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> adminSavePlan(Map<String, dynamic> body, {int? id}) async {
    final r = id == null
        ? await http.post(Uri.parse('${AppConfig.apiBase}/api/admin/plans'),
            headers: _authHeaders(json: true), body: jsonEncode(body))
        : await http.put(Uri.parse('${AppConfig.apiBase}/api/admin/plans/$id'),
            headers: _authHeaders(json: true), body: jsonEncode(body));
    if (r.statusCode != 200 && r.statusCode != 201) throw Exception(_errDetail(r));
  }

  Future<void> adminDeletePlan(int id) async {
    await http.delete(
      Uri.parse('${AppConfig.apiBase}/api/admin/plans/$id'),
      headers: _authHeaders(),
    );
  }

  Future<List<AdminUser>> adminListUsers(String q) async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/admin/users?q=${Uri.encodeQueryComponent(q)}'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body) as List)
        .map((e) => AdminUser.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> adminGrant(int userId, int credits, String mode) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/admin/users/$userId/grant'),
      headers: _authHeaders(json: true),
      body: jsonEncode({'credits': credits, 'mode': mode}),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
  }

  // --- History --------------------------------------------------------------
  Future<List<SessionSummary>> listSessions() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/sessions'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body) as List)
        .map((e) => SessionSummary.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<SessionDetail> getSession(int id) async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/sessions/$id'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return SessionDetail.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  Future<void> deleteSession(int id) async {
    await http.delete(
      Uri.parse('${AppConfig.apiBase}/api/sessions/$id'),
      headers: _authHeaders(),
    );
  }

  Future<void> saveSession(Map<String, dynamic> payload) async {
    await http.post(
      Uri.parse('${AppConfig.apiBase}/api/sessions'),
      headers: _authHeaders(json: true),
      body: jsonEncode(payload),
    );
  }

  // --- Resume ---------------------------------------------------------------
  Future<ResumeInfo> uploadResume(String filePath) async {
    final req = http.MultipartRequest(
      'POST',
      Uri.parse('${AppConfig.apiBase}/api/resume'),
    )
      ..headers.addAll(_authHeaders())
      ..files.add(await http.MultipartFile.fromPath('file', filePath));
    final resp = await http.Response.fromStream(await req.send());
    if (resp.statusCode != 200) throw Exception(_errDetail(resp));
    return ResumeInfo.fromJson(jsonDecode(resp.body) as Map<String, dynamic>);
  }

  Future<ResumeInfo> getResume() async {
    final r = await http.get(
      Uri.parse('${AppConfig.apiBase}/api/resume'),
      headers: _authHeaders(),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return ResumeInfo.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  // --- Rooms (multiplayer GD) ----------------------------------------------
  Future<RoomInfo> createRoom(String topic) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/rooms'),
      headers: _authHeaders(json: true),
      body: jsonEncode({'topic': topic}),
    );
    if (r.statusCode != 201) throw Exception(_errDetail(r));
    return RoomInfo.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  Future<RoomInfo> getRoom(String code) async {
    final r = await http.get(Uri.parse('${AppConfig.apiBase}/api/rooms/$code'), headers: _headers);
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return RoomInfo.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  /// Synthesize speech (base64 WAV) — used to voice the room moderator.
  Future<String> tts(String text) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/tts'),
      headers: {..._headers, 'Content-Type': 'application/json'},
      body: jsonEncode({'text': text}),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return (jsonDecode(r.body)['audioBase64'] ?? '') as String;
  }

  // --- Group discussion -----------------------------------------------------
  Future<List<String>> suggestTopics(String role) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/gd/topics'),
      headers: _authHeaders(json: true),
      body: jsonEncode({'role': role}),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    final j = jsonDecode(r.body) as Map<String, dynamic>;
    return ((j['topics'] ?? []) as List).map((e) => e.toString()).toList();
  }

  Future<Report> fetchGdReport(
      String topic, String candidateName, List<GdTurn> history) async {
    final r = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/gd/report'),
      headers: _authHeaders(json: true),
      body: jsonEncode({
        'topic': topic,
        'candidate_name': candidateName,
        'history': history.map((t) => t.toJson()).toList(),
      }),
    );
    if (r.statusCode != 200) throw Exception(_errDetail(r));
    return Report.fromJson(jsonDecode(r.body) as Map<String, dynamic>);
  }

  /// Streams ONE group-discussion participant's spoken line over /ws/gd.
  Future<GdTurnResult> streamGdTurn({
    required GdContext ctx,
    required List<GdTurn> history,
    required int turnIndex,
    required double elapsedSeconds,
    required void Function(String speakerId, String name) onMeta,
    required void Function(String textSoFar, String audioBase64) onChunk,
  }) {
    final channel = IOWebSocketChannel.connect(
      Uri.parse(AppConfig.gdWsUrl),
      headers: _headers,
    );
    _activeChannel = channel;
    final completer = Completer<GdTurnResult>();
    var text = '';
    var speakerId = '';
    var name = '';
    var done = false;
    var invite = false;
    var gotContent = false;

    final timeout = Timer(const Duration(seconds: 12), () {
      if (!completer.isCompleted && !gotContent) {
        channel.sink.close();
        completer.completeError(Exception('connection timeout'));
      }
    });

    channel.sink.add(jsonEncode({
      'topic': ctx.topic,
      'difficulty': ctx.difficulty,
      'candidate_name': ctx.candidateName,
      'turn_index': turnIndex,
      'elapsed_seconds': elapsedSeconds,
      'history': history.map((t) => t.toJson()).toList(),
    }));

    channel.stream.listen(
      (raw) {
        final m = jsonDecode(raw as String) as Map<String, dynamic>;
        switch (m['type']) {
          case 'meta':
            speakerId = (m['speaker_id'] ?? '') as String;
            name = (m['name'] ?? '') as String;
            invite = m['invite_candidate'] == true;
            onMeta(speakerId, name);
            break;
          case 'chunk':
            gotContent = true;
            final t = (m['text'] ?? '') as String;
            if (t.isNotEmpty) text = text.isEmpty ? t : '$text $t';
            onChunk(text, (m['audio'] ?? '') as String);
            break;
          case 'end':
            timeout.cancel();
            done = (m['done'] ?? false) as bool;
            if (m['speaker_id'] != null) speakerId = m['speaker_id'] as String;
            if (m['invite_candidate'] != null) invite = m['invite_candidate'] == true;
            if (!completer.isCompleted) {
              completer.complete(
                  GdTurnResult(text, done, speakerId, name, inviteCandidate: invite));
            }
            channel.sink.close();
            break;
          case 'error':
            timeout.cancel();
            if (!completer.isCompleted) {
              completer.completeError(Exception(m['detail'] ?? 'stream error'));
            }
            channel.sink.close();
            break;
        }
      },
      onError: (Object e) {
        timeout.cancel();
        if (!completer.isCompleted) {
          gotContent
              ? completer.complete(
                  GdTurnResult(text, done, speakerId, name, inviteCandidate: invite))
              : completer.completeError(e);
        }
      },
      onDone: () {
        timeout.cancel();
        if (!completer.isCompleted) {
          gotContent
              ? completer.complete(
                  GdTurnResult(text, done, speakerId, name, inviteCandidate: invite))
              : completer.completeError(Exception('connection closed'));
        }
      },
      cancelOnError: true,
    );

    return completer.future;
  }

  /// Upload a recorded answer and get the transcript ('' if it was silence/noise).
  Future<String> transcribe(String filePath) async {
    final req = http.MultipartRequest(
      'POST',
      Uri.parse('${AppConfig.apiBase}/api/stt'),
    )
      ..headers.addAll(_headers)
      ..files.add(await http.MultipartFile.fromPath('file', filePath));
    final resp = await http.Response.fromStream(await req.send());
    if (resp.statusCode != 200) {
      throw Exception('STT failed (${resp.statusCode})');
    }
    return (jsonDecode(resp.body)['text'] ?? '') as String;
  }

  Future<Report> fetchReport(InterviewContext ctx, List<Turn> history) async {
    final resp = await http.post(
      Uri.parse('${AppConfig.apiBase}/api/interview/report'),
      headers: {..._headers, 'Content-Type': 'application/json'},
      body: jsonEncode({
        'role': ctx.role,
        'jd': ctx.jd,
        'resume': ctx.resume,
        'difficulty': ctx.difficulty,
        'history': history.map((t) => t.toJson()).toList(),
      }),
    );
    if (resp.statusCode != 200) {
      throw Exception('Report failed (${resp.statusCode})');
    }
    return Report.fromJson(jsonDecode(resp.body) as Map<String, dynamic>);
  }

  /// Streams one interview turn over the WebSocket. `onChunk` is called per audio
  /// chunk with the accumulated text and that chunk's base64 WAV. Retries a
  /// transient connection failure up to 3x (only while no content has arrived).
  Future<TurnResult> streamTurn({
    required InterviewContext ctx,
    required List<Turn> history,
    required int questionNumber,
    required double elapsedSeconds,
    required void Function(String textSoFar, String audioBase64) onChunk,
  }) async {
    Object? lastErr;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        return await _streamOnce(ctx, history, questionNumber, elapsedSeconds, onChunk);
      } catch (e) {
        lastErr = e;
        // retry on connection failure (no content was delivered)
      }
    }
    throw lastErr ?? Exception('stream failed');
  }

  Future<TurnResult> _streamOnce(
    InterviewContext ctx,
    List<Turn> history,
    int questionNumber,
    double elapsedSeconds,
    void Function(String textSoFar, String audioBase64) onChunk,
  ) {
    final channel = IOWebSocketChannel.connect(
      Uri.parse(AppConfig.wsUrl),
      headers: _headers,
    );
    _activeChannel = channel;
    final completer = Completer<TurnResult>();
    var agentText = '';
    var gotContent = false;

    final timeout = Timer(const Duration(seconds: 12), () {
      if (!completer.isCompleted && !gotContent) {
        channel.sink.close();
        completer.completeError(Exception('connection timeout'));
      }
    });

    channel.sink.add(jsonEncode({
      'role': ctx.role,
      'jd': ctx.jd,
      'resume': ctx.resume,
      'difficulty': ctx.difficulty,
      'candidate_name': ctx.candidateName,
      'question_number': questionNumber,
      'elapsed_seconds': elapsedSeconds,
      'history': history.map((t) => t.toJson()).toList(),
    }));

    channel.stream.listen(
      (raw) {
        final m = jsonDecode(raw as String) as Map<String, dynamic>;
        switch (m['type']) {
          case 'chunk':
            gotContent = true;
            final text = (m['text'] ?? '') as String;
            if (text.isNotEmpty) {
              agentText = agentText.isEmpty ? text : '$agentText $text';
            }
            onChunk(agentText, (m['audio'] ?? '') as String);
            break;
          case 'end':
            timeout.cancel();
            if (!completer.isCompleted) {
              completer.complete(TurnResult(agentText, (m['done'] ?? false) as bool));
            }
            channel.sink.close();
            break;
          case 'error':
            timeout.cancel();
            if (!completer.isCompleted) {
              completer.completeError(Exception(m['detail'] ?? 'stream error'));
            }
            channel.sink.close();
            break;
        }
      },
      onError: (Object e) {
        timeout.cancel();
        if (!completer.isCompleted) {
          gotContent
              ? completer.complete(TurnResult(agentText, false))
              : completer.completeError(e);
        }
      },
      onDone: () {
        timeout.cancel();
        if (!completer.isCompleted) {
          gotContent
              ? completer.complete(TurnResult(agentText, false))
              : completer.completeError(Exception('connection closed'));
        }
      },
      cancelOnError: true,
    );

    return completer.future;
  }
}
