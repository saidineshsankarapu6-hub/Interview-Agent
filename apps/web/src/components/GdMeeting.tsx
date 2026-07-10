import { PANEL, YOU } from "../lib/gd";

const PARTICIPANTS = [
  { ...PANEL[0], sub: "Moderator" },
  { ...PANEL[1], sub: "Analyst" },
  { ...PANEL[2], sub: "Visionary" },
  { ...PANEL[3], sub: "Pragmatist" },
  { id: YOU.id, name: "You", color: YOU.color, sub: "Participant" },
];

function Bars({ color }: { color: string }) {
  return (
    <div className="flex items-end gap-[3px]">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className="eq-bar"
          style={{ backgroundColor: color, animationDelay: `${i * 0.12}s` }}
        />
      ))}
    </div>
  );
}

/** A Google-Meet / Teams style grid of participant tiles. The active speaker's
 *  tile glows and shows animated voice bars. No 3D avatar — stable tiles. */
export function GdMeeting({
  activeId,
  speaking,
}: {
  activeId: string;
  speaking: boolean; // is the active participant currently talking?
}) {
  return (
    <div className="flex h-full w-full items-center justify-center p-4 sm:p-8">
      <div className="grid w-full max-w-3xl grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {PARTICIPANTS.map((p) => {
          const active = p.id === activeId;
          const talking = active && speaking;
          return (
            <div
              key={p.id}
              className="relative flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border bg-slate-900/80 transition-all"
              style={{
                borderColor: active ? p.color : "rgba(148,163,184,0.15)",
                boxShadow: talking ? `0 0 0 2px ${p.color}, 0 0 26px ${p.color}55` : "none",
              }}
            >
              {/* avatar */}
              <div
                className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-slate-900 sm:h-20 sm:w-20"
                style={{
                  backgroundColor: p.color,
                  boxShadow: talking ? `0 0 22px ${p.color}` : "none",
                }}
              >
                {p.name[0]}
              </div>

              <div className="text-center">
                <div className="text-sm font-semibold text-slate-100">{p.name}</div>
                <div className="text-[11px] text-slate-400">{p.sub}</div>
              </div>

              {/* voice symbol below the name */}
              <div className="flex h-4 items-center justify-center">
                {talking ? (
                  <Bars color={p.color} />
                ) : (
                  <span className="text-xs text-slate-600">🎙️</span>
                )}
              </div>

              {active && (
                <span
                  className="absolute right-2 top-2 h-2 w-2 rounded-full"
                  style={{ backgroundColor: p.color }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
