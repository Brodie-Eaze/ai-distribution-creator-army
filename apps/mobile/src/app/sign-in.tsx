import * as Apple from 'expo-apple-authentication';
import * as Device from 'expo-device';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import ReAnimated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import GoogleSignIn from '../components/google-sign-in';
import { config } from '../lib/config';
import { useAction } from '../lib/hooks';
import { landAfterSignIn } from '../lib/land';
import { useSession } from '../lib/session';
import { Banner, Button, colors, Input, Markdown, Sheet, Skeleton, T } from '../ui';

// Slow pink glow behind the logo. Holds still when Reduce Motion is on.
function BrandGlow() {
  const reduce = useReducedMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: 3600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(t, { toValue: 0, duration: 3600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduce, t]);
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.15] });
  const opacity = t.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.95] });
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.glow, !reduce && { opacity, transform: [{ scale }] }]}>
      <Svg width="100%" height="100%" viewBox="0 0 1 1" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="bg" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
            <Stop offset="0" stopColor={colors.pink} stopOpacity="1" />
            <Stop offset="0.4" stopColor={colors.pink} stopOpacity="0.38" />
            <Stop offset="0.7" stopColor="#a855f7" stopOpacity="0.14" />
            <Stop offset="1" stopColor="#000" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="1" height="1" fill="url(#bg)" />
      </Svg>
    </Animated.View>
  );
}

