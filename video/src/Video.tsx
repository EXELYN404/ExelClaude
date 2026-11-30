import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Camera, CameraKey } from './components/Camera';
import { Cursor, CursorKey, useCursorPath } from './components/Cursor';
import { MacWindow } from './components/MacWindow';
import { CODE_TOTAL, AppState } from './components/AppUI';
import { Intro, Outro } from './scenes/Intro';
import { PROMPT, SCENE, VIDEO, WINDOW_HEIGHT, WINDOW_X, WINDOW_Y, stagePoint } from './layout';

const AGENT_MESSAGE =
  'Landing page siap. Gaya dark liquid glass dengan hero, fitur, dan CTA kaca sudah terpasang di app/page.tsx.';

const T = {
  windowEnter: 300,
  clickTextarea: 510,
  typeStart: 540,
  typeFrames: 420,
  clickSend: 1045,
  thinkingIn: 1135,
  thinkingExpand: 1205,
  tool1: 1200,
  tool2: 1265,
  tool3: 1330,
  codeTab: 1466,
  codeStart: 1520,
  codeFrames: 280,
  termTab: 1804,
  termStart: 1840,
  termFrames: 250,
  previewTab: 2141,
  previewIn: 2150,
  previewFrames: 260,
  messageAt: 2000,
  messageFrames: 90,
  windowExit: 3000,
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const useAppState = (frame: number): AppState => {
  const typed = Math.floor(clamp01((frame - T.typeStart) / T.typeFrames) * PROMPT.length);
  const sent = frame >= T.clickSend;
  return {
    promptText: sent ? '' : PROMPT.slice(0, typed),
    sent,
    thinkingVisible: frame >= T.thinkingIn,
    thinkingProgress: clamp01((frame - T.thinkingExpand) / 130),
    thinkingExpanded: frame >= T.thinkingExpand,
    toolCards: frame >= T.tool3 ? 3 : frame >= T.tool2 ? 2 : frame >= T.tool1 ? 1 : 0,
    activeTab:
      frame >= T.previewTab + 4 ? 'preview' : frame >= T.termTab + 4 ? 'terminal' : frame >= T.codeTab + 4 ? 'code' : 'preview',
    codeChars: frame < T.codeStart ? 0 : Math.floor(clamp01((frame - T.codeStart) / T.codeFrames) * CODE_TOTAL),
    terminalLines: frame < T.termStart ? 0 : clamp01((frame - T.termStart) / T.termFrames) * 12,
    previewVisible: frame >= T.previewIn,
    previewProgress: clamp01((frame - T.previewIn) / T.previewFrames),
    running: frame >= T.clickSend && frame < T.previewIn,
    agentMessageChars: frame < T.messageAt ? 0 : Math.floor(clamp01((frame - T.messageAt) / T.messageFrames) * AGENT_MESSAGE.length),
  };
};

const anchor = {
  composer: stagePoint(485, 772),
  send: stagePoint(704, 848),
  thinking: stagePoint(485, 232),
  chatMid: stagePoint(485, 430),
  codeTab: stagePoint(830, 86),
  termTab: stagePoint(958, 86),
  previewTab: stagePoint(772, 86),
  panel: stagePoint(1085, 470),
  panelTop: stagePoint(1085, 330),
};

const CAMERA: CameraKey[] = [
  { frame: 0, x: 540, y: 960, scale: 1 },
  { frame: SCENE.typing, x: 540, y: 960, scale: 1 },
  { frame: T.typeStart - 10, x: anchor.composer.x, y: anchor.composer.y, scale: 2.9 },
  { frame: T.clickSend - 40, x: anchor.composer.x, y: anchor.composer.y, scale: 2.9 },
  { frame: T.thinkingIn - 40, x: anchor.chatMid.x, y: anchor.chatMid.y, scale: 2.35 },
  { frame: T.thinkingExpand + 40, x: anchor.thinking.x, y: anchor.thinking.y, scale: 2.5 },
  { frame: T.codeTab - 30, x: anchor.thinking.x, y: anchor.thinking.y, scale: 2.45 },
  { frame: T.codeStart + 40, x: anchor.panelTop.x, y: anchor.panelTop.y, scale: 2.0 },
  { frame: T.termTab - 30, x: anchor.panelTop.x, y: anchor.panelTop.y + 70, scale: 2.0 },
  { frame: T.previewTab - 20, x: anchor.panelTop.x, y: anchor.panelTop.y + 70, scale: 2.0 },
  { frame: T.previewIn + 90, x: 540, y: 960, scale: 1.06 },
  { frame: T.previewIn + 260, x: 740, y: anchor.panel.y, scale: 1.5 },
  { frame: SCENE.outro - 40, x: 740, y: anchor.panel.y, scale: 1.55 },
  { frame: T.windowExit + 30, x: 540, y: 960, scale: 1 },
];

const CURSOR_PATH: CursorKey[] = [
  { frame: 415, x: 1010, y: 1520 },
  { frame: 500, x: anchor.composer.x + 6, y: anchor.composer.y - 4 },
  { frame: T.typeStart + 380, x: anchor.composer.x + 34, y: anchor.composer.y + 2 },
  { frame: T.clickSend - 12, x: anchor.send.x + 4, y: anchor.send.y },
  { frame: 1110, x: anchor.send.x + 70, y: anchor.send.y + 70 },
  { frame: T.codeTab - 14, x: anchor.codeTab.x + 2, y: anchor.codeTab.y + 1 },
  { frame: T.termTab - 12, x: anchor.termTab.x + 2, y: anchor.termTab.y + 1 },
  { frame: T.previewTab - 14, x: anchor.previewTab.x + 2, y: anchor.previewTab.y + 1 },
  { frame: 2300, x: anchor.panel.x + 40, y: anchor.panel.y + 120 },
];

const CLICKS = [T.clickTextarea, T.clickSend, T.codeTab, T.termTab, T.previewTab];

const Backdrop: React.FC<{ frame: number }> = ({ frame }) => (
  <AbsoluteFill style={{ background: '#050507' }}>
    <div
      style={{
        position: 'absolute',
        width: 1400,
        height: 1400,
        left: -180,
        top: 260,
        borderRadius: 700,
        background: 'radial-gradient(circle, rgba(139,92,246,0.20), transparent 62%)',
        transform: `translateY(${Math.sin(frame / 120) * 18}px)`,
      }}
    />
    <div
      style={{
        position: 'absolute',
        width: 1100,
        height: 1100,
        right: -320,
        bottom: 120,
        borderRadius: 550,
        background: 'radial-gradient(circle, rgba(34,211,238,0.14), transparent 65%)',
      }}
    />
  </AbsoluteFill>
);

export const ExelynDemo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const state = useAppState(frame);
  const cursor = useCursorPath(CURSOR_PATH);

  const enter = spring({
    frame: frame - T.windowEnter,
    fps,
    config: { damping: 26, mass: 1, stiffness: 55 },
    durationInFrames: 180,
  });
  const exit = spring({
    frame: frame - T.windowExit,
    fps,
    config: { damping: 200 },
    durationInFrames: 130,
  });

  const winOpacity = interpolate(enter, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' });
  const winY = interpolate(enter, [0, 1], [700, 0]);
  const winScale = interpolate(enter, [0, 1], [0.9, 1]);
  const outOpacity = interpolate(exit, [0, 0.9], [1, 0], { extrapolateRight: 'clamp' });
  const outScale = interpolate(exit, [0, 1], [1, 0.6]);
  const outY = interpolate(exit, [0, 1], [0, 80]);

  const cursorOpacity =
    interpolate(frame, [415, 445], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) *
    interpolate(frame, [2930, 2975], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const glow = interpolate(frame, [T.previewIn, T.previewIn + 120], [0.15, 0.75], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ background: '#050507' }}>
      <Backdrop frame={frame} />

      <Sequence from={SCENE.outro} durationInFrames={VIDEO.durationInFrames - SCENE.outro}>
        <Outro />
      </Sequence>

      <Sequence from={0} durationInFrames={SCENE.typing}>
        <Intro />
      </Sequence>

      <Camera keys={CAMERA} width={VIDEO.width} height={VIDEO.height}>
        <div
          style={{
            position: 'absolute',
            left: WINDOW_X,
            top: WINDOW_Y,
            width: 1010,
            height: WINDOW_HEIGHT,
            opacity: winOpacity * outOpacity,
            transform: `translateY(${winY + outY}px) scale(${winScale * outScale})`,
            transformOrigin: '50% 50%',
          }}
        >
          <MacWindow state={state} glow={glow} />
        </div>
        <Cursor x={cursor.x} y={cursor.y} clicks={CLICKS} opacity={cursorOpacity} />
      </Camera>

      {/* vignette */}
      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background: 'radial-gradient(120% 80% at 50% 45%, transparent 55%, rgba(0,0,0,0.55) 100%)',
        }}
      />

      <Audio src={staticFile('audio/backsound.mp3')} volume={(f) =>
        interpolate(f, [0, 120, 3420, 3600], [0, 0.32, 0.32, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
      } />

      {[
        { from: 225, src: 'sfx-whoosh.wav', volume: 0.5 },
        { from: T.clickTextarea, src: 'sfx-click.wav', volume: 0.5 },
        { from: T.typeStart, src: 'sfx-typing.wav', volume: 0.5 },
        { from: T.clickSend, src: 'sfx-click.wav', volume: 0.6 },
        { from: T.codeTab - 20, src: 'sfx-whoosh.wav', volume: 0.3 },
        { from: T.codeTab, src: 'sfx-click.wav', volume: 0.45 },
        { from: T.termTab, src: 'sfx-click.wav', volume: 0.45 },
        { from: T.previewTab, src: 'sfx-click.wav', volume: 0.55 },
        { from: T.previewIn + 40, src: 'sfx-chime.wav', volume: 0.42 },
        { from: 2180, src: 'sfx-whoosh.wav', volume: 0.3 },
        { from: SCENE.outro, src: 'sfx-whoosh.wav', volume: 0.45 },
      ].map((sfx, i) => (
        <Sequence key={i} from={sfx.from} durationInFrames={240}>
          <Audio src={staticFile(`audio/${sfx.src}`)} volume={sfx.volume} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
