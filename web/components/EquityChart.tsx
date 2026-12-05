"use client";

import { EquityPoint } from "@/lib/api";

interface Props {
  naive: EquityPoint[];
  trueCurve: EquityPoint[];
}

export function EquityChart({ naive, trueCurve }: Props) {
  const width = 860;
  const height = 270;
  const padL = 52;
  const padR = 20;
  const padT = 18;
  const padB = 28;

  const allVals = [
    ...naive.map((p) => p.equity),
    ...trueCurve.map((p) => p.equity),
    100,
  ];
  const minVal = Math.min(...allVals) * 0.985;
  const maxVal = Math.max(...allVals) * 1.015;
  const span = Math.max(maxVal - minVal, 1);

  const toPath = (pts: EquityPoint[]) => {
    if (pts.length === 0) return "";
    const denom = Math.max(pts.length - 1, 1);
    return pts
      .map((p, idx) => {
        const x = padL + (idx / denom) * (width - padL - padR);
        const y = height - padB - ((p.equity - minVal) / span) * (height - padT - padB);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const y100 = height - padB - ((100 - minVal) / span) * (height - padT - padB);
  const ticks = [maxVal, (maxVal + minVal) / 2, minVal];

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[270px] rounded-lg bg-[#090d14] border border-[#1f2b3d]"
      >
        {ticks.map((t, i) => {
          const y = height - padB - ((t - minVal) / span) * (height - padT - padB);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#182232"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#7f91ad"
                fontSize="11"
                fontFamily="monospace"
              >
                {t.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Baseline 100 */}
        <line
          x1={padL}
          y1={y100}
          x2={width - padR}
          y2={y100}
          stroke="#334155"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {/* Naive Survivors Only (Emerald) */}
        <path
          d={toPath(naive)}
          fill="none"
          stroke="#10b981"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />

        {/* True Survivorship-Free (Crimson/Amber) */}
        <path
          d={toPath(trueCurve)}
          fill="none"
          stroke="#f43f5e"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />

        {/* Legend */}
        <g transform={`translate(${padL + 10}, ${padT + 8})`}>
          <rect x="0" y="-10" width="385" height="22" rx="4" fill="#0f151fcc" />
          <circle cx="12" cy="1" r="4" fill="#10b981" />
          <text x="22" y="5" fill="#d1fae5" fontSize="11">
            Naive (Survivors Only, Flat 60 bps)
          </text>
          <circle cx="215" cy="1" r="4" fill="#f43f5e" />
          <text x="225" y="5" fill="#ffe4e6" fontSize="11">
            TailGuard True (Dead Pools + AMM Depth)
          </text>
        </g>
      </svg>
    </div>
  );
}
