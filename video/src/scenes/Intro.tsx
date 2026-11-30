import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_SANS } from '../theme';

const Glow: React.FC<{ frame: number; intensity?: number }> = ({ frame, intensity = 1 }) => (
  <>
    <div
      style={{
        position: 'absolute',
        width: 1100,
        height: 1100,
        left: -10,
        top: 330,
        borderRadius: 550,
        background: 'radial-gradient(circle, rgba(139,92,246,0.34), transparent 62%)',
        transform: `scale(${1 + Math.sin(frame / 90) * 0.05})`,
        opacity: intensity,
      }}
    />
    <div
      style={{
        position: 'absolute',
        width: 900,
        height: 900,
        right: -260,
        top: 780,
        borderRadius: 450,
        background: 'radial-gradient(circle, rgba(34,211,238,0.22), transparent 65%)',
        opacity: intensity * 0.9,
      }}
    />
    <div
      style={{
        position: 'absolute',
        width: 780,
        height: 780,
        left: -240,
        bottom: 240,
        borderRadius: 390,
        background: 'radial-gradient(circle, rgba(236,72,153,0.18), transparent 65%)',
        opacity: intensity * 0.9,
      }}
    />
  </>
);

export const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoIn = spring({ frame: frame - 10, fps, config: { damping: 14, mass: 0.7, stiffness: 90 } });
  const wordIn = spring({ frame: frame - 45, fps, config: { damping: 18, stiffness: 80 } });
  const hookIn = spring({ frame: frame - 90, fps, config: { damping: 20, stiffness: 70 } });
  const exit = spring({ frame: frame - 292, fps, config: { damping: 200 }, durationInFrames: 120 });

  return (
    <AbsoluteFill style={{ background: '#050507', fontFamily: FONT_SANS }}>
      <Glow frame={frame} intensity={0.9} />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.022) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.022) 1px, transparent 1px)',
          backgroundSize: '90px 90px',
          maskImage: 'radial-gradient(60% 45% at 50% 42%, black, transparent)',
          WebkitMaskImage: 'radial-gradient(60% 45% at 50% 42%, black, transparent)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 610,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: `translateY(${-exit * 90}px)`,
          opacity: 1 - exit,
        }}
      >
        <div
          style={{
            width: 168,
            height: 168,
            transform: `scale(${0.55 + logoIn * 0.45}) rotate(${(1 - logoIn) * -12}deg)`,
            opacity: logoIn,
            filter: 'drop-shadow(0 24px 60px rgba(139,92,246,0.45))',
          }}
        >
          <Img src={staticFile('exelyn-icon.svg')} style={{ width: '100%', height: '100%' }} />
        </div>
        <div style={{ marginTop: 18, transform: `translateY(${(1 - wordIn) * 26}px)`, opacity: wordIn }}>
          <Img src={staticFile('exelyn-logo.svg')} style={{ width: 430, height: 'auto' }} />
        </div>
        <div
          style={{
            marginTop: 54,
            textAlign: 'center',
            opacity: hookIn,
            transform: `translateY(${(1 - hookIn) * 34}px)`,
          }}
        >
          {['Bangun Website', 'Pakai AI Coding Agent'].map((line) => (
            <div key={line} style={{ fontSize: 60, lineHeight: '70px', fontWeight: 700, letterSpacing: -1.6, color: '#fafafa' }}>
              {line}
            </div>
          ))}
          <div
            style={{
              fontSize: 76,
              lineHeight: '86px',
              fontWeight: 800,
              letterSpacing: -2,
              background: 'linear-gradient(100deg,#c4b5fd,#67e8f9 60%,#f0abfc)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            Gratis
          </div>
        </div>
        <div
          style={{
            marginTop: 26,
            fontSize: 17,
            letterSpacing: 3,
            textTransform: 'uppercase',
            color: COLORS.textFaint,
            opacity: interpolate(frame, [140, 190], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          }}
        >
          EXELYN AI · Coding Agent
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logoIn = spring({ frame: frame - 90, fps, config: { damping: 16, mass: 0.8, stiffness: 90 } });
  const textIn = spring({ frame: frame - 130, fps, config: { damping: 20, stiffness: 80 } });
  const urlIn = spring({ frame: frame - 180, fps, config: { damping: 22, stiffness: 80 } });
  const fade = interpolate(frame, [500, 600], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ background: '#050507', fontFamily: FONT_SANS, opacity: fade }}>
      <Glow frame={frame} intensity={1} />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 700,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            width: 150,
            height: 150,
            transform: `scale(${0.6 + logoIn * 0.4})`,
            opacity: logoIn,
            filter: 'drop-shadow(0 20px 50px rgba(139,92,246,0.5))',
          }}
        >
          <Img src={staticFile('exelyn-icon.svg')} style={{ width: '100%', height: '100%' }} />
        </div>
        <div style={{ marginTop: 16, opacity: textIn, transform: `translateY(${(1 - textIn) * 24}px)` }}>
          <Img src={staticFile('exelyn-logo.svg')} style={{ width: 420, height: 'auto' }} />
        </div>
        <div
          style={{
            marginTop: 26,
            fontSize: 22,
            color: COLORS.textDim,
            opacity: textIn,
            letterSpacing: 0.2,
          }}
        >
          Bangun website dengan AI — gratis.
        </div>
        <div
          style={{
            marginTop: 44,
            borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.18)',
            background: 'linear-gradient(145deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02))',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2), 0 24px 60px -30px rgba(139,92,246,0.7)',
            padding: '18px 34px',
            fontSize: 30,
            fontWeight: 500,
            color: '#fafafa',
            opacity: urlIn,
            transform: `translateY(${(1 - urlIn) * 22}px) scale(${0.96 + urlIn * 0.04})`,
          }}
        >
          exelyn-ai.vercel.app
        </div>
      </div>
    </AbsoluteFill>
  );
};
