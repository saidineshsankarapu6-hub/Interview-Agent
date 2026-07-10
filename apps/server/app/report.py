"""Post-interview scored feedback report via Groq Llama (JSON mode)."""

import json

from groq import Groq

from .config import settings

_client: Groq | None = None


def _get_client() -> Groq:
    global _client
    if _client is None:
        if not settings.groq_api_key:
            raise RuntimeError(
                "Groq is not configured. Set GROQ_API_KEY in apps/server/.env"
            )
        _client = Groq(api_key=settings.groq_api_key)
    return _client


_SCHEMA = """{
  "overall_score": <integer 1-10>,
  "summary": "<2-3 sentence overall assessment>",
  "competencies": [{"name": "<competency>", "score": <integer 1-5>, "comment": "<short evidence-based note>"}],
  "strengths": ["<specific strength>", ...],
  "improvements": ["<specific, actionable area to improve>", ...],
  "sample_answers": [{"question": "<a question they answered weakly>", "suggestion": "<a stronger answer they could have given>"}]
}"""


def generate_report(role: str, jd: str, resume: str, history: list[dict]) -> dict:
    client = _get_client()

    transcript = "\n".join(
        f"{'INTERVIEWER' if t.get('role') == 'agent' else 'CANDIDATE'}: {t.get('text', '')}"
        for t in history
    )

    system = (
        "You are a fair, rigorous senior hiring manager. Evaluate the candidate "
        "ONLY on evidence from the transcript, judged against the role and job "
        "description. Be specific and constructive, cite what they actually said, "
        "and do not invent facts. Respond with a single valid JSON object only."
    )
    user = (
        f"ROLE: {role or '(unspecified)'}\n\n"
        f"JOB DESCRIPTION:\n{jd or '(not provided)'}\n\n"
        f"CANDIDATE RESUME:\n{resume or '(not provided)'}\n\n"
        f"INTERVIEW TRANSCRIPT:\n{transcript or '(no answers recorded)'}\n\n"
        f"Return the evaluation as JSON with exactly this shape:\n{_SCHEMA}\n"
        "Provide 4-6 competencies relevant to the role."
    )

    try:
        resp = client.chat.completions.create(
            model=settings.groq_report_model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=0.3,
            max_tokens=1400,
            response_format={"type": "json_object"},
        )
        return json.loads(resp.choices[0].message.content)
    except Exception as e:
        raise RuntimeError(f"Report generation failed: {e}")
