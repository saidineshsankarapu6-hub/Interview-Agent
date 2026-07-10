"""AI-panel Group Discussion (GD) practice.

A simulated group discussion: an AI MODERATOR introduces a topic and 2-3 AI PEER
personas (each with a distinct voice + viewpoint) debate it, while the real user
participates by voice. Like the interview, the server is stateless — the client
sends the topic, the roster, the transcript so far, and the turn index; the
server decides whose turn it is and produces that one participant's spoken line.

The TURN SCHEDULE is deterministic and shared with the client (the same logic
exists in the web app), so both sides agree on who speaks when without the server
holding any session state.
"""

from groq import Groq

from .config import settings

_client: Groq | None = None


# Per-difficulty discussion length (minutes). GD rounds are short, so the budget
# is a little tighter than the interview.
GD_MINUTES = {"easy": 5, "medium": 8, "hard": 11}
MAX_GD_TURNS = 60  # safety cap

# Fixed panel. Voices are real Groq Orpheus voices so each participant sounds
# distinct. The candidate ("You") is not in this list.
MODERATOR = {
    "id": "moderator",
    "name": "David",
    "voice": "austin",
    "style": "a calm, neutral facilitator who keeps the discussion on track and fair",
}
PEERS = [
    {
        "id": "maya",
        "name": "Maya",
        "voice": "hannah",
        "style": "analytical and data-driven; backs points with concrete examples and is concise",
    },
    {
        "id": "arjun",
        "name": "Arjun",
        "voice": "daniel",
        "style": "a big-picture optimist; energetic, persuasive, and occasionally challenges others politely",
    },
    {
        "id": "sofia",
        "name": "Sofia",
        "voice": "diana",
        "style": "pragmatic and balanced; weighs trade-offs and surfaces risks others miss",
    },
]
ALL_BY_ID = {p["id"]: p for p in [MODERATOR, *PEERS]}


def _get_client() -> Groq:
    global _client
    if _client is None:
        if not settings.groq_api_key:
            raise RuntimeError("Groq is not configured. Set GROQ_API_KEY in apps/server/.env")
        _client = Groq(api_key=settings.groq_api_key)
    return _client


NAME_TO_ID = {p["name"].lower(): p["id"] for p in [MODERATOR, *PEERS]}


def _role_id(turn: dict) -> str | None:
    """The participant id for a transcript turn ('you', a peer id, or moderator)."""
    if turn.get("role") == "you":
        return "you"
    return NAME_TO_ID.get((turn.get("speaker") or "").lower())


def direct_next(history: list[dict]) -> tuple[str, bool]:
    """Decide who speaks next, like a real moderated group discussion — returns
    (speaker_id, invite_candidate). NOT a fixed rotation: peers jump in and react
    to each other, and the moderator pulls the candidate in when they've gone
    quiet. The candidate can also barge in at any time from the client.
    """
    if not history:
        return "moderator", False  # opening: moderator sets the topic

    ids = [_role_id(t) for t in history]
    last = ids[-1]
    peers = [p["id"] for p in PEERS]

    user_positions = [i for i, rid in enumerate(ids) if rid == "you"]
    user_spoke = bool(user_positions)
    # When the candidate has never spoken, treat "since user" as the whole length.
    turns_since_user = len(history) - (user_positions[-1] + 1) if user_spoke else len(history)
    last_mod = max((i for i, rid in enumerate(ids) if rid == "moderator"), default=-1)
    turns_since_mod = len(history) - (last_mod + 1) if last_mod >= 0 else len(history)

    # Don't let the moderator speak twice in a row.
    if last != "moderator":
        # Give the candidate the floor REGULARLY: ~every 3 turns once they've
        # spoken, and after a short warm-up the first time. Space invites at
        # least 2 turns apart so an ignored invite isn't nagged repeatedly.
        if turns_since_user >= 3 and len(history) >= 2 and turns_since_mod >= 2:
            return "moderator", True
        # Occasionally the moderator steps in to summarise / steer.
        if turns_since_mod >= 5:
            return "moderator", False

    # Otherwise a peer speaks — prefer whoever's been quiet longest, never the
    # same person twice in a row, so it feels like people taking the floor.
    def last_pos(pid: str) -> int:
        for i in range(len(ids) - 1, -1, -1):
            if ids[i] == pid:
                return i
        return -1

    ordered = sorted(peers, key=last_pos)
    ordered = [p for p in ordered if p != last] or peers
    return ordered[0], False


