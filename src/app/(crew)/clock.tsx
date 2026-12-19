import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Label, Loading, Muted, Screen } from '@/components/ui';
import { currentWeek, forgotNote, formatHours, formatLocalTime, formatTimer, hoursInPeriod, looksForgotten, shiftHours, todayHours, workedMs } from '@core/time.ts';
import { overtimeHeadsUp } from '@core/payroll.ts';
import { directionsUrl, distanceFeet, formatDistance, isOnSite } from '@core/geo.ts';
import { crewDaySteps, crewJobOrder, defaultJob } from '@core/jobs.ts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/lib/auth';
import { appSettings, crewJobs, myJobNames, myShifts, openShift, type CrewJob, type ShiftRow } from '@/lib/data';
import { askLocationPermission, locationStatus, readLocation, type LocationStatus } from '@/lib/location';
import { addShiftPhoto, photoStore, removePhoto, syncPhotos } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { droppedLines, enqueue, isNetworkError, pendingOpen, uuid } from '@/lib/punchQueue';
import { queueStore, syncPunches } from '@/lib/offline';
import { syncClockOutReminders } from '@/lib/reminders';
import { noteDraft } from '@/lib/noteDraft';
import { colors } from '@/lib/theme';

export default function Clock() {
  const { profile } = useAuth();
  const [jobs, setJobs] = useState<CrewJob[] | null>(null);
  // Name of the open shift's job when Noah closed it mid-shift (it drops off the crew job list).
  const [closedJobName, setClosedJobName] = useState<string | null>(null);
  const [morning, setMorning] = useState<string | null>(null);
  const [shift, setShift] = useState<ShiftRow | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [photos, setPhotos] = useState(0);
  const [summary, setSummary] = useState<string | null>(null);
  const [, tick] = useState(0);
  const [queued, setQueued] = useState(0);
  const [queuedPhotos, setQueuedPhotos] = useState(0);
  const [locStatus, setLocStatus] = useState<LocationStatus>('granted');
  const [today, setToday] = useState<{ tz: string; otAfter: number; done: ShiftRow[] } | null>(null);
  const [lastPhoto, setLastPhoto] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [offlineShift, setOfflineShift] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [autoClose, setAutoClose] = useState(14);
  const [problems, setProblems] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!profile) return;
    const store = queueStore(profile.id);
    const sync = await syncPunches(profile.id).catch(() => null);
    const probKey = `rigid.problems.${profile.id}`;
    if (sync?.dropped.length) {
      const tz = (await AsyncStorage.getItem(`rigid.tz.${profile.id}`).catch(() => null)) ?? 'America/Denver';
      const prev: string[] = JSON.parse((await AsyncStorage.getItem(probKey).catch(() => null)) ?? '[]');
      await AsyncStorage.setItem(probKey, JSON.stringify([...prev, ...droppedLines(sync.dropped, tz)].slice(-10))).catch(() => undefined);
    }
    setProblems(JSON.parse((await AsyncStorage.getItem(probKey).catch(() => null)) ?? '[]'));
    const q = await store.get();
    setQueued(q.length);
    // Photos go after punches, so the shift they belong to is on the server first.
    const ph = await syncPhotos(profile.id).catch(() => null);
    if (ph?.dropped.length) setErr(`${ph.dropped.length} saved photo${ph.dropped.length === 1 ? '' : 's'} could not be sent: ${ph.dropped[0].reason}`);
    setQueuedPhotos((await photoStore(profile.id).get()).length);
    const pending = pendingOpen(q);
    try {
      const [j, s, cfg] = await Promise.all([crewJobs(), openShift(profile.id), appSettings()]);
      setJobs(j); setAutoClose(Number(cfg.auto_close_hours) || 14);
      AsyncStorage.setItem(`rigid.tz.${profile.id}`, cfg.timezone).catch(() => undefined);
      // From a day before the week starts, so a shift crossing midnight into the week counts.
      const weekStart = currentWeek(new Date(), cfg.timezone).start;
      myShifts(profile.id, new Date(weekStart.getTime() - 86_400_000).toISOString())
        .then((rows) => setToday({ tz: cfg.timezone, otAfter: Number(cfg.overtime_weekly_hours) || 40, done: rows.filter((r) => !!r.clock_out_at) }))
        .catch(() => undefined);
      AsyncStorage.setItem(`rigid.jobs.${profile.id}`, JSON.stringify(j)).catch(() => undefined);
      AsyncStorage.getItem(`rigid.morning.${profile.id}`).then(setMorning).catch(() => undefined);
      const open = s ?? (pending ? { id: pending.shift_id, user_id: pending.user_id, job_id: pending.job_id, clock_in_at: pending.at, clock_out_at: null, in_on_site: pending.on_site } as ShiftRow : null);
      setShift(open);
      setOfflineShift(!s && !!pending);
      if (open && !j.some((x) => x.id === open.job_id)) myJobNames().then((ns) => setClosedJobName(ns.find((x) => x.id === open.job_id)?.name ?? null)).catch(() => undefined);
      if (open) setJobId(open.job_id);
      else { const last = await AsyncStorage.getItem(`rigid.lastJob.${profile.id}`).catch(() => null); setJobId((cur) => defaultJob(j, cur, last)); }
    } catch (e) {
      if (isNetworkError(e as Error)) {
        // No signal: show what the phone knows.
        if (pending) { setShift({ id: pending.shift_id, user_id: pending.user_id, job_id: pending.job_id, clock_in_at: pending.at, clock_out_at: null, in_on_site: pending.on_site } as ShiftRow); setOfflineShift(true); }
        // Use the job list saved the last time there was signal, so crew can still clock in.
        let saved: CrewJob[] = [];
        try { saved = JSON.parse((await AsyncStorage.getItem(`rigid.jobs.${profile.id}`)) ?? '[]'); } catch { saved = []; }
        setJobs((cur) => (cur && cur.length ? cur : saved));
        if (!pending) { const last = await AsyncStorage.getItem(`rigid.lastJob.${profile.id}`).catch(() => null); setJobId((cur) => defaultJob(saved, cur, last)); }
        setErr('No signal. Clock in and out still work; they send when you are back online.');
      } else setErr(friendlyError(e));
    }
  }, [profile]);

  useEffect(() => { load(); locationStatus().then(setLocStatus); }, [load]);
  // Re-sync and refresh whenever the app comes back to the front.
  useEffect(() => { const sub = AppState.addEventListener('change', (st) => { if (st === 'active') { load(); locationStatus().then(setLocStatus); } }); return () => sub.remove(); }, [load]);
  useEffect(() => { if (!shift) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [shift]);

  const job = jobs?.find((j) => j.id === jobId) ?? null;
  // Bring back a note typed earlier in this shift, then save it as it's typed.
  useEffect(() => { if (shift?.id) noteDraft.get(shift.id).then((t) => { if (t) setNote((cur) => cur || t); }); }, [shift?.id]);
  useEffect(() => { if (!shift?.id) return; const t = setTimeout(() => noteDraft.set(shift.id, note), 400); return () => clearTimeout(t); }, [note, shift?.id]);
  // Local "still on the clock?" reminders follow the open shift. Works offline too.
  const jobName = jobs?.find((j) => j.id === shift?.job_id)?.name ?? closedJobName ?? 'the job';
  const workedToday = !!today && todayHours(today.done, today.tz) > 0;
  useEffect(() => { syncClockOutReminders(shift ? { clock_in_at: shift.clock_in_at, break_started_at: shift.break_started_at } : null, jobName, autoClose, morning && today ? { at: morning, timeZone: today.tz, workedToday } : null); }, [shift?.id, shift?.clock_in_at, shift?.break_started_at, jobName, autoClose, morning, today?.tz, workedToday]);
  function pickMorning(v: string | null) {
    setMorning(v);
    if (!profile) return;
    const key = `rigid.morning.${profile.id}`;
    (v ? AsyncStorage.setItem(key, v) : AsyncStorage.removeItem(key)).catch(() => undefined);
  }

  async function clockIn() {
    if (!profile || !job) { setErr('Pick a job first.'); return; }
    AsyncStorage.setItem(`rigid.lastJob.${profile.id}`, job.id).catch(() => undefined);
    setErr(''); setBusy(true); setSummary(null);
    const loc = await readLocation();
    let awayReason = '';
    if (loc && job.lat != null && job.lng != null && isOnSite(job, loc) === false) {
      const far = formatDistance(distanceFeet({ lat: job.lat, lng: job.lng }, loc));
      const msg = `Your phone shows you about ${far} from ${job.name}. Clock in anyway? Noah will see it was away from the site.`;
      const why = await new Promise<string | null>((resolve) => Platform.OS === 'ios'
        ? Alert.prompt('Not at the job site?', `${msg} You can say why (optional).`, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
          { text: 'Clock in anyway', onPress: (v?: string) => resolve(v ?? '') },
        ], 'plain-text', '', 'default')
        : Alert.alert('Not at the job site?', msg, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
          { text: 'Clock in anyway', onPress: () => resolve('') },
        ]));
      if (why === null) { setBusy(false); return; }
      awayReason = why.trim().slice(0, 300);
    }
    const id = uuid();
    const at = new Date().toISOString();
    const onSite = isOnSite(job, loc);
    const { data, error } = await supabase.from('shifts').insert({
      id, user_id: profile.id, job_id: job.id,
      in_lat: loc?.lat ?? null, in_lng: loc?.lng ?? null, in_accuracy_m: loc?.accuracy_m ?? null, in_on_site: onSite,
    }).select('*').single().then((r) => r, (e: Error) => ({ data: null, error: { message: e.message } }));
    setBusy(false);
    if (error && isNetworkError(error)) {
      await enqueue(queueStore(profile.id), { kind: 'in', shift_id: id, user_id: profile.id, job_id: job.id, at, loc, on_site: onSite });
      setShift({ id, user_id: profile.id, job_id: job.id, clock_in_at: at, clock_out_at: null, in_on_site: onSite } as ShiftRow);
      setOfflineShift(true); setQueued((n) => n + 1); setPhotos(0); setNote(awayReason ? `Clocked in away from the site: ${awayReason}` : '');
      setErr('No signal. Clock-in saved on your phone and will send when you are back online.');
      return;
    }
    if (error) { setErr(error.message.includes('one_open') ? 'You are already clocked in.' : friendlyError(error)); await load(); return; }
    setShift(data as ShiftRow); setOfflineShift(false); setPhotos(0); setNote(awayReason ? `Clocked in away from the site: ${awayReason}` : '');
  }

  async function clockOut(thenJobId?: string) {
    // Works even if Noah closed the job mid-shift: nobody should get stuck on the clock.
    if (!shift) return;
    // A very long open shift: ask when they really stopped, and put it in the note for Noah.
    let noteText = note;
    if (!thenJobId && looksForgotten(shift) && Platform.OS === 'ios') {
      const stopped = await new Promise<string | null>((resolve) => Alert.prompt(
        'Forgot to clock out?', `You've been clocked in for ${formatHours(workedMs(shift) / 3_600_000)} hours. About when did you stop? Noah will fix the time.`,
        [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(null) }, { text: 'Clock out', onPress: (v?: string) => resolve(v ?? '') }],
        'plain-text', '', 'default'));
      if (stopped === null) return;
      if (stopped.trim()) { noteText = forgotNote(stopped, note); setNote(noteText); }
    }
    if (!thenJobId && workedMs(shift) < 120_000) {
      const go = await new Promise<boolean>((resolve) => Alert.alert('Clock out already?', 'You clocked in less than 2 minutes ago.', [
        { text: 'Stay clocked in', style: 'cancel', onPress: () => resolve(false) }, { text: 'Clock out', onPress: () => resolve(true) }]));
      if (!go) return;
    }
    if (!thenJobId && shift.break_started_at) {
      const go = await new Promise<boolean>((resolve) => Alert.alert('You are on a break', 'Clocking out ends the break too. The break time is unpaid.', [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) }, { text: 'Clock out', onPress: () => resolve(true) }]));
      if (!go) return;
    }
    setErr(''); setBusy(true);
    const loc = await readLocation();
    const at = new Date().toISOString();
    const onSite = job ? isOnSite(job, loc) : null;
    const saveOffline = async () => {
      await enqueue(queueStore(shift.user_id), { kind: 'out', shift_id: shift.id, at, note: noteText.trim() || null, loc, on_site: onSite });
      setQueued((n) => n + 1);
    };
    let done: ShiftRow;
    if (offlineShift) {
      await saveOffline();
      done = { ...shift, clock_out_at: at };
      setErr('Clock-out saved on your phone and will send when you are back online.');
    } else {
      const { data, error } = await supabase.from('shifts').update({
        clock_out_at: at, note: noteText.trim() || null,
        out_lat: loc?.lat ?? null, out_lng: loc?.lng ?? null, out_accuracy_m: loc?.accuracy_m ?? null, out_on_site: onSite,
      }).eq('id', shift.id).select('*').single().then((r) => r, (e: Error) => ({ data: null, error: { message: e.message } }));
      if (error && isNetworkError(error)) {
        await saveOffline();
        done = { ...shift, clock_out_at: at };
        setErr('No signal. Clock-out saved on your phone and will send when you are back online.');
      } else if (error) { setBusy(false); setErr(friendlyError(error)); return; }
      else done = data as ShiftRow;
    }
    setBusy(false); setOfflineShift(false);
    setSummary(`${formatHours(shiftHours(done))} h at ${job?.name ?? jobName}${(done.break_minutes ?? 0) > 0 ? ` after ${done.break_minutes} min unpaid break` : ''}${photos ? `, ${photos} photo${photos === 1 ? '' : 's'}` : ''}. Saved for Noah's report.`);
    noteDraft.clear(shift.id);
    setShift(null); setNote(''); setLastPhoto(null);
    if (thenJobId) { setJobId(thenJobId); }
    load(); // sends anything queued and refreshes
  }

  async function toggleBreak() {
    if (!shift || offlineShift) { setErr('Breaks need signal. Try again when you are back online.'); return; }
    setBusy(true); setErr('');
    const onBreak = !!shift.break_started_at;
    const { data, error } = await supabase.from('shifts').update({ break_started_at: onBreak ? null : new Date().toISOString() })
      .eq('id', shift.id).select('*').single().then((r) => r, (e: Error) => ({ data: null, error: { message: e.message } }));
    setBusy(false);
    if (error) { setErr(isNetworkError(error) ? 'Breaks need signal. Try again when you are back online.' : friendlyError(error)); return; }
    setShift(data as ShiftRow);
  }

  function switchJob() {
    if (!jobs) return;
    Alert.alert('Switch job', 'This clocks you out here. Then pick the new job and clock in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clock out', onPress: () => clockOut() },
    ]);
  }

  async function photo(source: 'camera' | 'library') {
    if (!shift || !profile) return;
    try {
      const res = await addShiftPhoto({ shiftId: shift.id, jobId: shift.job_id, userId: profile.id, source, offline: offlineShift, caption: caption.trim().slice(0, 500) || undefined });
      const r = res.status;
      if (res.path && (r === 'added' || r === 'queued')) { setLastPhoto(res.path); setCaption(''); }
      if (r === 'added') setPhotos((n) => n + 1);
      if (r === 'queued') { setPhotos((n) => n + 1); setQueuedPhotos((n) => n + 1); }
      if (r === 'denied') Alert.alert('Camera is off for this app', 'Turn on Camera or Photos for this app in iPhone Settings to add pictures.', [
        { text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]);
    } catch (e) { setErr(`Photo failed: ${friendlyError(e)}`); }
  }

  function undoPhoto() {
    if (!lastPhoto || !profile) return;
    Alert.alert('Remove the last photo?', 'Noah will not see it.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        try {
          await removePhoto(profile.id, lastPhoto);
          setLastPhoto(null); setPhotos((n) => Math.max(n - 1, 0));
          setQueuedPhotos((await photoStore(profile.id).get()).length);
        } catch (e) { setErr(friendlyError(e)); }
      } },
    ]);
  }

  if (!jobs) return err ? <Screen><ErrorText>{err}</ErrorText><Button title="Try again" onPress={load} /></Screen> : <Loading />;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      {(() => {
        if (!today) return null;
        const all = shift ? [...today.done, shift] : today.done;
        const h = todayHours(all, today.tz);
        const wk = currentWeek(new Date(), today.tz);
        const ot = overtimeHeadsUp(all.reduce((a, s) => a + hoursInPeriod(s, wk), 0), today.otAfter);
        return <>
          {h > 0 ? <Muted style={{ marginBottom: 8 }}>Today so far: {formatHours(h)} h</Muted> : null}
          {ot ? <Text style={{ color: colors.amber, fontWeight: '700', marginBottom: 8 }}>{ot}</Text> : null}
        </>;
      })()}
      {problems.length > 0 && <Card style={{ borderColor: colors.red }}>
        <Text style={{ color: colors.red, fontWeight: '700' }}>Tell Noah so he can fix your hours</Text>
        {problems.map((p) => <Text key={p} style={{ marginTop: 4 }}>{p}</Text>)}
        <Button title="I told Noah" kind="secondary" onPress={() => { setProblems([]); if (profile) AsyncStorage.removeItem(`rigid.problems.${profile.id}`).catch(() => undefined); }} />
      </Card>}
      {queued > 0 && <Card style={{ borderColor: colors.amber }}><Text style={{ color: colors.amber, fontWeight: '700' }}>{queued} punch{queued === 1 ? '' : 'es'} saved on this phone. They send when you have signal. Pull down to retry.</Text></Card>}
      {locStatus !== 'granted' && (
        <Card style={{ borderColor: colors.amber }}>
          <Text style={{ fontWeight: '700' }}>Location is off for this app</Text>
          <Muted>Your punches will show location unknown. It is only read when you clock in or out.</Muted>
          <Button title={locStatus === 'ask' ? 'Turn on location' : Platform.OS === 'web' ? 'Location is blocked in this browser' : 'Open iPhone Settings'} kind="secondary"
            onPress={async () => { if (locStatus === 'ask') { await askLocationPermission(); setLocStatus(await locationStatus()); } else if (Platform.OS !== 'web') Linking.openSettings(); }} />
        </Card>
      )}
      {queuedPhotos > 0 && <Card style={{ borderColor: colors.amber }}><Text style={{ color: colors.amber, fontWeight: '700' }}>{queuedPhotos} photo{queuedPhotos === 1 ? '' : 's'} saved on this phone. They upload when you have signal.</Text></Card>}
      {summary && <Card style={{ borderColor: colors.green }}><Text style={{ color: colors.green, fontWeight: '700' }} accessibilityLiveRegion="polite">Clocked out: {summary}</Text></Card>}
      {shift ? (
        <>
          <Card>
            <Label>On the clock at</Label>
            <Text style={{ fontSize: 20, fontWeight: '800' }}>{job?.name ?? closedJobName ?? 'Job'}</Text>
            {!job && jobs ? <Muted>Noah closed this job. You can still clock out as normal.</Muted> : null}
            <Text style={{ fontSize: 44, fontWeight: '800', marginVertical: 8, fontVariant: ['tabular-nums'] }} accessibilityLabel={`Paid time so far ${formatHours(workedMs(shift) / 3_600_000)} hours`}>
              {formatTimer(workedMs(shift))}
            </Text>
            {shift.break_started_at ? <Text style={{ color: colors.amber, fontWeight: '700', marginBottom: 4 }}>On break since {formatLocalTime(shift.break_started_at, today?.tz ?? 'America/Denver')}</Text> : null}
            {(shift.break_minutes ?? 0) > 0 ? <Muted>Breaks so far: {shift.break_minutes} min (unpaid)</Muted> : null}
            {looksForgotten(shift) ? <Text style={{ color: colors.red, fontWeight: '700', marginBottom: 4 }}>Clocked in over 12 hours. If you forgot to clock out, clock out now and say when you stopped.</Text> : null}
            <Muted>Since {formatLocalTime(shift.clock_in_at, today?.tz ?? 'America/Denver', true)}</Muted>
            {job?.crew_notes ? <Text style={{ marginVertical: 4 }}>From Noah: {job.crew_notes}</Text> : null}
            {job && directionsUrl(job) ? <Pressable onPress={() => Linking.openURL(directionsUrl(job)!)} accessibilityRole="link"><Text style={{ color: colors.red, fontWeight: '700', marginVertical: 4 }}>Directions to the job</Text></Pressable> : null}
            <Muted>{shift.in_on_site === true ? 'Clocked in on site' : shift.in_on_site === false ? 'Clocked in away from the job site' : 'Location unknown'}</Muted>
          </Card>
          <Card>
            <Label>Photos ({photos})</Label>
            <TextInput value={caption} onChangeText={setCaption} placeholder="What's in the next photo? (optional)" maxLength={500} accessibilityLabel="Caption for the next photo"
              style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, fontSize: 15, marginBottom: 8 }} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Button title="Take photo" kind="secondary" onPress={() => photo('camera')} /></View>
              <View style={{ flex: 1 }}><Button title="From library" kind="secondary" onPress={() => photo('library')} /></View>
            </View>
            {lastPhoto ? <Pressable onPress={undoPhoto} accessibilityRole="button"><Text style={{ color: colors.red, fontWeight: '600', marginTop: 6 }}>Remove last photo</Text></Pressable> : null}
            <Label>Note for Noah (optional)</Label>
            <TextInput value={note} onChangeText={setNote} placeholder="What got done, problems, materials needed" multiline maxLength={2000} accessibilityLabel="Note for Noah"
              style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, minHeight: 70, fontSize: 16 }} />
          </Card>
          <ErrorText>{err}</ErrorText>
          <Button title={shift.break_started_at ? 'End break' : 'Start break'} kind="secondary" onPress={toggleBreak} disabled={busy} />
          <Button title="Clock out" kind="danger" onPress={() => clockOut()} busy={busy} />
          <Button title="Switch job" kind="secondary" onPress={switchJob} disabled={busy} />
        </>
      ) : (
        <>
          <Label>Pick your job</Label>
          <Card>
            <Label>How a day works</Label>
            {crewDaySteps().map((line) => <Muted key={line}>{line}</Muted>)}
          </Card>
          {jobs.length === 0 && <Muted>No active jobs yet. Ask Noah to add one.</Muted>}
          {crewJobOrder(jobs).map((j) => (
            <Pressable key={j.id} onPress={() => setJobId(j.id)} accessibilityRole="radio" accessibilityState={{ selected: j.id === jobId }}
              style={{ padding: 14, borderRadius: 12, marginBottom: 8, backgroundColor: colors.white, borderWidth: 2, borderColor: j.id === jobId ? colors.red : colors.line }}>
              <Text style={{ fontSize: 17, fontWeight: '700' }}>{j.name}</Text>
              {j.assigned ? <Text style={{ color: colors.red, fontWeight: '600', fontSize: 13 }}>Noah put you on this job</Text> : null}
              {j.address ? <Muted>{j.address}</Muted> : null}
              {j.id === jobId && j.crew_notes ? <Text style={{ marginTop: 4 }}>From Noah: {j.crew_notes}</Text> : null}
              {j.id === jobId && directionsUrl(j) ? <Pressable onPress={() => Linking.openURL(directionsUrl(j)!)} accessibilityRole="link"><Text style={{ color: colors.red, fontWeight: '700', marginTop: 6 }}>Directions</Text></Pressable> : null}
            </Pressable>
          ))}
          <ErrorText>{err}</ErrorText>
          <Button title="Clock in" onPress={clockIn} busy={busy} disabled={!jobId} />
          <Label>Remind me to clock in (weekdays)</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
            {([null, '06:30', '07:00', '07:30', '08:00'] as const).map((v) => (
              <Pressable key={v ?? 'off'} onPress={() => pickMorning(v)} accessibilityRole="radio" accessibilityState={{ selected: morning === v }}
                style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: morning === v ? colors.red : colors.line, backgroundColor: morning === v ? colors.red : 'transparent' }}>
                <Text style={{ color: morning === v ? '#fff' : colors.ink, fontWeight: '600' }}>{v ? `${Number(v.slice(0, 2)) > 12 ? Number(v.slice(0, 2)) - 12 : Number(v.slice(0, 2))}:${v.slice(3)} AM` : 'Off'}</Text>
              </Pressable>
            ))}
          </View>
          <Muted>Only on this phone. Skipped on days you already clocked in.</Muted>
        </>
      )}
    </ScrollView>
  );
}
