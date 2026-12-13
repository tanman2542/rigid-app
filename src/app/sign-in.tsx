import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, ErrorText, Field, Muted, Screen } from '@/components/ui';
import { cooldownLeft, isEmail, signInCode, signInEmail, unknownEmailMessage } from '@core/validate.ts';
import { supabase } from '@/lib/supabase';
import { variant } from '@/lib/env';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const wait = cooldownLeft(sentAt, now);
  useEffect(() => {
    if (!sent || wait === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sent, wait]);

  async function sendCode() {
    setErr('');
    const addr = signInEmail(email);
    if (!isEmail(addr)) { setErr('Enter a valid email.'); return; }
    setBusy(true);
    // Only people Noah has invited can sign in (no self sign-up).
    const { error } = await supabase.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) setErr(error.message.includes('not found') || error.message.includes('Signups') ? unknownEmailMessage(variant) : friendlyError(error));
    else { setSent(true); setSentAt(Date.now()); setNow(Date.now()); }
  }

  async function passwordSignIn() {
    setErr('');
    const addr = signInEmail(email);
    if (!isEmail(addr)) { setErr('Enter a valid email.'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: addr, password });
    setBusy(false);
    if (error) setErr('Email or password is wrong.');
    else router.replace('/');
  }

  async function verify() {
    setErr('');
    setBusy(true);
    const addr = signInEmail(email);
    const token = signInCode(code);
    const { error } = await supabase.auth.verifyOtp({ email: addr, token, type: 'email' });
    setBusy(false);
    if (error) setErr('That code did not work. Check it or send a new one.');
    else router.replace('/');
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Screen style={{ justifyContent: 'center' }}>
        <Image source={require('../../assets/logo.png')} style={{ width: 220, height: 110, alignSelf: 'center', marginBottom: 24 }} resizeMode="contain" accessibilityLabel="RIGID Steel and Glass" />
        <Muted>{variant === 'owner' ? 'Owner sign in' : 'Crew sign in'}</Muted>
        {usePassword ? (
          <>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" textContentType="username" />
            <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" onSubmitEditing={passwordSignIn} />
            <ErrorText>{err}</ErrorText>
            <Button title="Sign in" onPress={passwordSignIn} busy={busy} disabled={!password} />
            <Button title="Use an email code instead" kind="secondary" onPress={() => { setUsePassword(false); setErr(''); }} />
          </>
        ) : !sent ? (
          <>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" placeholder="you@example.com" onSubmitEditing={sendCode} returnKeyType="send" />
            <ErrorText>{err}</ErrorText>
            <Button title="Email me a code" onPress={sendCode} busy={busy} />
            <Button title="Sign in with a password" kind="secondary" onPress={() => { setUsePassword(true); setErr(''); }} />
          </>
        ) : (
          <>
            <Muted>We sent a code to {signInEmail(email)}.</Muted>
            <Field label="Code" value={code} onChangeText={(t) => setCode(signInCode(t))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={8} onSubmitEditing={verify} />
            <ErrorText>{err}</ErrorText>
            <Button title="Sign in" onPress={verify} busy={busy} disabled={signInCode(code).length < 6} />
            <Button title={wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'} kind="secondary" disabled={wait > 0} busy={busy} onPress={sendCode} />
            <Button title="Use a different email" kind="secondary" onPress={() => { setSent(false); setCode(''); }} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
