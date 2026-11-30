import React from 'react';
import { Img, staticFile } from 'remotion';
import { Zap, ShieldCheck, Layers, ArrowRight, Sparkles, Check, Play } from 'lucide-react';
import { FONT_MONO, FONT_SANS } from '../theme';

const PAGE_W = 1200;
const PAGE_H = 1352;

const Glass: React.FC<{
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ children, style }) => (
  <div
    style={{
      background: 'linear-gradient(145deg, rgba(255,255,255,0.09), rgba(255,255,255,0.02))',
      border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: 20,
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 30px 70px -40px rgba(0,0,0,0.9)',
      backdropFilter: 'blur(18px)',
      ...style,
    }}
  >
    {children}
  </div>
);

const Feature: React.FC<{
  icon: React.ComponentType<{ size?: number; color?: string }>;
  title: string;
  body: string;
  accent: string;
  opacity: number;
}> = ({ icon: Icon, title, body, accent, opacity }) => (
  <Glass style={{ flex: 1, padding: 24, opacity, transform: `translateY(${(1 - opacity) * 24}px)` }}>
    <div style={{ width: 38, height: 38, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', background: `${accent}22`, border: `1px solid ${accent}44` }}>
      <Icon size={18} color={accent} />
    </div>
    <div style={{ marginTop: 16, fontSize: 19, fontWeight: 600, color: '#fafafa', letterSpacing: -0.2 }}>{title}</div>
    <div style={{ marginTop: 8, fontSize: 14, lineHeight: '21px', color: '#a1a1aa' }}>{body}</div>
  </Glass>
);

export const PreviewSite: React.FC<{ progress: number; width: number; height: number }> = ({
  progress,
  width,
  height,
}) => {
  const scale = width / PAGE_W;
  const reveal = (delay: number) => Math.max(0, Math.min(1, (progress - delay) / 0.25));
  return (
    <div style={{ width, height, overflow: 'hidden', background: '#07070a', position: 'relative' }}>
      <div
        style={{
          width: PAGE_W,
          height: PAGE_H,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          position: 'relative',
          fontFamily: FONT_SANS,
          color: '#fafafa',
          overflow: 'hidden',
          background: '#07070a',
        }}
      >
        {/* ambient light */}
        <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(70% 38% at 50% -6%, rgba(139,92,246,0.42), transparent 70%)' }} />
        <div style={{ position: 'absolute', width: 900, height: 900, left: -300, top: 620, background: 'radial-gradient(circle, rgba(34,211,238,0.18), transparent 65%)' }} />
        <div style={{ position: 'absolute', width: 800, height: 800, right: -320, top: 240, background: 'radial-gradient(circle, rgba(236,72,153,0.16), transparent 65%)' }} />
        <div
          style={{
            position: 'absolute', inset: 0, opacity: 0.5,
            backgroundImage: 'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
            maskImage: 'radial-gradient(70% 50% at 50% 20%, black, transparent)',
            WebkitMaskImage: 'radial-gradient(70% 50% at 50% 20%, black, transparent)',
          }}
        />

        {/* nav */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 76, padding: '0 56px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <Img src={staticFile('exelyn-logo.svg')} style={{ height: 34, width: 'auto' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 30, fontSize: 14, color: '#a1a1aa' }}>
            {['Produk', 'Fitur', 'Harga', 'Docs'].map((l) => <span key={l}>{l}</span>)}
          </div>
          <Glass style={{ borderRadius: 999, padding: '9px 18px', fontSize: 13.5, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 7 }}>
            Mulai gratis <ArrowRight size={14} />
          </Glass>
        </div>

        {/* hero */}
        <div style={{ position: 'relative', padding: '64px 56px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          <Glass
            style={{
              borderRadius: 999, padding: '7px 16px', fontSize: 12.5, color: '#e4e4e7',
              display: 'flex', alignItems: 'center', gap: 8,
              opacity: reveal(0), transform: `translateY(${(1 - reveal(0)) * 18}px)`,
            }}
          >
            <Sparkles size={13} color="#a78bfa" />
            AI Coding Agent · Gratis untuk semua
          </Glass>
          <h1
            style={{
              margin: '26px 0 0', fontSize: 66, lineHeight: '74px', fontWeight: 700, letterSpacing: -2,
              opacity: reveal(0.12), transform: `translateY(${(1 - reveal(0.12)) * 22}px)`,
            }}
          >
            Bangun website impianmu
            <br />
            <span style={{ background: 'linear-gradient(100deg,#c4b5fd,#67e8f9 55%,#f0abfc)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              dengan AI agent
            </span>
          </h1>
          <p style={{ margin: '20px 0 0', maxWidth: 620, fontSize: 17, lineHeight: '27px', color: '#a1a1aa', opacity: reveal(0.2) }}>
            Tulis satu prompt. EXELYN menulis kode, menjalankan terminal, dan menampilkan preview
            langsung — tanpa biaya, tanpa kartu kredit.
          </p>
          <div style={{ display: 'flex', gap: 12, marginTop: 30, opacity: reveal(0.28) }}>
            <div style={{ borderRadius: 999, background: '#fafafa', color: '#09090b', padding: '13px 24px', fontSize: 14.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              Mulai gratis <ArrowRight size={15} />
            </div>
            <Glass style={{ borderRadius: 999, padding: '13px 22px', fontSize: 14.5, color: '#e4e4e7', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Play size={14} /> Lihat demo 60 detik
            </Glass>
          </div>

          {/* product glass mock */}
          <Glass
            style={{
              width: 880, marginTop: 46, padding: 14, borderRadius: 22,
              opacity: reveal(0.36), transform: `translateY(${(1 - reveal(0.36)) * 26}px)`,
            }}
          >
            <div style={{ display: 'flex', gap: 7, padding: '2px 4px 12px' }}>
              {['#ff5f57', '#febc2e', '#28c840'].map((c) => <div key={c} style={{ width: 9, height: 9, borderRadius: 5, background: c }} />)}
            </div>
            <div style={{ borderRadius: 14, background: 'rgba(9,9,12,0.82)', border: '1px solid rgba(255,255,255,0.08)', padding: 18, display: 'flex', gap: 16 }}>
              <div style={{ flex: 1, fontFamily: FONT_MONO, fontSize: 11.5, lineHeight: '19px', color: '#a1a1aa' }}>
                <div><span style={{ color: '#c084fc' }}>const</span> site = <span style={{ color: '#c084fc' }}>await</span> exelyn.<span style={{ color: '#93c5fd' }}>build</span>({'{'}</div>
                <div style={{ paddingLeft: 16 }}>style: <span style={{ color: '#86efac' }}>&apos;dark liquid glass&apos;</span>,</div>
                <div style={{ paddingLeft: 16 }}>pages: [<span style={{ color: '#86efac' }}>&apos;hero&apos;</span>, <span style={{ color: '#86efac' }}>&apos;features&apos;</span>],</div>
                <div>{'}'});</div>
                <div style={{ marginTop: 8, color: '#4ade80' }}>✓ deployed in 42s</div>
              </div>
              <div style={{ width: 300, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[64, 84, 46].map((w, i) => (
                  <div key={i} style={{ height: 10, width: `${w}%`, borderRadius: 5, background: i === 0 ? 'rgba(196,181,253,0.55)' : 'rgba(255,255,255,0.12)' }} />
                ))}
                <div style={{ marginTop: 6, height: 96, borderRadius: 10, background: 'linear-gradient(120deg, rgba(139,92,246,0.35), rgba(34,211,238,0.18))' }} />
              </div>
            </div>
          </Glass>
        </div>

        {/* features */}
        <div style={{ position: 'relative', display: 'flex', gap: 18, padding: '54px 56px 0' }}>
          <Feature icon={Zap} accent="#a78bfa" opacity={reveal(0.48)} title="Prompt ke produksi" body="Agent menulis file, menjalankan perintah, dan memperbaiki error sendiri." />
          <Feature icon={Layers} accent="#67e8f9" opacity={reveal(0.56)} title="Preview langsung" body="Lihat hasilnya real-time di panel Preview, tanpa pindah tab." />
          <Feature icon={ShieldCheck} accent="#86efac" opacity={reveal(0.64)} title="Multi-model gratis" body="OpenRouter, Groq, Mistral, dan model gratis lain dalam satu tempat." />
        </div>

        {/* CTA */}
        <div style={{ position: 'relative', padding: '48px 56px 0', opacity: reveal(0.72) }}>
          <Glass style={{ padding: '34px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: 26, fontWeight: 650, letterSpacing: -0.6 }}>Siap membangun hari ini?</div>
              <div style={{ marginTop: 6, fontSize: 14, color: '#a1a1aa' }}>Gratis, tanpa kartu kredit. Deploy dalam hitungan menit.</div>
            </div>
            <div style={{ borderRadius: 999, background: '#fafafa', color: '#09090b', padding: '12px 22px', fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              Coba EXELYN AI <ArrowRight size={15} />
            </div>
          </Glass>
        </div>

        {/* footer */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '40px 56px', opacity: reveal(0.8) }}>
          <Img src={staticFile('exelyn-logo.svg')} style={{ height: 24, width: 'auto' }} />
          <div style={{ display: 'flex', gap: 20, fontSize: 12.5, color: '#71717a' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Check size={12} /> Gratis selamanya</span>
            <span>© 2026 EXELYN AI</span>
          </div>
        </div>
      </div>
    </div>
  );
};
