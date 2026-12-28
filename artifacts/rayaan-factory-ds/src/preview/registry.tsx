import { lazy, type ComponentType } from 'react';
import { BrandLogoPage } from './brand';
import {
  ColorsPage,
  FontsPage,
  LayoutPage,
  OverviewPage,
} from './foundations';

function lazyPage(load: () => Promise<ComponentType>) {
  return lazy(async () => ({ default: await load() }));
}

const ButtonDemo = lazyPage(() =>
  import('./demos/button').then(({ ButtonDemo }) => ButtonDemo),
);
const CardDemo = lazyPage(() =>
  import('./demos/card').then(({ CardDemo }) => CardDemo),
);
const BadgeDemo = lazyPage(() =>
  import('./demos/badge').then(({ BadgeDemo }) => BadgeDemo),
);
const TableDemo = lazyPage(() =>
  import('./demos/table').then(({ TableDemo }) => TableDemo),
);
const InputDemo = lazyPage(() =>
  import('./demos/input').then(({ InputDemo }) => InputDemo),
);
const LabelDemo = lazyPage(() =>
  import('./demos/label').then(({ LabelDemo }) => LabelDemo),
);
const SelectDemo = lazyPage(() =>
  import('./demos/select').then(({ SelectDemo }) => SelectDemo),
);
const SlideOverDemo = lazyPage(() =>
  import('./demos/slideover').then(({ SlideOverDemo }) => SlideOverDemo),
);

export type PreviewEntry = {
  id: string;
  name: string;
  description: string;
  Page: ComponentType;
};

export type NavGroup = {
  name: string;
  entries: PreviewEntry[];
};

export const DESIGN_SYSTEM = {
  title: 'Rayaan Factory ERP Design System',
  description:
    'The visual foundations and shared components extracted from Rayaan Factory ERP.',
} as const;

export const OVERVIEW_ENTRY: PreviewEntry = {
  id: 'overview',
  name: 'Overview',
  description: 'The ERP visual foundations and reusable component families.',
  Page: OverviewPage,
};

export const NAV_GROUPS: NavGroup[] = [
  {
    name: 'Brand',
    entries: [
      {
        id: 'brand-logo',
        name: 'Logo',
        description: 'The official Rayaan Trading & Services wordmark.',
        Page: BrandLogoPage,
      },
    ],
  },
  {
    name: 'Colors',
    entries: [
      {
        id: 'color-roles',
        name: 'Color roles',
        description: 'ERP brand, surface, semantic, and chart colors.',
        Page: ColorsPage,
      },
    ],
  },
  {
    name: 'Fonts',
    entries: [
      {
        id: 'type-scale',
        name: 'Type scale',
        description: 'Interface, numeric, and data-table typography.',
        Page: FontsPage,
      },
    ],
  },
  {
    name: 'Layout',
    entries: [
      {
        id: 'spacing-radius',
        name: 'Spacing and radius',
        description: 'The ERP spacing rhythm and corner treatments.',
        Page: LayoutPage,
      },
    ],
  },
  {
    name: 'Actions',
    entries: [
      {
        id: 'button',
        name: 'Buttons',
        description: 'Primary, outline, ghost, destructive, size, and disabled states.',
        Page: ButtonDemo,
      },
    ],
  },
  {
    name: 'Forms & inputs',
    entries: [
      {
        id: 'label',
        name: 'Label',
        description: 'Compact form labels with native association and disabled states.',
        Page: LabelDemo,
      },
      {
        id: 'input',
        name: 'Input',
        description: 'Text, numeric, date, focused, and disabled fields.',
        Page: InputDemo,
      },
      {
        id: 'select',
        name: 'Select',
        description: 'Native single-choice inputs with token-backed focus and disabled states.',
        Page: SelectDemo,
      },
    ],
  },
  {
    name: 'Overlays',
    entries: [
      {
        id: 'slideover',
        name: 'SlideOver',
        description: 'Animated right-side panel with a dismissible backdrop and scrollable body.',
        Page: SlideOverDemo,
      },
    ],
  },
  {
    name: 'Data display',
    entries: [
      {
        id: 'card',
        name: 'Card',
        description: 'ERP content surfaces with shared headers and bodies.',
        Page: CardDemo,
      },
      {
        id: 'badge',
        name: 'Badge',
        description: 'Compact status and category labels.',
        Page: BadgeDemo,
      },
      {
        id: 'table',
        name: 'Table',
        description: 'Dense operational data with monospaced values.',
        Page: TableDemo,
      },
    ],
  },
];

export const ALL_ENTRIES: PreviewEntry[] = [
  OVERVIEW_ENTRY,
  ...NAV_GROUPS.flatMap((group) => group.entries),
];

const duplicateIds = ALL_ENTRIES.map((entry) => entry.id).filter(
  (id, index, ids) => ids.indexOf(id) !== index,
);
if (duplicateIds.length > 0) {
  throw new Error(
    `Duplicate preview page id(s): ${[...new Set(duplicateIds)].join(', ')}.`,
  );
}
