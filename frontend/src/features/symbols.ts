// Emojis, special characters and logos.
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { jsonAttribute, type Feature } from '../core/feature.ts';
import { pickSymbol, type SymbolGroup } from '../ui/symbol-picker.ts';

const LOGOS = { latex: 'LaTeX', tex: 'TeX', lyx: 'LyX', typst: 'Typst', kern: 'Kern' };

const words = (list: string): SymbolGroup['items'] => list.trim().split(/\s*\n\s*/).flatMap((line) =>
  line.split(/\s{2,}/).map((entry) => { const [symbol, ...name] = entry.split(' '); return [symbol!, name.join(' ')] as const; }));

const CHARACTERS: SymbolGroup[] = [
  { name: 'Invisible', items: [['\u00a0', 'no-break space', '␣'], ['\u202f', 'narrow no-break space', '⍽'], ['\u2003', 'em space', '␣␣'], ['\u00ad', 'soft hyphen', '-?'], ['\u200e', 'left-to-right mark', 'LRM'], ['\u200f', 'right-to-left mark', 'RLM']] },
  { name: 'Punctuation', items: words('– en dash  — em dash  … ellipsis  „ low quote  “ left quote  ” right quote  « guillemet  » guillemet  • bullet  · middle dot  † dagger  ‡ double dagger  § section  ¶ paragraph  ¿ inverted question  ¡ inverted exclamation') },
  { name: 'Hebrew', items: words('־ maqaf  ״ gershayim  ׳ geresh  ׀ paseq  ₪ shekel  ﬞ varika  װ double vav  ױ vav yod  ײ double yod') },
  { name: 'Signs', items: words('© copyright  ® registered  ™ trademark  ° degree  ‰ per mille  € euro  £ pound  ¥ yen  ¢ cent  № numero  ✓ check  ✗ cross  ★ star  ☆ outline star  ♠ spade  ♥ heart  ♦ diamond  ♣ club') },
  { name: 'Arrows', items: words('← left  → right  ↑ up  ↓ down  ↔ left right  ⇐ double left  ⇒ implies  ⇔ iff  ↦ maps to  ↪ hook  ↻ clockwise') },
  { name: 'Letters', items: words('é e acute  è e grave  ê e circumflex  ë e diaeresis  à a grave  ä a diaeresis  å a ring  ç c cedilla  ñ n tilde  ö o diaeresis  ø o slash  ü u diaeresis  ß eszett  æ ae  œ oe') },
];

const EMOJIS: SymbolGroup[] = [
  { name: 'Faces', items: words(`😀 grin  😂 joy laugh  🙂 smile  😉 wink  😍 love  😎 cool  🤔 think  😅 sweat  😭 cry  😡 angry  😱 scream  🥳 party  😴 sleep  🤯 mind blown  🙃 upside down  🤓 nerd  😇 angel  🤖 robot  💀 skull  👻 ghost`) },
  { name: 'Hands', items: words(`👍 thumbs up yes  👎 thumbs down no  👏 clap  🙏 please thanks  💪 strong  👀 eyes  👋 wave  🤝 handshake  ✌️ peace  👉 point right  👈 point left  ✍️ write`) },
  { name: 'Study', items: words(`📚 books  📖 book  📝 memo note  ✏️ pencil  📐 triangle ruler  📏 ruler  🧮 abacus  🔬 microscope  🧪 test tube  🧠 brain  💡 idea bulb  🎓 graduate  💻 laptop code  📈 chart up  📉 chart down  📊 bar chart  🗓️ calendar  ⏰ clock alarm`) },
  { name: 'Marks', items: words(`✅ check done  ❌ cross wrong  ⚠️ warning  ❗ exclamation  ❓ question  ⭐ star  ✨ sparkles  🔥 fire  🎉 party tada  🎯 target  🚀 rocket  🏆 trophy  ❤️ heart  💯 hundred  🔴 red  🟡 yellow  🟢 green  🔵 blue  📌 pin  🔑 key`) },
  { name: 'Things', items: words(`☀️ sun  🌙 moon  🌈 rainbow  🌳 tree  🌹 rose  🐱 cat  🐶 dog  🦊 fox  🐍 snake python  🐢 turtle  🍎 apple  🍕 pizza  ☕ coffee  🍺 beer  ⚽ ball  🎲 dice  🎵 music  🏠 house  ✈️ plane  🇮🇱 israel flag`) },
];

const Logo = Node.create({
  name: 'logo', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ name: jsonAttribute('name', 'latex')! }),
  parseHTML: () => [{ tag: 'span[data-type="logo"]' }],
  renderHTML: ({ node, HTMLAttributes }) =>
    ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'logo', class: 'logo' }), LOGOS[node.attrs.name as keyof typeof LOGOS] ?? '?'],
});

/** Marks emoji, so that they keep their colours on dark paper. */
const EMOJI = /(?:\p{Emoji_Presentation}|\p{Emoji}\uFE0F)(?:\p{Emoji_Modifier}|\u200D\p{Emoji}\uFE0F?|\p{Regional_Indicator})*/gu;
const EmojiColours = Extension.create({
  name: 'emojiColours',
  addProseMirrorPlugins: () => [new Plugin({ props: { decorations: ({ doc }) => {
    const found: Decoration[] = [];
    doc.descendants((node, pos) => {
      for (const { index, 0: text } of node.text?.matchAll(EMOJI) ?? []) found.push(Decoration.inline(pos + index, pos + index + text.length, { class: 'emoji' }));
    });
    return DecorationSet.create(doc, found);
  } } })],
});

const pick = (title: string, groups: SymbolGroup[]) => async (editor: Editor) => {
  const symbol = await pickSymbol(title, groups);
  if (symbol) editor.chain().focus().insertContent({ type: 'text', text: symbol }).run();
};

export const symbols: Feature = {
  name: 'symbols',
  extensions: [Logo, EmojiColours],
  nodes: { logo: ({ attrs }) => (attrs?.name in LOGOS ? `#logo-${attrs!.name}` : '') },
  insert: [
    { label: 'Emoji…', icon: '😀', run: pick('Emoji', EMOJIS) },
    { label: 'Special character…', icon: 'Ω', run: pick('Special character', CHARACTERS) },
    ...Object.entries(LOGOS).map(([name, label]) => ({
      label: `${label} logo`, icon: '✦',
      run: (editor: Editor) => void editor.chain().focus().insertContent({ type: 'logo', attrs: { name } }).run(),
    })),
  ],
};
