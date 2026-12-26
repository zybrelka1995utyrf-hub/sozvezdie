// Обвести линии пальцем на фото — когда приложение не нашло линию или нашло не ту.
// Открывается на весь экран, чтобы рисование не прокручивало страницу.
import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, PanResponder, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { LINE_COLORS, LINE_NAMES, type DetectedLine, type LineKey, type PalmTrace } from '@/engine/palmVision';
import { Button } from '@/components/ui';
import { C } from '@/theme';

const KEYS: LineKey[] = ['life', 'head', 'heart', 'fate', 'sun', 'mercury'];
const HINT: Record<LineKey, string> = {
  life: 'огибает холм большого пальца, от края ладони между большим и указательным вниз к запястью',
  head: 'идёт поперёк ладони от края у большого пальца к противоположной стороне',
  heart: 'верхняя поперечная линия: от края под мизинцем к указательному или среднему пальцу',
  fate: 'вертикальная линия по центру ладони от запястья к среднему пальцу',
  sun: 'вертикальная линия к безымянному пальцу',
  mercury: 'косая линия к мизинцу',
};

type Pt = [number, number];

export function PalmTraceEditor({ visible, uri, trace, onDone, onCancel }: { visible: boolean; uri: string; trace: PalmTrace; onDone: (t: PalmTrace) => void; onCancel: () => void }) {
  const [lines, setLines] = useState<DetectedLine[]>(trace.lines);
  const [key, setKey] = useState<LineKey>(() => KEYS.find((k) => !trace.lines.some((l) => l.key === k)) ?? 'life');
  const [stroke, setStroke] = useState<Pt[] | null>(null);
  /** Линия, которую в этот раз начали рисовать заново: первый штрих заменяет найденное, следующие — добавляются */
  const [fresh, setFresh] = useState<Set<LineKey>>(new Set());
  const [box, setBox] = useState({ w: 1, h: 1 });
  /** Точка касания в начале штриха: смещение считаем по экранным координатам (так надёжнее и в браузере) */
  const [start, setStart] = useState({ lx: 0, ly: 0, px: 0, py: 0 });

  const commit = (pts: Pt[]) => {
    if (pts.length < 3) return;
    setLines((ls) => {
      const old = ls.find((l) => l.key === key);
      const keep = fresh.has(key) && old ? old.segments : [];
      const next: DetectedLine = { key, strength: 2, segments: [...keep, pts] };
      return [...ls.filter((l) => l.key !== key), next].sort((a, b) => KEYS.indexOf(a.key) - KEYS.indexOf(b.key));
    });
    setFresh((f) => new Set(f).add(key));
  };

  const toPt = (x: number, y: number): Pt => [Math.min(1, Math.max(0, x / box.w)), Math.min(1, Math.max(0, y / box.h))];
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const n = e.nativeEvent;
      setStart({ lx: n.locationX, ly: n.locationY, px: n.pageX, py: n.pageY });
      setStroke([toPt(n.locationX, n.locationY)]);
    },
    onPanResponderMove: (e) => {
      const n = e.nativeEvent;
      const p = toPt(start.lx + (n.pageX - start.px), start.ly + (n.pageY - start.py));
      setStroke((st) => {
        if (!st) return st;
        const last = st[st.length - 1];
        return Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.006 ? st : [...st, p];
      });
    },
    onPanResponderRelease: () => {
      if (stroke) commit(stroke);
      setStroke(null);
    },
    onPanResponderTerminate: () => setStroke(null),
  });

  const W = 1000 * trace.aspect;
  const H = 1000;
  const sw = W / 110;
  const poly = (pts: Pt[]) => pts.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: 12 }}>
        <View style={{ paddingHorizontal: 14, gap: 4 }}>
          <Text style={{ color: C.goldLight, fontSize: 18, fontWeight: '700' }}>Обведите линию пальцем</Text>
          <Text style={{ color: C.muted, fontSize: 13 }}>
            Выберите линию ниже и проведите по ней пальцем на фото. Если линия прерывается — обведите каждый кусок отдельно.
          </Text>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 10 }}>
          <View
            style={{ width: '100%', maxHeight: '100%', aspectRatio: trace.aspect, borderRadius: 12, overflow: 'hidden', backgroundColor: C.bg2, touchAction: 'none' } as object}
            onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
            {...pan.panHandlers}
          >
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
              <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="fill" draggable={false} />
            </View>
            <Svg pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
              {lines.map((l) =>
                l.segments.map((sg, i) => [
                  <Polyline key={`${l.key}${i}o`} points={poly(sg)} fill="none" stroke="rgba(10,9,24,0.55)" strokeWidth={sw * (l.key === key ? 2.2 : 1.8)} strokeLinecap="round" strokeLinejoin="round" />,
                  <Polyline key={`${l.key}${i}`} points={poly(sg)} fill="none" stroke={LINE_COLORS[l.key]} strokeWidth={l.key === key ? sw * 1.2 : sw * 0.8} strokeOpacity={l.key === key ? 1 : 0.7} strokeLinecap="round" strokeLinejoin="round" />,
                ]),
              )}
              {stroke && stroke.length > 1 && <Polyline points={poly(stroke)} fill="none" stroke={LINE_COLORS[key]} strokeWidth={sw * 1.2} strokeLinecap="round" strokeLinejoin="round" />}
            </Svg>
          </View>
        </View>
        <View style={{ paddingHorizontal: 14, paddingBottom: 16, gap: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {KEYS.map((k) => {
              const on = k === key;
              const has = lines.some((l) => l.key === k);
              return (
                <Pressable
                  key={k}
                  onPress={() => setKey(k)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: on ? LINE_COLORS[k] : C.border, backgroundColor: on ? 'rgba(255,255,255,0.08)' : 'transparent' }}
                >
                  <View style={{ width: 14, height: 5, borderRadius: 3, backgroundColor: LINE_COLORS[k] }} />
                  <Text style={{ color: on ? C.text : C.muted, fontWeight: '600' }}>
                    {LINE_NAMES[k].replace('Линия ', '')}
                    {has ? ' ✓' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={{ color: C.muted, fontSize: 12 }}>
            {LINE_NAMES[key]} {HINT[key]}.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Стереть эту линию"
              variant="ghost"
              style={{ flex: 1 }}
              disabled={!lines.some((l) => l.key === key)}
              onPress={() => {
                setLines((ls) => ls.filter((l) => l.key !== key));
                setFresh((f) => {
                  const n = new Set(f);
                  n.delete(key);
                  return n;
                });
              }}
            />
            <Button title="Готово" icon="✓" style={{ flex: 1 }} onPress={() => onDone({ ...trace, lines })} />
          </View>
          <Button title="Отмена" variant="ghost" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}
