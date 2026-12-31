/**
 * لایه مشترک ساختار داده، استانداردسازی و توابع ایمن‌سازی
 * مشترک میان سایت اصلی (site/) و پنل مدیریت (admin/)
 */

export const STORAGE_KEYS = {
  PREVIEW_DRAFT: 'gamelab_preview_draft_v1',
  PREVIEW_UPLOADS: 'gamelab_preview_uploads_v1',
  ADMIN_DRAFT: 'gamelab_admin_draft_v1',
  ADMIN_UPLOADS: 'gamelab_admin_uploads_v1',
  THEME: 'gamelab_theme_v1',
};

export const SECTION_META = [
  { key: 'overview', index: '01', en: 'OVERVIEW', label: 'معرفی و پژوهش' },
  { key: 'games', index: '02', en: 'GAMES & PROTOTYPES', label: 'ویترین بازی‌ها' },
  { key: 'publications', index: '03', en: 'PUBLICATIONS', label: 'انتشارات علمی' },
  { key: 'events', index: '04', en: 'EVENTS & WORKSHOPS', label: 'کارگاه‌ها و رویدادها' },
  { key: 'news', index: '05', en: 'NEWS & UPDATES', label: 'اخبار و اطلاعیه‌ها' },
  { key: 'people', index: '06', en: 'PEOPLE', label: 'اعضای آزمایشگاه' },
  { key: 'equipment', index: '07', en: 'INFRASTRUCTURE', label: 'تجهیزات و آرشیو' },
  { key: 'contact', index: '08', en: 'CONTACT', label: 'تماس با ما' },
];

export const GAME_CATEGORIES = {
  game: 'بازی',
  prototype: 'نمونه اولیه',
  tool: 'ابزار متن‌باز',
};

export const GAME_STATUSES = ['در حال توسعه', 'نسخه آزمایشی', 'منتشرشده'];

export const PUBLICATION_TYPES = {
  paper: 'مقاله علمی',
  project: 'پروژه پژوهشی',
  report: 'گزارش فنی',
  thesis: 'پایان‌نامه',
};

export const EVENT_TYPES = {
  workshop: 'کارگاه آموزشی',
  seminar: 'ارائه علمی',
  playtest: 'پلی‌تست هفتگی',
  gamejam: 'گیم‌جم',
  demoday: 'Demo Day',
};

export const EVENT_STATUSES = ['ثبت‌نام باز', 'در پیش رو', 'برگزار شده'];
export const EVENT_MODES = ['حضوری', 'آنلاین', 'ترکیبی'];

export const NEWS_CATEGORIES = ['خبر', 'اطلاعیه', 'فراخوان'];

export const PEOPLE_GROUPS = [
  { key: 'resident', label: 'اساتید مقیم' },
  { key: 'visiting', label: 'اساتید مدعو و منتورها' },
  { key: 'students', label: 'دانشجویان' },
  { key: 'alumni', label: 'فارغ‌التحصیلان' },
];

export const EQUIPMENT_CATEGORIES = [
  'اتاق پلی‌تست',
  'آرشیو کنسول و بردگیم',
  'سیستم توسعه',
  'زیرساخت نرم‌افزاری',
  'سایر',
];

export const EQUIPMENT_STATUSES = ['فعال', 'در حال تجهیز', 'قابل رزرو'];

