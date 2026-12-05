import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { getThemePalette, type ThemeMode } from '@/features/shared/theme';

export interface IntroSplashProps {
  themeMode?: ThemeMode;
  durationMs?: number;
  onFinish: () => void;
}

export function IntroSplash({
  themeMode = 'light',
  durationMs = 1100,
  onFinish,
}: IntroSplashProps) {
  const palette = getThemePalette(themeMode);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.88)).current;
  const translateY = useRef(new Animated.Value(14)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        friction: 7,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 450,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(onFinish, durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, onFinish, opacity, scale, translateY]);

  return (
    <Pressable
      testID="intro-splash"
      style={[styles.container, { backgroundColor: palette.bg }]}
      onPress={onFinish}
    >
      <Animated.View
        style={[
          styles.content,
          {
            opacity,
            transform: [{ scale }, { translateY }],
          },
        ]}
      >
        <View style={[styles.badge, { backgroundColor: palette.accent }]}>
          <View style={styles.badgeBar} />
          <View style={[styles.badgeBar, styles.badgeBarShort]} />
        </View>
        <Text style={[styles.title, { color: palette.text }]}>DayPilot</Text>
        <Text style={[styles.tagline, { color: palette.textMuted }]}>
          Plan your day. Hear what matters.
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  content: {
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 20,
    padding: 16,
    justifyContent: 'center',
    gap: 8,
  },
  badgeBar: {
    height: 10,
    borderRadius: 5,
    backgroundColor: '#ffffff',
  },
  badgeBarShort: {
    width: '68%',
    opacity: 0.85,
  },
  title: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: 15,
    fontWeight: '500',
  },
});
