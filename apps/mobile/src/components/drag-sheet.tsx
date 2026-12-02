import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { s } from './ui';

type Stop = 'min' | 'low' | 'high';
const ORDER: Stop[] = ['min', 'low', 'high'];

/**
 * Bottom sheet over a map with three positions: pushed down (only the top of the panel shows, so the map is clear),
 * half way (the default), and pulled up almost full screen. Drag the handle, or tap it to step through.
 * Fills the area it is placed in; put it last so it sits on top.
 */
export function DragSheet({ children, low = 0.55, min = 156, floating }: { children: React.ReactNode; /** share of the area at the default position */ low?: number; /** height when pushed down */ min?: number; /** Shown on the map just above the panel's top edge, on the right (e.g. the "my location" button); moves with the panel. */ floating?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState(0);
  const [stop, setStop] = useState<Stop>('low');
  const height = useRef(new Animated.Value(0)).current;
  const current = useRef(0);
  const start = useRef(0);

  const sizes = useMemo<Record<Stop, number>>(() => {
    const lo = Math.round(area * low);
    return { min: Math.min(min, lo), low: lo, high: Math.max(lo, Math.round(area - insets.top - 8)) };
  }, [area, low, min, insets.top]);
  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;

  useEffect(() => {
    const id = height.addListener(({ value }) => (current.current = value));
    return () => height.removeListener(id);
  }, [height]);

  // First layout (and rotation): sit at the collapsed or open size without animating.
  useEffect(() => {
    if (area) height.setValue(sizes[stop]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);

  const snap = (to: Stop, velocity = 0) => {
    setStop(to);
    Animated.spring(height, { toValue: sizesRef.current[to], velocity, bounciness: 3, speed: 16, useNativeDriver: false }).start();
  };
  /** Where to rest after a drag: a quick flick goes one step that way, otherwise the nearest position. */
  const settle = (vy: number) => {
    const sz = sizesRef.current;
    const h = current.current;
    if (Math.abs(vy) > 0.4) {
      const up = vy < 0;
      const from = ORDER.reduce((a, b) => (Math.abs(sz[b] - start.current) < Math.abs(sz[a] - start.current) ? b : a));
      const i = ORDER.indexOf(from) + (up ? 1 : -1);
      return ORDER[Math.max(0, Math.min(ORDER.length - 1, i))];
    }
    return ORDER.reduce((a, b) => (Math.abs(sz[b] - h) < Math.abs(sz[a] - h) ? b : a));
  };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        height.stopAnimation();
        start.current = current.current;
      },
      onPanResponderMove: (_, g) => {
        const { min: mn, high: hi } = sizesRef.current;
        height.setValue(Math.min(hi, Math.max(mn * 0.85, start.current - g.dy)));
      },
      onPanResponderRelease: (_, g) => snapRef.current(settle(g.vy), -g.vy),
      onPanResponderTerminate: () => snapRef.current(settle(0)),
    }),
  ).current;
  const snapRef = useRef(snap);
  snapRef.current = snap;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end' }} onLayout={(e) => setArea(e.nativeEvent.layout.height)}>
      {area && floating ? (
        <View pointerEvents="box-none" style={{ alignItems: 'flex-end', paddingHorizontal: 16, paddingBottom: 12 }}>
          {floating}
        </View>
      ) : null}
      {area ? (
        <Animated.View style={[s.sheet, { height, paddingTop: 0, paddingBottom: 0, gap: 0 }]}>
          <View {...pan.panHandlers}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={stop === 'high' ? 'Make the panel smaller' : 'Make the panel bigger'}
              accessibilityHint="Drag down to see the map"
              accessibilityState={{ expanded: stop === 'high' }}
              // Tap: down → half → up → half.
              onPress={() => snap(stop === 'min' ? 'low' : stop === 'low' ? 'high' : 'low')}
              hitSlop={{ top: 8, bottom: 8, left: 60, right: 60 }}
              style={{ alignSelf: 'stretch', alignItems: 'center', paddingTop: 10, paddingBottom: 12 }}
            >
              <View style={s.grabber} />
            </Pressable>
          </View>
          <View style={{ flex: 1 }}>{children}</View>
        </Animated.View>
      ) : null}
    </View>
  );
}