export function createDefaultContent() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    site: {
      name: 'آزمایشگاه بازی‌های رایانه‌ای',
      englishName: 'COMPUTER GAMES LAB — CUIR',
      university: 'دانشگاه جامع انقلاب اسلامی',
      faculty: 'پژوهش، طراحی و مهندسی بازی‌های رایانه‌ای',
      logo: '',
      footerNote: 'آزمایشگاه بازی‌های رایانه‌ای | دانشگاه جامع انقلاب اسلامی',
      statusLabel: 'در حال راه‌اندازی',
    },
    sections: {
      overview: true,
      games: true,
      publications: true,
      events: true,
      news: true,
      people: true,
      equipment: true,
      contact: true,
    },
    overview: {
      badge: 'دانشگاه جامع انقلاب اسلامی',
      headline: 'آزمایشگاه بازی‌های رایانه‌ای',
      lead: 'بستر پژوهش کاربردی، طراحی تجربی، پلی‌تست علمی و مهندسی بازی‌های رایانه‌ای.',
      description:
        'آزمایشگاه بازی‌های رایانه‌ای دانشگاه جامع انقلاب اسلامی با رویکردی میان‌رشته‌ای، فضایی برای پژوهش در فناوری‌های بازی، ساخت نمونه‌های اولیه، برگزاری کارگاه‌ها و جلسات پلی‌تست علمی فراهم می‌آورد.',
      heroImage: '',
      heroCaption: '',
      pillars: [],
    },
    games: [],
    publications: [],
    events: [],
    news: [],
    people: {
      resident: [],
      visiting: [],
      students: [],
      alumni: [],
    },
    equipment: [],
    contact: {
      address: 'تهران، دانشگاه جامع انقلاب اسلامی',
      phone: '',
      extension: '',
      hours: '',
      email: '',
      socials: [],
      formEnabledShell: true,
      formNotice:
        'فرم ارسال آنلاین پیام در نسخه‌ی بعدی سامانه به پنل مدیریت متصل خواهد شد. در حال حاضر می‌توانید از طریق اطلاعات تماس همین بخش با آزمایشگاه در ارتباط باشید.',
    },
  };
}

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeContent(raw) {
  const def = createDefaultContent();
  const src = raw && typeof raw === 'object' ? raw : {};

  const ensureList = (arr, prefix) =>
    Array.isArray(arr)
      ? arr
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({ ...item, id: item.id || uid(prefix) }))
      : [];

  return {
    schemaVersion: Number(src.schemaVersion) || 1,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : def.updatedAt,
    site: { ...def.site, ...(src.site || {}) },
    sections: { ...def.sections, ...(src.sections || {}) },
    overview: {
      ...def.overview,
      ...(src.overview || {}),
      pillars: ensureList(src.overview?.pillars, 'pil'),
    },
    games: ensureList(src.games, 'gam').map((g) => ({
      id: g.id,
      title: g.title || '',
      englishTitle: g.englishTitle || '',
      category: GAME_CATEGORIES[g.category] ? g.category : 'game',
      status: g.status || 'در حال توسعه',
      year: g.year || '',
      team: g.team || '',
      summary: g.summary || '',
      description: g.description || '',
      image: g.image || '',
      tags: Array.isArray(g.tags)
        ? g.tags.filter(Boolean)
        : typeof g.tags === 'string'
        ? g.tags
            .split(/[,،]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
      demoUrl: g.demoUrl || '',
      repoUrl: g.repoUrl || '',
    })),
    publications: ensureList(src.publications, 'pub').map((p) => ({
      id: p.id,
      title: p.title || '',
      type: PUBLICATION_TYPES[p.type] ? p.type : 'paper',
      authors: p.authors || '',
      venue: p.venue || '',
      year: p.year || '',
      abstract: p.abstract || '',
      pdfUrl: p.pdfUrl || '',
      codeUrl: p.codeUrl || '',
      doiUrl: p.doiUrl || '',
    })),
    events: ensureList(src.events, 'evt').map((e) => ({
      id: e.id,
      code: e.code || '',
      title: e.title || '',
      subtitle: e.subtitle || '',
      type: EVENT_TYPES[e.type] ? e.type : 'workshop',
      status: e.status || 'در پیش رو',
      instructors: e.instructors || '',
      date: e.date || '',
      time: e.time || '',
      mode: e.mode || 'حضوری',
      location: e.location || '',
      summary: e.summary || '',
      description: e.description || '',
      image: e.image || '',
      registerUrl: e.registerUrl || '',
    })),
    news: ensureList(src.news, 'nws').map((n) => ({
      id: n.id,
      title: n.title || '',
      category: n.category || 'خبر',
      date: n.date || '',
      summary: n.summary || '',
      body: n.body || '',
      image: n.image || '',
      pinned: Boolean(n.pinned),
      linkUrl: n.linkUrl || '',
    })),
    people: {
      resident: ensureList(src.people?.resident, 'ppl'),
      visiting: ensureList(src.people?.visiting, 'ppl'),
      students: ensureList(src.people?.students, 'ppl'),
      alumni: ensureList(src.people?.alumni, 'ppl'),
    },
    equipment: ensureList(src.equipment, 'eqp').map((eq) => ({
      id: eq.id,
      name: eq.name || '',
      category: eq.category || 'سایر',
      status: eq.status || 'فعال',
      specs: eq.specs || '',
      description: eq.description || '',
      image: eq.image || '',
    })),
    contact: {
      ...def.contact,
      ...(src.contact || {}),
      socials: ensureList(src.contact?.socials, 'soc').map((s) => ({
        id: s.id,
        label: s.label || '',
        url: s.url || '',
      })),
    },
  };
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMultiline(str) {
  if (!str) return '';
  return escapeHtml(str).replace(/\n/g, '<br>');
}

export function safeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) return trimmed;
  if (/^(\.\/|\.\.\/|assets\/)/i.test(trimmed)) return trimmed;
  return '';
}

export function resolveAssetUrl(raw, { fromAdmin = false, pendingUploads = {} } = {}) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const normalizedKey = trimmed.replace(/^\.\//, '');
  if (pendingUploads && pendingUploads[normalizedKey]) {
    const entry = pendingUploads[normalizedKey];
    return typeof entry === 'string' ? entry : entry.dataUrl || '';
  }

  if (/^(https?:|data:image\/|blob:)/i.test(trimmed)) return trimmed;
  if (fromAdmin) {
    if (trimmed.startsWith('../')) return trimmed;
    return `../${normalizedKey}`;
  }
  return `./${normalizedKey}`;
}

export function toPersianDigits(input) {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input ?? '').replace(/\d/g, (d) => digits[Number(d)]);
}

export function formatPersianDateTime(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return isoString;
  }
}

export function getInitials(name) {
  if (!name) return 'گ';
  const cleaned = name
    .replace(/^(دکتر|مهندس|استاد)\s+/u, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'گ';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}‌${parts[parts.length - 1][0]}`;
}
