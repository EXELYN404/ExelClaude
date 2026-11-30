export const VIDEO = {
  width: 1080,
  height: 1920,
  fps: 60,
  durationInFrames: 3600,
};

/** Instagram Story chrome that must stay clear of text and logo. */
export const SAFE = { top: 250, bottom: 250 };

/** Logical size the EXELYN workspace is authored at (desktop viewport). */
export const UI = { width: 1440, height: 900 };

export const WINDOW = {
  width: 1010,
  titleBar: 34,
  radius: 16,
};

export const UI_SCALE = WINDOW.width / UI.width;
export const WINDOW_HEIGHT = WINDOW.titleBar + UI.height * UI_SCALE;
export const WINDOW_X = (VIDEO.width - WINDOW.width) / 2;
export const WINDOW_Y = VIDEO.height / 2 - WINDOW_HEIGHT / 2;

/** Map a point authored in the 1440x900 workspace to stage coordinates. */
export const stagePoint = (x: number, y: number) => ({
  x: WINDOW_X + x * UI_SCALE,
  y: WINDOW_Y + WINDOW.titleBar + y * UI_SCALE,
});

/** Beat grid of the soundtrack: 64 BPM -> 0.9375 s per beat. */
export const BEAT = 0.9375;

export const SCENE = {
  intro: 0,
  typing: 450,
  coding: 1125,
  preview: 2082,
  outro: 2982,
  end: 3600,
};

export const PROMPT =
  'Buatkan website landing page SaaS modern style dark liquid glass bernama EXELYN AI';
