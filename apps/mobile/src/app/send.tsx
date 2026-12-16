import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useDraftSource } from '../components/draft-media';
import { Press } from '../components/glow';
import { PillButton } from '../components/pill';
import { blocked, blockedEach, MAX_FILE, sendBody, sendEach, useSlides, type Slide } from '../lib/draft';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { Plan, PlanPiece } from '../lib/types';
import { Check, Chips, choose, colors, haptic, Icon, LoadError, Screen, SIDE, Segmented, Skeleton, T } from '../ui';

const TOO_BIG = 'Files can be up to 100 MB.';
const canRetry = (s: Slide) => s.state === 'failed' && !!s.uri && s.error !== TOO_BIG;

export default function Send() {
  const { item, platform, pick } = useLocalSearchParams<{ item?: string; platform?: string; pick?: string }>();
  const navigation = useNavigation();
  // iOS drops a library that is asked for while this sheet is still sliding up.
  const [up, setUp] = useState(false);
  useEffect(() => navigation.addListener('transitionEnd' as never, () => setUp(true)), [navigation]);
  const plan = useApi<Plan>('/plan');
  const piece = useApi<PlanPiece>(item ? `/plan/${item}` : null);
  const ready = plan.data && (!item || piece.data);
  return (
    <Screen edges={['bottom']}>
      <LoadError error={ready ? null : plan.error ?? piece.error} updatedAt={plan.updatedAt} onRetry={() => { void plan.refresh(); void piece.refresh(); }} />
      {!ready ? !plan.error && <Skeleton hero lines={4} /> : !plan.data!.ready ? (
        <View style={{ gap: 18, marginTop: 24 }}>
          <T style={styles.big}>Finish setup first</T>
          <PillButton label="Finish setup" onPress={() => { router.back(); router.push('/home'); }} />
        </View>
      ) : <Form key={item ?? 'own'} plan={plan.data!} piece={piece.data} start={platform} open={up && pick === '1'} />}
    </Screen>
  );
}

