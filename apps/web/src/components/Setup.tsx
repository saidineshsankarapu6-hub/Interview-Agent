import { useEffect, useRef, useState } from "react";
import { warm, type Difficulty, type InterviewContext } from "../lib/interview";
import { getResume, uploadResume } from "../lib/api";

const DIFFICULTIES: { value: Difficulty; label: string; hint: string }[] = [
  { value: "easy", label: "Easy", hint: "~4 Qs · friendly" },
  { value: "medium", label: "Medium", hint: "~6 Qs · balanced" },
  { value: "hard", label: "Hard", hint: "~8 Qs · probing" },
];

export function Setup({ onStart }: { onStart: (ctx: InterviewContext) => void }) {
  const [role, setRole] = useState("");
  const [jd, setJd] = useState("");
  const [resume, setResume] = useState("");
  const [resumeName, setResumeName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");

  // Keep the Groq models warm while the user fills the form, so the first
  // question starts speaking quickly instead of cold-starting.
  useEffect(() => {
    warm();
    const id = setInterval(warm, 8000); // keep Groq (esp. Orpheus TTS) hot before start
    return () => clearInterval(id);
  }, []);

  // Prefill from a previously uploaded resume so the user doesn't re-upload.
  useEffect(() => {
    getResume()
      .then((r) => {
        if (r.text) {
          setResume(r.text);
          setResumeName(r.filename);
        }
      })
      .catch(() => {});
  }, []);

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const r = await uploadResume(file);
      setResume(r.text);
      setResumeName(r.filename);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const canStart = role.trim().length > 0;

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-y-auto p-6">
      <div>
        <h1 className="text-xl font-semibold">Set up your interview</h1>
        <p className="mt-1 text-sm text-slate-400">
          The agent tailors its questions to the role, the job description, and
          your resume.
        </p>
      </div>

      <label className="text-sm font-medium">
        Role <span className="text-red-400">*</span>
        <input
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="e.g. Senior Backend Engineer"
          className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-slate-500"
        />
      </label>

      <div className="text-sm font-medium">
        Difficulty
        <div className="mt-1 grid grid-cols-3 gap-2">
          {DIFFICULTIES.map((d) => (
            <button
              key={d.value}
              type="button"
              onClick={() => setDifficulty(d.value)}
              className={`rounded-md border p-2 text-left transition ${
                difficulty === d.value
                  ? "border-indigo-500 bg-indigo-600/20"
                  : "border-slate-700 hover:border-slate-500"
              }`}
            >
              <div className="text-sm font-semibold">{d.label}</div>
              <div className="text-[11px] text-slate-400">{d.hint}</div>
            </button>
          ))}
        </div>
      </div>

      <label className="flex flex-1 flex-col text-sm font-medium">
        Job description
        <textarea
          value={jd}
          onChange={(e) => setJd(e.target.value)}
          placeholder="Paste the JD here…"
          className="mt-1 min-h-[100px] flex-1 resize-none rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-slate-500"
        />
      </label>

      <div className="text-sm font-medium">
        Your resume
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.docx,.txt,.md"
          onChange={onPickFile}
          className="hidden"
        />
        <div className="mt-1 rounded-md border border-dashed border-slate-700 bg-slate-950 p-4">
          {resumeName ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm text-slate-200">📄 {resumeName}</div>
                <div className="text-xs text-slate-500">{resume.length.toLocaleString()} characters loaded</div>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="shrink-0 rounded-md border border-slate-700 px-3 py-1.5 text-xs hover:border-slate-500"
              >
                Replace
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="flex w-full flex-col items-center gap-1 py-2 text-slate-400 hover:text-slate-200 disabled:opacity-50"
            >
              <span className="text-2xl">⬆️</span>
              <span className="text-sm font-medium">{uploading ? "Reading…" : "Upload resume"}</span>
              <span className="text-xs text-slate-600">PDF, DOCX, or TXT</span>
            </button>
          )}
        </div>
        {uploadError && <p className="mt-1 text-xs text-red-400">{uploadError}</p>}
      </div>

      <button
        onClick={() =>
          onStart({ role: role.trim(), jd: jd.trim(), resume: resume.trim(), difficulty })
        }
        disabled={!canStart}
        className="btn-gradient mt-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        Start interview
      </button>
      <p className="text-xs text-slate-600">
        Your resume is saved to your account, so you only upload it once.
      </p>
    </div>
  );
}
