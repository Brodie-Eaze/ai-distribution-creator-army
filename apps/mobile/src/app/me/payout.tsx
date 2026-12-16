import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { StepUpSheet } from '../../components/stepup';
import { useApi } from '../../lib/hooks';
import { useSession } from '../../lib/session';
import type { Me } from '../../lib/types';
import { Button, Field, LoadError, Screen, Segmented, Skeleton, space, T, useToast } from '../../ui';

// Bank details are write only: typed here, sent once, cleared from state, never cached or shown again.
export default function PayoutDetails() {
  const { api } = useSession();
  const toast = useToast();
  const me = useApi<Me>('/me');
  const { next } = useLocalSearchParams<{ next?: string }>();
  const saved = useRef(false);
  // Saved: back to the page that opened this. From Request payout, that sheet opens again with the details in place.
  const leave = () => { if (next === 'request') router.replace('/payout-request'); else if (router.canGoBack()) router.back(); };
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<'bank' | 'other'>('bank');
  const [name, setName] = useState('');
  const [bsb, setBsb] = useState('');
  const [acct, setAcct] = useState('');
  const [other, setOther] = useState('');
  const clear = () => {
    setName('');
    setBsb('');
    setAcct('');
    setOther('');
  };
  const filled = method === 'bank' ? !!name.trim() && /^\d{3}-?\d{3}$/.test(bsb) && /^\d{5,10}$/.test(acct) : !!other.trim();
  const m = me.data;
  const secure = { autoCorrect: false, autoComplete: 'off' as const, importantForAutofill: 'no' as const, spellCheck: false };

  return (
    <Screen edges={[]} covered={open}>
      <LoadError error={me.error} updatedAt={me.updatedAt} onRetry={me.reload} />
      {!m ? (
        <Skeleton lines={3} />
      ) : (
        <>
          <T v="h2">{m.payout_details.on_file ? m.payout_details.label : 'Nothing on file yet'}</T>
          <T muted style={{ marginTop: space.xs }}>Changing these needs a code we email you. The full details are never shown again in the app.</T>
          <Button style={{ marginTop: space.lg }} variant="primary" label={m.payout_details.on_file ? 'Replace' : 'Add'} onPress={() => setOpen(true)} />
        </>
      )}
      <StepUpSheet
        visible={open}
        purpose="payout_details"
        title="Payout details"
        action="Save payout details"
        ready={filled}
        onClose={() => {
          clear();
          setOpen(false);
          if (saved.current) leave();
          else me.refresh();
        }}
        onCode={async (code) => {
          const body =
            method === 'bank'
              ? { step_up_code: code, account_name: name.trim(), bsb: bsb.trim(), account_number: acct.trim() }
              : { step_up_code: code, other: other.trim() };
          await api.put('/payout-details', body);
          clear();
          toast('Payout details saved');
          saved.current = true;
        }}
      >
        <Segmented options={[{ key: 'bank', label: 'Bank account' }, { key: 'other', label: 'Other method' }]} value={method} onChange={setMethod} />
        {method === 'bank' ? (
          <View>
            <Field label="Account name" value={name} onChangeText={setName} {...secure} />
            <Field label="BSB" value={bsb} onChangeText={(v) => setBsb(v.replace(/[^\d-]/g, '').slice(0, 7))} keyboardType="number-pad" secureTextEntry {...secure} />
            <Field label="Account number" value={acct} onChangeText={(v) => setAcct(v.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" secureTextEntry {...secure} />
          </View>
        ) : (
          <Field label="How should we pay you?" value={other} onChangeText={setOther} multiline {...secure} />
        )}
      </StepUpSheet>
    </Screen>
  );
}
