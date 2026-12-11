import * as SecureStore from 'expo-secure-store';
import type { Category, Data, FamilyMember, Progress, Rating, Settings, Word } from './data';
export type { FamilyMember, FamilyPos } from './data';

/** Same NestJS API as the web app. Set EXPO_PUBLIC_API_URL in .env (or the EAS build profile). */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api';
const TOKEN_KEY = 'wordbook_token';

export class ApiError extends Error {
  /** `body` is the server's JSON error, when there is one. */
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> | null = null) { super(message); }
}

/* ---------- session token (kept in the device's secure storage) ---------- */
let token: string | null = null;
let onUnauthorized: ((msg: string) => void) | null = null;

export async function loadToken(): Promise<string | null> {
  try { token = await SecureStore.getItemAsync(TOKEN_KEY); } catch { token = null; }
  return token;
}
export async function setToken(t: string | null): Promise<void> {
  token = t;
  try {
    if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch { /* secure storage unavailable: keep the token in memory */ }
}
export function getToken(): string | null { return token; }

/* ---------- small per-user flags on this device (secure storage, like the token) ---------- */
const flagKey = (name: string, userId: string) => ('wordbook_' + name + '_' + (userId || 'anon')).replace(/[^A-Za-z0-9._-]/g, '_');
const flagCache = new Map<string, boolean>();
/** A per-user yes/no flag saved on this device (false when unset or storage is unavailable). */
export async function getUserFlag(name: string, userId: string): Promise<boolean> {
  const key = flagKey(name, userId);
  const cached = flagCache.get(key);
  if (cached !== undefined) return cached;
  let on = false;
  try { on = (await SecureStore.getItemAsync(key)) === '1'; } catch { /* keep false */ }
  flagCache.set(key, on);
  return on;
}
export async function setUserFlag(name: string, userId: string, on: boolean): Promise<void> {
  const key = flagKey(name, userId);
  flagCache.set(key, on);
  try {
    if (on) await SecureStore.setItemAsync(key, '1');
    else await SecureStore.deleteItemAsync(key);
  } catch { /* storage unavailable: remembered until the app restarts */ }
}
/** Flag name: the learner skipped the grammar placement test. */
export const PLACEMENT_SKIPPED = 'grammar_placement_skipped';
/** Called when a signed-in request comes back 401 (expired token, deleted account). */
export function setUnauthorizedHandler(fn: (msg: string) => void): void { onUnauthorized = fn; }

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const sentToken = token;
  if (sentToken) headers.Authorization = 'Bearer ' + sentToken;
  let res: Response;
  const ctl = new AbortController();
  // Generous timeout: a sleeping free-tier server (e.g. Render) can take ~1 minute to wake up.
  const timer = setTimeout(() => ctl.abort(), 60000);
  try {
    res = await fetch(API_URL + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
  } catch {
    throw new ApiError('Can’t reach the server at ' + API_URL + '. Check your internet connection and try again.', 0);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const m = json?.message;
    const msg = Array.isArray(m) ? m.join(' ') : m || 'Request failed (' + res.status + ')';
    if (res.status === 401 && sentToken && sentToken === token && !path.startsWith('/auth/change-password')) onUnauthorized?.(msg);
    throw new ApiError(msg, res.status, json);
  }
  return json as T;
}

export type WordInput = Omit<Word, 'id' | 'status' | 'dueAt' | 'addedAt' | 'hist'>;
export interface Quota { used: number; limit: number }
export interface LookupResult {
  quota?: Quota;
  source: 'collection' | 'builtin' | 'online';
  ipa?: string; pos?: string; meaning?: string; vi?: string; ex?: string; syn?: string[]; ant?: string[]; level?: Word['level'];
  /** Word family from the AI (includes the word itself), [] when none. */
  family?: FamilyMember[];
}
export interface User { id: string; name: string; email: string }
export interface AuthResponse { accessToken: string; user: User }

export type Topic = 'it' | 'interview' | 'customer' | 'leader' | 'toeic' | 'other';
export interface LibraryWord {
  id: string; word: string; ipa: string; pos: string; meaning: string; vi: string; ex: string;
  syn: string[]; ant: string[]; level: Word['level']; topic: Topic;
  family?: FamilyMember[];
  /** '' for built-in words. */
  authorId: string; authorName: string; saves: number; sharedAt: number;
}
/** Per family member: the library entry and my own word with that text (null when there is none). */
export interface FamilyStatusItem { word: string; libraryId: string | null; myWordId: string | null }
export interface LibraryPage { items: LibraryWord[]; total: number; page: number; limit: number; topics: Record<Topic, number>; all: number }
export interface LibraryQuery { q?: string; topic?: Topic; level?: string; source?: 'me' | 'community' | 'builtin'; page?: number; limit?: number }

/* ---------- courses ---------- */
export interface CourseWord {
  word: string; ipa: string; pos: string; meaning: string; vi: string; ex: string;
  syn: string[]; ant: string[]; level: Word['level'];
  family?: FamilyMember[];
  /** '' when the word isn't in the shared library. */
  libraryId: string; source: 'library' | 'ai' | 'manual';
}
/**
 * currentDay 1..30: day 1 is the learner's 'YYYY-MM-DD' startDay, +1 each day (Vietnam time).
 * startDay is the course's startDate when it has one, else the day they joined.
 * currentDay is 0 before the course's start date: nothing is open yet (day words are null).
 * warmedUp: days whose warm-up (review of earlier days) was finished or skipped.
 * listened: days whose listening dialogue was finished or skipped.
 */
export type CourseEnrollment = {
  startDay: string; currentDay: number; learned: number[]; warmedUp: number[]; listened?: number[];
  /** Every day learned. */
  completed?: boolean;
  /** My handed-in homework: how many days, and the average score (null before the first). */
  homework?: number; avgScore?: number | null;
} | null;
export type CourseVisibility = 'private' | 'public';
export interface CourseSummary {
  id: string; title: string; description: string; ownerId: string; ownerName: string; isOwner: boolean;
  visibility: CourseVisibility; wordsPerDay: number; totalDays: number;
  /** Dictation questions in each day's homework, 0–3 (older servers leave it out: 2). */
  dictationPerDay?: number;
  tag: string; readyDays: number; members: number;
  /** '' = self-paced (each learner's day 1 is the day they join); 'YYYY-MM-DD' = day 1 for everyone (Vietnam time). */
  startDate: string;
  /** Only sent to the owner. */
  joinCode?: string;
  enrollment: CourseEnrollment;
}
export interface CourseDay {
  day: number; count: number; /** null = locked for this learner. */ words: CourseWord[] | null;
  /** My final homework score for this day (only when enrolled and handed in). */
  myScore?: number | null;
  /** Question bank counts for this day (owner only). */
  bank?: { pending: number; approved: number };
}
export interface CourseDetail extends CourseSummary { days: CourseDay[] }
/** `startDate`: 'YYYY-MM-DD', or '' for self-paced ('' on PATCH clears it). */
export interface CourseInput { title: string; description?: string; wordsPerDay?: number; dictationPerDay?: number; visibility?: CourseVisibility; startDate?: string }
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];
/** `empty` keeps existing words and fills free places; `replace` re-chooses all (409 once anyone joined). */
export interface AutoFillInput { levels?: CefrLevel[]; topics?: Topic[]; mode?: 'empty' | 'replace'; /** Leave out the words already in My Vocabulary. */ skipMine?: boolean }
export interface AutoFillResult { added: number; missing: number; course: CourseDetail }
export interface AiWordResult { source: 'library' | 'ai' | 'online'; word: CourseWord; quota: Quota }
export interface SaveWordsResult { added: Word[]; skipped: string[]; tag: string }
export interface LearnResult extends SaveWordsResult { course: CourseDetail }

