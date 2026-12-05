import type { Discipline } from "@/lib/domain";
import { cn } from "@/lib/cn";

// Original vector artwork. No stock images, no remote files.

const STONE = "#e9dfd0";
const STONE_D = "#d5c6b1";
const GLASS = "#8fa0a1";
const GLASS_D = "#74878a";
const ROOF = "#454744";

/** Front elevation of the residence shown on the overview and the front page. */
export function Residence({ className }: { className?: string }) {
  const arch = (x: number, w: number, top: number, h: number) =>
    `M${x} ${top + h}V${top + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${top + h}z`;
  return (
    <svg viewBox="0 0 720 330" className={className} role="img" aria-label="Front elevation of the residence">
      <defs>
        <linearGradient id="wall" x1="0" x2="1">
          <stop offset="0" stopColor={STONE} />
          <stop offset="1" stopColor="#dfd2bf" />
        </linearGradient>
        <linearGradient id="glass" x1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a9b8b8" />
          <stop offset=".5" stopColor={GLASS} />
          <stop offset="1" stopColor={GLASS_D} />
        </linearGradient>
        <linearGradient id="roof" y1="0" y2="1" x2="0">
          <stop offset="0" stopColor="#565854" />
          <stop offset="1" stopColor={ROOF} />
        </linearGradient>
        <radialGradient id="ground">
          <stop offset="0" stopColor="#c9bba7" stopOpacity=".75" />
          <stop offset="1" stopColor="#c9bba7" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="360" cy="303" rx="350" ry="22" fill="url(#ground)" />
      {/* planting */}
      <g fill="#8b927c">
        <ellipse cx="66" cy="252" rx="19" ry="46" />
        <ellipse cx="98" cy="268" rx="14" ry="30" opacity=".8" />
        <ellipse cx="654" cy="252" rx="19" ry="46" />
        <ellipse cx="622" cy="268" rx="14" ry="30" opacity=".8" />
      </g>
      {/* wings */}
      <path d="M112 128h496v172H112z" fill="url(#wall)" />
      <path d="M112 128h496v9H112z" fill={STONE_D} />
      {/* main roof */}
      <path d="M84 128 196 62h328l112 66z" fill="url(#roof)" />
      <path d="M84 128h552v7H84z" fill="#33352f" />
      {Array.from({ length: 5 }, (_, i) => (
        <path key={i} d={`M${100 + i * 15} ${118 - i * 11}h${520 - i * 30}`} stroke="#fff" strokeOpacity=".07" strokeWidth="1.4" />
      ))}
      <path d="M214 78h20V44h-20zM486 78h20V44h-20z" fill={STONE_D} />
      <path d="M210 44h28v-6h-28zM482 44h28v-6h-28z" fill="#b9a88f" />
      {/* wing windows */}
      {[138, 224, 420, 506].map((x) => (
        <g key={x}>
          <path d={arch(x - 7, 76, 152, 122)} fill={STONE_D} />
          <path d={arch(x, 62, 160, 114)} fill="url(#glass)" />
          <path d={`M${x + 31} 162v112M${x} 208h62`} stroke="#f5efe5" strokeWidth="2.6" />
          <path d={`M${x + 8} 252 ${x + 48} 182`} stroke="#fff" strokeOpacity=".22" strokeWidth="7" />
          <path d={`M${x - 10} 274h82v6h-82z`} fill="#c7b69e" />
        </g>
      ))}
      {/* centre bay */}
      <path d="M302 92h116v208H302z" fill="#f4ebdd" />
      <path d="M290 92 360 44l70 48z" fill="url(#roof)" />
      <path d="M290 92h140v7H290z" fill="#33352f" />
      <circle cx="360" cy="76" r="8" fill="url(#glass)" stroke="#f5efe5" strokeWidth="2.4" />
      <path d="M318 114h34v66h-34zM368 114h34v66h-34z" fill="url(#glass)" />
      <path d="M335 114v66M385 114v66M318 146h34M368 146h34" stroke="#f5efe5" strokeWidth="2.2" />
      <path d="M298 192h124v8H298z" fill={STONE_D} />
      <path d={arch(326, 68, 210, 90)} fill={STONE_D} />
      <path d={arch(333, 54, 217, 83)} fill="#5b4a3a" />
      <path d="M360 218v82" stroke="#f4ebdd" strokeWidth="1.6" />
      <circle cx="355" cy="262" r="1.8" fill="#ddb98e" />
      <circle cx="365" cy="262" r="1.8" fill="#ddb98e" />
      {/* balcony rail of the centre bay */}
      <path d="M306 168h108v3H306z" fill="#8a7a66" />
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} d={`M${310 + i * 8.4} 171v20`} stroke="#8a7a66" strokeWidth="1.7" />
      ))}
      {/* terrace balustrade */}
      <path d="M96 272h226v5H96zM398 272h226v5H398z" fill="#a9937a" />
      <path d="M96 298h226v6H96zM398 298h226v6H398z" fill="#a9937a" />
      {Array.from({ length: 19 }, (_, i) => (
        <g key={i} stroke="#a9937a" strokeWidth="3">
          <path d={`M${101 + i * 12} 277v21`} />
          <path d={`M${403 + i * 12} 277v21`} />
        </g>
      ))}
      <path d="M322 300h76v5h-76zM314 305h92v5h-92z" fill="#cdbfa9" />
    </svg>
  );
}

