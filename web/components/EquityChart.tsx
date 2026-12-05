"use client";

import { EquityPoint } from "@/lib/api";

interface Props {
  naive: EquityPoint[];
  trueCurve: EquityPoint[];
}

export function EquityChart({ naive, trueCurve }: Props) {
  const width = 920;
  const height = 280;
  const padL = 52;
  const padR = 16;
  const padT = 20;
  const padB = 28;

  const allVals = [
    ...naive.map((p) => p.equity),
    ...trueCurve.map((p) => p.equity),
    100,
  ];
  const minVal = Math.min(...allVals) * 0.98;
  const maxVal = Math.max(...allVals) * 1.02;
  const span = Math.max(maxVal - minVal, 1);

  const toCoords = (pts: EquityPoint[]) => {
    const denom = Math.max(pts.length - 1, 1);
    return pts.map((p, idx) => ({
      x: padL + (idx / denom) * (width - padL - padR),
      y: height - padB - ((p.equity - minVal) / span) * (height - padT - padB),
    }));
  };

  const toLine = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const toArea = (pts: { x: number; y: number }[]) => {
    if (pts.length < 2) return "";
    const base = height - padB;
    return `${toLine(pts)} L${pts[pts.length - 1].x.toFixed(1)},${base} L${pts[0].x.toFixed(1)},${base} Z`;
  };

  const naivePts = toCoords(naive);
  const truePts = toCoords(trueCurve);
  const y100 = height - padB - ((100 - minVal) / span) * (height - padT - padB);
  const ticks = [maxVal, (maxVal + minVal) / 2, minVal];

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[280px] rounded-xl bg-[#0d1421] border border-[#222531]"
      >
        <defs>
          <linearGradient id="cmcGreenFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#16c784" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#16c784" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id="cmcRedFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ea3943" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#ea3943" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {ticks.map((t, i) => {
          const y = height - padB - ((t - minVal) / span) * (height - padT - padB);
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1d2230" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="#808a9d" fontSize="11">
                {t.toFixed(1)}
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          y1={y100}
          x2={width - padR}
          y2={y100}
          stroke="#32384a"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {naivePts.length >= 2 && <path d={toArea(naivePts)} fill="url(#cmcGreenFill)" />}
        {truePts.length >= 2 && <path d={toArea(truePts)} fill="url(#cmcRedFill)" />}

        <path d={toLine(naivePts)} fill="none" stroke="#16c784" strokeWidth="2.4" strokeLinejoin="round" />
        <path d={toLine(truePts)} fill="none" stroke="#ea3943" strokeWidth="2.4" strokeLinejoin="round" />

        <g transform={`translate(${padL + 10}, ${padT + 6})`}>
          <circle cx="8" cy="0" r="4" fill="#16c784" />
          <text x="18" y="4" fill="#d8dee9" fontSize="11" fontWeight="600">
            Naive (Survivors Only)
          </text>
          <circle cx="178" cy="0" r="4" fill="#ea3943" />
          <text x="188" y="4" fill="#d8dee9" fontSize="11" fontWeight="600">
            TailGuard True (Dead Pools + AMM Depth)
          </text>
        </g>
      </svg>
    </div>
  );
}