// Same shape as the Instagram, Threads and ChatGPT sign in: brand centred, sign in options pinned to the bottom, email in its own sheet.
export default function SignIn() {
  const { api, signIn, notice } = useSession();
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false), [wait, setWait] = useState(0);
  const [apple, setApple] = useState(false), [message, setMessage] = useState(''), [emailOpen, setEmailOpen] = useState(false);
  const [agreement, setAgreement] = useState(false), [terms, setTerms] = useState('');
  const action = useAction(), legal = useAction();
  const insets = useSafeAreaInsets();
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Apple.isAvailableAsync().then(setApple).catch(() => {});
    Animated.timing(fade, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [fade]);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());
  const apply = () => WebBrowser.openBrowserAsync(config.applyUrl);
  async function showTerms() {
    if (config.agreementUrl) { await WebBrowser.openBrowserAsync(config.agreementUrl); return; }
    setAgreement(true);
    const r = await legal.run(() => api.get<{ text_markdown: string }>('/auth/agreement'));
    if (r) setTerms(r.text_markdown);
  }
  const finish = async (path: string, body: object) => {
    setMessage('');
    await action.run(async () => {
      const r = await api.post<{ session_token: string }>(path, body);
      setEmailOpen(false);
      await landAfterSignIn(api, () => signIn(r.session_token));
    });
  };
  const appleSignIn = async () => {
    try {
      const result = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL, Apple.AppleAuthenticationScope.FULL_NAME] });
      if (!result.identityToken) { setMessage('Apple sign in could not finish. Try again.'); return; }
      const name = result.fullName && Apple.formatFullName(result.fullName);
      await finish('/auth/apple', { identity_token: result.identityToken, ...(name ? { full_name: name } : {}) });
    } catch (e) {
      if ((e as { code?: string }).code !== 'ERR_REQUEST_CANCELED') setMessage('Apple sign in could not finish. Try again.');
    }
  };
  const request = async () => {
    if (!valid || wait || action.busy) return;
    const r = await action.run(() => api.post<{ message: string }>('/auth/magic-link', { email: email.trim() }));
    if (r) { setSent(true); setWait(30); }
  };
  const closeEmail = () => { setEmailOpen(false); setSent(false); setCode(''); action.setError(null); };
  const notCreator = action.error?.code === 'not_a_creator';
  const errorText = notCreator ? 'No creator account uses this email yet.' : action.error?.message;

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <Animated.View style={[styles.brand, { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
        <View style={styles.markWrap}><BrandGlow /><View style={styles.markShadow}><Image source={require('../../assets/icon.png')} accessibilityLabel="AI Distribution" style={styles.mark} /></View></View>
        <T v="caption" muted center style={{ marginTop: 44, letterSpacing: 2.4, fontWeight: '600' }}>AI DISTRIBUTION</T>
        <T center accessibilityRole="header" maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1} style={styles.headline}>Creator Army</T>
        <T v="callout" muted center style={{ marginTop: 12, fontSize: 18, lineHeight: 25 }}>Post. Share your link. Get paid.</T>
      </Animated.View>

      {!!notice && !emailOpen && (
        <ReAnimated.View pointerEvents="none" entering={FadeIn.duration(500).delay(150)} style={[styles.notice, { top: insets.top + 8 }]} accessibilityRole="alert">
          <View style={styles.noticeDot} />
          <T v="small" style={{ fontWeight: '600' }} maxFontSizeMultiplier={1.3}>{notice}</T>
        </ReAnimated.View>
      )}

      <View style={styles.actions}>
        {!!message && !emailOpen && <Banner text={message} />}
        {!!errorText && !emailOpen && <Banner text={errorText} tone="danger" />}
        {apple && (
          <Apple.AppleAuthenticationButton buttonType={Apple.AppleAuthenticationButtonType.CONTINUE} buttonStyle={Apple.AppleAuthenticationButtonStyle.WHITE}
            cornerRadius={28} style={styles.apple} onPress={() => { if (!action.busy) appleSignIn(); }} />
        )}
        <GoogleSignIn busy={action.busy} onToken={(token) => finish('/auth/google', { id_token: token })} onError={setMessage} />
        <Button label="Continue with email" icon="envelope.fill" onPress={() => { action.setError(null); setEmailOpen(true); }} />
        <T v="caption" muted center style={styles.legal}>
          By continuing you agree to the{' '}
          <T v="caption" color={colors.ink} accessibilityRole="link" onPress={showTerms}>Creator agreement</T>.{'\n'}New here?{' '}
          <T v="caption" color={colors.ink} accessibilityRole="link" onPress={apply}>Apply to join</T>
        </T>
      </View>

      <Sheet visible={emailOpen} title={sent ? 'Check your email' : 'Continue with email'} onClose={closeEmail}>
        <View style={{ gap: 12 }}>
          <T muted>{sent ? `We sent a sign in link and a six digit code to ${email.trim()}. Tap the link, or enter the code.` : 'We will email you a sign in link and a code. No password needed.'}</T>
          {!sent ? (
            <Input key="email" autoFocus placeholder="you@example.com" accessibilityLabel="Email" value={email} onChangeText={setEmail} editable={!action.busy}
              textContentType="emailAddress" keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} returnKeyType="send" onSubmitEditing={request} />
          ) : (
            <Input key="code" autoFocus placeholder="Six digit code" accessibilityLabel="Six digit code" value={code} onChangeText={(v) => { const c = v.replace(/\D/g, '').slice(0, 6); setCode(c); if (c.length === 6 && !action.busy) finish('/auth/exchange', { email: email.trim(), code: c, device_label: Device.modelName ?? 'iPhone' }); }}
              textContentType="oneTimeCode" autoComplete="one-time-code" keyboardType="number-pad" style={code ? { fontSize: 22, letterSpacing: 6, textAlign: 'center' } : { textAlign: 'center' }} />
          )}
          {!!errorText && <Banner text={errorText} tone="danger" />}
          {notCreator && <Button variant="ghost" small label="Apply to join" onPress={apply} />}
          {!sent ? (
            <Button label="Send link" variant="primary" busy={action.busy} disabled={!valid} onPress={request} />
          ) : (
            <Button label="Sign in" variant="primary" busy={action.busy} disabled={code.length !== 6}
              onPress={() => finish('/auth/exchange', { email: email.trim(), code, device_label: Device.modelName ?? 'iPhone' })} />
          )}
          {sent && <Button variant="ghost" small label={wait ? `Resend in ${wait}s` : 'Resend'} disabled={!!wait || action.busy} onPress={request} />}
        </View>
      </Sheet>
      <Sheet visible={agreement} title="Creator agreement" onClose={() => setAgreement(false)}>
        {terms ? <Markdown text={terms} /> : legal.error ? <Banner tone="danger" text={legal.error.message} /> : <Skeleton />}
      </Sheet>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  brand: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  markWrap: { width: 128, height: 128, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', left: -136, top: -136, width: 400, height: 400 },
  markShadow: { borderRadius: 30, borderCurve: 'continuous', backgroundColor: '#0a0a0a', shadowColor: colors.pink, shadowOpacity: 0.55, shadowRadius: 32, shadowOffset: { width: 0, height: 8 } },
  mark: { width: 128, height: 128, borderRadius: 30, borderCurve: 'continuous' },
  headline: { marginTop: 6, fontSize: 44, lineHeight: 52, fontWeight: '700', letterSpacing: -1, color: colors.ink },
  notice: { position: 'absolute', top: 8, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: colors.popover, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  noticeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.pink },
  actions: { paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  apple: { width: '100%', height: 56 },
  legal: { marginTop: 8, lineHeight: 18 },
});