/* ---------- tense question bank (owner) ---------- */
export const TENSES = ['present-simple', 'present-continuous', 'present-perfect', 'past-simple', 'past-continuous', 'future-simple', 'going-to'] as const;
export type Tense = (typeof TENSES)[number];
/** Same labels as the server's `tenseLabel` (for pickers, before an item comes back from the server). */
export const TENSE_LABEL: Record<Tense, string> = {
  'present-simple': 'Present simple',
  'present-continuous': 'Present continuous',
  'present-perfect': 'Present perfect',
  'past-simple': 'Past simple',
  'past-continuous': 'Past continuous',
  'future-simple': 'Future simple (will)',
  'going-to': 'Future (be going to)'
};
/* ---------- listening dialogues ---------- */
export interface DialogueSpeaker { name: string; gender: 'female' | 'male' }
/**
 * `s` = speaker index. Blanks are written in `text` as [[word]] or [[said form|word]]
 * (said form = what's spoken and the correct fill; word = the base form shown in the word bank).
 */
export interface DialogueLine { s: 0 | 1; text: string; vi: string }
/** `explain` is Vietnamese. */
export interface DialogueQuestion { question: string; choices: string[]; answer: string; explain: string }
/** A two-person dialogue for a course day; `scenario` is Vietnamese. */
export interface Dialogue {
  title: string; scenario: string;
  /** Exactly 2. */
  speakers: DialogueSpeaker[];
  lines: DialogueLine[];
  questions: DialogueQuestion[];
}
/** The day's approved dialogue for a learner (answers included: it's practice), with a shuffled word bank of the blanks' base words. */
export interface ListeningDialogue extends Dialogue { id: string; wordBank: string[] }
export interface Listening { day: number; dialogue: ListeningDialogue | null }

/**
 * 'tense': typed — a sentence with one "___" and the base verb in brackets.
 * 'tenseChoice': the same with 4 choices. 'wordFill': the blank is the word itself, no brackets ("My ___ hurts.", answer "leg");
 * 'wordFillChoice': the same with 4 choices. 'recap': a short story of earlier words (explain = Vietnamese translation).
 * 'dialogue': a listening dialogue (`data`; prompt = its title).
 */
export type BankKind = 'tense' | 'tenseChoice' | 'wordFill' | 'wordFillChoice' | 'recap' | 'dialogue';
export const isChoiceKind = (k: string) => k === 'tenseChoice' || k === 'wordFillChoice';
export const isWordKind = (k: string) => k === 'wordFill' || k === 'wordFillChoice';
export type BankStatus = 'pending' | 'approved' | 'rejected';
export interface BankItem {
  id: string; day: number; kind: BankKind; word: string;
  /** '' for recaps. */
  tense: Tense | ''; tenseLabel: string;
  prompt: string; choices: string[]; answer: string; accept: string[]; explain: string;
  source: 'ai' | 'template' | 'manual' | 'bank'; status: BankStatus;
  /** The word's meaning changed after it was written: back to pending until approved or edited again. */
  stale?: boolean;
  /** Dialogues only. */
  data?: Dialogue;
}
/** A sentence of the word sentence bank, as the owner sees it when picking questions. used: already one of this course's questions · canAsk: can be a tense question (typed); canChoose: also multiple choice. */
export interface BankSentence { id: string; sentence: string; verb: string; tense: Tense | ''; tenseLabel: string; context: string; level: string; used: boolean; canAsk: boolean; canChoose: boolean }
/** has: tenses this word already has questions in, in this course. */
export interface BankWord { word: string; has: Tense[]; sentences: BankSentence[] }
export interface BankItemInput { kind: BankKind; word?: string; tense?: Tense | ''; prompt: string; choices?: string[]; answer?: string; accept?: string[]; explain?: string }
export interface GenerateDialogueResult { quota: Quota; items: BankItem[] }
export interface GenerateResult { source: 'ai' | 'template'; added: number; quota: Quota; items: BankItem[] }

/* ---------- homework & leaderboard ---------- */
/** 'dictation': hear a sentence (the device speaks `audio`) and type it. */
export type HomeworkType = 'meaning' | 'word' | 'type' | 'blank' | 'tense' | 'tenseChoice' | 'dictation' | 'wordform' | 'sentence' | 'wordFill' | 'wordFillChoice';
/** A homework "Write a sentence" answer graded by AI (score null: AI wasn't available, a basic check was used). */
export interface SentenceFeedback { score: number | null; corrected: string; better: string; feedbackVi: string; mistakes: { type: string; wrong: string; fix: string; explainVi: string }[] }
export interface HomeworkQuestion {
  type: HomeworkType;
  /** A word from an earlier day. */
  review: boolean;
  prompt: string; hint: string;
  /** Empty for typed answers ('type' / 'blank' / 'tense' / 'dictation' / 'wordform'). 'wordform': hint = part of speech, e.g. "noun". */
  choices: string[];
  /** Dictation only (before handing in): the sentence, base64 of its UTF-8 — only for speak(), never shown. */
  audio?: string;
}
export interface HomeworkReviewItem extends HomeworkQuestion {
  /** "Write a sentence" questions: the AI's grade. */
  ai?: SentenceFeedback | null;
  yourAnswer: string; answer: string; correct: boolean;
  /** I reported this question. */
  reported?: boolean;
  /** Tense questions only. */
  tense?: string; tenseLabel?: string; explain?: string;
  /** The sentence's grammar (answer in place), or null for questions without a sentence. */
  grammar?: GrammarView | null;
  /** Dictation only: the word-by-word grade of yourAnswer against `answer` (the sentence). */
  grade?: DictationGrade;
}
export interface HomeworkResult {
  /** Final score after the late penalty (0–100). */
  score: number;
  /** Score before the penalty (0–100). */
  raw: number;
  correct: number; total: number; lateDays: number;
  /** % of the score kept: 100 on time, then 80, 60, 50. */
  penalty: number;
  durationMs: number; submittedAt: number | string;
  review: HomeworkReviewItem[];
}
export interface Homework {
  day: number; total: number; lateDays: number; penalty: number;
  questions: HomeworkQuestion[];
  submission: HomeworkResult | null;
}
/** A sentence's grammar: tense, formula and lesson from the grammar lessons; parts/explain from storage when analysed ('full'). */
export interface GrammarView {
  text: string; tense: string;
  lesson: { id: string; name: string; vi: string } | null;
  /** The structure's name (Vietnamese) when there's no lesson for it: passive, modal… */
  label?: string;
  formula: string; signals: string[];
  parts: { text: string; role: 'S' | 'V' | 'O' | 'C' | 'time' | 'place' | 'adv' | 'clause' | 'other' }[];
  explain: string; notes: { on: string; text: string }[];
  level: 'full' | 'basic';
}
/* ---------- warm-up (learner, not graded) ---------- */
export interface WarmupQuestion {
  type: HomeworkType; word: string; prompt: string; hint: string; choices: string[];
  answer: string; accept: string[]; tense: string; tenseLabel: string; explain: string;
  grammar?: GrammarView | null;
}
export interface Warmup {
  day: number;
  /** The day's approved recap story; `vi` is its Vietnamese translation. */
  recap: { text: string; vi: string } | null;
  /**
   * Words from earlier days; `missed` = mistakes still to fix (0 once answered right twice in a row),
   * `wrong` / `right` = all the learner's answers about it (homework and warm-ups).
   */
  words: { word: string; ipa: string; vi: string; meaning: string; missed: number; wrong?: number; right?: number }[];
  questions: WarmupQuestion[];
}

