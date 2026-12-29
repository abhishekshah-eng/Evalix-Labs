import { useId } from "react";
import { siGooglegemini } from "simple-icons";

/** The Gemini sparkle in its brand gradient (simple-icons gives the shape in one flat colour). */
export function GeminiMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg role="img" viewBox="0 0 24 24" className={className}>
      <title>Google Gemini</title>
      <defs>
        <linearGradient
          id={id}
          x1="0"
          y1="0"
          x2="24"
          y2="24"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#1BA1E3" />
          <stop offset="0.3" stopColor="#5489D6" />
          <stop offset="0.55" stopColor="#9B72CB" />
          <stop offset="0.8" stopColor="#D96570" />
          <stop offset="1" stopColor="#F49C46" />
        </linearGradient>
      </defs>
      <path d={siGooglegemini.path} fill={`url(#${id})`} />
    </svg>
  );
}
