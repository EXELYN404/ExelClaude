import React from 'react';
import { Composition } from 'remotion';
import { ExelynDemo } from './Video';
import { VIDEO } from './layout';

export const RemotionRoot: React.FC = () => (
  <Composition
    id="ExelynDemo"
    component={ExelynDemo}
    durationInFrames={VIDEO.durationInFrames}
    fps={VIDEO.fps}
    width={VIDEO.width}
    height={VIDEO.height}
  />
);
