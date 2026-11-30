import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export interface CameraKey {
  frame: number;
  x: number;
  y: number;
  scale: number;
}

/**
 * Spring-eased camera path: every keyframe is a target point (stage coords)
 * that gets centred on screen at the requested scale.
 */
export const useCamera = (keys: CameraKey[]) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  let index = 0;
  for (let i = 0; i < keys.length; i += 1) {
    if (frame >= keys[i].frame) index = i;
  }
  const current = keys[index];
  const previous = keys[Math.max(0, index - 1)];

  if (index === 0) return { x: current.x, y: current.y, scale: current.scale };

  const progress = spring({
    frame: frame - current.frame,
    fps,
    config: { damping: 200, mass: 0.9, stiffness: 90 },
    durationInFrames: Math.max(24, (current.frame - previous.frame) * 0.85),
  });

  return {
    x: interpolate(progress, [0, 1], [previous.x, current.x]),
    y: interpolate(progress, [0, 1], [previous.y, current.y]),
    scale: interpolate(progress, [0, 1], [previous.scale, current.scale]),
  };
};

export const Camera: React.FC<{
  keys: CameraKey[];
  width: number;
  height: number;
  children: React.ReactNode;
}> = ({ keys, width, height, children }) => {
  const { x, y, scale } = useCamera(keys);
  const tx = width / 2 - x * scale;
  const ty = height / 2 - y * scale;
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height,
          transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
          transformOrigin: '0 0',
        }}
      >
        {children}
      </div>
    </div>
  );
};
