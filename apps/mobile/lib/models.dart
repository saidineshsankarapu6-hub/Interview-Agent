class Turn {
  final String role; // 'agent' or 'you'
  final String text;
  const Turn(this.role, this.text);
  Map<String, dynamic> toJson() => {'role': role, 'text': text};
}

class InterviewContext {
  final String role;
  final String jd;
  final String resume;
  final String difficulty; // easy | medium | hard
  final String candidateName;
  const InterviewContext({
    required this.role,
    required this.jd,
    required this.resume,
    required this.difficulty,
    this.candidateName = '',
  });
}

/// A group-discussion transcript line ('agent' lines carry a speaker name).
class GdTurn {
  final String role; // 'agent' | 'you'
  final String speaker; // display name
  final String speakerId;
  final String text;
  const GdTurn({
    required this.role,
    required this.speaker,
    required this.speakerId,
    required this.text,
  });
  Map<String, dynamic> toJson() => {'role': role, 'speaker': speaker, 'text': text};
}

class GdContext {
  final String topic;
  final String difficulty;
  final String candidateName;
  const GdContext({
    required this.topic,
    required this.difficulty,
    this.candidateName = '',
  });
}

/// AI panel — must mirror the server roster (colours/labels are cosmetic).
class PanelMember {
  final String id;
  final String name;
  final String role;
  final int color; // ARGB
  const PanelMember(this.id, this.name, this.role, this.color);
}

const List<PanelMember> kPanel = [
  PanelMember('moderator', 'David', 'Moderator', 0xFFA5B4FC),
  PanelMember('maya', 'Maya', 'Analyst', 0xFF6EE7B7),
  PanelMember('arjun', 'Arjun', 'Visionary', 0xFFFCD34D),
  PanelMember('sofia', 'Sofia', 'Pragmatist', 0xFFF9A8D4),
];

PanelMember? panelMember(String id) {
  for (final p in kPanel) {
    if (p.id == id) return p;
  }
  return null;
}

/// DETERMINISTIC — mirrors server `schedule_speaker` in groupdiscussion.py.
String scheduleSpeaker(int turnIndex, {int numPeers = 3}) {
  if (turnIndex <= 0) return 'moderator';
  final k = turnIndex - 1;
  if (k % 3 == 2) return 'you';
  final peerSlot = (k ~/ 3) * 2 + (k % 3);
  final peers = kPanel.where((p) => p.id != 'moderator').toList();
  return peers[peerSlot % numPeers].id;
}

class AppUser {
  final int id;
  final String email;
  final String name;
  final int credits;
  final bool isAdmin;
  const AppUser(this.id, this.email, this.name, {this.credits = 0, this.isAdmin = false});
  factory AppUser.fromJson(Map<String, dynamic> j) => AppUser(
        (j['id'] ?? 0) as int,
        j['email'] ?? '',
        j['name'] ?? '',
        credits: (j['credits'] ?? 0) as int,
        isAdmin: j['is_admin'] == true,
      );
}

class Plan {
  final String id;
  final int credits;
  final int amount;
  final String label;
  final String tag;
  const Plan(this.id, this.credits, this.amount, this.label, this.tag);
  factory Plan.fromJson(Map<String, dynamic> j) => Plan(
        j['id'] ?? '',
        (j['credits'] ?? 0) as int,
        (j['amount'] ?? 0) as int,
        j['label'] ?? '',
        j['tag'] ?? '',
      );
}