function Form({ plan, piece, start, open }: { plan: Plan; piece?: PlanPiece; start?: string; open?: boolean }) {
  const { api } = useSession();
  const { slides, up } = useSlides(api);
  // The last version is kept until something is changed: its files are already with the team.
  const [kept, setKept] = useState<Slide[]>(() => (piece?.files ?? []).map((f) => ({ key: f.name, kind: f.kind, name: f.name, state: 'done' })));
  const [caption, setCaption] = useState(piece?.submitted ?? '');
  const [note, setNote] = useState('');
  const [noting, setNoting] = useState(false);
  const [to, setTo] = useState(plan.platforms.find((p) => p.id === start)?.id ?? plan.platforms[0].id);
  const [changes] = useState(piece?.changes ?? []);
  const [ticked, setTicked] = useState<boolean[]>([]);
  const [apart, setApart] = useState(false);
  const [on, setOn] = useState<string | null>(null);
  const [sent, setSent] = useState<{ n: number; id?: string } | null>(null);
  const [part, setPart] = useState('');
  const act = useAction();
  const source = useDraftSource();
  const window = useWindowDimensions(), width = window.width - SIDE * 2, tall = Math.min(width * 1.25, window.height * 0.42);
  const all = slides.length || !kept.length ? slides : kept;
  // A batch that has partly gone stays a batch, even when one post is left.
  const each = !piece && apart && (all.length > 1 || !!part);
  const cur = all.find((s) => s.key === on) ?? all[0], at = cur ? all.indexOf(cur) : -1;
  // First touch hands the last version's files to the uploader, so order, removal and sending have one list.
  const take = () => { if (kept.length) { up.add(kept); setKept([]); } };
  const why = each ? blockedEach(all) : blocked(all, caption, changes, ticked);
  const again = slides.filter(canRetry);

  usePreventRemove(!sent && (slides.some((s) => s.uri) || caption !== (piece?.submitted ?? '')), ({ repeat }) => {
    Alert.alert('Leave without sending?', undefined, [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => { setCaption(piece?.submitted ?? ''); up.clear(); repeat(); } },
    ]);
  });

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, orderedSelection: true, selectionLimit: plan.most - all.length, quality: 0.9,
      // HEIC photos and HEVC videos come out as JPEG and H.264, which the team can open anywhere.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (r.canceled) return;
    take();
    up.add(r.assets.slice(0, plan.most - all.length).map((a, i) => {
      const kind = a.type === 'video' ? 'video' as const : 'image' as const, big = (a.fileSize ?? 0) > MAX_FILE;
      return { key: `${Date.now()}-${i}`, kind, uri: a.uri, type: a.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/jpeg'), label: a.fileName ?? (kind === 'video' ? 'video.mp4' : 'photo.jpg'), state: big ? 'failed' as const : 'waiting' as const, error: big ? TOO_BIG : undefined };
    }));
  };
  // Upload opens the library on the same tap, the way creators already post.
  const asked = useRef(false);
  useEffect(() => { if (open && !asked.current) { asked.current = true; void pick(); } });

  const menu = (s: Slide, i: number) => {
    const acts = [
      canRetry(s) && (['Try again', () => up.retry(s.key)] as const),
      i > 0 && !each && (['Move left', () => { take(); up.move(s.key, i - 1); }] as const),
      i < all.length - 1 && !each && (['Move right', () => { take(); up.move(s.key, i + 1); }] as const),
      ['Remove', () => { take(); up.remove(s.key); }] as const,
    ].filter((x) => !!x);
    choose(s.error ?? `${i + 1} of ${all.length}`, acts.map(([l]) => l), (n) => acts[n][1]());
  };
  // Words already written go to the first post, so switching never loses them.
  const split = (v: 'one' | 'each') => {
    if (v === 'each' && caption && !all[0].caption) up.write(all[0].key, { caption });
    if (v === 'one' && !caption) setCaption(all.find((s) => s.caption)?.caption ?? '');
    setApart(v === 'each');
  };
  // Files the server no longer has are marked to go up again.
  const post = async (body: object) => {
    try { return await api.post<{ id: string }>('/plan/send', body); }
    catch (e) { const files = (e as { files?: string[] }).files; if (files) { take(); up.lost(files); } throw e; }
  };
  const send = async () => {
    if (each) {
      const total = all.length;
      await act.run(async () => {
        const ok = await sendEach(all, (s) => post(sendBody([s], { platform: to, caption: s.caption!, note, changes: [] })), up.sent, (key, unsent) => up.write(key, { unsent }));
        if (ok === total) { haptic.success(); setSent({ n: ok }); }
        else { haptic.error(); setPart(ok ? `${ok} sent. ${total - ok} not sent.` : 'Not sent.'); }
      });
      return;
    }
    const r = await act.run(() => post(sendBody(all, { item: piece?.id, platform: to, caption, note, changes })));
    if (r) { haptic.success(); setSent({ n: 1, id: r.id }); }
  };

  if (sent) return (
    <View style={styles.done}>
      <Stack.Screen options={{ title: '', headerLeft: undefined }} />
      <View style={styles.tick}><Icon name="checkmark" size={24} color="#0a0a0a" /></View>
      <T accessibilityRole="header" style={styles.big}>{sent.n > 1 ? `${sent.n} posts sent` : 'Sent for approval'}</T>
      <PillButton style={{ marginTop: 16, alignSelf: 'stretch' }} label="Done" onPress={() => { router.back(); if (!piece) router.navigate('/upload'); }} />
    </View>
  );
  const words = each ? cur?.caption ?? '' : caption;
  const write = (v: string) => { if (each && cur) up.write(cur.key, { caption: v, unsent: undefined }); else setCaption(v); };
  return (
    <>
      {!!piece && <T style={styles.for}>{piece.title}</T>}
      <View style={[styles.frame, { height: tall }]}>
        {!cur ? (
          <Press accessibilityRole="button" accessibilityLabel="Add videos or photos" onPress={() => void pick()} style={[styles.empty, { width, height: tall }]}>
            <View style={styles.tick}><Icon name="plus" size={24} color="#0a0a0a" /></View>
            <T center style={styles.for}>Videos or photos</T>
          </Press>
        ) : (
          <>
            {cur.kind === 'image' ? <Image accessibilityLabel={`Photo ${at + 1} of ${all.length}`} source={cur.uri ? { uri: cur.uri } : source(cur.name!)} resizeMode="contain" style={StyleSheet.absoluteFill} />
              : <View accessible accessibilityLabel={`Video ${at + 1} of ${all.length}`} style={styles.video}><Icon name="play.fill" size={26} color={colors.ink} /><T v="small" muted numberOfLines={1}>{cur.label ?? 'Video'}</T></View>}
            {cur.state !== 'done' && (
              <View style={styles.veil}>
                <T center accessibilityLiveRegion="polite">{cur.state === 'failed' ? cur.error : cur.state === 'waiting' ? 'Waiting' : `${Math.round((cur.part ?? 0) * 100)}%`}</T>
                {cur.state === 'going' && <View style={styles.track}><View style={[styles.fill, { width: `${Math.round((cur.part ?? 0) * 100)}%` }]} /></View>}
              </View>
            )}
            {all.length > 1 && <View style={styles.count}><T v="small">{`${at + 1} of ${all.length}`}</T></View>}
            <View style={styles.corner}>
              <Press accessibilityRole="button" accessibilityLabel={`Change ${cur.kind === 'video' ? 'video' : 'photo'} ${at + 1}`} onPress={() => menu(cur, at)} style={styles.more}><Icon name="ellipsis" size={18} color={colors.ink} /></Press>
            </View>
          </>
        )}
      </View>
      {all.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -SIDE, marginTop: 12 }} contentContainerStyle={{ gap: 8, paddingHorizontal: SIDE }}>
          {all.map((s, i) => (
            <Press key={s.key} accessibilityRole="button" accessibilityState={{ selected: s === cur }} accessibilityLabel={`${s.kind === 'video' ? 'Video' : 'Photo'} ${i + 1} of ${all.length}. ${s.state === 'done' ? (s.unsent ?? (each && !s.caption?.trim() ? 'Needs a caption' : 'Ready')) : s.state === 'failed' ? s.error : 'Going up'}`} onPress={() => { haptic.select(); setOn(s.key); }} style={[styles.thumb, s === cur && styles.at, (s.state === 'failed' || !!s.unsent) && styles.bad]}>
              {s.kind === 'image' ? <Image source={s.uri ? { uri: s.uri } : source(s.name!)} resizeMode="cover" style={[StyleSheet.absoluteFill, s.state !== 'done' && { opacity: 0.4 }]} /> : <Icon name="play.fill" size={16} color={colors.ink} />}
              {each && !!s.caption?.trim() && !s.unsent && <View style={styles.dot}><Icon name="checkmark" size={9} color="#0a0a0a" /></View>}
            </Press>
          ))}
          {all.length < plan.most && <Press accessibilityRole="button" accessibilityLabel="Add more" onPress={() => void pick()} style={styles.thumb}><Icon name="plus" size={20} color={colors.ink} /></Press>}
        </ScrollView>
      )}
      <View style={styles.panel}>
        {!piece && all.length > 1 && !part && <Segmented options={[{ key: 'one', label: 'One post' }, { key: 'each', label: `${all.length} posts` }]} value={apart ? 'each' : 'one'} onChange={split} />}
        {!piece && <Chips label="Where it will be posted" options={plan.platforms.map((p) => ({ key: p.id, label: p.name }))} value={to} onChange={setTo} />}
        {changes.map((c, i) => <Check key={i} label={c} value={!!ticked[i]} onChange={(v) => setTicked((x) => { const n = [...x]; n[i] = v; return n; })} />)}
        <TextInput accessibilityLabel={each ? `Caption for post ${at + 1}` : 'Caption'} placeholder={each ? `Caption for post ${at + 1}` : 'Caption'} placeholderTextColor={colors.muted} selectionColor={colors.accent} value={words} onChangeText={write} multiline maxLength={2200} textAlignVertical="top" style={styles.words} />
        {noting ? <TextInput accessibilityLabel="Note to the team" placeholder="Note to the team" placeholderTextColor={colors.muted} selectionColor={colors.accent} value={note} onChangeText={setNote} autoFocus multiline maxLength={1000} textAlignVertical="top" style={[styles.words, styles.note]} />
          : <Press accessibilityRole="button" onPress={() => setNoting(true)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><T muted>Add a note</T></Press>}
      </View>
      {!!(part || act.error) && <T color={colors.danger} accessibilityRole="alert" style={{ marginTop: 14 }}>{[part, part ? cur?.unsent ?? all.find((s) => s.unsent)?.unsent : act.error?.message].filter(Boolean).join(' ')}</T>}
      {again.length ? <PillButton style={{ marginTop: 18 }} label={again.length > 1 ? `Try ${again.length} files again` : 'Try that file again'} onPress={() => again.forEach((s) => up.retry(s.key))} />
        : <PillButton style={{ marginTop: 18 }} label={act.busy ? 'Sending' : why || (each && all.length > 1 ? `Send ${all.length} for approval` : 'Send for approval')} disabled={!!why || act.busy} onPress={() => void send()} />}
    </>
  );
}

const styles = StyleSheet.create({
  big: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  for: { fontSize: 15, lineHeight: 20, fontWeight: '500', marginBottom: 12 },
  done: { marginTop: 96, gap: 18, alignItems: 'center' },
  tick: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  frame: { borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.charcoal },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 18 },
  video: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  veil: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: 'rgba(0,0,0,0.62)' },
  track: { width: 160, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.pink },
  count: { position: 'absolute', left: 14, top: 14, height: 28, paddingHorizontal: 11, borderRadius: 14, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.62)' },
  corner: { position: 'absolute', right: 10, top: 6 },
  more: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.62)' },
  thumb: { width: 52, height: 65, borderRadius: 10, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.charcoalUp },
  at: { borderWidth: 2, borderColor: '#fff' },
  bad: { borderWidth: 2, borderColor: colors.danger },
  dot: { position: 'absolute', right: 5, bottom: 5, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  panel: { marginTop: 16, padding: 14, gap: 4, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.charcoal },
  words: { minHeight: 84, paddingTop: 10, fontSize: 15, lineHeight: 21, color: colors.ink },
  note: { minHeight: 60, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' },
});
