import 'dart:convert';

import 'package:web_socket_channel/io.dart';

import '../config.dart';
import 'auth_store.dart';

const _ua =
    'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

/// Thin WebSocket wrapper for a multiplayer group-discussion room.
class RoomSocket {
  final String code;
  final String name;
  IOWebSocketChannel? _ch;

  void Function(Map you)? onWelcome;
  void Function(Map state)? onState;
  void Function(Map msg)? onMessage;
  void Function()? onThinking;
  void Function(List history)? onHistory;
  void Function(List evals, String summary)? onEnded;
  void Function(String from, Map data)? onRtc;
  void Function(String detail)? onError;
  void Function()? onClose;

  RoomSocket(this.code, this.name);

  void connect() {
    final ch = IOWebSocketChannel.connect(
      Uri.parse(AppConfig.roomWsUrl(code)),
      headers: const {'User-Agent': _ua},
    );
    _ch = ch;
    ch.sink.add(jsonEncode({'type': 'join', 'name': name, 'token': authToken}));
    ch.stream.listen(
      (raw) {
        final m = jsonDecode(raw as String) as Map<String, dynamic>;
        switch (m['type']) {
          case 'welcome':
            onWelcome?.call(m['you'] as Map);
            break;
          case 'state':
            onState?.call(m['room'] as Map);
            break;
          case 'message':
            onMessage?.call(m);
            break;
          case 'thinking':
            onThinking?.call();
            break;
          case 'history':
            onHistory?.call(m['transcript'] as List);
            break;
          case 'ended':
            onEnded?.call((m['evaluations'] ?? []) as List, (m['summary'] ?? '') as String);
            break;
          case 'rtc':
            onRtc?.call(m['from'] as String, m['data'] as Map);
            break;
          case 'error':
            onError?.call((m['detail'] ?? 'error') as String);
            break;
        }
      },
      onError: (_) => onError?.call('connection error'),
      onDone: () => onClose?.call(),
      cancelOnError: true,
    );
  }

  void _send(Map<String, dynamic> obj) => _ch?.sink.add(jsonEncode(obj));

  void contribute(String text) => _send({'type': 'contribute', 'text': text});
  void start() => _send({'type': 'start'});
  void askModerator() => _send({'type': 'moderator'});
  void end() => _send({'type': 'end'});
  void rtc(String to, Map data) => _send({'type': 'rtc', 'to': to, 'data': data});
  void close() {
    try {
      _ch?.sink.close();
    } catch (_) {}
  }
}
