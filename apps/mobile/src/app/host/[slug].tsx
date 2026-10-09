import { useLocalSearchParams } from 'expo-router';

import { HostGame } from '@/screens/room/host';

export default function HostRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <HostGame slug={slug} />;
}
