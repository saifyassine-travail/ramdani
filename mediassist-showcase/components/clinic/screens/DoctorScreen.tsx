"use client";

/**
 * The doctor's monitor content, rendered as real DOM at stage scale.
 * This is the element that grows to fullscreen during the "enter the
 * computer" transition, so it must look like the actual MediAssist product.
 */
export default function DoctorScreen({ w, h }: { w: number; h: number }) {
  const nav = ["Tableau de bord", "Patients", "Rendez-vous", "Consultations", "Médicaments"];
  const cols = [
    { t: "Programmé", c: "#94A3B8", n: 6 },
    { t: "En attente", c: "#E0A82E", n: 3 },
    { t: "En cours", c: "#0D9488", n: 2 },
  ];
  const names = ["BENNANI Z.", "EL AMRANI N.", "SQALLI M.", "LAHLOU H.", "CHRAIBI A."];

  return (
    <div
      className="flex overflow-hidden bg-[#F6F8FA] font-sans"
      style={{ width: w, height: h, fontSize: 6, lineHeight: 1.35 }}
    >
      {/* sidebar */}
      <aside className="flex flex-col bg-[#14283C] px-[5px] py-[6px]" style={{ width: w * 0.23 }}>
        <div className="mb-[7px] flex items-center gap-[3px]">
          <span className="flex h-[10px] w-[10px] items-center justify-center rounded-[3px] bg-[#0D9488]">
            <svg viewBox="0 0 24 24" className="h-[7px] w-[7px]" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12h4l2-5 3 10 2-5h5" />
            </svg>
          </span>
          <span className="font-bold tracking-tight text-white" style={{ fontSize: 6.5 }}>
            MediAssist
          </span>
        </div>
        {nav.map((n, i) => (
          <div
            key={n}
            className={`mb-[2px] flex items-center gap-[3px] rounded-[3px] px-[3px] py-[2.5px] ${
              i === 0 ? "bg-white/15 text-white" : "text-[#9FB6C9]"
            }`}
          >
            <span className={`h-[3px] w-[3px] rounded-full ${i === 0 ? "bg-[#2FD6C3]" : "bg-[#5C7A92]"}`} />
            <span style={{ fontSize: 5.2 }}>{n}</span>
          </div>
        ))}
      </aside>

      {/* main */}
      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-black/5 bg-white px-[6px] py-[4px]">
          <span className="font-bold text-[#14283C]" style={{ fontSize: 6.2 }}>
            Journée du 27 octobre
          </span>
          <span className="flex gap-[3px]">
            <span className="rounded-[3px] bg-[#0D9488] px-[4px] py-[2px] text-white" style={{ fontSize: 4.8 }}>
              Nouveau RV
            </span>
            <span className="rounded-[3px] bg-[#14283C] px-[4px] py-[2px] text-white" style={{ fontSize: 4.8 }}>
              Patient
            </span>
          </span>
        </header>

        {/* stat row */}
        <div className="flex gap-[4px] px-[6px] pt-[5px]">
          {[
            { k: "29", v: "RV du jour", c: "#0D9488" },
            { k: "9", v: "Terminés", c: "#14283C" },
            { k: "2", v: "En cours", c: "#E0A82E" },
          ].map((s) => (
            <div key={s.v} className="flex-1 rounded-[4px] border border-black/5 bg-white px-[4px] py-[3px]">
              <div className="font-bold" style={{ fontSize: 8, color: s.c }}>
                {s.k}
              </div>
              <div className="text-[#7A8A99]" style={{ fontSize: 4.6 }}>
                {s.v}
              </div>
            </div>
          ))}
        </div>

        {/* kanban */}
        <div className="flex flex-1 gap-[4px] px-[6px] py-[5px]">
          {cols.map((col, ci) => (
            <div key={col.t} className="flex-1">
              <div className="mb-[3px] flex items-center gap-[2px]">
                <span className="h-[3px] w-[3px] rounded-full" style={{ background: col.c }} />
                <span className="font-semibold text-[#14283C]" style={{ fontSize: 4.8 }}>
                  {col.t}
                </span>
                <span className="ml-auto text-[#9AA8B4]" style={{ fontSize: 4.4 }}>
                  {col.n}
                </span>
              </div>
              {Array.from({ length: 3 }).map((_, r) => (
                <div
                  key={r}
                  className="mb-[3px] rounded-[3px] border bg-white px-[3px] py-[2.5px]"
                  style={{ borderColor: ci === 2 ? "#CFEFEA" : "rgba(20,40,60,.07)" }}
                >
                  <div className="flex items-center gap-[2px]">
                    <span className="rounded-[2px] bg-[#EEF2F5] px-[2px] font-medium text-[#56697A]" style={{ fontSize: 4 }}>
                      {9 + r}:{r % 2 ? "30" : "00"}
                    </span>
                    <span className="h-[2px] w-[2px] rounded-full" style={{ background: col.c }} />
                  </div>
                  <div className="mt-[1.5px] font-semibold text-[#14283C]" style={{ fontSize: 4.6 }}>
                    {names[(r + ci) % names.length]}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* mini chart */}
        <div className="flex items-end gap-[2px] border-t border-black/5 bg-white px-[6px] py-[4px]" style={{ height: h * 0.17 }}>
          {[38, 52, 44, 66, 58, 74, 48, 62].map((v, i) => (
            <span
              key={i}
              className="flex-1 rounded-t-[1.5px]"
              style={{ height: `${v}%`, background: i % 2 ? "#0D9488" : "#B9EAE2" }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
