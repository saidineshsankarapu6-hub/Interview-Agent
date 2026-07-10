import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../config.dart';

/// Drives the avatar inside the WebView (calls the JS bridge on the embed page).
class AvatarController {
  WebViewController? _web;

  void _attach(WebViewController c) => _web = c;

  /// Enqueue + play one base64 WAV chunk (the avatar lip-syncs to it).
  void playChunk(String base64Wav) {
    _web?.runJavaScript("window.avatarPlayChunk && window.avatarPlayChunk('$base64Wav')");
  }

  /// Stop playback and clear the queue (used for interruption / End).
  void stop() => _web?.runJavaScript("window.avatarStop && window.avatarStop()");

  /// Call after all chunks for a turn are sent; the avatar fires
  /// "playbackComplete" once it finishes speaking them.
  void endTurn() => _web?.runJavaScript("window.avatarEndTurn && window.avatarEndTurn()");

  /// idle | thinking | speaking | listening
  void setMode(String mode) =>
      _web?.runJavaScript("window.avatarSetMode && window.avatarSetMode('$mode')");
}

/// Full-screen WebView that renders the exact web avatar + office backdrop.
class AvatarView extends StatefulWidget {
  final AvatarController controller;
  final VoidCallback? onReady;
  final VoidCallback? onPlaybackComplete;

  const AvatarView({
    super.key,
    required this.controller,
    this.onReady,
    this.onPlaybackComplete,
  });

  @override
  State<AvatarView> createState() => _AvatarViewState();
}

class _AvatarViewState extends State<AvatarView> {
  late final WebViewController _web;

  @override
  void initState() {
    super.initState();

    // Android-specific params so we can allow audio autoplay without a gesture.
    final PlatformWebViewControllerCreationParams params =
        WebViewPlatform.instance is AndroidWebViewPlatform
            ? AndroidWebViewControllerCreationParams()
            : const PlatformWebViewControllerCreationParams();

    _web = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.transparent)
      ..addJavaScriptChannel(
        'FlutterAvatar',
        onMessageReceived: (JavaScriptMessage m) {
          if (m.message == 'ready') {
            widget.onReady?.call();
          } else if (m.message == 'playbackComplete') {
            widget.onPlaybackComplete?.call();
          }
        },
      )
      ..loadRequest(Uri.parse(AppConfig.avatarEmbedUrl));

    // The avatar plays audio on its own — let it autoplay (no user gesture).
    if (_web.platform is AndroidWebViewController) {
      (_web.platform as AndroidWebViewController)
          .setMediaPlaybackRequiresUserGesture(false);
    }

    widget.controller._attach(_web);
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _web);
}
