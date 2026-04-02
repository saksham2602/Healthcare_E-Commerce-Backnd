import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export const PRODUCT_CONTENT_SECTION_TYPES = [
  'ingredients',
  'suitable_for',
  'how_to_use',
  'benefits',
  'faqs',
  'reviews_summary',
  'precautions',
  'storage_instructions',
  'additional_info',
] as const;

export type ProductContentSectionType =
  (typeof PRODUCT_CONTENT_SECTION_TYPES)[number];

type SectionMeta = {
  title?: string;
  subtitle?: string;
  icon?: string;
};

export type SectionMedia = {
  src: string;
  alt?: string;
  showPlayButton?: boolean;
};

export type IngredientItem = {
  name: string;
  description?: string;
  image?: string;
};

export type BenefitItem = {
  title: string;
  description?: string;
  image?: string;
};

export type HowToUseStep = {
  title: string;
  description?: string;
};

export type FaqItem = {
  question: string;
  answer: string;
};

export type InfoPair = {
  label: string;
  value: string;
};

export type IngredientsSection = SectionMeta & {
  type: 'ingredients';
  items: IngredientItem[];
};

export type SuitableForSection = SectionMeta & {
  type: 'suitable_for';
  items: string[];
};

export type HowToUseSection = SectionMeta & {
  type: 'how_to_use';
  media?: SectionMedia;
  steps: HowToUseStep[];
};

export type BenefitsSection = SectionMeta & {
  type: 'benefits';
  items: BenefitItem[];
};

export type FaqSection = SectionMeta & {
  type: 'faqs';
  items: FaqItem[];
};

export type ReviewsSummarySection = SectionMeta & {
  type: 'reviews_summary';
  summary?: string;
  averageRating?: number;
  totalReviews?: number;
  highlights?: string[];
};

export type PrecautionsSection = SectionMeta & {
  type: 'precautions';
  text?: string;
  items?: string[];
};

export type StorageInstructionsSection = SectionMeta & {
  type: 'storage_instructions';
  text?: string;
  items?: string[];
};

export type AdditionalInfoSection = SectionMeta & {
  type: 'additional_info';
  text?: string;
  items?: InfoPair[];
};

export type ProductContentSection =
  | IngredientsSection
  | SuitableForSection
  | HowToUseSection
  | BenefitsSection
  | FaqSection
  | ReviewsSummarySection
  | PrecautionsSection
  | StorageInstructionsSection
  | AdditionalInfoSection;

export type ProductContent = {
  version: number;
  sections: ProductContentSection[];
};

const SECTION_TYPE_SET = new Set<string>(PRODUCT_CONTENT_SECTION_TYPES);
const MAX_SECTIONS = 24;
const MAX_SECTION_ITEMS = 40;

export function toCreateProductContentInput(
  value: unknown,
): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  return parseProductContent(value, 'productContent') as Prisma.InputJsonValue;
}

export function toUpdateProductContentInput(
  value: unknown,
): Prisma.InputJsonValue | Prisma.NullTypes.DbNull {
  if (value === null) {
    return Prisma.DbNull;
  }

  return parseProductContent(value, 'productContent') as Prisma.InputJsonValue;
}

export function sanitizeProductContentOutput(
  value: unknown,
): ProductContent | null {
  if (value === undefined || value === null) {
    return null;
  }

  try {
    return parseProductContent(value, 'productContent');
  } catch {
    return null;
  }
}

function parseProductContent(value: unknown, path: string): ProductContent {
  if (!isRecord(value)) {
    throw new BadRequestException(`${path} must be a JSON object`);
  }

  const version = toOptionalInt(value.version, `${path}.version`);
  if (version !== undefined && version <= 0) {
    throw new BadRequestException(`${path}.version must be a positive integer`);
  }

  if (!Array.isArray(value.sections)) {
    throw new BadRequestException(`${path}.sections must be an array`);
  }

  if (value.sections.length > MAX_SECTIONS) {
    throw new BadRequestException(
      `${path}.sections supports up to ${MAX_SECTIONS} sections`,
    );
  }

  const sections = value.sections.map((entry, index) =>
    parseSection(entry, `${path}.sections[${index}]`),
  );

  return {
    version: version ?? 1,
    sections,
  };
}

function parseSection(value: unknown, path: string): ProductContentSection {
  if (!isRecord(value)) {
    throw new BadRequestException(`${path} must be an object`);
  }

  const type = toRequiredString(value.type, `${path}.type`, 48).toLowerCase();
  if (!SECTION_TYPE_SET.has(type)) {
    throw new BadRequestException(
      `${path}.type must be one of: ${PRODUCT_CONTENT_SECTION_TYPES.join(', ')}`,
    );
  }

  const meta = parseSectionMeta(value, path);

  switch (type as ProductContentSectionType) {
    case 'ingredients':
      return parseIngredientsSection(value, path, meta);
    case 'suitable_for':
      return parseSuitableForSection(value, path, meta);
    case 'how_to_use':
      return parseHowToUseSection(value, path, meta);
    case 'benefits':
      return parseBenefitsSection(value, path, meta);
    case 'faqs':
      return parseFaqSection(value, path, meta);
    case 'reviews_summary':
      return parseReviewsSummarySection(value, path, meta);
    case 'precautions':
      return parseTextListSection(value, path, meta, 'precautions');
    case 'storage_instructions':
      return parseTextListSection(value, path, meta, 'storage_instructions');
    case 'additional_info':
      return parseAdditionalInfoSection(value, path, meta);
    default:
      throw new BadRequestException(`Unsupported product content section at ${path}`);
  }
}

