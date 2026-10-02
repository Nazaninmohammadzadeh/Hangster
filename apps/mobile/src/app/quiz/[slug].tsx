import { useLocalSearchParams } from 'expo-router';

import { QuizScreen } from '@/screens/quiz';

export default function QuizRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <QuizScreen slug={slug} />;
}
