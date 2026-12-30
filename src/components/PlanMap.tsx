import { forwardRef } from "react";
import {
  CANAL, CASBAH, GARDENS, GATES, MARABOUT, MOSQUES, OUED, RIDGES, ROADS, SQUARE, STREETS, SUMMIT_TOWERS, WALL, WALL_TOWERS, type P,
} from "../scene/layout";

const pts = (l: P[]) => l.map((p) => p.join(",")).join(" ");

/** Top-down plan drawn from the same data that builds the 3D town */
const PlanMap = forwardRef<SVGGElement, { large: boolean }>(({ large }, ref) => {
  const label = (x: number, y: number, t: string, anchor: "start" | "middle" | "end" = "middle") =>
    large && (
      <text x={x} y={y} textAnchor={anchor} fontSize={17} fill="#2b1a0c" stroke="#ead9b5" strokeWidth={4} paintOrder="stroke" fontStyle="italic">
        {t}
      </text>
    );
  return (
    <svg viewBox="-520 -620 1040 1120" className="h-full w-full" style={{ fontFamily: "Georgia, serif" }}>
      <rect x={-520} y={-620} width={1040} height={1120} fill="#e3cfa4" />
      {GARDENS.map((g, i) => (
        <ellipse key={i} cx={g.c[0]} cy={g.c[1]} rx={g.rx} ry={g.rz} fill="#93a564" />
      ))}
      {RIDGES.map((r, i) => (
        <ellipse key={i} cx={r.c[0]} cy={r.c[1]} rx={r.len} ry={85} transform={`rotate(53 ${r.c[0]} ${r.c[1]})`} fill="#b7895a" opacity={0.75} />
      ))}
      <polyline points={pts(OUED)} fill="none" stroke="#cdb27c" strokeWidth={70} />
      <polyline points={pts(OUED)} fill="none" stroke="#5f8796" strokeWidth={14} />
      <polyline points={pts(CANAL)} fill="none" stroke="#3f7486" strokeWidth={6} />
      {ROADS.map((r, i) => (
        <polyline key={i} points={pts(r)} fill="none" stroke="#8a6a43" strokeWidth={5} strokeDasharray="14 9" />
      ))}
      <polygon points={pts(WALL)} fill="#c79a6a" fillOpacity={0.55} stroke="#4a2c16" strokeWidth={8} />
      {STREETS.map((s, i) => (
        <polyline key={i} points={pts(s.pts)} fill="none" stroke="#f1e2bd" strokeWidth={s.w * 1.4} />
      ))}
      <ellipse cx={SQUARE.c[0]} cy={SQUARE.c[1]} rx={SQUARE.rx} ry={SQUARE.rz} fill="#f1e2bd" />
      <rect x={CASBAH.c[0] - 28} y={CASBAH.c[1] - 23} width={56} height={46} fill="#6d3b1f" transform={`rotate(14 ${CASBAH.c[0]} ${CASBAH.c[1]})`} />
      {MOSQUES.map((m, i) => (
        <rect key={i} x={m.c[0] - 14} y={m.c[1] - 14} width={28} height={28} fill="#fff7e6" stroke="#4a2c16" strokeWidth={3} />
      ))}
      {WALL_TOWERS.map((p, i) => (
        <rect key={i} x={p[0] - 8} y={p[1] - 8} width={16} height={16} fill="#4a2c16" />
      ))}
      {SUMMIT_TOWERS.map((t) => (
        <g key={t.name}>
          <line x1={t.p[0]} y1={t.p[1]} x2={t.spur[0]} y2={t.spur[1]} stroke="#4a2c16" strokeWidth={6} />
          <rect x={t.p[0] - 11} y={t.p[1] - 11} width={22} height={22} fill="#4a2c16" />
        </g>
      ))}
      {GATES.map((g) => (
        <circle key={g.name} cx={g.p[0]} cy={g.p[1]} r={10} fill="#a3271a" />
      ))}
      <circle cx={MARABOUT[0]} cy={MARABOUT[1]} r={11} fill="#fff" stroke="#4a2c16" strokeWidth={3} />

      {label(0, -330, "North gardens")}
      {label(0, 330, "South gardens")}
      {label(-250, -575, "Oued M'zi")}
      {label(-176, 14, "Bordj el-Gharbi")}
      {label(176, -60, "Bordj Abdallah")}
      {label(-112, 160, "Casbah of Ben Salem")}
      {label(-78, -52, "Mosque")}
      {label(82, 64, "Mosque")}
      {label(0, -8, "Market")}
      {label(MARABOUT[0], MARABOUT[1] - 22, "Sidi el-Hadj Aïssa")}
      {label(16, -135, "Bab el-Nord", "start")}
      {label(16, 150, "Bab el-Sud", "start")}
      {label(268, 152, "Bab el-Chergui", "start")}
      {label(-268, -138, "Bab el-Gharbi", "end")}
      {label(20, -240, "Seguia", "start")}
      {large && (
        <g transform="translate(440 -530)">
          <path d="M0,-50 L14,10 L0,0 L-14,10 Z" fill="#2b1a0c" />
          <text y={36} textAnchor="middle" fontSize={24} fill="#2b1a0c">N</text>
        </g>
      )}
      <g ref={ref}>
        <path d="M0,0 L-55,-105 L55,-105 Z" fill="#c2261a" opacity={0.3} />
        <circle r={13} fill="#c2261a" stroke="#fff" strokeWidth={4} />
      </g>
    </svg>
  );
});

export default PlanMap;
