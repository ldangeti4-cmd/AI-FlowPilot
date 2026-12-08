interface IconProps {
  active?: boolean
  className?: string
}

const AMBER = "#ffb347"

export function BentoIcon({ active }: IconProps) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect className="lux-anim lux-bento-hero" x="3.5" y="3.5" width="10" height="10" rx="2.5"
        fill={active ? AMBER : "currentColor"} fillOpacity={active ? 0.55 : 0.14} />
      <rect x="16.5" y="3.5" width="4" height="7" rx="2" fill="currentColor" fillOpacity="0.1" />
      <rect x="16.5" y="13.5" width="4" height="7" rx="2" fill="currentColor" fillOpacity="0.1" />
      <rect x="3.5" y="16.5" width="10" height="4" rx="2" fill="currentColor" fillOpacity="0.1" />
    </svg>
  )
}

export function FlowsIcon({ active }: IconProps) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <ellipse className="lux-anim lux-db-top" cx="12" cy="5.5" rx="7.5" ry="2.8"
        fill={active ? AMBER : "currentColor"} fillOpacity={active ? 0.5 : 0.14} />
      <path d="M4.5 5.5v6.2c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V5.5" />
      <path className="lux-anim lux-db-bottom" d="M4.5 11.7v6.3c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8v-6.3" />
    </svg>
  )
}

export function RunsIcon({ active }: IconProps) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect className="lux-anim lux-bar-1" x="4" y="9" width="3.6" height="11" rx="1.8"
        fill="currentColor" fillOpacity="0.14" />
      <rect className="lux-anim lux-bar-2" x="10.2" y="4" width="3.6" height="16" rx="1.8"
        fill={active ? AMBER : "currentColor"} fillOpacity={active ? 0.55 : 0.2} />
      <rect className="lux-anim lux-bar-3" x="16.4" y="7" width="3.6" height="13" rx="1.8"
        fill="currentColor" fillOpacity="0.14" />
    </svg>
  )
}

export function AgentIcon({ active }: IconProps) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity="0.08" />
      <circle cx="12" cy="12" r="4.8" strokeOpacity="0.55" />
      <line className="lux-anim lux-radar-needle" x1="12" y1="12" x2="12" y2="4.4"
        stroke={active ? AMBER : "currentColor"} strokeWidth="2" />
      <circle cx="12" cy="12" r="1.4" fill={active ? AMBER : "currentColor"} stroke="none" />
      <circle cx="16.2" cy="14.8" r="1" fill={AMBER} stroke="none" fillOpacity={active ? 0.95 : 0.5} />
    </svg>
  )
}
