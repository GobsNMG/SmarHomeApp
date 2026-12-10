import React, { type ReactNode } from 'react';
import { ImageBackground, StyleSheet, View } from 'react-native';

import { DARK_GLASSY, LIGHT_GLASSY } from '../../theme/theme';

const GLASSY_BG = require('../../../assets/glassy-background.jpg');

interface GlassBackdropProps {
  isDark: boolean;
  children: ReactNode;
}

/**
 * Warm Glassy Dashboard ambient backdrop matching HackAtlonACIEE's frosted canvas:
 * uses the original studio background photo layered with warm sepia/coffee scrims.
 */
export function GlassBackdrop({ isDark, children }: GlassBackdropProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <View style={[styles.root, { backgroundColor: isDark ? glass.bgDeep : glass.bg }]}>
      <ImageBackground
        source={GLASSY_BG}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
        imageStyle={styles.bgImage}
      >
        {/* Warm sepia/coffee atmosphere scrim matching .gd-app::before */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isDark
                ? 'rgba(38, 26, 22, 0.62)'
                : 'rgba(138, 102, 76, 0.34)',
            },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.orbTopRight,
            {
              backgroundColor: isDark
                ? 'rgba(241, 190, 88, 0.12)'
                : 'rgba(247, 224, 198, 0.22)',
            },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.orbBottomLeft,
            {
              backgroundColor: isDark
                ? 'rgba(117, 218, 192, 0.08)'
                : 'rgba(9, 100, 79, 0.10)',
            },
          ]}
        />
      </ImageBackground>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  bgImage: {
    opacity: 0.92,
  },
  orbTopRight: {
    position: 'absolute',
    top: -110,
    right: -80,
    width: 320,
    height: 320,
    borderRadius: 999,
  },
  orbBottomLeft: {
    position: 'absolute',
    bottom: -120,
    left: -90,
    width: 300,
    height: 300,
    borderRadius: 999,
  },
});
