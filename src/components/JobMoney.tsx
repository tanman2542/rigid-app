import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Field, Label, Muted, deleteAction } from '@/components/ui';
import { formatMoney, totalsBy } from '@core/costing.ts';
import { moneyDay, parseMoney } from '@core/validate.ts';
import { localDay } from '@core/time.ts';
import { shortDate } from '@core/jobs.ts';
import type { Expense, Payment } from '@/lib/data';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const CATS = ['materials', 'subcontractor', 'equipment', 'permit', 'fuel', 'other'] as const;
const METHODS = ['check', 'card', 'ach', 'cash', 'other'] as const;

/** Money in and out for one job, with quick add forms. */
export function JobMoney({ jobId, expenses, payments, onChange, tz }: { jobId: string; expenses: Expense[]; payments: Payment[]; onChange: () => void; tz: string }) {
  const [day, setDay] = useState('');
  const [mode, setMode] = useState<'none' | 'expense' | 'payment'>('none');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<string>('materials');
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);

  async function add() {
    const n = parseMoney(amount);
    if (n == null || Number.isNaN(n) || n <= 0) { setErr('Enter an amount over $0.'); return; }
    // The server's own 'today' is UTC, which is tomorrow in Utah every evening, so the app sends the company's day.
    const d = moneyDay(day, localDay(new Date(), tz));
    if (!d.ok) { setErr(d.error); return; }
    const { error } = mode === 'expense'
      ? await supabase.from('job_expenses').insert({ job_id: jobId, amount: n, category: kind, note: note.trim() || null, spent_on: d.value })
      : await supabase.from('job_payments').insert({ job_id: jobId, amount: n, method: kind, note: note.trim() || null, received_on: d.value });
    if (error) { setErr(friendlyError(error)); return; }
    setMode('none'); setAmount(''); setNote(''); setDay(''); setErr(''); onChange();
  }
  function askRemove(table: 'job_expenses' | 'job_payments', id: string, label: string) {
    Alert.alert('Delete this entry?', label, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from(table).delete().eq('id', id);
        if (error) setErr(friendlyError(error)); else onChange();
      } },
    ]);
  }
  const shown = all ? 1000 : 10;
  const inTotal = payments.reduce((a, p) => a + Number(p.amount), 0);
  const outTotal = expenses.reduce((a, e) => a + Number(e.amount), 0);
  const cats = totalsBy(expenses, (e) => e.category);
  const open = (m: 'expense' | 'payment') => { setMode(m); setKind(m === 'expense' ? 'materials' : 'check'); setErr(''); };
  const chips = mode === 'expense' ? CATS : METHODS;

  return (
    <Card>
      <Label>Money in{payments.length ? ` · ${formatMoney(inTotal)}` : ''}</Label>
      {payments.length === 0 ? <Muted>No payments recorded.</Muted> : payments.slice(0, shown).map((p) => (
        <Pressable key={p.id} onLongPress={() => askRemove('job_payments', p.id, `${formatMoney(p.amount)} received ${shortDate(p.received_on, localDay(new Date(), tz))}`)} accessibilityHint="Press and hold to delete" {...deleteAction(() => askRemove('job_payments', p.id, `${formatMoney(p.amount)} received ${shortDate(p.received_on, localDay(new Date(), tz))}`))}>
          <Text>{shortDate(p.received_on, localDay(new Date(), tz))}: {formatMoney(p.amount)}{p.method ? ` (${p.method === 'ach' ? 'ACH' : p.method})` : ''}{p.note ? ` · ${p.note}` : ''}</Text>
        </Pressable>
      ))}
      <View style={{ height: 10 }} />
      <Label>Money out{expenses.length ? ` · ${formatMoney(outTotal)}` : ''}</Label>
      {cats.length > 1 ? <Muted>{cats.map((c) => `${c.key} ${formatMoney(c.total)}`).join(' · ')}</Muted> : null}
      {expenses.length === 0 ? <Muted>No expenses recorded.</Muted> : expenses.slice(0, shown).map((e) => (
        <Pressable key={e.id} onLongPress={() => askRemove('job_expenses', e.id, `${formatMoney(e.amount)} ${e.category} on ${shortDate(e.spent_on, localDay(new Date(), tz))}`)} accessibilityHint="Press and hold to delete" {...deleteAction(() => askRemove('job_expenses', e.id, `${formatMoney(e.amount)} ${e.category} on ${shortDate(e.spent_on, localDay(new Date(), tz))}`))}>
          <Text>{shortDate(e.spent_on, localDay(new Date(), tz))}: {formatMoney(e.amount)} {e.category}{e.note ? ` · ${e.note}` : ''}</Text>
        </Pressable>
      ))}
      {!all && (payments.length > 10 || expenses.length > 10) ? <Pressable onPress={() => setAll(true)} accessibilityRole="button"><Text style={{ color: colors.red, fontWeight: '600', marginTop: 6 }}>Show all entries</Text></Pressable> : null}
      {payments.length + expenses.length > 0 ? <Muted>Press and hold an entry to delete it.</Muted> : null}
      {mode === 'none' ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1 }}><Button title="Add payment" kind="secondary" onPress={() => open('payment')} /></View>
          <View style={{ flex: 1 }}><Button title="Add expense" kind="secondary" onPress={() => open('expense')} /></View>
        </View>
      ) : (
        <View style={{ marginTop: 10 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {chips.map((c) => (
              <Pressable key={c} onPress={() => setKind(c)} accessibilityRole="radio" accessibilityState={{ selected: kind === c }}
                style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: kind === c ? colors.ink : colors.bg }}>
                <Text style={{ color: kind === c ? colors.white : colors.ink }}>{c === 'ach' ? 'ACH' : c}</Text>
              </Pressable>
            ))}
          </View>
          <Field label={mode === 'expense' ? 'Amount spent $' : 'Amount received $'} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <Field label="Date (blank for today)" value={day} onChangeText={setDay} placeholder={localDay(new Date(), tz)} autoCapitalize="none" />
          <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder={mode === 'expense' ? 'Glass from supplier' : 'Deposit'} maxLength={500} />
          <ErrorText>{err}</ErrorText>
          <Button title={mode === 'expense' ? 'Save expense' : 'Save payment'} onPress={add} />
          <Button title="Cancel" kind="secondary" onPress={() => setMode('none')} />
        </View>
      )}
    </Card>
  );
}