def is_closing(turn_index: int, elapsed_seconds: float, difficulty: str) -> bool:
    minutes = GD_MINUTES.get(difficulty, GD_MINUTES["medium"])
    return elapsed_seconds >= minutes * 60 or turn_index >= MAX_GD_TURNS


def _roster_text(candidate_name: str) -> str:
    you = candidate_name.strip() or "You"
    lines = [f"- {MODERATOR['name']} (moderator): {MODERATOR['style']}."]
    for p in PEERS:
        lines.append(f"- {p['name']}: {p['style']}.")
    lines.append(f"- {you} (the real person you are practising with).")
    return "\n".join(lines)


def _transcript_text(history: list[dict], candidate_name: str) -> str:
    you = candidate_name.strip() or "You"
    out = []
    for t in history:
        spk = t.get("speaker") or ("You" if t.get("role") == "you" else "")
        if not spk and t.get("role") == "agent":
            spk = "Panel"
        out.append(f"{spk or you}: {t.get('text', '')}")
    return "\n".join(out)


def _system_prompt(
    speaker_id: str,
    topic: str,
    candidate_name: str,
    *,
    closing: bool = False,
    invite: bool = False,
    is_intro: bool = False,
) -> str:
    speaker = ALL_BY_ID[speaker_id]
    you = candidate_name.strip() or "the participant"
    roster = _roster_text(candidate_name)

    common = (
        f'This is a LIVE SPOKEN group discussion on the topic: "{topic}".\n\n'
        f"The panel:\n{roster}\n\n"
        f"You are {speaker['name']}. Stay strictly in character: {speaker['style']}.\n"
        f"Speak ONLY as yourself — never voice another participant or {you}, and never "
        "write another participant's name followed by a colon. "
        "Keep your contribution VERY short (1-2 natural spoken sentences) because it "
        "is read aloud. No lists, markdown, bullet points, emojis, or stage directions. "
        "Sound like a real person in a lively discussion: use contractions and a natural tone."
    )

    if speaker_id == "moderator":
        if closing:
            return (
                common
                + "\n\nThe discussion time is up. Give a brief, warm closing: thank everyone, "
                "note one or two themes that came up, and wrap it up in 1-2 sentences. Do NOT "
                "ask any more questions."
            )
        if is_intro:
            return (
                common
                + "\n\nYou are OPENING the discussion. Warmly welcome the group in one short "
                "sentence, state the topic in one sentence, and open the floor for opening "
                "thoughts. Do NOT call on anyone by name — let someone jump in naturally."
            )
        if invite:
            return (
                common
                + f"\n\nBriefly tie together the last point or two in a few words, then warmly "
                f"bring {you} into the discussion BY NAME with one short, direct question about "
                "their view. Keep it natural and conversational."
            )
        return (
            common
            + "\n\nAs the moderator, note the key tension emerging in one sentence and nudge the "
            "discussion toward a fresh angle. Keep it short; don't call on anyone by name."
        )

    return (
        common
        + "\n\nMake ONE clear, substantive point that moves the discussion forward. React ONLY "
        "to what has ACTUALLY been said in the transcript above — never invent or attribute "
        "opinions to anyone who has not spoken yet. You may agree or disagree with a specific "
        "earlier speaker by name. If little has been said yet, give your own opening stance."
    )


def build_gd_messages(
    speaker_id: str,
    topic: str,
    history: list[dict],
    candidate_name: str,
    *,
    closing: bool = False,
    invite: bool = False,
) -> list[dict]:
    is_intro = not history
    messages = [
        {
            "role": "system",
            "content": _system_prompt(
                speaker_id, topic, candidate_name, closing=closing, invite=invite, is_intro=is_intro
            ),
        }
    ]
    transcript = _transcript_text(history, candidate_name)
    if transcript.strip():
        messages.append(
            {
                "role": "user",
                "content": (
                    f"Discussion so far:\n{transcript}\n\n"
                    f"Now give YOUR next spoken line as {ALL_BY_ID[speaker_id]['name']}."
                ),
            }
        )
    else:
        messages.append(
            {
                "role": "user",
                "content": (
                    f"The discussion is just starting. As {ALL_BY_ID[speaker_id]['name']}, open "
                    f'it now: welcome everyone, state the topic "{topic}", and open the floor.'
                ),
            }
        )
    return messages


