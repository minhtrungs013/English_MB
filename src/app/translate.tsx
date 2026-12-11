import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, BackBar, Button, Card, Chip, EmptyState, Icon, IconButton, IconTile, Input, T } from '../components/ui';
import { api, type TranslateCard, type TranslateLevel, type TranslateResult, type TranslateTopic } from '../lib/api';
import { speak } from '../lib/speech';
import { errMsg, useStore, useTheme } from '../state/store';
import { MicButton } from '../components/mic';
import { AiChecking } from '../components/ai-checking';
import { Reveal } from '../components/reveal';
import { capFirst } from '../lib/practice';
import { TRANSLATE_TOPIC_GROUPS } from '../lib/translate';

const LEVELS: [TranslateLevel, string][] = [['easy', 'A1–A2'], ['mid', 'B1'], ['hard', 'B2+']];
/** Words (and sentences) in a round. */
const ROUND = 10;
/** The topic and level picked last (while the app is open). */
let lastPick: { topic: TranslateTopic; level: TranslateLevel } = { topic: 'it', level: 'mid' };

const MISTAKE_LABEL: Record<string, string> = {
  tense: 'Tense', agreement: 'Subject–verb', article: 'Article', preposition: 'Preposition', 'word-form': 'Word form',
  'word-meaning': 'Meaning', collocation: 'Collocation', 'word-order': 'Word order', spelling: 'Spelling', punctuation: 'Punctuation', other: 'Other'
};

/** What happened to one sentence: right / wrong, or skipped. */
type Mark = boolean | null;