const TILE: Record<Discipline, string> = { ARC: "#d9cfc3", STR: "#d3d4d2", MEP: "#e3dccf" };
/** Small drawing thumbnails: a floor plan, a column grid and a services layout. */
export function SheetArt({ discipline, className }: { discipline: Discipline; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center overflow-hidden rounded-2xl", className)} style={{ background: TILE[discipline] }}>
      <svg viewBox="0 0 120 92" className="h-[78%] w-auto transition-transform duration-500 ease-out-soft group-hover:scale-105" aria-hidden fill="none">
        <rect x="6" y="5" width="108" height="82" rx="3" fill="#fbfaf7" />
        {discipline === "ARC" && (
          <g stroke="#2b2b2a" strokeWidth="2.2">
            <path d="M18 16h84v60H18zM18 44h30M60 44h42M48 16v16M60 44v32M76 16v28" />
            <path d="M48 32a12 12 0 0 1-12 12M60 60a12 12 0 0 1 12-12" strokeWidth="1" />
            <path d="M26 16h14M84 16h12M102 52v14" stroke="#ddb98e" strokeWidth="3.4" />
          </g>
        )}
        {discipline === "STR" && (
          <g>
            <path d="M22 20h76M22 46h76M22 72h76M22 20v52M47 20v52M73 20v52M98 20v52" stroke="#9c9a94" strokeWidth="1.6" />
            {[22, 47, 73, 98].flatMap((x) => [20, 46, 72].map((y) => <rect key={`${x}${y}`} x={x - 4} y={y - 5} width="8" height="10" fill="#1c1c1c" />))}
            <path d="M47 46h26" stroke="#ddb98e" strokeWidth="4" />
          </g>
        )}
        {discipline === "MEP" && (
          <g>
            <path d="M18 16h84v60H18z" stroke="#b9b6ae" strokeWidth="1.6" />
            <path d="M18 46h84" stroke="#1c1c1c" strokeWidth="5" />
            <path d="M34 46V26M54 46v20M74 46V26M92 46v20" stroke="#1c1c1c" strokeWidth="2" />
            <path d="M18 56h64v12" stroke="#ddb98e" strokeWidth="2.4" strokeDasharray="5 3" />
            {[[34, 25], [74, 25], [54, 67], [92, 67]].map(([x, y]) => (
              <circle key={`${x}${y}`} cx={x} cy={y} r="4.6" fill="#fbfaf7" stroke="#1c1c1c" strokeWidth="1.8" />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