export type BoardRow<T> = { rank: number; name: string; me: boolean } & T;
export interface Board<T> { rows: BoardRow<T>[]; me: BoardRow<T> | null; count: number }
export type DayBoardRow = { score: number; correct: number; total: number; lateDays: number; durationMs: number };
export type OverallBoardRow = { score: number; days: number };
export type StreakBoardRow = { streak: number; score: number };
export interface Leaderboard {
  day: number; maxDay: number; members: number;
  dayBoard: Board<DayBoardRow>; overall: Board<OverallBoardRow>; streak: Board<StreakBoardRow>;
}

/* ---------- members (owner) ---------- */
/** One learner's progress in a course. Counts are numbers of days; times are ms since 1970 (null when unknown). */
export interface CourseMember {
  userId: string; name: string; isOwner: boolean; joinedAt: number | null;
  startDay: string; currentDay: number;
  learned: number; warmedUp: number; listened: number;
  /** Homework handed in. */
  homework: number;
  /** Open days with words whose homework isn't handed in. */
  missing: number;
  /** Homework handed in late. */
  late: number;
  totalScore: number; avgScore: number | null; streak: number; lastActive: number | null;
}
/** `members` is sorted by last activity (most recent first). */
export interface CourseMembers { members: CourseMember[]; totalDays: number; daysWithWords: number }
export interface MemberHomework { score: number; raw: number; correct: number; total: number; lateDays: number; durationMs: number; submittedAt: number }
export interface MemberDay {
  day: number;
  /** 'YYYY-MM-DD' this day opens for the learner. */
  date: string;
  open: boolean; words: number;
  learnedAt: number | null; warmedUpAt: number | null; listenedAt: number | null;
  warmup: { correct: number; total: number } | null;
  listening: { correct: number; total: number } | null;
  /** null = not opened; `{ opened: true }` = opened but not handed in. */
  homework: null | { opened: true } | MemberHomework;
}
export interface MemberDetail {
  userId: string; name: string; isOwner: boolean; joinedAt: number | null; startDay: string; currentDay: number; days: MemberDay[];
}

/* ---------- notifications ---------- */
export const NOTE_TYPES = [
  'day_open', 'homework_due', 'homework_late', 'streak_risk', 'course_start', 'words_due',
  'member_joined', 'member_removed', 'owner_pending', 'owner_empty_day', 'library_saved'
] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
/** Where a notification takes the user when tapped. */
export interface NoteLink {
  to: 'course' | 'review' | 'library';
  courseId?: string; day?: number;
  tab?: 'today' | 'map' | 'board' | 'members';
  step?: 'review' | 'learn' | 'listen' | 'homework';
}
/** `type` may be a kind this app version doesn't know yet. `count` groups repeats; `at` is ms since 1970. */
export interface Note { id: string; type: string; title: string; body: string; link: NoteLink | null; count: number; read: boolean; at: number }
export interface NotePage { items: Note[]; hasMore: boolean; unread: number }

/** The irregular verbs lesson (V1 – V2 – V3 tables, one per pattern). Results link to it through `verb`. */
export const IRREGULAR_LESSON = 'irregular-verbs';
/** Foundations lessons (helping verbs, irregular verbs), taught before the tenses. 'aux-cheatsheet' is reference only (no drills). */
export const FOUNDATIONS = ['be', 'do', 'have', 'agreement', IRREGULAR_LESSON, 'word-formation', 'aux-cheatsheet'] as const;
export type Foundation = (typeof FOUNDATIONS)[number];
/** "Mixed practice: real-world English": the last lesson of the Tenses group. Not a tense (no formula, uses or mistakes). */
export const MIXED_LESSON = 'mixed';
/** Any grammar lesson id. */
export type LessonId = Foundation | Tense | typeof MIXED_LESSON;
/** All lessons in the order they're taught: foundations first, the mixed lesson last. */
export const LESSON_IDS: readonly LessonId[] = [...FOUNDATIONS, ...TENSES, MIXED_LESSON];
/** Short lesson names (for links, before the server's name is loaded). */
export const LESSON_LABEL: Record<LessonId, string> = {
  be: 'Be', do: 'Do', have: 'Have', agreement: 'Subject–verb agreement', 'irregular-verbs': 'Irregular verbs', 'word-formation': 'Word formation', 'aux-cheatsheet': 'Helping verbs cheat sheet',
  ...TENSE_LABEL,
  mixed: 'Mixed practice: real-world English'
};
export type GrammarGroup = 'foundations' | 'tenses';
/** One lesson in the list, with my mastery (0–100) and how many of its drills I've answered. `lastAt` is ms since 1970. `drills` is 0 for reference lessons. */
export interface GrammarTenseSummary {
  id: LessonId; group: GrammarGroup; name: string; vi: string; summary: string; drills: number;
  mastery: number; attempts: number; lastAt: number | null;
}
export interface GrammarExample { en: string; vi: string }
export type GrammarForm = 'affirmative' | 'negative' | 'question';
/** A conjugation table: `cells` has one entry per column; a row's `link` opens another lesson. */
export interface GrammarTable { title: string; columns: string[]; rows: { label: string; cells: string[]; link?: string }[]; note?: string }
/** The helping verb by subject (tense lessons). */
export interface GrammarPerson { subject: string; affirmative: string; negative: string; question: string }
/**
 * A lesson: theory in Vietnamese, examples in English (with a Vietnamese translation).
 * Tenses have `formula`, `signals` and `compare`; Foundations have `tables` (the cheat sheet has only tables).
 */
