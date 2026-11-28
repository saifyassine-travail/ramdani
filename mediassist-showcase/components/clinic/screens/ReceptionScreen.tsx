"use client";

/** The reception monitor: an appointment list with today's check-ins. */
export default function ReceptionScreen({ w, h }: { w: number; h: number }) {
  const rows = [
    { t: "09:00", n: "BENNANI Z.", s: "Arrivée", c: "#0D9488" },
    { t: "09:30", n: "EL AMRANI N.", s: "Attente", c: "#E0A82E" },
    { t: "10:15", n: "SQALLI M.", s: "Confirmé", c: "#5C7A92" },
    { t: "11:00", n: "LAHLOU H.", s: "Confirmé", c: "#5C7A92" },
  ];
  return (
    <div
      className="flex flex-col overflow-hidden bg-white font-sans"
      style={{ width: w, height: h, fontSize: 5 }}
    >
      <div className="flex items-center justify-between bg-[#0D9488] px-[4px] py-[3px]">
        <span className="font-bold text-white" style={{ fontSize: 5.2 }}>
          Accueil · Rendez-vous
        </span>
        <span className="rounded-[2px] bg-white/25 px-[3px] text-white" style={{ fontSize: 4.2 }}>
          27/10
        </span>
      </div>
      <div className="flex-1 px-[4px] py-[3px]">
        {rows.map((r) => (
          <div
            key={r.t}
            className="mb-[2.5px] flex items-center gap-[3px] rounded-[2px] border border-black/5 px-[3px] py-[2px]"
          >
            <span className="font-medium text-[#56697A]" style={{ fontSize: 4.2 }}>
              {r.t}
            </span>
            <span className="flex-1 truncate font-semibold text-[#14283C]" style={{ fontSize: 4.4 }}>
              {r.n}
            </span>
            <span
              className="rounded-[2px] px-[2.5px] text-white"
              style={{ fontSize: 3.8, background: r.c }}
            >
              {r.s}
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-[2px] border-t border-black/5 px-[4px] py-[2.5px]">
        <span className="h-[3px] w-[3px] rounded-full bg-[#0D9488]" />
        <span className="text-[#7A8A99]" style={{ fontSize: 4 }}>
          Rappels SMS envoyés
        </span>
      </div>
    </div>
  );
}
