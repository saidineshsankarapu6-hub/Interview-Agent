/// Backend + avatar endpoints. Same backend the web app uses.
class AppConfig {
  /// FastAPI backend (Cloudflare-tunneled), for /api/* and the WebSockets.
  static const String apiBase = 'https://voice-agent.gowrav.in';
  static const String _wsBase = 'wss://voice-agent.gowrav.in';

  static const String wsUrl = '$_wsBase/ws/interview';
  static const String gdWsUrl = '$_wsBase/ws/gd';

  static String roomWsUrl(String code) => '$_wsBase/ws/room/$code';

  /// Web app base — used to build shareable room invite links.
  static const String webBase = 'https://voice-agentfe.gowrav.in';

  /// The standalone avatar page (built from apps/web -> /avatar-embed.html).
  static const String avatarEmbedUrl =
      'https://voice-agentfe.gowrav.in/avatar-embed.html';

  // --- Self-hosted TURN relay (coturn on the VPS) -------------------------
  // Room voice falls back to a free public relay if these are blank. TURN needs
  // the raw VPS IP + open UDP (can't go through the Cloudflare tunnel).
  // Must MATCH the user=<username>:<password> line in /etc/turnserver.conf.
  static const String turnHost = '37.27.53.14';
  static const String turnUsername = 'coach';
  static const String turnCredential = 'CHANGE-ME-turn-password';
}
