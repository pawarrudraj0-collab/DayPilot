import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OnboardingWizard } from '@/features/onboarding/OnboardingWizard';
import { useRoutineStore } from '@/state/routineStore';

export default function OnboardingScreen() {
  const router = useRouter();
  const { saveOnboarding, isLoading, error } = useRoutineStore();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      <OnboardingWizard
        isSaving={isLoading}
        error={error}
        onSubmitOnboarding={async (input) => {
          await saveOnboarding(input);
          if (!useRoutineStore.getState().error) {
            router.replace('/');
          }
        }}
      />
    </SafeAreaView>
  );
}