function parseSectionMeta(section: Record<string, unknown>, path: string): SectionMeta {
  const title = toOptionalString(section.title, `${path}.title`, 120);
  const subtitle = toOptionalString(section.subtitle, `${path}.subtitle`, 220);
  const icon = toOptionalString(section.icon, `${path}.icon`, 64);

  return {
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(icon ? { icon } : {}),
  };
}

function parseIngredientsSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): IngredientsSection {
  const items = parseObjectArray(section.items, `${path}.items`).map((item, index) => {
    const itemPath = `${path}.items[${index}]`;
    const name = toRequiredString(item.name, `${itemPath}.name`, 120);
    const description = toOptionalString(item.description, `${itemPath}.description`, 500);
    const image = toOptionalString(item.image, `${itemPath}.image`, 2000);

    return {
      name,
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
    };
  });

  ensureNonEmptyArray(items, `${path}.items`);

  return {
    type: 'ingredients',
    ...meta,
    items,
  };
}

function parseSuitableForSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): SuitableForSection {
  const items = parseOptionalStringArray(section.items, `${path}.items`, 220);
  ensureNonEmptyArray(items, `${path}.items`);

  return {
    type: 'suitable_for',
    ...meta,
    items,
  };
}

function parseBenefitsSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): BenefitsSection {
  if (!Array.isArray(section.items)) {
    throw new BadRequestException(`${path}.items must be an array`);
  }

  if (section.items.length > MAX_SECTION_ITEMS) {
    throw new BadRequestException(
      `${path}.items supports up to ${MAX_SECTION_ITEMS} items`,
    );
  }

  const dedupe = new Set<string>();
  const items = section.items
    .map((entry, index) => {
      const itemPath = `${path}.items[${index}]`;

      if (typeof entry === 'string') {
        const title = toRequiredString(entry, itemPath, 220);
        return { title };
      }

      if (!isRecord(entry)) {
        throw new BadRequestException(
          `${itemPath} must be a string or object with title/description/image`,
        );
      }

      const title = toRequiredString(entry.title, `${itemPath}.title`, 220);
      const description = toOptionalString(
        entry.description,
        `${itemPath}.description`,
        1200,
      );
      const image = toOptionalString(entry.image, `${itemPath}.image`, 2000);

      return {
        title,
        ...(description ? { description } : {}),
        ...(image ? { image } : {}),
      };
    })
    .filter((item) => {
      const key = item.title.toLowerCase();
      if (dedupe.has(key)) {
        return false;
      }

      dedupe.add(key);
      return true;
    });

  ensureNonEmptyArray(items, `${path}.items`);

  return {
    type: 'benefits',
    ...meta,
    items,
  };
}

function parseHowToUseSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): HowToUseSection {
  const media = parseSectionMedia(section.media, `${path}.media`);

  const steps = parseObjectArray(section.steps, `${path}.steps`).map((step, index) => {
    const stepPath = `${path}.steps[${index}]`;
    const title = toRequiredString(step.title, `${stepPath}.title`, 160);
    const description = toOptionalString(step.description, `${stepPath}.description`, 600);

    return {
      title,
      ...(description ? { description } : {}),
    };
  });

  ensureNonEmptyArray(steps, `${path}.steps`);

  return {
    type: 'how_to_use',
    ...meta,
    ...(media ? { media } : {}),
    steps,
  };
}

function parseSectionMedia(
  value: unknown,
  path: string,
): SectionMedia | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (typeof value === 'string') {
    const src = toOptionalString(value, path, 2000);
    return src ? { src } : undefined;
  }

  if (!isRecord(value)) {
    throw new BadRequestException(`${path} must be an object or string`);
  }

  const src = toOptionalString(value.src, `${path}.src`, 2000);
  if (!src) {
    return undefined;
  }

  const alt = toOptionalString(value.alt, `${path}.alt`, 220);
  const showPlayButtonRaw = value.showPlayButton;

  if (
    showPlayButtonRaw !== undefined &&
    showPlayButtonRaw !== null &&
    typeof showPlayButtonRaw !== 'boolean'
  ) {
    throw new BadRequestException(`${path}.showPlayButton must be a boolean`);
  }

  return {
    src,
    ...(alt ? { alt } : {}),
    ...(typeof showPlayButtonRaw === 'boolean'
      ? { showPlayButton: showPlayButtonRaw }
      : {}),
  };
}

function parseFaqSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): FaqSection {
  const items = parseObjectArray(section.items, `${path}.items`).map((faq, index) => {
    const faqPath = `${path}.items[${index}]`;
    return {
      question: toRequiredString(faq.question, `${faqPath}.question`, 280),
      answer: toRequiredString(faq.answer, `${faqPath}.answer`, 1200),
    };
  });

  ensureNonEmptyArray(items, `${path}.items`);

  return {
    type: 'faqs',
    ...meta,
    items,
  };
}

function parseReviewsSummarySection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): ReviewsSummarySection {
  const summary = toOptionalString(section.summary, `${path}.summary`, 1200);
  const averageRating = toOptionalNumber(
    section.averageRating,
    `${path}.averageRating`,
  );
  const totalReviews = toOptionalInt(section.totalReviews, `${path}.totalReviews`);
  const highlights = parseOptionalStringArray(
    section.highlights,
    `${path}.highlights`,
    240,
  );

  if (averageRating !== undefined && (averageRating < 0 || averageRating > 5)) {
    throw new BadRequestException(`${path}.averageRating must be between 0 and 5`);
  }

  if (totalReviews !== undefined && totalReviews < 0) {
    throw new BadRequestException(`${path}.totalReviews must be non-negative`);
  }

  if (
    !summary &&
    averageRating === undefined &&
    totalReviews === undefined &&
    highlights.length === 0
  ) {
    throw new BadRequestException(
      `${path} must include at least one of summary, averageRating, totalReviews, or highlights`,
    );
  }

  return {
    type: 'reviews_summary',
    ...meta,
    ...(summary ? { summary } : {}),
    ...(averageRating !== undefined ? { averageRating } : {}),
    ...(totalReviews !== undefined ? { totalReviews } : {}),
    ...(highlights.length ? { highlights } : {}),
  };
}

function parseTextListSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
  type: 'precautions' | 'storage_instructions',
): PrecautionsSection | StorageInstructionsSection {
  const text = toOptionalString(section.text, `${path}.text`, 1200);
  const items = parseOptionalStringArray(section.items, `${path}.items`, 280);

  if (!text && items.length === 0) {
    throw new BadRequestException(`${path} must include text or at least one item`);
  }

  return {
    type,
    ...meta,
    ...(text ? { text } : {}),
    ...(items.length ? { items } : {}),
  };
}

function parseAdditionalInfoSection(
  section: Record<string, unknown>,
  path: string,
  meta: SectionMeta,
): AdditionalInfoSection {
  const text = toOptionalString(section.text, `${path}.text`, 2000);
  const items = section.items === undefined
    ? []
    : parseObjectArray(section.items, `${path}.items`).map((entry, index) => {
        const itemPath = `${path}.items[${index}]`;
        return {
          label: toRequiredString(entry.label, `${itemPath}.label`, 140),
          value: toRequiredString(entry.value, `${itemPath}.value`, 1200),
        };
      });

  if (!text && items.length === 0) {
    throw new BadRequestException(`${path} must include text or at least one info pair`);
  }

  return {
    type: 'additional_info',
    ...meta,
    ...(text ? { text } : {}),
    ...(items.length ? { items } : {}),
  };
}

function toRequiredString(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${path} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException(`${path} cannot be empty`);
  }

  if (trimmed.length > maxLength) {
    throw new BadRequestException(`${path} must be at most ${maxLength} characters`);
  }

  return trimmed;
}

function toOptionalString(
  value: unknown,
  path: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== 'string') {
    throw new BadRequestException(`${path} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.length > maxLength) {
    throw new BadRequestException(`${path} must be at most ${maxLength} characters`);
  }

  return trimmed;
}

function toOptionalNumber(value: unknown, path: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new BadRequestException(`${path} must be a valid number`);
  }

  return numeric;
}

function toOptionalInt(value: unknown, path: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const numeric = Number(value);
  if (!Number.isInteger(numeric)) {
    throw new BadRequestException(`${path} must be an integer`);
  }

  return numeric;
}

function parseObjectArray(value: unknown, path: string): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) {
    throw new BadRequestException(`${path} must be an array`);
  }

  if (value.length > MAX_SECTION_ITEMS) {
    throw new BadRequestException(
      `${path} supports up to ${MAX_SECTION_ITEMS} items`,
    );
  }

  return value.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new BadRequestException(`${path}[${index}] must be an object`);
    }

    return entry;
  });
}

function parseOptionalStringArray(
  value: unknown,
  path: string,
  maxItemLength: number,
): string[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new BadRequestException(`${path} must be an array`);
  }

  if (value.length > MAX_SECTION_ITEMS) {
    throw new BadRequestException(
      `${path} supports up to ${MAX_SECTION_ITEMS} items`,
    );
  }

  const dedupe = new Set<string>();
  const output: string[] = [];

  value.forEach((entry, index) => {
    const normalized = toRequiredString(entry, `${path}[${index}]`, maxItemLength);
    const key = normalized.toLowerCase();
    if (dedupe.has(key)) {
      return;
    }

    dedupe.add(key);
    output.push(normalized);
  });

  return output;
}

function ensureNonEmptyArray(values: unknown[], path: string) {
  if (!values.length) {
    throw new BadRequestException(`${path} must contain at least one item`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
