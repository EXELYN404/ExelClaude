import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

export interface CursorKey {
  frame: number;
  x: number;
  y: number;
}

export const useCursorPath = (keys: CursorKey[]) => {
  const frame = useCurrentFrame();
  let index = 0;
  for (let i = 0; i < keys.length; i += 1) {
    if (frame >= keys[i].frame) index = i;
  }
  if (index === 0) return { x: keys[0].x, y: keys[0].y, moving: 0 };
  const from = keys[index - 1];
  const to = keys[index];
  const span = Math.max(1, to.frame - from.frame);
  const t = interpolate(frame, [from.frame, to.frame], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const drift = index === keys.length - 1 ? Math.sin((frame - to.frame) / 22) * 1.6 : 0;
  return {
    x: interpolate(t, [0, 1], [from.x, to.x]),
    y: interpolate(t, [0, 1], [from.y, to.y]) + drift,
    moving: 1 - Math.abs(t - 0.5) * 2,
    span,
  };
};

export const Cursor: React.FC<{
  x: number;
  y: number;
  /** frames at which the cursor clicks */
  clicks?: number[];
  opacity?: number;
}> = ({ x, y, clicks = [], opacity = 1 }) => {
  const frame = useCurrentFrame();

  const pulse = (f: number) => {
    const age = frame - f;
    if (age < -4) return 1;
    if (age < 0) return interpolate(age, [-4, 0], [1, 0.86]);
    return interpolate(Math.min(age, 12), [0, 12], [0.86, 1], { extrapolateRight: 'clamp' });
  };
  const scale = clicks.reduce((acc, f) => Math.min(acc, pulse(f)), 1);

  const rings = clicks.map((f) => frame - f).filter((age) => age >= 0 && age < 26);

  return (
    <div style={{ position: 'absolute', left: x, top: y, opacity, pointerEvents: 'none' }}>
      {rings.map((age, i) => {
        const p = age / 26;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: -16,
              top: -16,
              width: 32,
              height: 32,
              borderRadius: 16,
              border: '2px solid rgba(255,255,255,0.85)',
              background: 'rgba(255,255,255,0.18)',
              transform: `scale(${0.25 + p * 1.5})`,
              opacity: (1 - p) * 0.75,
            }}
          />
        );
      })}
      <svg
        width="26"
        height="30"
        viewBox="0 0 26 30"
        style={{
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.45))',
        }}
      >
        <path
          d="M1 1 L1 23.4 L6.7 18.1 L10.6 26.6 L14.2 24.9 L10.4 16.7 L18 16.2 Z"
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M1 1 L1 23.4 L6.7 18.1 L10.6 26.6 L14.2 24.9 L10.4 16.7 L18 16.2 Z"
          fill="#111114"
          stroke="#111114"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
