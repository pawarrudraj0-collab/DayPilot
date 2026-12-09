import React from 'react';
import { Platform, Text, type ColorValue } from 'react-native';

export type TabIconName = 'today' | 'planner' | 'settings';

export interface TabIconProps {
  name: TabIconName;
  color: ColorValue;
  size?: number;
}

const NATIVE_GLYPHS: Record<TabIconName, string> = {
  today: '☀',
  planner: '▤',
  settings: '⚙',
};

export function TabIcon({ name, color, size = 20 }: TabIconProps) {
  const strokeColor = typeof color === 'string' ? color : '#64748b';
  if (Platform.OS === 'web') {
    const svgProps = {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: strokeColor,
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    };

    if (name === 'today') {
      return React.createElement(
        'svg',
        svgProps,
        React.createElement('circle', { cx: 12, cy: 12, r: 4 }),
        React.createElement('path', {
          d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
        }),
      );
    }

    if (name === 'planner') {
      return React.createElement(
        'svg',
        svgProps,
        React.createElement('rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }),
        React.createElement('path', { d: 'M16 2v4M8 2v4M3 10h18' }),
      );
    }

    return React.createElement(
      'svg',
      svgProps,
      React.createElement('circle', { cx: 12, cy: 12, r: 3 }),
      React.createElement('path', {
        d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 1 1 0 4h-.09c-.74 0-1.25.41-1.51 1z',
      }),
    );
  }

  return <Text style={{ color, fontSize: size - 2, fontWeight: '700' }}>{NATIVE_GLYPHS[name]}</Text>;
}
