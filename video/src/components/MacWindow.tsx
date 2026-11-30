import React from 'react';
import { Lock } from 'lucide-react';
import { COLORS, FONT_SANS } from '../theme';
import { UI, UI_SCALE, WINDOW, WINDOW_HEIGHT } from '../layout';
import { AppUI, AppState } from './AppUI';

export const MacWindow: React.FC<{ state: AppState; glow: number }> = ({ state, glow }) => (
  <div
    style={{
      width: WINDOW.width,
      height: WINDOW_HEIGHT,
      borderRadius: WINDOW.radius,
      overflow: 'hidden',
      background: '#0b0b0e',
      border: '1px solid rgba(255,255,255,0.16)',
      boxShadow: `0 60px 140px -50px rgba(0,0,0,0.95), 0 0 0 1px rgba(0,0,0,0.6), 0 0 ${90 * glow}px rgba(139,92,246,${0.35 * glow})`,
      fontFamily: FONT_SANS,
    }}
  >
    <div
      style={{
        height: WINDOW.titleBar,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0 12px',
        background: 'linear-gradient(180deg,#1c1c22,#151519)',
        borderBottom: '1px solid rgba(0,0,0,0.6)',
      }}
    >
      <div style={{ display: 'flex', gap: 7 }}>
        {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
          <div key={c} style={{ width: 11, height: 11, borderRadius: 6, background: c, boxShadow: 'inset 0 0 0 0.5px rgba(0,0,0,0.35)' }} />
        ))}
      </div>
      <div
        style={{
          flex: 1,
          height: 20,
          borderRadius: 6,
          background: 'rgba(255,255,255,0.06)',
          border: '1px solid rgba(255,255,255,0.07)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          fontSize: 10.5,
          color: 'rgba(255,255,255,0.55)',
          letterSpacing: 0.1,
        }}
      >
        <Lock size={8} color="rgba(255,255,255,0.45)" />
        <span>exelyn-ai.vercel.app/project/exelyn-landing/chat</span>
      </div>
      <div style={{ width: 60 }} />
    </div>
    <div style={{ width: UI.width, height: UI.height, transform: `scale(${UI_SCALE})`, transformOrigin: '0 0' }}>
      <AppUI state={state} />
    </div>
  </div>
);
