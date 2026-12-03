import { Redirect } from 'expo-router';

import { useAuth } from '@/lib/auth';
import { IS_DEMO } from '@/lib/demo';
import { useStore } from '@/lib/store';

export default function Index() {
  const { state } = useStore();
  const { user } = useAuth();
  // Telefonda hesap zorunlu; web deneme sürümünde hesap yok.
  const ready = IS_DEMO ? state.onboarded : !!user;
  return <Redirect href={ready ? '/(tabs)' : '/hos-geldin'} />;
}
