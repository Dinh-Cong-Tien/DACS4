import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { useCallback, useState } from 'react';
import { api } from '../../api/endpoints';
import type { ResourceAlertEvent } from '../../api/types';
import { C } from '../../components/theme';
import { useOnConnected, useTopic } from '../../lib/hooks';

export default function TabsLayout() {
  // Số cảnh báo tài nguyên đang mở chưa xác nhận → badge trên tab
  const [openAlerts, setOpenAlerts] = useState<Set<number>>(new Set());
  const load = useCallback(() => {
    api
      .alerts('OPEN')
      .then((list) => setOpenAlerts(new Set(list.filter((a) => !a.acknowledgedAt).map((a) => a.id))))
      .catch(() => undefined);
  }, []);
  useOnConnected(load);
  useTopic<ResourceAlertEvent>('/topic/alerts', (ev) =>
    setOpenAlerts((cur) => {
      const next = new Set(cur);
      if (ev.event === 'OPENED' && !ev.alert.acknowledgedAt) next.add(ev.alert.id);
      else next.delete(ev.alert.id);
      return next;
    }),
  );

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: C.faint,
        headerTitleStyle: { color: C.text, fontWeight: '700' },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Phòng máy', tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color as string} /> }}
      />
      <Tabs.Screen
        name="exams"
        options={{ title: 'Ca thi', tabBarIcon: ({ color, size }) => <Ionicons name="school-outline" size={size} color={color as string} /> }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: 'Cảnh báo',
          tabBarBadge: openAlerts.size ? openAlerts.size : undefined,
          tabBarIcon: ({ color, size }) => <Ionicons name="notifications-outline" size={size} color={color as string} />,
        }}
        listeners={{ focus: load }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'Tài khoản', tabBarIcon: ({ color, size }) => <Ionicons name="person-circle-outline" size={size} color={color as string} /> }}
      />
    </Tabs>
  );
}
