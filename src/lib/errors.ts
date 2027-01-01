// Every failure the user sees is in Arabic. The database speaks English, and a
// raw "column reference id is ambiguous" on a screen tells him nothing; these
// map the ones that can happen to a sentence he can act on, with the technical
// detail kept in brackets so a real bug can still be reported.

const ARABIC = /[\u0600-\u06FF]/;

const RULES: [RegExp, string][] = [
  [
    /column reference .* is ambiguous|42702/i,
    'حصلت مشكلة في البرنامج نفسه (عمود مكرر في استعلام قاعدة البيانات)، مش في اللي كتبته. ابعتها للمبرمج.',
  ],
  [
    /could not find the function|function .* does not exist|PGRST202|42883/i,
    'نسخة قاعدة البيانات أقدم من نسخة البرنامج: تحديث قاعدة البيانات (الترحيل) مش متطبق. لازم يتطبق الأول.',
  ],
  [
    /relation .* does not exist|42P01/i,
    'في جدول أو قائمة ناقصة في قاعدة البيانات: تحديث قاعدة البيانات (الترحيل) مش متطبق.',
  ],
  [/duplicate key value|23505/i, 'الحاجة دي متسجلة قبل كده، مش هينفع تتسجل مرتين.'],
  [/violates foreign key|23503/i, 'مش قادر أحفظ لأن في بيانات مرتبطة ناقصة أو متمسوحة.'],
  [/violates check constraint|23514/i, 'في خانة فيها قيمة مش مقبولة. راجع الأرقام والتواريخ.'],
  [/row-level security|42501|permission denied/i, 'مش مسموح لك بالعملية دي على حسابك.'],
  [/JWT|not signed in|NOT_SIGNED_IN/i, 'الجلسة انتهت. سجّل الدخول تاني.'],
  [/Failed to fetch|NetworkError|Load failed|ERR_NETWORK/i, 'النت قطع. جرّب تاني.'],
  [/SUPABASE_NOT_CONFIGURED/i, 'البرنامج مش متوصل بقاعدة البيانات.'],
];

export function arError(problem: any): string {
  const raw = typeof problem === 'string' ? problem : String(problem?.message || problem || '');
  const text = raw.trim();
  if (!text) return 'حصلت مشكلة، جرّب تاني.';
  // the database functions of this app already raise their messages in Arabic
  if (ARABIC.test(text)) return text;
  for (const [pattern, message] of RULES) {
    if (pattern.test(text)) return `${message} (${text})`;
  }
  return `حصلت مشكلة مش معروفة. جرّب تاني، ولو اتكررت ابعتها للمبرمج. (${text})`;
}
