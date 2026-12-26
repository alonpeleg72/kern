// A document that uses every feature. The tests compile it; `node examples/tour.ts` writes assets/Tour, which the File menu opens.
import { writeFileSync } from 'node:fs';
import { APP_NAME, FILE_EXT, FORMAT_VERSION } from '../shared/app.ts';

type Json = Record<string, any>;
const t = (text: string, ...marks: (string | Json)[]): Json => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}) });
const n = (type: string, attrs: Json = {}, content?: Json[]): Json => ({ type, attrs, ...(content ? { content } : {}) });
const inline = (items: (string | Json)[]) => items.map((item) => (typeof item === 'string' ? t(item) : item));
const p = (...items: (string | Json)[]) => n('paragraph', {}, inline(items));
const styled = (attrs: Json, ...items: (string | Json)[]) => n('paragraph', attrs, inline(items));
const heading = (level: number, text: string, label = '') => n('heading', { level, label }, [t(text)]);
const m = (latex: string) => n('mathInline', { latex });
const li = (...content: Json[]) => n('listItem', {}, content);
const code = (type: string, text: string, attrs: Json) => n(type, attrs, [t(text)]);
const cell = (type: string, text: string, attrs: Json = {}) => n(type, attrs, [p(text)]);
const style = (attrs: Json) => ({ type: 'textStyle', attrs });

const PIXEL = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#1c66dc"/><circle cx="80" cy="45" r="30" fill="#ffd43b"/></svg>');

export const settings: Json = {
  title: 'סיור ב־Kern', author: 'צוות הפרויקט', date: '', lang: 'he',
  bibliography: '@book{knuth,\n  author = {Donald E. Knuth},\n  title = {The TeXbook},\n  publisher = {Addison-Wesley},\n  year = {1984}\n}',
};

