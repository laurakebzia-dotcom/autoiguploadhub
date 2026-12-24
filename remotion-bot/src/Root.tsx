import React from 'react';
import { Composition } from 'remotion';
import UserAnimation from './UserAnimation';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="TelegramAnim"
      component={UserAnimation}
      durationInFrames={150}
      fps={30}
      width={1080}
      height={1920}
    />
  );
};