export interface GrammarLesson {
  id: LessonId; group: GrammarGroup; name: string; vi: string; summary: string;
  /** `foundation`: the Foundations lesson about this tense's helping verb. */
  formula?: Record<GrammarForm, { pattern: string; example: string; vi: string }> & { persons?: GrammarPerson[]; foundation?: 'be' | 'do' | 'have' };
  tables?: GrammarTable[];
  uses: { title: string; explain: string; examples: GrammarExample[] }[];
  signals?: string[];
  mistakes: { wrong: string; right: string; explain: string }[];
  /** The neighbouring tense it's most often confused with. */
  compare?: { with: Tense; explain: string; examples: (GrammarExample & { tense: Tense })[] };
  /** Name of `compare.with` ('' without a comparison). */
  compareName: string;
  drillCount: number; mastery: number; attempts: number;
}
/** A learner's latest placement test: `recommended` = the 3 weakest lessons; `at` is ms since 1970. */
export interface GrammarPlacement { at: number | null; recommended: string[]; scores: Partial<Record<string, { correct: number; total: number }>> }
/** GET /grammar: `practisedToday` and `placement` are missing on older servers. */
export interface GrammarList { tenses: GrammarTenseSummary[]; practisedToday?: boolean; placement?: GrammarPlacement | null }
type QuestionBase = { id: string; level: 'easy' | 'medium' | 'hard'; prompt: string; choices: string[] };
/**
 * No answers here.
 * - 'tense': typed (the base verb is in brackets after the "___"); 'tenseChoice': 4 choices.
 * - 'identify': which tense is the [[highlighted]] part? `choices` are tense ids, `labels` their names (same order).
 * - 'fixError': tap the wrong word (`tokens` = the prompt split on spaces) and type the correction.
 * - 'cloze': a paragraph with `blanks` "___ (verb)" gaps, answered in order.
 */
export type GrammarQuestion =
  | (QuestionBase & { kind: 'tense' | 'tenseChoice' })
  | (QuestionBase & { kind: 'identify'; labels: string[] })
  | (QuestionBase & { kind: 'fixError'; tokens: string[] })
  | (QuestionBase & { kind: 'cloze'; title: string; blanks: number });
export interface GrammarPractice { mode: string; questions: GrammarQuestion[] }
/** One answer: `answer` (typed / chosen / the correction), `pick` (fixError: the token index), `answers` (cloze: one per blank). */
export interface GrammarAnswer { id: string; answer?: string; pick?: number; answers?: string[] }
/**
 * `lesson` = the lesson the drill belongs to (its mastery changes); `tense` = the lesson to review (the tense of the
 * answer, or the Foundations lesson itself); `tenseLabel` names it (a tense, or a topic like "Be · past"). `explain` is Vietnamese.
 */
type ResultBase = {
  id: string; lesson: LessonId; tense: LessonId; tenseLabel: string; prompt: string;
  yourAnswer: string; answer: string; correct: boolean; explain: string;
  /** Base form when the answer is a form of an irregular verb (never be / have / do): links to the irregular verbs lesson. */
  verb?: string;
};
/** One cloze blank: `tense` / `tenseLabel` may be ''. `verb` as on a result. */
export interface GrammarClozeBlank { yourAnswer: string; answer: string; correct: boolean; tense: string; tenseLabel: string; explain: string; verb?: string }
/** `kind` is missing on older servers (treat as 'tense'). For identify, `prompt` has the brackets removed and `highlight` keeps them. */
export type GrammarResultItem =
  | (ResultBase & { kind?: 'tense' | 'tenseChoice' })
  | (ResultBase & { kind: 'identify'; highlight: string; yourLabel: string; answerLabel: string })
  | (ResultBase & { kind: 'fixError'; tokens: string[]; wrongTokens: number[]; wrong: string; pick: number | null; pickRight: boolean; fixRight?: boolean })
  | (ResultBase & { kind: 'cloze'; title: string; score: { correct: number; total: number }; blanks: GrammarClozeBlank[] });
/** `mastery`: the new mastery of each lesson in the set. */
export interface GrammarResult { results: GrammarResultItem[]; correct: number; total: number; mastery: Partial<Record<LessonId, number>> }
/** The graded placement test: score per lesson and the 3 weakest lessons. */
export interface GrammarPlacementResult extends GrammarResult { scores: Partial<Record<string, { correct: number; total: number }>>; recommended: string[] }

/* ---------- dictation ("Nghe – chép") ---------- */
export type DictationGroup = 'basics' | 'sentences' | 'passages';
export type DictationLevel = 'easy' | 'medium' | 'hard';
/** One set in the list, with my mastery (0–100). `lastAt` is ms since 1970 (null when never practised). */
export interface DictationSetSummary { id: string; group: DictationGroup; name: string; vi: string; summary: string; items: number; mastery: number; attempts: number; lastAt: number | null }
export interface DictationList { practisedToday: boolean; sets: DictationSetSummary[] }
/** GET /dictation/:set: the set without its items. */
export interface DictationSetDetail { id: string; group: DictationGroup; name: string; vi: string; summary: string; tips: string[]; itemCount: number; mastery: number; attempts: number }
export interface DictationSentence { text: string; vi: string }
/** `text` is sent so the device can speak it; the UI must not show it (or `vi`) before checking. */
export type DictationQuestion =
  | { id: string; kind: 'line'; level: DictationLevel; text: string; vi: string; focus?: string }
  | { id: string; kind: 'passage'; level: DictationLevel; title: string; sentences: DictationSentence[] };
export interface DictationPractice { mode: string; items: DictationQuestion[] }
export type DictationTokenStatus = 'ok' | 'near' | 'wrong' | 'missing' | 'extra';
export interface DictationToken { status: DictationTokenStatus; expected?: string; typed?: string }
/** The server's word-by-word grading of one sentence. */
export interface DictationGrade { tokens: DictationToken[]; correct: number; total: number; score: number; passed: boolean }
export interface DictationAnswer { id: string; typed?: string; typedSentences?: string[]; plays?: number; hints?: number }
export interface DictationResultItem {
  id: string; set: string; kind: 'line' | 'passage'; passed: boolean; score: number;
  text?: string; vi?: string; title?: string; grade?: DictationGrade; sentences?: (DictationSentence & { grade: DictationGrade })[];
  plays: number; hints: number;
}
/** `mastery`: the new mastery of each set in the answers. */
export interface DictationSubmitResult { results: DictationResultItem[]; passed: number; total: number; mastery: Record<string, number> }

/** A sentence for one of my words (from the word sentence bank or the word's own example). */
/**
 * How to use a word (shared by everyone, one per word): structures, collocations, notes (Vietnamese), common mistakes and
 * look-alikes. status: unreviewed (as AI wrote it) · approved (checked by an admin) · stale (the meaning changed).
 */
