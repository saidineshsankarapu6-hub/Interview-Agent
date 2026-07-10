import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../config.dart';

/// WebRTC audio mesh for a room: a direct peer connection to every participant.
/// Remote audio plays automatically through the device. Signalling is relayed
/// by the caller through the room WebSocket.
class RoomVoice {
  final void Function(String to, Map data) sendSignal;
  final Map<String, RTCPeerConnection> _pcs = {};
  MediaStream? _local;
  String _myId = '';

  RoomVoice(this.sendSignal);

  // STUN for discovery + our self-hosted coturn relay (raw VPS IP, UDP+TCP) for
  // strict NATs. Falls back to the free public openrelay only if no coturn
  // credential is configured (blank).
  static final _config = {
    'iceServers': [
      const {'urls': 'stun:stun.l.google.com:19302'},
      const {'urls': 'stun:global.stun.twilio.com:3478'},
      if (AppConfig.turnCredential.isNotEmpty) ...[
        {
          'urls': 'turn:${AppConfig.turnHost}:3478?transport=udp',
          'username': AppConfig.turnUsername,
          'credential': AppConfig.turnCredential,
        },
        {
          'urls': 'turn:${AppConfig.turnHost}:3478?transport=tcp',
          'username': AppConfig.turnUsername,
          'credential': AppConfig.turnCredential,
        },
      ] else ...[
        const {'urls': 'turn:openrelay.metered.ca:80', 'username': 'openrelayproject', 'credential': 'openrelayproject'},
        const {'urls': 'turn:openrelay.metered.ca:443', 'username': 'openrelayproject', 'credential': 'openrelayproject'},
        const {
          'urls': 'turn:openrelay.metered.ca:443?transport=tcp',
          'username': 'openrelayproject',
          'credential': 'openrelayproject'
        },
      ],
    ],
  };

  Future<bool> start() async {
    if (_local != null) return true;
    try {
      _local = await navigator.mediaDevices.getUserMedia({
        'audio': {
          'echoCancellation': true,
          'noiseSuppression': true,
          'autoGainControl': true,
        },
        'video': false,
      });
      // Route remote audio to the loudspeaker (otherwise it plays quietly out
      // of the earpiece on phones).
      try {
        await Helper.setSpeakerphoneOn(true);
      } catch (_) {}
      return true;
    } catch (_) {
      return false;
    }
  }

  // Force clearer, loss-resilient Opus (mono + in-band FEC + healthy bitrate)
  // so a peer's voice doesn't sound thin/garbled over a congested relay.
  String _tuneSdp(String? sdp) {
    if (sdp == null) return '';
    final m = RegExp(r'a=rtpmap:(\d+) opus/48000', caseSensitive: false).firstMatch(sdp);
    if (m == null) return sdp;
    final pt = m.group(1);
    const params = 'minptime=10;useinbandfec=1;stereo=0;usedtx=0;maxaveragebitrate=48000;maxplaybackrate=48000';
    final fmtp = RegExp('a=fmtp:$pt .*');
    if (fmtp.hasMatch(sdp)) return sdp.replaceFirst(fmtp, 'a=fmtp:$pt $params');
    return sdp.replaceFirst(
      RegExp('(a=rtpmap:$pt opus/48000/2\r?\n)', caseSensitive: false),
      'a=rtpmap:$pt opus/48000/2\r\na=fmtp:$pt $params\r\n',
    );
  }

  void setMyId(String id) => _myId = id;

  void setMuted(bool muted) {
    _local?.getAudioTracks().forEach((t) => t.enabled = !muted);
  }

  bool get active => _local != null;

  Future<RTCPeerConnection> _make(String peerId) async {
    final pc = await createPeerConnection(_config);
    if (_local != null) {
      for (final track in _local!.getTracks()) {
        await pc.addTrack(track, _local!);
      }
    }
    pc.onIceCandidate = (c) {
      if (c.candidate != null) sendSignal(peerId, {'candidate': c.toMap()});
    };
    _pcs[peerId] = pc;
    return pc;
  }

  Future<void> syncPeers(List peers) async {
    final ids = peers.map((p) => (p as Map)['id'] as String).toSet();
    for (final pid in _pcs.keys.toList()) {
      if (!ids.contains(pid)) {
        await _pcs[pid]!.close();
        _pcs.remove(pid);
      }
    }
    for (final p in peers) {
      final pid = (p as Map)['id'] as String;
      if (pid == _myId || _pcs.containsKey(pid)) continue;
      if (_myId.compareTo(pid) < 0) {
        final pc = await _make(pid);
        final offer = await pc.createOffer({});
        final tuned = RTCSessionDescription(_tuneSdp(offer.sdp), offer.type);
        await pc.setLocalDescription(tuned);
        sendSignal(pid, {'sdp': tuned.toMap()});
      }
    }
  }

  Future<void> handleSignal(String from, Map data) async {
    var pc = _pcs[from];
    if (data['sdp'] != null) {
      pc ??= await _make(from);
      final sdp = data['sdp'] as Map;
      await pc.setRemoteDescription(RTCSessionDescription(sdp['sdp'] as String, sdp['type'] as String));
      if (sdp['type'] == 'offer') {
        final ans = await pc.createAnswer({});
        final tuned = RTCSessionDescription(_tuneSdp(ans.sdp), ans.type);
        await pc.setLocalDescription(tuned);
        sendSignal(from, {'sdp': tuned.toMap()});
      }
    } else if (data['candidate'] != null && pc != null) {
      final c = data['candidate'] as Map;
      await pc.addCandidate(
        RTCIceCandidate(c['candidate'] as String?, c['sdpMid'] as String?, c['sdpMLineIndex'] as int?),
      );
    }
  }

  Future<void> close() async {
    for (final pc in _pcs.values) {
      await pc.close();
    }
    _pcs.clear();
    await _local?.dispose();
    _local = null;
  }
}