def next_gd_turn(
    topic: str,
    history: list[dict],
    turn_index: int,
    difficulty: str = "medium",
    elapsed_seconds: float = 0.0,
    candidate_name: str = "",
) -> dict:
    """Non-streaming GD turn (fallback). The director picks who speaks next."""
    closing = is_closing(turn_index, elapsed_seconds, difficulty)
    if closing:
        speaker_id, invite = "moderator", False
    else:
        speaker_id, invite = direct_next(history)

    messages = build_gd_messages(
        speaker_id, topic, history, candidate_name, closing=closing, invite=invite
    )
    speaker = ALL_BY_ID[speaker_id]
    try:
        resp = _get_client().chat.completions.create(
            model=settings.groq_chat_model,
            messages=messages,
            temperature=0.85,
            max_tokens=160,
        )
    except Exception as e:
        raise RuntimeError(f"Groq chat failed: {e}")
    return {
        "speaker_id": speaker_id,
        "name": speaker["name"],
        "voice": speaker["voice"],
        "text": resp.choices[0].message.content.strip(),
        "invite_candidate": invite,
        "done": closing,
    }


_GD_SCHEMA = """{
  "overall_score": <integer 1-10>,
  "summary": "<2-3 sentence assessment of how the participant performed in the group discussion>",
  "competencies": [{"name": "<GD competency>", "score": <integer 1-5>, "comment": "<short evidence-based note>"}],
  "strengths": ["<specific strength shown in the discussion>", ...],
  "improvements": ["<specific, actionable area to improve>", ...],
  "sample_answers": [{"question": "<a moment they could have contributed better>", "suggestion": "<a stronger contribution they could have made>"}]
}"""


def generate_gd_report(topic: str, history: list[dict], candidate_name: str = "") -> dict:
    import json

    you = candidate_name.strip() or "You"
    transcript = _transcript_text(history, candidate_name)
    system = (
        "You are an experienced group-discussion assessor (campus placement / consulting "
        "style). Evaluate ONLY the participant named below, based ONLY on what they actually "
        "said in the transcript. Judge group-discussion skills: content & relevance, "
        "communication clarity, assertiveness & initiative, listening & collaboration, and "
        "structure of thought. Be specific and constructive, cite what they said, and do not "
        "invent facts. Respond with a single valid JSON object only."
    )
    user = (
        f'TOPIC: {topic or "(unspecified)"}\n\n'
        f"PARTICIPANT TO EVALUATE: {you}\n\n"
        f"DISCUSSION TRANSCRIPT:\n{transcript or '(no contributions recorded)'}\n\n"
        f"Return the evaluation as JSON with exactly this shape:\n{_GD_SCHEMA}\n"
        "Provide 4-6 group-discussion competencies."
    )
    try:
        resp = _get_client().chat.completions.create(
            model=settings.groq_report_model,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            temperature=0.3,
            max_tokens=1400,
            response_format={"type": "json_object"},
        )
        return json.loads(resp.choices[0].message.content)
    except Exception as e:
        raise RuntimeError(f"GD report generation failed: {e}")


_TOPIC_SYSTEM = (
    "You generate crisp, debatable group-discussion topics suitable for interview "
    "and campus-placement practice. Respond with a single valid JSON object only."
)


def suggest_topics(role: str = "", count: int = 6) -> dict:
    import json

    ctx = f" relevant to someone interviewing for: {role}." if role.strip() else " across business, tech, and current affairs."
    user = (
        f"Give {count} short, debatable group-discussion topics{ctx} "
        'Each topic should be a single phrase or question. Return JSON: '
        '{"topics": ["...", "..."]}'
    )
    try:
        resp = _get_client().chat.completions.create(
            model=settings.groq_chat_model,
            messages=[{"role": "system", "content": _TOPIC_SYSTEM}, {"role": "user", "content": user}],
            temperature=0.9,
            max_tokens=300,
            response_format={"type": "json_object"},
        )
        return json.loads(resp.choices[0].message.content)
    except Exception as e:
        raise RuntimeError(f"Topic generation failed: {e}")