export interface WordUsage {
  key: string; word: string; basedOn: { pos: string; vi: string };
  patterns: { pattern: string; ex: string; vi: string }[]; collocations: string[]; notes: string[];
  mistakes: { wrong: string; right: string; why: string }[]; related: { word: string; pos: string; vi: string; note: string }[];
  source: 'ai' | 'admin'; status: 'unreviewed' | 'approved' | 'stale'; reports: number; updatedAt: number;
}
/** usage: null when the word has none yet · stale: there is one for an older meaning · writing: AI is on it right now. */
export interface UsageResult { usage: WordUsage | null; stale?: boolean; ai?: boolean; writing?: boolean; quota: Quota | null }
/** Practice modes whose answers are counted per word. */
export type PracticeWordMode = 'mc' | 'trans' | 'listen' | 'wordform' | 'fill' | 'tense' | 'dictation' | 'translate';
/**
 * What practice knows about my words. records: every word × mode I practised (errors = mistakes still to fix) ·
 * weak: words with mistakes to fix, most first, and the modes they're weak in · byMode: weak words per mode ·
 * week: words fixed and wrong answers in the last 7 days.
 */
export interface PracticeStats {
  records: { wordId: string; mode: PracticeWordMode; errors: number; lastAt: number; lastWrongAt: number }[];
  weak: { wordId: string; word: string; vi: string; errors: number; lastWrongAt: number; modes: { mode: PracticeWordMode; errors: number; wrong: number; spelling: number }[] }[];
  byMode: Partial<Record<PracticeWordMode, number>>;
  week: { fixed: number; wrong: number };
}
export interface PracticeSentence {
  wordId: string; word: string; vi: string; key: string; sentence: string;
  /** fill: the word as written in the sentence (the blank). */
  form?: string;
  /** tense: "___ (base)" prompt, answer, other accepted answers, 4 choices (empty: typed only). */
  question?: { prompt: string; answer: string; accept: string[]; choices: string[]; tense: string; tenseLabel: string };
  grammar: GrammarView | null;
}

export interface MistakeItem { type: string; wrong: string; fix: string; explainVi: string }
export interface MistakeNotebook {
  attempts: number; avg: number | null; withMistakes: number; drillable: number;
  byType: { type: string; count: number; last7: number; prev7: number }[];
  weeks: { week: number; attempts: number; avg: number | null; mistakes: number }[];
  recent: { id: string; at: number; word: string; sentence: string; corrected: string; score: number; source: string; mistakes: MistakeItem[] }[];
}
export interface MistakeDrill { id: string; word: string; type: string; prompt: string; choices: string[]; answer: string; wrong: string; explainVi: string; sentence: string }

/** Practice → Write a sentence: the AI's grade for one sentence. */
export interface SentenceResult {
  score: number; usesWord: boolean; meaningOk: boolean; natural: boolean;
  mistakes: { type: string; wrong: string; fix: string; explainVi: string }[];
  corrected: string; better: string; betterVi: string; feedbackVi: string;
  lesson: { id: string; name: string; vi: string } | null;
  quota: { used: number; limit: number };
}

/** Practice → Translate. */
export type TranslateTopic = 'other' | 'meeting' | 'email' | 'call' | 'smalltalk' | 'presentation' | 'it' | 'testing' | 'devops' | 'data'
  | 'customer' | 'sales' | 'negotiation' | 'project' | 'leader' | 'hr' | 'finance' | 'interview' | 'toeic' | 'travel';
export type TranslateLevel = 'easy' | 'mid' | 'hard';
/** A Vietnamese sentence to write in English (the answer comes with the check). */
export interface TranslateCard { id: string; wordId: string; vi: string; words: { word: string; vi: string }[]; topic: string; level: string; tense: string; tenseLabel: string }
/** how: match (same as a known answer, free) · ai (graded by AI) · self (no AI: compare with the answer and mark it). */
export interface TranslateResult {
  how: 'match' | 'ai' | 'self'; ok: boolean | null; score: number | null;
  en: string; accept: string[];
  mistakes: { type: string; wrong: string; fix: string; explainVi: string }[]; corrected: string; feedbackVi: string;
  note: string; hints: number; quota: { used: number; limit: number };
}

/* ---------- phrases ---------- */
export type PhraseKind = 'slot' | 'fixed';
export type PhraseTense = 'perfect' | 'past' | 'continuous' | 'modal' | 'present';
export interface PhraseBrief {
  key: string; phrase: string; kind: PhraseKind; vi: string; level: CefrLevel; topic: Topic; register: string; function: string; pattern: string;
  /** In my vocabulary; errors: mistakes still to fix in Practice. */
  saved?: boolean; errors?: number; practised?: boolean;
  /** Phrases with a word: the phrase with that word in it. */
  example?: string;
}
export interface PhraseFiller { en: string; word: string; vi: string; mine: boolean; wordId: string; libraryId: string; /** Found among my words by AI. */ ai?: boolean }
export interface Phrase extends PhraseBrief {
  pos: string; meaning: string; slot: { type: string; hint: string } | null;
  forms: { use: string; en: string }[]; templates: { type: string; vi: string; en: string; alt: string[] }[]; fillers: PhraseFiller[];
  examples: { en: string; vi: string }[]; notes: string[]; mistakes: { wrong: string; right: string; why: string }[];
  situations: string[]; dialogue: { s: string; en: string; vi: string }[]; replies: { good: string[]; bad: string[] }; variants: string[];
  /** My word id when it's in my vocabulary ('' otherwise). */
  savedId: string;
  /** My words AI hasn't looked at yet for this phrase. */
  unchecked: number;
}
export interface PhraseDrill {
  id: string; key: string; phrase: string; kind: PhraseKind; pattern: string;
  type: 'translate' | 'fill' | 'transform' | 'situation' | 'reply' | 'meaning' | 'own';
  prompt: string; sub: string; choices: string[]; answers: string[];
  check: { phrase: string; need: string[]; question: boolean; tense: PhraseTense | ''; base: string; past: string[] } | null;
  filler: PhraseFiller | null; explain: string;
  /** The tense the answer is in (a hint; another tense is wrong). */
  tense: PhraseTense | '';
}
const qs = (o: Record<string, string | number | undefined>) => Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(String(v))).join('&');