export const tour: Json = n('doc', {}, [
  n('contents'),
  heading(1, 'טקסט', 'sec:text'),
  p('פסקה עם ', t('מודגש', 'bold'), ', ', t('קו תחתון', 'underline'), ', ', t('קו חוצה', 'strike'), ', ', t('צבע', style({ color: '#c92a2a' })), ', ',
    t('הדגשה', { type: 'highlight', attrs: { color: '#ffec99' } }), ', ', t('גופן אחר', style({ fontFamily: 'Arial', fontSize: '15pt' })), ' ו־', t('code()', 'code'), '. גם צה"ל נכתב נכון, ו־English באמצע.'),
  p('An English paragraph is detected and set from left to right, with ', t('italics', 'italic'), ', x', t('2', 'superscript'), ' and H', t('2', 'subscript'), 'O.'),
  styled({ align: 'center', fill: '#e7f5ff' }, 'פסקה ממורכזת עם רקע'),
  styled({ align: 'justify', indent: 2, spacing: 1.5 }, 'פסקה מוזחת ומיושרת לשני הצדדים, עם רווח של שורה וחצי. הטקסט ארוך מספיק כדי לגלוש לשורה נוספת ולהראות את היישור ואת הרווח בין השורות בפועל.'),
  n('bulletList', {}, [li(p('פריט ראשון')), li(p('פריט שני'), n('orderedList', { numbering: '(א)' }, [li(p('תת־פריט')), li(p('עוד אחד'))]))]),
  n('orderedList', { numbering: 'i.', start: 3 }, [li(p('Third in English')), li(p('Fourth'))]),
  heading(1, 'מתמטיקה וקוד'),
  p('נוסחה בשורה ', m('f(x)=\\frac{a}{b}+\\sqrt{x}'), ' ובתצוגה:'),
  n('mathBlock', { latex: '\\int_0^1 x^2\\differentialD x=\\frac13 \\quad\\text{לכל }n\\in\\mathbb{N}', label: 'eq:int' }),
  n('mathBlock', { latex: '\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}\\quad |x|=\\begin{cases}x & \\text{אם }x\\ge0\\\\ -x & \\text{אחרת}\\end{cases}', numbered: 'yes' }),
  code('codeBlock', 'def greet(name):\n    # comment\n    for i in range(3):\n        print(f"hi {name}")', { language: 'python', title: 'greet.py', numbers: true, start: 10, keywords: 'greet, name', keywordColor: '#c01c28', background: '#f6f6f6', frame: true }),
  code('algorithm', 'קלט: מערך $A$ באורך $n$\nfor $i = 1$ to $n$ do\n  if $A[i] > m$ then\n    $m \\gets A[i]$ // update\nreturn $m$', { title: 'מקסימום', label: 'alg:max' }),
  heading(1, 'תיבות וסביבות'),
  n('environment', { kind: 'theorem', title: 'פיתגורס', numbered: true, label: 'thm:pyt' }, [p('במשולש ישר זווית ', m('a^2+b^2=c^2'), '.')]),
  n('environment', { kind: 'proof', numbered: true }, [p('נובע מתוך ', n('reference', { target: 'eq:int' }), '.')]),
  n('environment', { kind: 'definition', numbered: true, plain: true }, [p('הגדרה פשוטה, בלי מסגרת.')]),
  n('box', { title: 'תיבת טקסט', fill: '#e8f1ff', stroke: '#1c66dc', thickness: 1, radius: 4, inset: 0.8, width: '100%', align: 'start', breakable: true }, [p('תוכן התיבה.')]),
  n('box', { title: '', fill: '#fff9db', stroke: '#f08c00', thickness: 1, radius: 4, inset: 0.8, width: 'auto', align: 'center', breakable: true }, [n('mathBlock', { latex: 'e^{i\\pi}+1=0' })]),
  p('ראו את ', n('reference', { target: 'thm:pyt' }), ', ', n('reference', { target: 'alg:max' }), ', ', n('reference', { target: 'fig:img' }), ' ו־', n('reference', { target: 'sec:text' }), ', או את ',
    t('האתר של Typst', { type: 'link', attrs: { href: 'https://typst.app' } }), '. לוגואים: ', n('logo', { name: 'latex' }), ', ', n('logo', { name: 'tex' }), ', ', n('logo', { name: 'lyx' }), ', ', n('logo', { name: 'typst' }), ', ', n('logo', { name: 'kern' }), '.'),
  heading(1, 'גרפיקה'),
  n('drawing', { scale: 100, align: 'center', shapes: [
    { kind: 'rect', points: [[0, 0], [3, 1.5]], stroke: '#1c7ed6', fill: '#e7f5ff', thickness: 1, dashed: false, text: 'קלט $x$' },
    { kind: 'arrow', points: [[3, 0.75], [5, 0.75]], stroke: '#000000', fill: '', thickness: 1, dashed: false, text: '' },
    { kind: 'circle', points: [[6, 0.75], [7, 0.75]], stroke: '#e03131', fill: '', thickness: 1.5, dashed: true, text: '$f(x)$' },
  ] }),
  p('ומה שאין ב־Typst כתוב ב־LaTeX: ', m('\\ce{2H2 + O2 -> 2H2O}'), ', ', m('\\boxed{E=mc^2}'), ', וגם TikZ:'),
  code('latex', '\\begin{tikzcd}\n  A \\arrow[r, "f"] \\arrow[d] & B \\arrow[d, "g"] \\\\\n  C \\arrow[r] & D\n\\end{tikzcd}', { scale: 120, align: 'center' }),
  n('environment', { kind: 'theorem', title: 'Lagrange', numbered: true, label: 'thm:lag' }, [p('An English theorem in a Hebrew document is set in English, by itself: ', m('|H|'), ' divides ', m('|G|'), '.')]),
  n('float', { kind: 'image', placement: 'none', columns: 2, label: 'fig:img' }, [
    n('image', { src: PIXEL, width: 80, align: 'center', alt: 'a circle' }), n('image', { src: PIXEL, width: 50, align: 'center', alt: '' }),
    n('caption', {}, inline(['שתי תמונות זו לצד זו, עם ', m('x^2'), ' בכיתוב'])),
  ]),
  n('float', { kind: 'table', placement: 'auto', columns: 1, captionTop: true, label: 'tab:t' }, [
    n('table', { lines: 'book', cellAlign: 'center' }, [
      n('tableRow', {}, [cell('tableHeader', 'שם'), cell('tableHeader', 'ציון'), cell('tableHeader', 'הערה')]),
      n('tableRow', {}, [cell('tableCell', 'א'), cell('tableCell', '95', { rowspan: 2 }), cell('tableCell', 'טוב')]),
      n('tableRow', {}, [cell('tableCell', 'ב'), cell('tableCell', 'מצוין')]),
    ]), n('caption', {}, [t('טבלה צפה')]),
  ]),
  n('quote', { attribution: 'דונלד קנות׳' }, [p('אופטימיזציה מוקדמת היא שורש כל רע.')]),
  p('אימוג׳י 😀 🎉 ✨ והערת שוליים', n('footnote', { text: 'עם מתמטיקה $x^2$.' }), ', וציטוט ', n('citation', { key: 'knuth', supplement: '12' }), '.'),
  p('הערה שלא מודפסת', n('note', { kind: 'note', text: 'לבדוק את המקור' }), '.'),
  n('noteBlock', { kind: 'comment', title: 'לעצמי' }, [p('כל מה שכאן נשאר במסמך, ולא מודפס.')]),
  n('divider'), n('verticalSpace', { amount: 1 }),
  p('א', n('horizontalSpace', { stretch: true }), 'ב'),
  code('rawTypst', '#text(fill: gradient.linear(red, blue))[Raw Typst]', {}),
  n('pageBreak'),
  n('bibliography'),
]);

if (import.meta.main) {
  const file = new URL(`../assets/Tour${FILE_EXT}`, import.meta.url);
  writeFileSync(file, JSON.stringify({ app: APP_NAME, version: FORMAT_VERSION, settings, content: tour }, null, 1));
}