class Entitlement {
  final bool isAdmin;
  final int credits;
  final int freeUsed;
  final int freeLimit;
  final int freeLeft;
  final bool canStart;
  final List<Plan> plans;
  const Entitlement({
    required this.isAdmin,
    required this.credits,
    required this.freeUsed,
    required this.freeLimit,
    required this.freeLeft,
    required this.canStart,
    required this.plans,
  });
  factory Entitlement.fromJson(Map<String, dynamic> j) => Entitlement(
        isAdmin: j['is_admin'] == true,
        credits: (j['credits'] ?? 0) as int,
        freeUsed: (j['free_used'] ?? 0) as int,
        freeLimit: (j['free_limit'] ?? 1) as int,
        freeLeft: (j['free_left'] ?? 0) as int,
        canStart: j['can_start'] == true,
        plans: ((j['plans'] ?? []) as List)
            .map((e) => Plan.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}

class BillingInfo {
  final String upiId;
  final String payee;
  final int amount;
  final int credits;
  final String upiUri;
  final String qrDataUrl;
  const BillingInfo(this.upiId, this.payee, this.amount, this.credits, this.upiUri, this.qrDataUrl);
  factory BillingInfo.fromJson(Map<String, dynamic> j) => BillingInfo(
        j['upi_id'] ?? '',
        j['payee'] ?? '',
        (j['amount'] ?? 0) as int,
        (j['credits'] ?? 0) as int,
        j['upi_uri'] ?? '',
        j['qr_data_url'] ?? '',
      );
}

class PaymentReq {
  final int id;
  final int credits;
  final int amount;
  final String txnRef;
  final String status;
  const PaymentReq(this.id, this.credits, this.amount, this.txnRef, this.status);
  factory PaymentReq.fromJson(Map<String, dynamic> j) => PaymentReq(
        (j['id'] ?? 0) as int,
        (j['credits'] ?? 0) as int,
        (j['amount'] ?? 0) as int,
        j['txn_ref'] ?? '',
        j['status'] ?? '',
      );
}

class AdminPayment {
  final int id;
  final String userEmail;
  final String userName;
  final int credits;
  final int amount;
  final String txnRef;
  final String status;
  final int userCredits;
  const AdminPayment(this.id, this.userEmail, this.userName, this.credits, this.amount,
      this.txnRef, this.status, this.userCredits);
  factory AdminPayment.fromJson(Map<String, dynamic> j) => AdminPayment(
        (j['id'] ?? 0) as int,
        j['user_email'] ?? '',
        j['user_name'] ?? '',
        (j['credits'] ?? 0) as int,
        (j['amount'] ?? 0) as int,
        j['txn_ref'] ?? '',
        j['status'] ?? '',
        (j['user_credits'] ?? 0) as int,
      );
}

class AdminPlan {
  final int id;
  final String code;
  final int credits;
  final int amount;
  final String label;
  final String tag;
  final bool active;
  final int sort;
  const AdminPlan(this.id, this.code, this.credits, this.amount, this.label, this.tag,
      this.active, this.sort);
  factory AdminPlan.fromJson(Map<String, dynamic> j) => AdminPlan(
        (j['id'] ?? 0) as int,
        j['code'] ?? '',
        (j['credits'] ?? 0) as int,
        (j['amount'] ?? 0) as int,
        j['label'] ?? '',
        j['tag'] ?? '',
        j['active'] == true,
        (j['sort'] ?? 0) as int,
      );
}

class AdminUser {
  final int id;
  final String email;
  final String name;
  final int credits;
  final bool isAdmin;
  final int sessions;
  const AdminUser(this.id, this.email, this.name, this.credits, this.isAdmin, this.sessions);
  factory AdminUser.fromJson(Map<String, dynamic> j) => AdminUser(
        (j['id'] ?? 0) as int,
        j['email'] ?? '',
        j['name'] ?? '',
        (j['credits'] ?? 0) as int,
        j['is_admin'] == true,
        (j['sessions'] ?? 0) as int,
      );
}

class RoomInfo {
  final String code;
  final String topic;
  final String status;
  const RoomInfo(this.code, this.topic, this.status);
  factory RoomInfo.fromJson(Map<String, dynamic> j) =>
      RoomInfo(j['code'] ?? '', j['topic'] ?? '', j['status'] ?? 'lobby');
}

class RoomMsg {
  final String speaker;
  final String role; // moderator | participant
  final String text;
  const RoomMsg(this.speaker, this.role, this.text);
  factory RoomMsg.fromJson(Map<String, dynamic> j) =>
      RoomMsg(j['speaker'] ?? '', j['role'] ?? 'participant', j['text'] ?? '');
}

class Evaluation {
  final String name;
  final int score;
  final String strengths;
  final String improvement;
  const Evaluation(this.name, this.score, this.strengths, this.improvement);
  factory Evaluation.fromJson(Map<String, dynamic> j) => Evaluation(
        j['name'] ?? '',
        (j['score'] ?? 0) is int ? (j['score'] ?? 0) as int : ((j['score'] ?? 0) as num).toInt(),
        j['strengths'] ?? '',
        j['improvement'] ?? '',
      );
}

class SessionSummary {
  final int id;
  final String kind; // interview | group_discussion
  final String role;
  final String topic;
  final String difficulty;
  final double overallScore;
  final double elapsedSeconds;
  final String createdAt;
  const SessionSummary({
    required this.id,
    required this.kind,
    required this.role,
    required this.topic,
    required this.difficulty,
    required this.overallScore,
    required this.elapsedSeconds,
    required this.createdAt,
  });
  factory SessionSummary.fromJson(Map<String, dynamic> j) => SessionSummary(
        id: (j['id'] ?? 0) as int,
        kind: j['kind'] ?? 'interview',
        role: j['role'] ?? '',
        topic: j['topic'] ?? '',
        difficulty: j['difficulty'] ?? 'medium',
        overallScore: (j['overall_score'] ?? 0).toDouble() as double,
        elapsedSeconds: (j['elapsed_seconds'] ?? 0).toDouble() as double,
        createdAt: j['created_at'] ?? '',
      );
}

class SessionDetail {
  final SessionSummary summary;
  final List<Map<String, dynamic>> transcript;
  final Report report;
  const SessionDetail(this.summary, this.transcript, this.report);
  factory SessionDetail.fromJson(Map<String, dynamic> j) => SessionDetail(
        SessionSummary.fromJson(j),
        ((j['transcript'] ?? []) as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
        Report.fromJson((j['report'] ?? {}) as Map<String, dynamic>),
      );
}

class ResumeInfo {
  final String filename;
  final String text;
  final int chars;
  const ResumeInfo(this.filename, this.text, this.chars);
  factory ResumeInfo.fromJson(Map<String, dynamic> j) =>
      ResumeInfo(j['filename'] ?? '', j['text'] ?? '', (j['chars'] ?? 0) as int);
}

class Competency {
  final String name;
  final int score; // 1-5
  final String comment;
  const Competency(this.name, this.score, this.comment);
  factory Competency.fromJson(Map<String, dynamic> j) =>
      Competency(j['name'] ?? '', (j['score'] ?? 0) as int, j['comment'] ?? '');
}

class SampleAnswer {
  final String question;
  final String suggestion;
  const SampleAnswer(this.question, this.suggestion);
  factory SampleAnswer.fromJson(Map<String, dynamic> j) =>
      SampleAnswer(j['question'] ?? '', j['suggestion'] ?? '');
}

class Report {
  final int overallScore; // 1-10
  final String summary;
  final List<Competency> competencies;
  final List<String> strengths;
  final List<String> improvements;
  final List<SampleAnswer> sampleAnswers;
  final Map<String, dynamic> raw; // original JSON, for re-saving to history

  const Report({
    required this.overallScore,
    required this.summary,
    required this.competencies,
    required this.strengths,
    required this.improvements,
    required this.sampleAnswers,
    this.raw = const {},
  });

  factory Report.fromJson(Map<String, dynamic> j) => Report(
        raw: j,
        overallScore: ((j['overall_score'] ?? 0) as num).toInt(),
        summary: j['summary'] ?? '',
        competencies: ((j['competencies'] ?? []) as List)
            .map((c) => Competency.fromJson(c as Map<String, dynamic>))
            .toList(),
        strengths: ((j['strengths'] ?? []) as List).map((e) => e.toString()).toList(),
        improvements:
            ((j['improvements'] ?? []) as List).map((e) => e.toString()).toList(),
        sampleAnswers: ((j['sample_answers'] ?? []) as List)
            .map((s) => SampleAnswer.fromJson(s as Map<String, dynamic>))
            .toList(),
      );
}