export interface PhraseOwnResult {
  score: number; usesPhrase: boolean; tenseOk: boolean; mistakes: { type: string; wrong: string; fix: string; explainVi: string }[];
  corrected: string; better: string; betterVi: string; feedbackVi: string; quota: Quota;
}
export interface RolePlayLine { from: 'ai' | 'me'; text: string; used: string[]; noteVi: string }
export interface RolePlaySession {
  id: string; scenario: { title: string; titleVi: string; aiRole: string; learnerRole: string; learnerRoleVi: string; settingVi: string };
  lines: RolePlayLine[]; used: string[]; done: boolean; turnsLeft: number;
  feedback: { summaryVi: string; items: { text: string; ok: boolean; corrected: string; noteVi: string }[] } | null;
  phrases: { key: string; phrase: string; vi: string; pattern: string }[];
  quota?: Quota;
}
export const api = {
  phrases: (p: { q?: string; kind?: PhraseKind } = {}) => req<{ items: PhraseBrief[] }>('GET', '/phrases?' + qs(p)),
  phrase: (key: string) => req<Phrase>('GET', '/phrases/' + encodeURIComponent(key)),
  phrasesForWord: (word: string) => req<{ items: PhraseBrief[] }>('GET', '/phrases/for-word?' + qs({ word })),
  /** Saves a phrase to My Vocabulary (tag "phrase"). */
  savePhrase: (key: string) => req<{ word: Word; tag: string }>('POST', '/phrases/' + encodeURIComponent(key) + '/save'),
  phraseSession: (n: number, key?: string) => req<{ items: PhraseDrill[] }>('GET', '/practice/phrases?' + qs({ n, key })),
  /** My own sentence with a phrase, graded by AI (one of today's Phrase AI uses). */
  phraseOwn: (key: string, sentence: string, tense: string) => req<PhraseOwnResult>('POST', '/practice/phrases/own', { key, sentence, tense }),
  /** AI finds my words that fit a slot phrase (one Phrase AI use; only words it hasn't looked at). */
  phraseMyWords: (key: string) => req<{ fillers: { en: string; word: string; vi: string }[]; added: number; checked: number; quota: Quota }>('POST', '/practice/phrases/' + encodeURIComponent(key) + '/my-words'),
  roleplayStart: (keys: string[]) => req<RolePlaySession>('POST', '/practice/roleplay', keys.length ? { keys } : {}),
  roleplaySay: (id: string, text: string) => req<RolePlaySession>('POST', '/practice/roleplay/' + id + '/say', { text }),
  roleplayFinish: (id: string) => req<RolePlaySession>('POST', '/practice/roleplay/' + id + '/finish'),
  phraseResults: (items: { key: string; ok: boolean }[]) => req<void>('POST', '/practice/phrases/results', { items }),
  /** Sentences for practising my words; fresh ones first, never ones from my courses' homework. */
  practiceSentences: (mode: 'fill' | 'tense' | 'dictation' | 'flash', n = 10, words?: string[]) =>
    req<{ items: PracticeSentence[] }>('GET', '/practice/sentences?mode=' + mode + '&n=' + n + (words?.length ? '&words=' + words.join(',') : '')),
  /** Marks practised sentences (ok = answered right), so the next session prefers others. */
  practiceSeen: (items: { key: string; ok?: boolean }[]) => req<void>('POST', '/practice/sentences/seen', { items }),
  practiceStats: () => req<PracticeStats>('GET', '/practice/words/stats'),
  /** How to use a word; generate writes it with AI when missing (one of today's Usage allowance). */
  usage: (word: string, generate = false) => req<UsageResult>('GET', '/usage/' + encodeURIComponent(word.trim().toLowerCase()) + (generate ? '?generate=1' : '')),
  reportUsage: (word: string, note: string) => req<{ ok: boolean }>('POST', '/usage/' + encodeURIComponent(word.trim().toLowerCase()) + '/report', { note }),
  /** Records practice answers (spelling: wrong but one letter off). */
  practiceResults: (items: { wordId: string; mode: PracticeWordMode; ok: boolean; spelling?: boolean }[]) => req<void>('POST', '/practice/words/results', { items }),
  /** Starts sign-up: the server emails a 6-digit code; registerVerify creates the account. */
  register: (name: string, email: string, password: string) => req<{ email: string }>('POST', '/auth/register', { name, email, password }),
  registerVerify: (email: string, code: string) => req<AuthResponse>('POST', '/auth/register/verify', { email, code }),
  registerResend: (email: string) => req<void>('POST', '/auth/register/resend', { email }),
  forgotPassword: (email: string) => req<void>('POST', '/auth/password/forgot', { email }),
  resetPassword: (email: string, code: string, password: string) => req<AuthResponse>('POST', '/auth/password/reset', { email, code, password }),
  login: (email: string, password: string) => req<AuthResponse>('POST', '/auth/login', { email, password }),
  updateMe: (name: string) => req<User>('PATCH', '/auth/me', { name }),
  /** The server ends every older session on a password change and sends a new token for this one. */
  changePassword: (currentPassword: string, newPassword: string) =>
    req<AuthResponse | undefined>('POST', '/auth/change-password', { currentPassword, newPassword }).then(async (r) => { if (r?.accessToken) await setToken(r.accessToken); }),
  deleteAccount: () => req<void>('DELETE', '/auth/me'),

  bootstrap: () => req<Data>('GET', '/bootstrap'),

  createWord: (w: WordInput) => req<Word>('POST', '/words', w),
  updateWord: (id: string, w: Partial<WordInput>) => req<Word>('PATCH', '/words/' + id, w),
  /** Practice → Write a sentence: AI grades a sentence with one of my words. */
  checkSentence: (wordId: string, sentence: string) => req<SentenceResult>('POST', '/practice/sentence-check', { wordId, sentence }),
  sentenceQuota: () => req<{ used: number; limit: number }>('GET', '/practice/sentence-check'),
  /** Word ids for a round of Write a sentence, picked from what I wrote before; `exclude`: the last round's. */
  sentenceRound: (n: number, exclude: string[]) => req<{ ids: string[] }>('GET', '/practice/sentence-round?n=' + n + '&exclude=' + encodeURIComponent(exclude.join(','))),
  /**
   * A round: one sentence for each of my words (these ids, up to 10; none: picked for me, weak ones first) in the topic
   * and level. Takes a few seconds when AI writes new sentences. missing: words that got none (AI unavailable).
   */
  translateRound: (topic: TranslateTopic, level: TranslateLevel, words: string[] = []) =>
    req<{ items: TranslateCard[]; missing: string[] }>('GET', '/practice/translate?topic=' + topic + '&level=' + level + (words.length ? '&words=' + words.join(',') : '')),
  translateStatus: () => req<{ quota: { used: number; limit: number }; ai: boolean }>('GET', '/practice/translate/status'),
  translateCheck: (id: string, answer: string, hints = 0) => req<TranslateResult>('POST', '/practice/translate/check', { id, answer, hints }),
  translateReveal: (id: string) => req<{ en: string; accept: string[] }>('POST', '/practice/translate/reveal', { id }),
  translateSelf: (id: string, ok: boolean) => req<void>('POST', '/practice/translate/self', { id, ok }),
  translateHint: (id: string, step: 1 | 2) => req<{ step: number; text: string }>('POST', '/practice/translate/hint', { id, step }),
  translateReport: (id: string, note: string) => req<{ hidden: boolean }>('POST', '/practice/translate/report', { id, note }),
  mistakes: (type = '') => req<MistakeNotebook>('GET', '/practice/mistakes' + (type ? '?type=' + encodeURIComponent(type) : '')),
  mistakeDrill: (type = '') => req<{ items: MistakeDrill[] }>('GET', '/practice/mistakes/drill?n=10' + (type ? '&type=' + encodeURIComponent(type) : '')),
  deleteWord: (id: string) => req<void>('DELETE', '/words/' + id),
  reviewWord: (id: string, rating: Rating, practice: boolean, day: string) =>
    req<{ word: Word; progress?: Progress }>('POST', '/words/' + id + '/review', { rating, practice, day }),

  createCategory: (c: Omit<Category, 'id'>) => req<Category>('POST', '/categories', c),
  updateCategory: (id: string, c: Partial<Omit<Category, 'id'>>) => req<Category>('PATCH', '/categories/' + id, c),
  deleteCategory: (id: string) => req<void>('DELETE', '/categories/' + id),
  createTag: (name: string) => req<{ name: string }>('POST', '/tags', { name }),
  deleteTag: (name: string) => req<void>('DELETE', '/tags/' + encodeURIComponent(name)),

  updateSettings: (s: Partial<Omit<Settings, 'name' | 'email'>>) => req<Settings>('PATCH', '/profile/settings', s),
  lookup: (word: string) => req<LookupResult>('GET', '/lookup?word=' + encodeURIComponent(word)),

  library: (q: LibraryQuery) => {
    const qs = Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(String(v))).join('&');
    return req<LibraryPage>('GET', '/library' + (qs ? '?' + qs : ''));
  },
  libraryWord: (id: string) => req<LibraryWord>('GET', '/library/' + id),
  /** Exact library entry for a word (case-insensitive), or null. */
  findInLibrary: (word: string) => req<{ word: LibraryWord | null }>('GET', '/library/find?word=' + encodeURIComponent(word)),
  /** For up to 10 family member words: library id and my word id, if any. */
  familyStatus: (words: string[]) => req<{ items: FamilyStatusItem[] }>('POST', '/library/family-status', { words }),
  saveFromLibrary: (id: string) => req<{ word: Word; tag: string }>('POST', '/library/' + id + '/save'),
  /** Suggest another Vietnamese meaning for a library word (an admin approves it). */
  suggestMeaning: (id: string, vi: string) => req<{ status: 'exists' | 'pending' }>('POST', '/library/' + id + '/meanings', { vi }),
  shareToLibrary: (wordId: string, topic: Topic) => req<LibraryWord>('POST', '/library/share', { wordId, topic }),
  unshare: (id: string) => req<void>('DELETE', '/library/' + id),

  courses: (scope: 'joined' | 'mine' | 'public') => req<CourseSummary[]>('GET', '/courses?scope=' + scope),
  createCourse: (c: CourseInput) => req<CourseDetail>('POST', '/courses', c),
  course: (id: string) => req<CourseDetail>('GET', '/courses/' + id),
  updateCourse: (id: string, c: Partial<CourseInput>) => req<CourseDetail>('PATCH', '/courses/' + id, c),
  deleteCourse: (id: string) => req<void>('DELETE', '/courses/' + id),
  /** Fills the days with random built-in library words (owner only, no AI). */
  autoFillCourse: (id: string, body: AutoFillInput) => req<AutoFillResult>('POST', '/courses/' + id + '/auto-fill', body),
  /** Replaces the words of one day (owner only). */
  setCourseDay: (id: string, day: number, words: CourseWord[]) => req<CourseDetail>('PUT', '/courses/' + id + '/days/' + day, { words }),
  /** Word details for a course: the library's entry, or generated (daily limit). Not saved until the day is PUT. */
  courseAiWord: (word: string) => req<AiWordResult>('POST', '/courses/ai-word', { word }),
  shareCourseWord: (id: string, day: number, index: number, topic?: Topic) =>
    req<CourseDetail>('POST', '/courses/' + id + '/days/' + day + '/words/' + index + '/library', topic ? { topic } : {}),
  joinCourseByCode: (code: string) => req<CourseDetail>('POST', '/courses/join', { code }),
  joinCourse: (id: string) => req<CourseDetail>('POST', '/courses/' + id + '/join'),
  leaveCourse: (id: string) => req<void>('DELETE', '/courses/' + id + '/enrollment'),
  /** Marks a day as learned and saves the listed words to My Vocabulary (`[]` = none; omitted = all). */
  learnCourseDay: (id: string, day: number, save?: string[]) =>
    req<LearnResult>('POST', '/courses/' + id + '/days/' + day + '/learn', save ? { save } : undefined),
  /** Saves some words of an open day to My Vocabulary without marking the day as learned. */
  saveCourseWords: (id: string, day: number, words: string[]) =>
    req<SaveWordsResult>('POST', '/courses/' + id + '/days/' + day + '/words/save', { words }),
  /** Opening the homework starts its timer (time breaks ties), so only call this when the learner starts. */
  getHomework: (id: string, day: number) => req<Homework>('GET', '/courses/' + id + '/days/' + day + '/homework'),
  /** Report a homework question (by its number, 0-based) the learner thinks is wrong; the admins see it. */
  reportHomeworkQuestion: (courseId: string, day: number, index: number, reason: 'wrong-answer' | 'unclear' | 'other', note = '') =>
    req<{ id: string; status: string }>('POST', '/question-reports', { courseId, day, source: 'homework', index, reason, note }),
  /** One answer per question, in order ('' when left blank). Can be handed in once. */
  submitHomework: (id: string, day: number, answers: string[]) =>
    req<HomeworkResult>('POST', '/courses/' + id + '/days/' + day + '/homework', { answers }),
  /** Practice before the homework. Not graded: answers are included and checked on the device. */
  getWarmup: (id: string, day: number) => req<Warmup>('GET', '/courses/' + id + '/days/' + day + '/warmup'),
  /** Marks a day's warm-up as done: with the practice result when finished, without one when skipped. */
  /** The grammar of a day's example sentences (Learn step). */
  courseGrammar: (id: string, day: number) => req<{ items: { word: string; ex: string; grammar: GrammarView }[] }>('GET', '/courses/' + id + '/days/' + day + '/grammar'),
  /** results: each answer (the question's word, right or wrong), so the next warm-ups know which words are still weak. */
  warmupDone: (id: string, day: number, result?: { correct: number; total: number; results?: { word: string; ok: boolean }[] }) =>
    req<{ warmedUp: number[] }>('POST', '/courses/' + id + '/days/' + day + '/warmup/done', result ?? {}),
  /** The day's listening dialogue, or `dialogue: null` when the owner hasn't added one. */
  getListening: (id: string, day: number) => req<Listening>('GET', '/courses/' + id + '/days/' + day + '/listening'),
  /** Marks a day's listening as done: with the result when finished, without one when skipped. */
  listeningDone: (id: string, day: number, result?: { correct: number; total: number }) =>
    req<{ listened: number[] }>('POST', '/courses/' + id + '/days/' + day + '/listening/done', result ?? {}),

  /* question bank (owner) */
  courseQuestions: (id: string, day: number) => req<BankItem[]>('GET', '/courses/' + id + '/questions?day=' + day),
  /** The word sentence bank's sentences for a day's words (owner). */
  bankSentences: (id: string, day: number) => req<{ words: BankWord[] }>('GET', '/courses/' + id + '/days/' + day + '/sentence-bank'),
  /** Turn picked bank sentences into the day's questions (approved). */
  addFromBank: (id: string, day: number, items: { id: string; kind: 'tense' | 'tenseChoice' }[]) =>
    req<{ added: number; skipped: number; items: BankItem[] }>('POST', '/courses/' + id + '/days/' + day + '/sentence-bank', { items }),
  /** Can take 10–40 s. New items wait for approval. */
  generateQuestions: (id: string, day: number, opts: { tenses?: Tense[]; perWord?: number }) =>
    req<GenerateResult>('POST', '/courses/' + id + '/days/' + day + '/questions/generate', opts),
  /** Written by the owner, so approved straight away. A recap replaces the day's recap. */
  createQuestion: (id: string, day: number, q: BankItemInput) => req<BankItem>('POST', '/courses/' + id + '/days/' + day + '/questions', q),
  updateQuestion: (id: string, qid: string, q: Partial<BankItemInput> & { status?: BankStatus }) =>
    req<BankItem>('PATCH', '/courses/' + id + '/questions/' + qid, q),
  /** Written (or pasted) by the owner, so approved straight away; replaces the day's approved dialogue. 400 with the first problem. */
  createDialogue: (id: string, day: number, data: unknown) =>
    req<BankItem>('POST', '/courses/' + id + '/days/' + day + '/questions', { kind: 'dialogue', data }),
  /** Can take up to ~45 s. The new dialogue waits for approval. 422 when AI isn't available, 429 at the daily limit. */
  generateDialogue: (id: string, day: number) => req<GenerateDialogueResult>('POST', '/courses/' + id + '/days/' + day + '/dialogue/generate'),
  setQuestionsStatus: (id: string, ids: string[], status: BankStatus) => req<unknown>('POST', '/courses/' + id + '/questions/status', { ids, status }),
  deleteQuestion: (id: string, qid: string) => req<void>('DELETE', '/courses/' + id + '/questions/' + qid),

  getLeaderboard: (id: string, day?: number) => req<Leaderboard>('GET', '/courses/' + id + '/leaderboard' + (day ? '?day=' + day : '')),

  /* members (owner only; 403 for anyone else) */
  courseMembers: (id: string) => req<CourseMembers>('GET', '/courses/' + id + '/members'),
  courseMember: (id: string, userId: string) => req<MemberDetail>('GET', '/courses/' + id + '/members/' + userId),
  /** Removes a learner and their homework. 400 for the owner themself, 404 when not a member. */
  removeCourseMember: (id: string, userId: string) => req<void>('DELETE', '/courses/' + id + '/members/' + userId),

  /* notifications (both GETs also make the server check for new ones) */
  /** Newest first; `before` (ms) pages back to older ones. */
  notifications: (before?: number, limit = 30) =>
    req<NotePage>('GET', '/notifications?limit=' + limit + (before ? '&before=' + before : '')),
  notificationsUnread: () => req<{ unread: number }>('GET', '/notifications/unread'),
  markNotesRead: (ids: string[]) => req<{ unread: number }>('POST', '/notifications/read', { ids }),
  markAllNotesRead: () => req<{ unread: number }>('POST', '/notifications/read', { all: true }),
  deleteNote: (id: string) => req<void>('DELETE', '/notifications/' + id),
  /** Registers this phone's Expo push token for the signed-in user. */
  registerPushToken: (token: string, platform: 'ios' | 'android') => req<unknown>('POST', '/notifications/push-token', { token, platform }),
  /** Sends a test push to my phones now; what the push service said for each one. */
  pushTest: () => req<{ devices: number; results: { status: string; error?: string }[] }>('POST', '/notifications/push-test'),
  /** Stops pushes to this phone (on logout). */
  unregisterPushToken: (token: string) => req<unknown>('DELETE', '/notifications/push-token', { token }),

  /* grammar */
  /** All lessons in lesson order (foundations first), with my mastery. */
  grammar: () => req<GrammarList>('GET', '/grammar'),
  /** 404 for an unknown lesson. */
  grammarLesson: (tense: string) => req<GrammarLesson>('GET', '/grammar/' + encodeURIComponent(tense)),
  /**
   * `mode`: a lesson id with drills, 'mix' / 'mix-tenses' / 'mix-foundations' (weighted towards my weakest lessons),
   * or 'daily' (today's practice: drills I got wrong lately first, then weak lessons). 400 for the cheat sheet.
   */
  grammarPractice: (mode: string, n = 10) => req<GrammarPractice>('GET', '/grammar/practice?mode=' + encodeURIComponent(mode) + '&n=' + n),
  /** Grades the answers and updates my mastery. */
  submitGrammar: (answers: GrammarAnswer[]) => req<GrammarResult>('POST', '/grammar/practice', { answers }),
  /** The placement test (about 19 typed / multiple-choice questions) and my last result. */
  grammarPlacement: () => req<{ questions: GrammarQuestion[]; last: GrammarPlacement | null }>('GET', '/grammar/placement'),
  /** Grades the placement test, sets each lesson's starting mastery and recommends 3 lessons. */
  submitPlacement: (answers: GrammarAnswer[]) => req<GrammarPlacementResult>('POST', '/grammar/placement', { answers }),

  /* dictation */
  /** All sets with my mastery, and whether I've practised today. */
  dictation: () => req<DictationList>('GET', '/dictation'),
  /** 404 for an unknown set. */
  dictationSet: (id: string) => req<DictationSetDetail>('GET', '/dictation/' + encodeURIComponent(id)),
  /** `mode`: a set id, 'mix' (weakest sets first) or 'daily' (recent mistakes first). `n` 5–20 (for passages it counts passages, max 3). */
  dictationPractice: (mode: string, n = 10) => req<DictationPractice>('GET', '/dictation/practice?mode=' + encodeURIComponent(mode) + '&n=' + n),
  /** Grades answers (the app sends one per Check) and updates my mastery. */
  submitDictation: (answers: DictationAnswer[]) => req<DictationSubmitResult>('POST', '/dictation/practice', { answers }),
  /** Stateless grading of any sentences (used by "From my words"). */
  gradeDictation: (items: { text: string; typed: string }[]) => req<{ results: DictationGrade[] }>('POST', '/dictation/grade', { items })
};
