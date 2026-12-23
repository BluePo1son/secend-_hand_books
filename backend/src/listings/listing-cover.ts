import { ListingCategory } from '@prisma/client';

const COVER_PLACEHOLDER: Record<ListingCategory, string> = {
  TEXTBOOK: 'cover_textbook',
  EXAM_PREP: 'cover_exam_prep',
  LITERATURE: 'cover_literature',
  REFERENCE: 'cover_reference',
};

export function coverPlaceholderFor(category: ListingCategory): string {
  return COVER_PLACEHOLDER[category];
}
