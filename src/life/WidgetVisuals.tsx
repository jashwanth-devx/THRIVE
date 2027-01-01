// Distinct animated monochrome SVG illustrations for Today dashboard widgets.
// Habits uses BloomFlower; Water uses WaterBottle.

export function BodyWidgetVisual({ count }: { count: number }) {
  return (
    <svg className="widget-art widget-body" viewBox="0 0 120 56" aria-hidden="true">
      <line x1="8" y1="28" x2="112" y2="28" stroke="#3f3f46" strokeWidth="1" strokeDasharray="3 4" />
      <path
        className="pulse-trace"
        d="M8 28h18l7-14 9 28 9-32 9 24 6-6h46"
        fill="none"
        stroke={count > 0 ? '#f4f4f5' : '#a1a1aa'}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="pulse-dot" cx="51" cy="10" r="3" fill="#fff" />
      <g className="dumbbell-bob" transform="translate(88 18)" fill="none" stroke="#d4d4d8" strokeWidth="1.6">
        <rect x="0" y="3" width="4" height="14" rx="1" fill="#27272a" />
        <rect x="20" y="3" width="4" height="14" rx="1" fill="#27272a" />
        <line x1="4" y1="10" x2="20" y2="10" strokeWidth="2.4" />
      </g>
    </svg>
  );
}

export function FocusWidgetVisual({ minutes }: { minutes: number }) {
  const active = minutes > 0;
  return (
    <svg className="widget-art widget-focus" viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="28" fill="#141417" stroke="#3f3f46" strokeWidth="1.5" />
      <circle
        cx="36"
        cy="36"
        r="24"
        fill="none"
        stroke={active ? '#f4f4f5' : '#a1a1aa'}
        strokeWidth="2"
        strokeDasharray="110 151"
        strokeLinecap="round"
        className="focus-ring-spin"
      />
      <g className="focus-hand">
        <line x1="36" y1="36" x2="36" y2="17" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </g>
      <circle cx="36" cy="36" r="3" fill="#fff" />
    </svg>
  );
}

export function MoneyWidgetVisual({ percent }: { percent: number }) {
  const p = Math.max(0, Math.min(100, percent));
  const arc = 126;
  return (
    <svg className="widget-art widget-money" viewBox="0 0 110 64" aria-hidden="true">
      <path d="M14 54 A41 41 0 0 1 96 54" fill="none" stroke="#2e2e33" strokeWidth="6" strokeLinecap="round" />
      <path
        className="money-arc"
        d="M14 54 A41 41 0 0 1 96 54"
        fill="none"
        stroke="#f4f4f5"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={`${(arc * p) / 100} ${arc}`}
      />
      {[0, 1, 2, 3].map(i => (
        <rect
          key={i}
          className="money-bar"
          x={33 + i * 12}
          y={44 - (i + 1) * 4}
          width="6"
          height={(i + 1) * 4 + 8}
          rx="2"
          fill={i * 25 < p ? '#e4e4e7' : '#3f3f46'}
          style={{ animationDelay: `${i * 0.22}s` }}
        />
      ))}
    </svg>
  );
}

export function GoalsWidgetVisual({ percent }: { percent: number }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <svg className="widget-art widget-goals" viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="27" fill="none" stroke="#3f3f46" strokeWidth="1.5" />
      <circle cx="36" cy="36" r="19" fill="none" stroke="#52525b" strokeWidth="1.5" className="goal-ring-pulse" />
      <circle cx="36" cy="36" r="11" fill="none" stroke="#a1a1aa" strokeWidth="1.5" />
      <circle
        cx="36"
        cy="36"
        r="27"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeDasharray={`${(169.6 * p) / 100} 170`}
        strokeLinecap="round"
        transform="rotate(-90 36 36)"
        className="illustration-progress"
      />
      <circle cx="36" cy="36" r="4" fill="#fff" className="goal-core-pulse" />
    </svg>
  );
}

export function LeaderboardWidgetVisual() {
  return (
    <svg className="widget-art widget-podium" viewBox="0 0 110 60" aria-hidden="true">
      <g className="podium-cols">
        <rect x="12" y="28" width="24" height="28" rx="4" fill="#27272a" stroke="#71717a" strokeWidth="1.2" className="podium-2" />
        <rect x="43" y="14" width="24" height="42" rx="4" fill="#3f3f46" stroke="#f4f4f5" strokeWidth="1.4" className="podium-1" />
        <rect x="74" y="34" width="24" height="22" rx="4" fill="#18181b" stroke="#52525b" strokeWidth="1.2" className="podium-3" />
      </g>
      <circle cx="55" cy="7" r="3" fill="#fff" className="podium-crown" />
      <line x1="6" y1="56" x2="104" y2="56" stroke="#52525b" strokeWidth="1.2" />
    </svg>
  );
}
