import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getThemePalette, type ThemeMode } from '@/features/shared/theme';

export interface AuthScreenProps {
  themeMode?: ThemeMode;
  isLoading?: boolean;
  error?: string | null;
  infoMessage?: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string) => Promise<void>;
  onContinueOffline: () => void;
  onToggleTheme?: () => void;
}

export function AuthScreen({
  themeMode = 'light',
  isLoading = false,
  error = null,
  infoMessage = null,
  onSignIn,
  onSignUp,
  onContinueOffline,
  onToggleTheme,
}: AuthScreenProps) {
  const palette = getThemePalette(themeMode);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setLocalError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signin') {
      await onSignIn(trimmedEmail, password);
    } else {
      await onSignUp(trimmedEmail, password);
    }
  };

  const displayError = localError ?? error;

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: palette.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topBar}>
          <Text style={[styles.brand, { color: palette.text }]}>DayPilot</Text>
          {onToggleTheme ? (
            <Pressable
              testID="btn-auth-toggle-theme"
              style={[styles.themeChip, { backgroundColor: palette.pillBg }]}
              onPress={onToggleTheme}
            >
              <Text style={[styles.themeChipText, { color: palette.pillText }]}>
                {themeMode === 'dark' ? 'Light' : 'Dark'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={[styles.heading, { color: palette.text }]}>
          {mode === 'signin' ? 'Welcome back' : 'Create your account'}
        </Text>
        <Text style={[styles.subheading, { color: palette.textMuted }]}>
          Sync your schedule across devices, or jump straight in offline.
        </Text>

        <View style={[styles.modeTabs, { backgroundColor: palette.pillBg }]}>
          <Pressable
            testID="tab-auth-signin"
            style={[styles.modeTab, mode === 'signin' && { backgroundColor: palette.card }]}
            onPress={() => setMode('signin')}
          >
            <Text style={[styles.modeTabText, { color: palette.text }]}>Sign In</Text>
          </Pressable>
          <Pressable
            testID="tab-auth-signup"
            style={[styles.modeTab, mode === 'signup' && { backgroundColor: palette.card }]}
            onPress={() => setMode('signup')}
          >
            <Text style={[styles.modeTabText, { color: palette.text }]}>Sign Up</Text>
          </Pressable>
        </View>

        {displayError ? (
          <View
            testID="auth-error-banner"
            style={[styles.banner, { backgroundColor: palette.dangerBg }]}
          >
            <Text style={[styles.bannerText, { color: palette.dangerText }]}>{displayError}</Text>
          </View>
        ) : null}

        {infoMessage ? (
          <View style={[styles.banner, { backgroundColor: palette.flexibleBadgeBg }]}>
            <Text style={[styles.bannerText, { color: palette.text }]}>{infoMessage}</Text>
          </View>
        ) : null}

        <Text style={[styles.label, { color: palette.textMuted }]}>Email</Text>
        <TextInput
          testID="auth-input-email"
          style={[
            styles.input,
            { backgroundColor: palette.card, borderColor: palette.border, color: palette.text },
          ]}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="you@example.com"
          placeholderTextColor={palette.textMuted}
        />

        <Text style={[styles.label, { color: palette.textMuted }]}>Password</Text>
        <TextInput
          testID="auth-input-password"
          style={[
            styles.input,
            { backgroundColor: palette.card, borderColor: palette.border, color: palette.text },
          ]}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="At least 6 characters"
          placeholderTextColor={palette.textMuted}
        />

        <Pressable
          testID="btn-auth-submit"
          style={[styles.primaryButton, { backgroundColor: palette.accent }]}
          onPress={() => void handleSubmit()}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color={palette.accentText} />
          ) : (
            <Text style={[styles.primaryText, { color: palette.accentText }]}>
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </Text>
          )}
        </Pressable>

        <View style={styles.dividerRow}>
          <View style={[styles.dividerLine, { backgroundColor: palette.border }]} />
          <Text style={[styles.dividerText, { color: palette.textMuted }]}>or</Text>
          <View style={[styles.dividerLine, { backgroundColor: palette.border }]} />
        </View>

        <Pressable
          testID="btn-continue-offline"
          style={[styles.offlineButton, { borderColor: palette.border, backgroundColor: palette.card }]}
          onPress={onContinueOffline}
        >
          <Text style={[styles.offlineText, { color: palette.text }]}>
            Continue Offline / Local
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    padding: 24,
    flexGrow: 1,
    justifyContent: 'center',
    gap: 12,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  brand: {
    fontSize: 22,
    fontWeight: '800',
  },
  themeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  themeChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  heading: {
    fontSize: 26,
    fontWeight: '800',
  },
  subheading: {
    fontSize: 14,
    marginBottom: 8,
  },
  modeTabs: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 10,
    marginBottom: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  modeTabText: {
    fontSize: 14,
    fontWeight: '600',
  },
  banner: {
    padding: 12,
    borderRadius: 10,
  },
  bannerText: {
    fontSize: 13,
    fontWeight: '500',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  primaryButton: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryText: {
    fontSize: 15,
    fontWeight: '700',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 6,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  offlineButton: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  offlineText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
