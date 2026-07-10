import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

/// Plays the group-discussion audio chunks through a tiny hidden WebView — the
/// SAME browser-audio engine the interview avatar uses (which plays reliably on
/// device, unlike the native audioplayers path). It queues base64 WAV chunks and
/// plays them back-to-back; [onComplete] fires once a turn's audio finishes.
class GdAudioController {
  WebViewController? _web;

  void _attach(WebViewController c) => _web = c;

  void playChunk(String base64Wav) =>
      _web?.runJavaScript("window.gdPlay && window.gdPlay('$base64Wav')");

  void endTurn() => _web?.runJavaScript("window.gdEnd && window.gdEnd()");

  void stop() => _web?.runJavaScript("window.gdStop && window.gdStop()");
}

const String _audioHtml = '''<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#0A0E18">
<script>
var q=[], playing=false, ended=false;
function next(){
  if(q.length===0){ playing=false; if(ended && window.FlutterAudio){ FlutterAudio.postMessage('complete'); } return; }
  playing=true;
  var b=q.shift();
  var a=new Audio('data:audio/wav;base64,'+b);
  a.onended=next; a.onerror=next;
  var p=a.play(); if(p && p.catch){ p.catch(function(){ next(); }); }
}
window.gdPlay=function(b){ ended=false; q.push(b); if(!playing){ next(); } };
window.gdEnd=function(){ ended=true; if(!playing && q.length===0 && window.FlutterAudio){ FlutterAudio.postMessage('complete'); } };
window.gdStop=function(){ q=[]; playing=false; ended=false; };
if(window.FlutterAudio){ FlutterAudio.postMessage('ready'); }
</script></body></html>''';

class GdAudioView extends StatefulWidget {
  final GdAudioController controller;
  final VoidCallback? onReady;
  final VoidCallback? onComplete;

  const GdAudioView({
    super.key,
    required this.controller,
    this.onReady,
    this.onComplete,
  });

  @override
  State<GdAudioView> createState() => _GdAudioViewState();
}

class _GdAudioViewState extends State<GdAudioView> {
  late final WebViewController _web;

  @override
  void initState() {
    super.initState();
    final PlatformWebViewControllerCreationParams params =
        WebViewPlatform.instance is AndroidWebViewPlatform
            ? AndroidWebViewControllerCreationParams()
            : const PlatformWebViewControllerCreationParams();

    _web = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFF0A0E18))
      ..addJavaScriptChannel(
        'FlutterAudio',
        onMessageReceived: (JavaScriptMessage m) {
          if (m.message == 'ready') {
            widget.onReady?.call();
          } else if (m.message == 'complete') {
            widget.onComplete?.call();
          }
        },
      )
      ..loadHtmlString(_audioHtml);

    // Let audio autoplay without a user gesture (Android).
    if (_web.platform is AndroidWebViewController) {
      (_web.platform as AndroidWebViewController)
          .setMediaPlaybackRequiresUserGesture(false);
    }

    widget.controller._attach(_web);
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _web);
}
