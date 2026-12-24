import { resolveBookCover } from '../../utils/book-cover';

const CATEGORY_TONE: Record<string, string> = {
  TEXTBOOK: 'tone-textbook',
  EXAM_PREP: 'tone-exam',
  LITERATURE: 'tone-literature',
  REFERENCE: 'tone-reference',
};

function hashText(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

Component({
  properties: {
    title: { type: String, value: '' },
    author: { type: String, value: '' },
    category: { type: String, value: 'TEXTBOOK' },
    categoryLabel: { type: String, value: '' },
    size: { type: String, value: 'card' },
    /** 卖家实拍封面完整地址；为空时回退到按书名匹配的平台真实书封。 */
    imageSrc: { type: String, value: '' },
  },
  data: {
    motif: 0,
    serial: '01',
    toneClass: 'tone-textbook',
    coverSrc: '',
    fallbackSrc: '',
    coverFailed: false,
  },
  observers: {
    'title, author, category, imageSrc': function recompute() {
      const title = String(this.data.title ?? '');
      const author = String(this.data.author ?? '');
      const category = String(this.data.category ?? 'TEXTBOOK');
      const imageSrc = String(this.data.imageSrc ?? '');
      const seed = hashText(`${title}|${author}|${category}`);
      const motif = seed % 4;
      const serial = String((seed % 97) + 1).padStart(2, '0');
      const toneClass = CATEGORY_TONE[category] ?? CATEGORY_TONE.TEXTBOOK;
      const fallbackSrc = resolveBookCover(title, category);
      this.setData({
        motif,
        serial,
        toneClass,
        fallbackSrc,
        coverSrc: imageSrc || fallbackSrc,
        coverFailed: false,
      });
    },
  },
  methods: {
    onCoverError() {
      const { coverSrc, fallbackSrc } = this.data;
      if (fallbackSrc && coverSrc && coverSrc !== fallbackSrc) {
        this.setData({ coverSrc: fallbackSrc, coverFailed: false });
        return;
      }
      this.setData({ coverFailed: true });
    },
  },
});
