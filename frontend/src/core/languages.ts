// The languages documents can be in. To add one, add a line to LANGUAGES; Typst names the rest (contents, figures, dates) itself.
import type { Direction } from './feature.ts';

/** What the names below are of, in this order. */
const KINDS = ['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'exercise', 'solution', 'remark', 'proof', 'claim', 'property', 'question', 'problem', 'notation', 'algorithm'];
type Script = 'latin' | 'hebrew' | 'arabic' | 'greek' | 'cyrillic' | 'han' | 'kana' | 'hangul';
interface Language { name: string; script: Script; kinds: string; /** Frequent short words, to tell languages with the same letters apart. */ words?: string }

export const LANGUAGES: Record<string, Language> = {
  en: { name: 'English', script: 'latin', kinds: 'Theorem,Lemma,Proposition,Corollary,Definition,Example,Exercise,Solution,Remark,Proof,Claim,Property,Question,Problem,Notation,Algorithm', words: 'the of and is that for with are this it be as we if then every an let there has by not from which' },
  he: { name: 'Hebrew · עברית', script: 'hebrew', kinds: 'משפט,למה,טענה,מסקנה,הגדרה,דוגמה,תרגיל,פתרון,הערה,הוכחה,טענה,תכונה,שאלה,בעיה,סימון,אלגוריתם' },
  ar: { name: 'Arabic · العربية', script: 'arabic', kinds: 'مبرهنة,تمهيدية,قضية,نتيجة,تعريف,مثال,تمرين,حل,ملاحظة,برهان,ادعاء,خاصية,سؤال,مسألة,ترميز,خوارزمية' },
  bg: { name: 'Bulgarian · български', script: 'cyrillic', kinds: 'Теорема,Лема,Твърдение,Следствие,Определение,Пример,Упражнение,Решение,Забележка,Доказателство,Твърдение,Свойство,Въпрос,Задача,Означение,Алгоритъм', words: 'е на се да за от са че по с като който не' },
  zh: { name: 'Chinese · 中文', script: 'han', kinds: '定理,引理,命题,推论,定义,例,练习,解,注,证明,断言,性质,问题,问题,记号,算法' },
  hr: { name: 'Croatian · hrvatski', script: 'latin', kinds: 'Teorem,Lema,Propozicija,Korolar,Definicija,Primjer,Zadatak,Rješenje,Napomena,Dokaz,Tvrdnja,Svojstvo,Pitanje,Problem,Oznaka,Algoritam', words: 'je se na da u i nije su za koji koja od ako svaki neka vrijedi ima postoji' },
  cs: { name: 'Czech · čeština', script: 'latin', kinds: 'Věta,Lemma,Tvrzení,Důsledek,Definice,Příklad,Cvičení,Řešení,Poznámka,Důkaz,Tvrzení,Vlastnost,Otázka,Úloha,Značení,Algoritmus', words: 'je se na že v a není jsou pro který která ke každý každá nechť má platí když také' },
  da: { name: 'Danish · dansk', script: 'latin', kinds: 'Sætning,Lemma,Proposition,Korollar,Definition,Eksempel,Øvelse,Løsning,Bemærkning,Bevis,Påstand,Egenskab,Spørgsmål,Problem,Notation,Algoritme', words: 'og er at det en som på for ikke af har til hvis være enhver lad også hver' },
  nl: { name: 'Dutch · Nederlands', script: 'latin', kinds: 'Stelling,Lemma,Propositie,Gevolg,Definitie,Voorbeeld,Opgave,Oplossing,Opmerking,Bewijs,Bewering,Eigenschap,Vraag,Probleem,Notatie,Algoritme', words: 'het een van de en is dat niet met voor op zijn als elke er heeft wordt laat dan ook' },
  fi: { name: 'Finnish · suomi', script: 'latin', kinds: 'Lause,Lemma,Propositio,Seuraus,Määritelmä,Esimerkki,Harjoitus,Ratkaisu,Huomautus,Todistus,Väite,Ominaisuus,Kysymys,Ongelma,Merkintä,Algoritmi', words: 'on ja ei se että ovat joka jos niin olkoon kaikki myös kun jokaisella tämä voidaan' },
  fr: { name: 'French · français', script: 'latin', kinds: 'Théorème,Lemme,Proposition,Corollaire,Définition,Exemple,Exercice,Solution,Remarque,Démonstration,Affirmation,Propriété,Question,Problème,Notation,Algorithme', words: 'le la les des est et une un dans pour que qui du sur pas avec tout toute soit il on par au ce cette sont' },
  de: { name: 'German · Deutsch', script: 'latin', kinds: 'Satz,Lemma,Proposition,Korollar,Definition,Beispiel,Aufgabe,Lösung,Bemerkung,Beweis,Behauptung,Eigenschaft,Frage,Problem,Notation,Algorithmus', words: 'der die das und ist ein eine nicht mit für den von zu dem es sei wenn jede jeder hat sind auch wir' },
  el: { name: 'Greek · ελληνικά', script: 'greek', kinds: 'Θεώρημα,Λήμμα,Πρόταση,Πόρισμα,Ορισμός,Παράδειγμα,Άσκηση,Λύση,Παρατήρηση,Απόδειξη,Ισχυρισμός,Ιδιότητα,Ερώτηση,Πρόβλημα,Συμβολισμός,Αλγόριθμος' },
  hu: { name: 'Hungarian · magyar', script: 'latin', kinds: 'Tétel,Lemma,Állítás,Következmény,Definíció,Példa,Feladat,Megoldás,Megjegyzés,Bizonyítás,Állítás,Tulajdonság,Kérdés,Probléma,Jelölés,Algoritmus', words: 'a az és hogy egy nem van minden is ha akkor legyen ez csak létezik vagy' },
  id: { name: 'Indonesian · Bahasa Indonesia', script: 'latin', kinds: 'Teorema,Lema,Proposisi,Akibat,Definisi,Contoh,Latihan,Solusi,Catatan,Bukti,Klaim,Sifat,Pertanyaan,Masalah,Notasi,Algoritma', words: 'yang dan di adalah dengan untuk ini dari tidak setiap jika maka pada sebuah ada memiliki' },
  it: { name: 'Italian · italiano', script: 'latin', kinds: 'Teorema,Lemma,Proposizione,Corollario,Definizione,Esempio,Esercizio,Soluzione,Osservazione,Dimostrazione,Affermazione,Proprietà,Domanda,Problema,Notazione,Algoritmo', words: 'il che di è una un per non con della sono gli del la ogni sia se in ha allora nel' },
  ja: { name: 'Japanese · 日本語', script: 'kana', kinds: '定理,補題,命題,系,定義,例,演習,解答,注意,証明,主張,性質,問,問題,記法,アルゴリズム' },
  ko: { name: 'Korean · 한국어', script: 'hangul', kinds: '정리,보조정리,명제,따름정리,정의,예제,연습문제,풀이,참고,증명,주장,성질,질문,문제,표기법,알고리즘' },
  nb: { name: 'Norwegian · norsk', script: 'latin', kinds: 'Teorem,Lemma,Proposisjon,Korollar,Definisjon,Eksempel,Oppgave,Løsning,Merknad,Bevis,Påstand,Egenskap,Spørsmål,Problem,Notasjon,Algoritme', words: 'og er at det en som på for ikke av har til hvis være enhver la også hver' },
  fa: { name: 'Persian · فارسی', script: 'arabic', kinds: 'قضیه,لم,گزاره,نتیجه,تعریف,مثال,تمرین,حل,تذکر,برهان,ادعا,ویژگی,پرسش,مسئله,نمادگذاری,الگوریتم' },
  pl: { name: 'Polish · polski', script: 'latin', kinds: 'Twierdzenie,Lemat,Stwierdzenie,Wniosek,Definicja,Przykład,Ćwiczenie,Rozwiązanie,Uwaga,Dowód,Stwierdzenie,Własność,Pytanie,Problem,Oznaczenie,Algorytm', words: 'jest nie się w i z na że do to każda każdy dla ma niech jeśli oraz są który' },
  pt: { name: 'Portuguese · português', script: 'latin', kinds: 'Teorema,Lema,Proposição,Corolário,Definição,Exemplo,Exercício,Solução,Observação,Demonstração,Afirmação,Propriedade,Questão,Problema,Notação,Algoritmo', words: 'o os uma um que é não para com do da em são todo toda se seja tem ao na no então' },
  ro: { name: 'Romanian · română', script: 'latin', kinds: 'Teoremă,Lemă,Propoziție,Corolar,Definiție,Exemplu,Exercițiu,Soluție,Observație,Demonstrație,Afirmație,Proprietate,Întrebare,Problemă,Notație,Algoritm', words: 'și este în nu care pentru un o cu sunt orice are fie dacă din atunci pe la' },
  ru: { name: 'Russian · русский', script: 'cyrillic', kinds: 'Теорема,Лемма,Предложение,Следствие,Определение,Пример,Упражнение,Решение,Замечание,Доказательство,Утверждение,Свойство,Вопрос,Задача,Обозначение,Алгоритм', words: 'и в не что это на для с из если то как по всякая каждая существует' },
  sk: { name: 'Slovak · slovenčina', script: 'latin', kinds: 'Veta,Lema,Tvrdenie,Dôsledok,Definícia,Príklad,Cvičenie,Riešenie,Poznámka,Dôkaz,Tvrdenie,Vlastnosť,Otázka,Úloha,Označenie,Algoritmus', words: 'je sa na že v a nie sú pre ktorý ktorá ku každý každá nech má platí keď tiež' },
  es: { name: 'Spanish · español', script: 'latin', kinds: 'Teorema,Lema,Proposición,Corolario,Definición,Ejemplo,Ejercicio,Solución,Observación,Demostración,Afirmación,Propiedad,Pregunta,Problema,Notación,Algoritmo', words: 'el la los las una un que es para con por del se no en todo toda sea tiene y si entonces' },
  sv: { name: 'Swedish · svenska', script: 'latin', kinds: 'Sats,Lemma,Proposition,Korollarium,Definition,Exempel,Övning,Lösning,Anmärkning,Bevis,Påstående,Egenskap,Fråga,Problem,Notation,Algoritm', words: 'och är att det en ett som på för inte av har till om varje låt också' },
  tr: { name: 'Turkish · Türkçe', script: 'latin', kinds: 'Teorem,Lemma,Önerme,Sonuç,Tanım,Örnek,Alıştırma,Çözüm,Uyarı,Kanıt,İddia,Özellik,Soru,Problem,Gösterim,Algoritma', words: 'bir ve bu için ile ise değil her olan vardır olsun eğer olarak da de' },
  uk: { name: 'Ukrainian · українська', script: 'cyrillic', kinds: 'Теорема,Лема,Пропозиція,Наслідок,Означення,Приклад,Вправа,Розв’язання,Зауваження,Доведення,Твердження,Властивість,Питання,Задача,Позначення,Алгоритм', words: 'і в не що це на для з із якщо то як має кожна існує є' },
  vi: { name: 'Vietnamese · Tiếng Việt', script: 'latin', kinds: 'Định lý,Bổ đề,Mệnh đề,Hệ quả,Định nghĩa,Ví dụ,Bài tập,Lời giải,Nhận xét,Chứng minh,Khẳng định,Tính chất,Câu hỏi,Bài toán,Ký hiệu,Thuật toán', words: 'là và của một có không các cho được với mọi nếu thì trong này' },
};

const SCRIPTS: Record<Script, string> = {
  latin: 'A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF', hebrew: '\\u0590-\\u05FF\\uFB1D-\\uFB4F', arabic: '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFE',
  greek: '\\u0370-\\u03FF\\u1F00-\\u1FFF', cyrillic: '\\u0400-\\u052F', han: '\\u3400-\\u9FFF', kana: '\\u3040-\\u30FF', hangul: '\\uAC00-\\uD7AF',
};
const NAMES = Object.keys(SCRIPTS) as Script[];
const PATTERNS = NAMES.map((script) => [script, new RegExp(`[${SCRIPTS[script]}]`, 'g')] as const);
const LETTER = new RegExp(`[${Object.values(SCRIPTS).join('')}]`);

export const languageDirection = (language: string): Direction => (/^(hebrew|arabic)$/.test(LANGUAGES[language]?.script ?? '') ? 'rtl' : 'ltr');

/** "Theorem" in a language. */
export function nameOf(kind: string, language: string): string {
  const at = Math.max(0, KINDS.indexOf(kind));
  return (LANGUAGES[language] ?? LANGUAGES.en!).kinds.split(',')[at]!;
}

/** The language of the document around, or one of the others with the same letters. */
function among(script: Script, text: string): string {
  if (script === 'arabic') return /[پچژگکی]/.test(text) ? 'fa' : 'ar';
  if (script === 'cyrillic' && /[іїєґ]/i.test(text)) return 'uk';
  const candidates = Object.entries(LANGUAGES).filter(([, language]) => language.script === script);
  if (candidates.length === 1) return candidates[0]![0];
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const usual = script === 'cyrillic' ? 'ru' : 'en';
  const score = (language: Language) => {
    const known = new Set(language.words!.split(' '));
    const found = words.filter((word) => known.has(word));
    // One word alone, such as "a" or "de", says nothing.
    return new Set(found).size < 2 ? 0 : found.length;
  };
  let best = usual;
  let most = score(LANGUAGES[usual]!);
  for (const [code, language] of candidates) {
    const points = score(language);
    if (points > most) { best = code; most = points; }
  }
  return best;
}

/** The language of a whole document. */
export function detectLanguage(text: string): string {
  const counts = Object.fromEntries(PATTERNS.map(([script, pattern]) => [script, text.match(pattern)?.length ?? 0])) as Record<Script, number>;
  // Japanese is written with Chinese characters too.
  if (counts.kana && counts.kana > counts.han / 10) { counts.kana += counts.han; counts.han = 0; }
  const [script, most] = NAMES.filter((name) => name !== 'latin').map((name) => [name, counts[name]] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
  // Other texts are full of foreign names and terms in Latin letters; English ones hardly ever quote them at length.
  return among(most > counts.latin / 2 ? script : 'latin', text);
}

/** The language of one part of a document: the one around it, unless its first letter is of another script. */
export function languageOf(text: string, around: string): string {
  const first = LETTER.exec(text)?.[0];
  if (!first) return around;
  const script = PATTERNS.find(([, pattern]) => first.match(pattern))![0];
  const here = LANGUAGES[around]?.script;
  if (script === here || (here === 'kana' && script === 'han')) return around;
  return among(script === 'han' && /[\u3040-\u30FF]/.test(text) ? 'kana' : script, text);
}