/** Practice → Translate: a Vietnamese sentence; write it in English and it's checked. */
export default function Translate() {
  const { data, actions } = useStore();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [pick, setPick] = useState(lastPick);
  const [started, setStarted] = useState(false);
  /** random: the app picks my words (weak ones first) · choose: I pick them. */
  const [how, setHow] = useState<'random' | 'choose'>('random');
  const [chosen, setChosen] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [weak, setWeak] = useState<Set<string>>(new Set());
  /** Words that got no sentence this round (AI unavailable). */
  const [missing, setMissing] = useState<string[]>([]);
  const [round, setRound] = useState<TranslateCard[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [i, setI] = useState(0);
  const [text, setTextRaw] = useState('');
  const setText = (v: string) => setTextRaw(capFirst(v));
  const [busy, setBusy] = useState(false);
  /** Waiting for the check (shown as "AI is checking…"). */
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<TranslateResult | null>(null);
  const [shown, setShown] = useState<{ en: string; accept: string[] } | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [quota, setQuota] = useState<{ used: number; limit: number } | null>(null);
  const [hints, setHints] = useState<string[]>([]);
  /** The "wrong sentence" form: null closed, else the note. */
  const [report, setReport] = useState<string | null>(null);
  const [reported, setReported] = useState(false);
  /** Getting another sentence for the word. */
  const [swapping, setSwapping] = useState(false);
  const input = useRef<TextInput>(null);
  const scroll = useRef<ScrollView>(null);
  const c = round?.[i];
  const done = !!round && round.length > 0 && i >= round.length;
  const left = quota ? Math.max(0, quota.limit - quota.used) : null;

  useEffect(() => { api.translateStatus().then((s) => setQuota(s.quota)).catch(() => setQuota(null)); }, []);
  useEffect(() => { api.practiceStats().then((st) => setWeak(new Set(st.weak.map((x) => x.wordId)))).catch(() => undefined); }, []);
  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    const all = q ? data.words.filter((w) => w.word.toLowerCase().includes(q) || (w.vi ?? '').toLowerCase().includes(q)) : data.words;
    // Weak words first, then A–Z.
    return [...all].sort((x, y) => Number(weak.has(y.id)) - Number(weak.has(x.id)) || x.word.localeCompare(y.word));
  }, [data.words, find, weak]);
  const weakCount = data.words.filter((w) => weak.has(w.id)).length;
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= ROUND ? c : [...c, id]));

  const start = () => {
    lastPick = pick;
    setStarted(true); setRound(null); setLoadErr(''); setMissing([]); setI(0); setMarks([]); reset();
    api.translateRound(pick.topic, pick.level, how === 'choose' ? chosen : []).then((r) => { setRound(r.items); setMissing(r.missing); })
      .catch((e) => { setLoadErr(errMsg(e)); setRound([]); });
  };
  const reset = () => { setText(''); setRes(null); setShown(null); setErr(''); setHints([]); setReport(null); setReported(false); };
  const next = () => { setI((x) => x + 1); reset(); scroll.current?.scrollTo({ y: 0, animated: false }); };
  const skip = () => { setMarks((m) => [...m, null]); next(); };

  const check = async () => {
    if (!c || busy) return;
    const s = text.trim();
    if (s.split(/\s+/).length < 3) { setErr('Please write the whole sentence.'); return; }
    setBusy(true); setChecking(true); setErr('');
    try {
      const r = await api.translateCheck(c.id, s, hints.length);
      setRes(r); setQuota(r.quota);
      if (r.how !== 'self') setMarks((m) => [...m, r.ok]);
      scroll.current?.scrollTo({ y: 0, animated: true });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); setChecking(false); }
  };
  const giveUp = async () => {
    if (!c || busy) return;
    setBusy(true); setErr('');
    try { setShown(await api.translateReveal(c.id)); setMarks((m) => [...m, false]); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const selfMark = (ok: boolean) => {
    if (!c) return;
    setMarks((m) => [...m, ok]);
    api.translateSelf(c.id, ok).catch(() => undefined);
    next();
  };
  const hint = async () => {
    if (!c || busy || hints.length >= 2) return;
    try { const h = await api.translateHint(c.id, (hints.length + 1) as 1 | 2); setHints((x) => [...x, h.text]); } catch (e) { setErr(errMsg(e)); }
  };
  /** Another sentence for this word (same topic and level) in place of this one: one I haven't done, or a new one by AI. */
  const newSentence = async () => {
    if (!c) return;
    setSwapping(true);
    try {
      const r = await api.translateRound(pick.topic, pick.level, [c.wordId]);
      const x = r.items[0];
      if (!x) { actions.showToast('No new sentence for “' + (c.words[0]?.word ?? '') + '” right now — write this one again.', 'bad'); return; }
      setRound((rs) => rs && rs.map((y, k) => (k === i ? x : y)));
      // The new sentence takes this one's place in the round's score (the wrong answer is still kept for Words to fix).
      setMarks((m) => m.slice(0, -1));
      setText(''); setRes(null); setShown(null); setErr(''); setHints([]); setReport(null); setReported(false);
      scroll.current?.scrollTo({ y: 0, animated: true });
    } catch (ex) {
      actions.showToast(errMsg(ex), 'bad');
    } finally { setSwapping(false); }
  };
  /** "Try again": write this sentence again, or another sentence for the word? */
  const tryAgain = () => Alert.alert('Try again', 'Write this sentence again, or practise “' + (c?.words[0]?.word ?? '') + '” with a new sentence?', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Write it again', onPress: retry },
    { text: 'New sentence', onPress: () => { void newSentence(); } }
  ]);
  // Trying again replaces this sentence's mark.
  const retry = () => { setMarks((m) => m.slice(0, -1)); setRes(null); setErr(''); setTimeout(() => input.current?.focus(), 50); };
  const sendReport = async () => {
    if (!c || report === null) return;
    try {
      const r = await api.translateReport(c.id, report.trim());
      setReport(null); setReported(true);
      actions.showToast(r.hidden ? 'Thanks — this sentence is hidden until an admin checks it.' : 'Thanks — an admin will check this sentence.');
      if (r.hidden && !res && !shown) skip();
    } catch (e) { actions.showToast(errMsg(e), 'bad'); }
  };

  const tone = (score: number) => (score >= 9 ? { bg: t.successSoft, fg: t.success } : score >= 7 ? { bg: t.warningSoft, fg: t.warning } : { bg: t.dangerSoft, fg: t.danger });
  const inputStyle = { borderWidth: 1, borderColor: t.border, borderRadius: 12, padding: 12, fontSize: 16, color: t.text, backgroundColor: t.surface } as const;
  const answer = res ?? (shown ? { en: shown.en, accept: shown.accept } : null);
  const right = marks.filter((m) => m === true).length, answered = marks.filter((m) => m !== null).length;

  let body;
  if (!data.words.length) {
    body = <EmptyState icon="book" title="No words yet" text="Translate goes over the words in My Vocabulary. Save some words first, then come back." />;
  } else if (!started) {
    body = (
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 8 }}>
          <T size={14} weight="bold">Topic</T>
          {TRANSLATE_TOPIC_GROUPS.map((g) => (
            <View key={g.title} style={{ gap: 5 }}>
              <T size={11.5} weight="bold" tone="muted" style={{ letterSpacing: 0.5 }}>{g.title.toUpperCase()}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {g.topics.map(([id, label]) => <Chip key={id} label={label} on={pick.topic === id} onPress={() => setPick({ ...pick, topic: id })} />)}
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: 8 }}>
          <T size={14} weight="bold">Level</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {LEVELS.map(([id, label]) => <Chip key={id} label={label} soft on={pick.level === id} onPress={() => setPick({ ...pick, level: id })} />)}
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <T size={14} weight="bold">Words to practise</T>
          <Option on={how === 'random'} icon="sparkle" tone="amber" title="Pick for me" onPress={() => setHow('random')}
            text={'Up to ' + ROUND + ' of your words: about 6 you still get wrong, the rest ones you haven’t practised lately.'}
            meta={(weakCount ? weakCount + ' word' + (weakCount === 1 ? '' : 's') + ' to fix' : 'No words to fix — nice!') + ' · ' + data.words.length + ' saved'} />
          <Option on={how === 'choose'} icon="listcheck" tone="blue" title="Choose my words" onPress={() => setHow('choose')}
            text={'Pick up to ' + ROUND + ' words or phrases from My Vocabulary. Each gets one sentence.'}
            meta={chosen.length ? chosen.length + ' of ' + ROUND + ' chosen' : 'None chosen yet'} />
        </View>
        {how === 'choose' ? (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}><Input value={find} onChangeText={setFind} placeholder="Search your words" leftIcon="search" clearable accessibilityLabel="Search your words" /></View>
              <T size={13} tone={chosen.length >= ROUND ? 'danger' : 'muted'}>{chosen.length}/{ROUND}</T>
            </View>
            <View style={{ borderWidth: 1, borderColor: t.border, borderRadius: 12, overflow: 'hidden' }}>
              {list.slice(0, 200).map((w, k) => {
                const on = chosen.includes(w.id);
                const off = !on && chosen.length >= ROUND;
                return (
                  <Pressable key={w.id} onPress={() => toggle(w.id)} disabled={off} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: off }}
                    accessibilityLabel={w.word + (w.vi ? ', ' + w.vi : '') + (weak.has(w.id) ? ', to fix' : '')}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderTopWidth: k ? 1 : 0, borderTopColor: t.border, backgroundColor: on ? t.primarySoft : 'transparent', opacity: off ? 0.5 : 1 }}>
                    <Icon name={on ? 'checkc' : 'plus'} size={18} color={on ? t.primary : t.faint} />
                    <View style={{ flex: 1 }}>
                      <T size={15} weight="bold">{w.word}</T>
                      {w.vi ? <T size={13} tone="muted" numberOfLines={1}>{w.vi}</T> : null}
                    </View>
                    {weak.has(w.id) ? <Badge label="to fix" bg={t.warningSoft} fg={t.warning} /> : null}
                  </Pressable>
                );
              })}
              {!list.length ? <T size={14} tone="muted" style={{ padding: 12 }}>No words match.</T> : null}
            </View>
          </View>
        ) : null}
        {left !== null ? <T size={13} tone="muted">{left} AI check{left === 1 ? '' : 's'} left today · a known answer is checked for free</T> : null}
        <Button title={how === 'choose' ? 'Start with ' + chosen.length + ' word' + (chosen.length === 1 ? '' : 's') : 'Start'} icon="right" onPress={start} disabled={how === 'choose' && !chosen.length} block />
      </Card>
    );
  } else if (!round) {
    body = <Card style={{ alignItems: 'center', paddingVertical: 40, gap: 6 }}><T tone="muted" center>Getting your sentences ready…</T><T size={13} tone="muted" center>When AI writes new ones this takes a few seconds.</T></Card>;
  } else if (!round.length) {
    body = (
      <EmptyState icon="alert" title={loadErr ? 'Couldn’t load sentences' : 'No sentences right now'} text={loadErr || 'AI couldn’t write sentences for these words right now. Try again in a moment.'}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Change" variant="secondary" onPress={() => setStarted(false)} />
          <Button title="Try again" icon="refresh" onPress={start} />
        </View>
      </EmptyState>
    );
  } else if (done) {
    body = (
      <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
        <IconTile name="check" tone="green" size={52} />
        <T size={22} weight="extrabold">Round finished</T>
        <T tone="muted" center>{answered ? right + ' of ' + answered + ' right' : 'You skipped every sentence this time.'}</T>
        <View style={{ gap: 8, alignSelf: 'stretch', marginTop: 8 }}>
          <Button title={how === 'choose' ? 'Again with these words' : 'New round'} onPress={start} block />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Change words" variant="secondary" onPress={() => setStarted(false)} style={{ flex: 1 }} />
            <Button title="My mistakes" variant="secondary" onPress={() => router.replace('/mistakes')} style={{ flex: 1 }} />
          </View>
        </View>
      </Card>
    );
  } else if (c) {
    body = (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T size={13} tone="muted" style={{ flex: 1 }}>Sentence {i + 1} of {round.length}</T>
          {reported ? <T size={12} tone="muted">Reported</T>
            : report === null ? <Button title="Wrong sentence?" icon="alert" variant="ghost" size="sm" onPress={() => setReport('')} /> : null}
        </View>
        {i === 0 && missing.length ? <T size={12} tone="muted">No sentence right now for: {missing.join(', ')}.</T> : null}
        <Card style={{ gap: 10 }}>
          <T size={20} weight="bold" style={{ lineHeight: 29 }}>{c.vi}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {c.words.map((w) => <Badge key={w.word} label={'Use: ' + w.word + (w.vi ? ' · ' + w.vi : '')} bg={t.primarySoft} fg={t.primaryInk} />)}
            {c.level ? <Badge label={c.level} bg={t.surface2} fg={t.muted} /> : null}
            {c.tenseLabel ? <Badge label={c.tenseLabel} bg={t.warningSoft} fg={t.warning} /> : null}
          </View>
          {hints.length > 0 && !answer ? (
            <View style={{ padding: 10, borderRadius: 10, backgroundColor: t.surface2, gap: 4 }} accessibilityLabel={'Hints: ' + hints.join('. ')}>
              {hints.map((h, k) => <T key={k} size={14}><T size={12} tone="muted">{'Hint ' + (k + 1) + '  '}</T>{h}</T>)}
            </View>
          ) : null}
        </Card>

        {report !== null ? (
          <Card style={{ gap: 8 }}>
            <T size={14} weight="bold">What’s wrong with this sentence? (optional)</T>
            <TextInput value={report} onChangeText={setReport} maxLength={300} autoFocus placeholder="e.g. the Vietnamese doesn’t match" placeholderTextColor={t.faint}
              accessibilityLabel="What’s wrong with this sentence" style={inputStyle} onSubmitEditing={sendReport} returnKeyType="send" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Cancel" variant="secondary" onPress={() => setReport(null)} />
              <Button title="Send report" onPress={sendReport} style={{ flex: 1 }} />
            </View>
          </Card>
        ) : null}

        {!answer ? (
          <Card style={{ gap: 10 }}>
            <T size={14} weight="bold">Your English sentence</T>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              <TextInput ref={input} value={text} onChangeText={setText} editable={!busy} multiline maxLength={300} autoCapitalize="sentences"
                placeholder="Write it in English…" placeholderTextColor={t.faint} accessibilityLabel="Your English sentence"
                style={[inputStyle, { flex: 1, minHeight: 100, textAlignVertical: 'top' }]} />
              <MicButton value={text} onChange={setText} disabled={busy} onError={setErr} />
            </View>
            {err ? (
              <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 8, padding: 12, borderRadius: 10, backgroundColor: t.dangerSoft }}>
                <Icon name="alert" size={16} color={t.danger} />
                <T size={14} weight="semibold" tone="danger" style={{ flex: 1 }}>{err}</T>
              </View>
            ) : null}
            {checking ? <AiChecking title="AI is checking your translation" /> : (
              <>
                <Button title="Check" icon="check" onPress={check} disabled={busy || !text.trim()} block />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title="Skip" variant="secondary" size="sm" onPress={skip} disabled={busy} style={{ flex: 1 }} />
                  <Button title={hints.length ? 'Hint 2 (−1)' : 'Hint (−1)'} icon="sparkle" variant="secondary" size="sm" onPress={hint} disabled={busy || hints.length >= 2} style={{ flex: 1 }} />
                  <Button title="Answer" icon="eye" variant="secondary" size="sm" onPress={giveUp} disabled={busy} style={{ flex: 1 }} />
                </View>
              </>
            )}
          </Card>
        ) : swapping ? (
          <AiChecking title="Getting a new sentence" sub={'For “' + (c.words[0]?.word ?? '') + '” · AI may write one'} />
        ) : (
          <Card><Reveal pop={!!res && res.how !== 'self'}>
            {res && res.how !== 'self' && res.score !== null ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, backgroundColor: tone(res.score).bg }}
                accessibilityLabel={'Score ' + res.score + ' out of 10'}>
                <T size={34} weight="extrabold" style={{ color: tone(res.score).fg }}>{res.score}</T>
                <T size={15} weight="bold" style={{ color: tone(res.score).fg }}>/10</T>
              </View>
            ) : null}
            {res?.how === 'match' ? <T size={14} weight="bold" style={{ color: t.success }}>✓ Exactly right — the same as a known answer.{res.hints ? ' (−' + res.hints + ' for hints)' : ''}</T> : null}
            {res?.how === 'ai' && res.hints > 0 ? <T size={12} tone="muted">−{res.hints} for {res.hints === 1 ? 'the hint' : 'hints'}</T> : null}
            {res?.how === 'self' && res.note ? <View style={{ padding: 12, borderRadius: 12, backgroundColor: t.surface2 }}><T>{res.note}</T></View> : null}
            {res ? <T size={16} style={{ fontStyle: 'italic' }}>“{text.trim()}”</T> : null}
            {res?.feedbackVi ? <View style={{ padding: 12, borderRadius: 12, backgroundColor: t.surface2 }}><T>{res.feedbackVi}</T></View> : null}
            {res?.mistakes.map((m, k) => (
              <View key={k} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, backgroundColor: t.dangerSoft }}>
                  <T size={12} weight="bold" tone="danger">{MISTAKE_LABEL[m.type] ?? m.type}</T>
                </View>
                <T size={14} style={{ flex: 1 }}>
                  <T size={14} tone="danger" style={{ textDecorationLine: 'line-through' }}>{m.wrong}</T> → <T size={14} weight="bold">{m.fix}</T>
                  {m.explainVi ? <T size={14} tone="muted">{' · ' + m.explainVi}</T> : null}
                </T>
              </View>
            ))}
            {res?.how === 'ai' && res.corrected && res.corrected !== text.trim() ? <Line label="Your sentence, corrected" text={res.corrected} /> : null}
            <Line label="Answer" text={answer.en} />
            {answer.accept.length ? (
              <View style={{ padding: 12, borderWidth: 1, borderColor: t.border, borderRadius: 12, gap: 2 }}>
                <T size={12} weight="bold" tone="muted">Also right</T>
                {answer.accept.slice(0, 4).map((x) => <T key={x} size={14.5}>• {x}</T>)}
              </View>
            ) : null}
            {res?.how === 'self' ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title="I got it wrong" icon="x" variant="secondary" onPress={() => selfMark(false)} style={{ flex: 1 }} />
                <Button title="I got it right" icon="check" onPress={() => selfMark(true)} style={{ flex: 1 }} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {res && !res.ok ? <Button title="Try again" icon="refresh" variant="secondary" onPress={tryAgain} /> : null}
                <Button title={i + 1 < round.length ? 'Next sentence' : 'Finish'} icon="right" onPress={next} style={{ flex: 1 }} />
              </View>
            )}
          </Reveal></Card>
        )}
      </>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior="padding">
      <BackBar title="Translate" right={left !== null && started ? <T size={13} tone={left === 0 ? 'danger' : 'muted'} style={{ paddingRight: 12 }}>{left} AI left</T> : undefined} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!started && data.words.length ? <T tone="muted">Go over your words: read a Vietnamese sentence that uses one of them and write it in English.</T> : null}
        {body}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** One of the two ways to pick the words: a card that shows it's selected. */
function Option({ on, icon, tone, title, text, meta, onPress }: {
  on: boolean; icon: 'sparkle' | 'listcheck'; tone: 'amber' | 'blue'; title: string; text: string; meta: string; onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={title + '. ' + text + ' ' + meta}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1.5,
        borderColor: on ? t.primary : t.border, backgroundColor: on ? t.primarySoft : pressed ? t.surface2 : t.surface
      })}>
      <IconTile name={icon} tone={tone} size={40} />
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15.5} weight="extrabold">{title}</T>
        <T size={13} tone="muted">{text}</T>
        <T size={12.5} weight="bold" style={{ color: t.primaryInk, marginTop: 2 }}>{meta}</T>
      </View>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: on ? t.primary : t.border, backgroundColor: on ? t.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {on ? <Icon name="check" size={14} color="#fff" /> : null}
      </View>
    </Pressable>
  );
}

function Line({ label, text }: { label: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderWidth: 1, borderColor: t.border, borderRadius: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T size={12} weight="bold" tone="muted">{label}</T>
        <T size={15.5}>{text}</T>
      </View>
      <IconButton name="volume" label={'Hear: ' + label} onPress={() => speak(text)} />
    </View>
  );
}
