import type { Vendor, WasteItem } from '../src/types.ts';

interface VendorSpec {
  id: string;
  name: string;
  shortName: string;
  city: string;
  division: string;
  code: string;
  targetCount: number;
  codeBase: number;
  barcodePrefix: string;
  brands: string[];
  categories: {
    name: string;
    zonePrefix: string;
    unit: string;
    bases: string[];
    variants: string[];
    sizes: string[];
  }[];
}

// Deterministic pseudo-random generator so catalogs stay stable across restarts
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function computeEan13Check(digits12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = Number(digits12[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? '0' : String(10 - mod);
}

const VENDOR_SPECS: VendorSpec[] = [
  {
    id: 'amol-dairy',
    name: 'کارخانه آمل — لبنیات کاله',
    shortName: 'آمل (لبنیات)',
    city: 'آمل',
    division: 'لبنیات کاله',
    code: 'AML-01',
    targetCount: 400,
    codeBase: 101001,
    barcodePrefix: '626011',
    brands: ['کاله', 'لاکتیویا', 'پرو'],
    categories: [
      {
        name: 'ماست و دوغ',
        zonePrefix: 'A',
        unit: 'عدد',
        bases: ['ماست همزده', 'ماست چکیده', 'ماست یونانی', 'ماست موسیر', 'ماست پروبیوتیک', 'ماست سون', 'دوغ سنتی', 'دوغ گازدار', 'دوغ کفیر'],
        variants: ['پرچرب', 'کم‌چرب', 'نعناع', 'موسیر', 'بدون لاکتوز', 'ایسلندی', 'دلال', 'کم‌نمک'],
        sizes: ['۱۵۰ گرمی', '۳۰۰ گرمی', '۵۰۰ گرمی', '۹۰۰ گرمی', '۱.۵ کیلویی', '۲.۲ کیلویی', '۲۵۰ سی‌سی', '۱ لیتری'],
      },
      {
        name: 'شیر',
        zonePrefix: 'B',
        unit: 'بطری',
        bases: ['شیر تازه', 'شیر فرادما', 'شیر طعم‌دار کاکائو', 'شیر طعم‌دار موز', 'شیر قهوه', 'شیر توت‌فرنگی', 'شیر بادام'],
        variants: ['پرچرب', 'کم‌چرب', 'نیم‌چرب', 'بدون لاکتوز', 'پروتئین', 'غنی‌شده'],
        sizes: ['۲۰۰ سی‌سی', '۵۰۰ سی‌سی', '۹۰۰ سی‌سی', '۱ لیتری', '۱.۵ لیتری'],
      },
      {
        name: 'پنیر',
        zonePrefix: 'C',
        unit: 'بسته',
        bases: ['پنیر سفید ایرانی', 'پنیر لبنه', 'پنیر خامه‌ای', 'پنیر پیتزا موزارلا', 'پنیر چدار', 'پنیر گودا', 'پنیر فتا', 'پنیر پارمسان', 'پنیر ویلی'],
        variants: ['کم‌نمک', 'پرچرب', 'شوید', 'پروبیوتیک', 'رنده‌شده', 'ورقه‌ای', 'دودی', 'آشپزی'],
        sizes: ['۱۰۰ گرمی', '۱۸۰ گرمی', '۲۰۰ گرمی', '۳۵۰ گرمی', '۴۰۰ گرمی', '۵۰۰ گرمی', '۱ کیلویی'],
      },
      {
        name: 'کره و خامه',
        zonePrefix: 'D',
        unit: 'بسته',
        bases: ['کره پاستوریزه', 'کره حیوانی', 'خامه صبحانه', 'خامه عسلی', 'خامه شکلاتی', 'خامه قنادی', 'سرشیر'],
        variants: ['ساده', 'کم‌چرب', 'بی‌نمک', 'نمک‌دار', 'زعفرانی', 'فراوری‌شده'],
        sizes: ['۲۵ گرمی', '۵۰ گرمی', '۱۰۰ گرمی', '۲۰۰ گرمی', '۵۰۰ گرمی'],
      },
      {
        name: 'دسر و پودینگ',
        zonePrefix: 'E',
        unit: 'عدد',
        bases: ['دسر پودینگ', 'دسر ترافل', 'دسر تیرامیسو', 'دنت', 'موس شکلات', 'دسر پاناکوتا'],
        variants: ['شکلاتی', 'وانیلی', 'کارامل', 'فندقی', 'نسکافه', 'موز'],
        sizes: ['۱۰۰ گرمی', '۱۲۵ گرمی', '۱۵۰ گرمی'],
      },
      {
        name: 'بستنی و یخمک',
        zonePrefix: 'F',
        unit: 'کارتن',
        bases: ['بستنی جلاتو', 'بستنی لیوانی', 'بستنی چوبی', 'بستنی قیفی', 'بستنی خانوادگی', 'بستنی ساندویچی'],
        variants: ['وانیلی', 'شکلات تلخ', 'پسته و زعفران', 'توت‌فرنگی', 'کارامل نمکی', 'انبه', 'بلوبری'],
        sizes: ['۸۰ گرمی', '۱۰۰ گرمی', '۱۲۰ گرمی', '۵۰۰ گرمی', '۱ لیتری'],
      },
    ],
  },
  {
    id: 'amol-meat',
    name: 'کارخانه آمل — فرآورده‌های گوشتی',
    shortName: 'آمل (گوشتی)',
    city: 'آمل',
    division: 'سولیکو گوشت',
    code: 'AML-02',
    targetCount: 160,
    codeBase: 202001,
    barcodePrefix: '626022',
    brands: ['کاله', 'سولیکو', 'آندره'],
    categories: [
      {
        name: 'سوسیس و هات‌داگ',
        zonePrefix: 'M',
        unit: 'بسته',
        bases: ['سوسیس آلمانی', 'سوسیس کوکتل', 'هات‌داگ رویال', 'سوسیس پنیر', 'سوسیس کراکف', 'سوسیس فرانکفورتر'],
        variants: ['۴۰ درصد', '۵۵ درصد', '۷۰ درصد', 'دودی', 'گوشت مرغ', 'پنیری'],
        sizes: ['۲۵۰ گرمی', '۴۰۰ گرمی', '۵۰۰ گرمی', '۱ کیلویی'],
      },
      {
        name: 'کالباس و ژامبون',
        zonePrefix: 'N',
        unit: 'کیلو',
        bases: ['ژامبون مرغ', 'ژامبون گوشت', 'کالباس مارتادلا', 'کالباس خشک', 'کالباس پپرونی', 'ژامبون بوقلمون'],
        variants: ['۹۰ درصد', '۷۰ درصد', 'پسته', 'قارچ', 'تنوری', 'اسلایسی'],
        sizes: ['۲۰۰ گرمی', '۲۵۰ گرمی', '۵۰۰ گرمی', '۱ کیلویی'],
      },
      {
        name: 'همبرگر و سوخاری',
        zonePrefix: 'P',
        unit: 'بسته',
        bases: ['همبرگر ذغالی', 'همبرگر ممتاز', 'ناگت مرغ', 'شنیسل مرغ', 'فلافل آماده', 'کباب لقمه'],
        variants: ['۷۵ درصد', '۹۰ درصد', 'پنیری', 'تند', 'ساده', 'زعفرانی'],
        sizes: ['۲۵۰ گرمی', '۳۶۰ گرمی', '۴۵۰ گرمی', '۵۰۰ گرمی'],
      },
    ],
  },
  {
    id: 'tehran-pemina',
    name: 'کارخانه تهران — پمینا',
    shortName: 'تهران (پمینا)',
    city: 'تهران',
    division: 'غذاهای آماده پمینا',
    code: 'THR-03',
    targetCount: 140,
    codeBase: 303001,
    barcodePrefix: '626033',
    brands: ['پمینا', 'کاله'],
    categories: [
      {
        name: 'پیتزا و غذای منجمد',
        zonePrefix: 'T',
        unit: 'بسته',
        bases: ['پیتزا پپرونی', 'پیتزا مخصوص', 'پیتزا گوشت و قارچ', 'لازانیا گوشت', 'پیتزا مرغ', 'پیتزا چهارپنیر'],
        variants: ['تک‌نفره', 'دونفره', 'خانوادگی', 'خمیر ایتالیایی', 'تند'],
        sizes: ['۲۳۰ گرمی', '۳۲۰ گرمی', '۴۵۰ گرمی', '۵۲۰ گرمی'],
      },
      {
        name: 'نیمه‌آماده و خمیر',
        zonePrefix: 'U',
        unit: 'بسته',
        bases: ['سیب‌زمینی نیمه‌آماده', 'خمیر پیتزا', 'خمیر یوفکا', 'اسپرینگ رول', 'سمبوسه آماده', 'پیاز سوخاری'],
        variants: ['خلالی', 'موج‌دار', 'ادویه‌دار', 'کلاسیک', 'پنیری'],
        sizes: ['۳۰۰ گرمی', '۵۰۰ گرمی', '۷۵۰ گرمی', '۱ کیلویی'],
      },
    ],
  },
  {
    id: 'shiraz-sauce',
    name: 'کارخانه شیراز — سس و چاشنی',
    shortName: 'شیراز (سس)',
    city: 'شیراز',
    division: 'سس و چاشنی سولیکو',
    code: 'SHZ-04',
    targetCount: 120,
    codeBase: 404001,
    barcodePrefix: '626044',
    brands: ['کاله', 'سولیکو'],
    categories: [
      {
        name: 'سس سرد',
        zonePrefix: 'S',
        unit: 'شیشه',
        bases: ['سس مایونز', 'سس هزارجزیره', 'سس فرانسوی', 'سس سزار', 'سس خردل', 'سس سیر'],
        variants: ['کم‌چرب', 'معمولی', 'تند', 'عسلی', 'کلاسیک'],
        sizes: ['۲۲۰ گرمی', '۴۳۰ گرمی', '۷۲۰ گرمی', '۹۰۰ گرمی'],
      },
      {
        name: 'سس گرم و رب',
        zonePrefix: 'R',
        unit: 'بطری',
        bases: ['سس کچاپ', 'سس باربیکیو', 'سس پیتزا', 'سس فلفل تند', 'رب گوجه‌فرنگی', 'چاشنی سالاد'],
        variants: ['شیرین', 'تند', 'دودی', 'آپتایزر', 'گوجه‌ای'],
        sizes: ['۲۴۰ گرمی', '۴۰۰ گرمی', '۵۰۰ گرمی', '۸۰۰ گرمی'],
      },
    ],
  },
  {
    id: 'eshtehard-bev',
    name: 'کارخانه اشتهارد — نوشیدنی',
    shortName: 'اشتهارد (نوشیدنی)',
    city: 'اشتهارد',
    division: 'نوشیدنی سولیکو',
    code: 'ESH-05',
    targetCount: 100,
    codeBase: 505001,
    barcodePrefix: '626055',
    brands: ['سن‌ایچ', 'کاله', 'سولیکو'],
    categories: [
      {
        name: 'آبمیوه و نکتار',
        zonePrefix: 'J',
        unit: 'شانه',
        bases: ['آبمیوه پرتقال', 'آبمیوه سیب', 'آبمیوه انبه', 'نکتار آلبالو', 'نکتار هلو', 'آبمیوه آناناس'],
        variants: ['۱۰۰ درصد طبیعی', 'بدون شکر', 'تتراپک', 'پالپ‌دار'],
        sizes: ['۲۰۰ سی‌سی', '۱ لیتری', '۱.۵ لیتری'],
      },
      {
        name: 'نوشیدنی گازدار و مالت',
        zonePrefix: 'K',
        unit: 'بطری',
        bases: ['ماءالشعیر کلاسیک', 'ماءالشعیر لیمو', 'ماءالشعیر هلو', 'نوشیدنی انرژی‌زا', 'آب معدنی گازدار'],
        variants: ['بدون الکل', 'زیرو', 'خنک', 'مالت تلخ'],
        sizes: ['۳۳۰ سی‌سی', '۵۰۰ سی‌سی', '۱ لیتری', '۱.۵ لیتری'],
      },
    ],
  },
];

function generateVendorItems(spec: VendorSpec, seed: number): WasteItem[] {
  const rng = createRng(seed);
  const items: WasteItem[] = [];
  const usedNames = new Set<string>();
  let idx = 0;

  // First pass: structured combination across categories for realistic variety
  const perCategoryTarget = Math.ceil(spec.targetCount / spec.categories.length);

  for (const cat of spec.categories) {
    let catCount = 0;
    const combos: string[] = [];

    for (const base of cat.bases) {
      for (const variant of cat.variants) {
        for (const size of cat.sizes) {
          combos.push(`${base} ${variant} ${size}`);
        }
      }
    }

    // Shuffle deterministically
    for (let i = combos.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = combos[i];
      combos[i] = combos[j];
      combos[j] = tmp;
    }

    for (const combo of combos) {
      if (catCount >= perCategoryTarget || items.length >= spec.targetCount) break;
      const brand = spec.brands[Math.floor(rng() * spec.brands.length)];
      const fullName = `${combo.split(' ').slice(0, 2).join(' ')} ${brand} ${combo.split(' ').slice(2).join(' ')}`;
      if (usedNames.has(fullName)) continue;
      usedNames.add(fullName);

      const code = String(spec.codeBase + idx);
      const b12 = `${spec.barcodePrefix}${String(idx + 1).padStart(6, '0')}`;
      const barcode = `${b12}${computeEan13Check(b12)}`;
      const stockBucket = rng();
      const totalStock =
        stockBucket < 0.15
          ? 8 + Math.floor(rng() * 18)
          : stockBucket < 0.65
            ? 25 + Math.floor(rng() * 110)
            : 140 + Math.floor(rng() * 340);

      const aisle = 1 + (catCount % 6);
      const rack = 1 + Math.floor(catCount / 14);
      items.push({
        productCode: code,
        barcode,
        name: fullName,
        category: cat.name,
        brand,
        unit: cat.unit,
        totalStock,
        vendorId: spec.id,
        vendorName: spec.name,
        shelfZone: `راهرو ${cat.zonePrefix}-${aisle} قفسه ${rack}`,
      });

      idx++;
      catCount++;
    }
  }

  return items;
}

export interface CatalogStore {
  vendors: Omit<Vendor, 'itemCount' | 'totalStockUnits'>[];
  itemsByVendor: Record<string, WasteItem[]>;
}

export function buildInitialCatalog(): CatalogStore {
  const itemsByVendor: Record<string, WasteItem[]> = {};
  const vendors = VENDOR_SPECS.map((spec, index) => {
    itemsByVendor[spec.id] = generateVendorItems(spec, 140501 + index * 997);
    return {
      id: spec.id,
      name: spec.name,
      shortName: spec.shortName,
      city: spec.city,
      division: spec.division,
      code: spec.code,
    };
  });
  return { vendors, itemsByVendor };
}
