import {
  STORAGE_KEYS,
  SECTION_META,
  GAME_CATEGORIES,
  GAME_STATUSES,
  PUBLICATION_TYPES,
  EVENT_TYPES,
  EVENT_STATUSES,
  EVENT_MODES,
  NEWS_CATEGORIES,
  PEOPLE_GROUPS,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_STATUSES,
  createDefaultContent,
  normalizeContent,
  uid,
  escapeHtml,
  resolveAssetUrl,
  toPersianDigits,
  formatPersianDateTime,
  getInitials,
} from '../../site/js/schema.js';
import { GitHubClient, detectRepoFromLocation } from './github.js';
import { processImageUpload, formatBytes, collectReferencedPendingFiles } from './media.js';
import { initTooltipSystem, renderLabelWithTip, tipAttr } from './tooltips.js';

const AUTH_STORAGE_KEY = 'gamelab_admin_auth_v1';

const state = {
  mode: null, // 'github' | 'demo'
  client: null,
  content: createDefaultContent(),
  remoteSnapshot: '',
  contentSha: null,
  headSha: null,
  hasConflict: false,
  dirty: false,
  pendingUploads: {}, // { [repoPath]: { path, dataUrl, base64, sizeBytes } }
  activeTab: 'dashboard',
  peopleSubTab: 'resident',
  commits: [],
  commitsLoading: false,
  editorContext: null,
};

let toastTimer = null;

function showToast(msg, variant = '') {
  const el = document.getElementById('adminToast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast${variant ? ` toast--${variant}` : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3800);
}

function getStoredAuth() {
  try {
    const local = localStorage.getItem(AUTH_STORAGE_KEY);
    if (local) return { ...JSON.parse(local), remember: true };
    const sess = sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (sess) return { ...JSON.parse(sess), remember: false };
  } catch {}
  return null;
}

function saveStoredAuth(creds, remember) {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
    const payload = JSON.stringify({
      owner: creds.owner,
      repo: creds.repo,
      branch: creds.branch,
      token: creds.token,
    });
    if (remember) localStorage.setItem(AUTH_STORAGE_KEY, payload);
    else sessionStorage.setItem(AUTH_STORAGE_KEY, payload);
  } catch {}
}

function clearStoredAuth() {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {}
}

function markDirty() {
  const currentSnap = JSON.stringify(state.content);
  const pendingFiles = collectReferencedPendingFiles(state.content, state.pendingUploads);
  state.dirty = currentSnap !== state.remoteSnapshot || pendingFiles.length > 0;
  persistLocalDraft();
  updateTopbarStatus();
}

function persistLocalDraft() {
  try {
    localStorage.setItem(STORAGE_KEYS.ADMIN_DRAFT, JSON.stringify(state.content));
    const slimUploads = {};
    for (const [k, v] of Object.entries(state.pendingUploads)) {
      slimUploads[k] = v;
    }
    localStorage.setItem(STORAGE_KEYS.ADMIN_UPLOADS, JSON.stringify(slimUploads));
  } catch {
    // اگر حجم تصاویر بیش از سقف localStorage بود، حداقل متن پیش‌نویس ذخیره بماند
    try {
      localStorage.setItem(STORAGE_KEYS.ADMIN_DRAFT, JSON.stringify(state.content));
    } catch {}
  }
}

function clearLocalDraft() {
  try {
    localStorage.removeItem(STORAGE_KEYS.ADMIN_DRAFT);
    localStorage.removeItem(STORAGE_KEYS.ADMIN_UPLOADS);
  } catch {}
}

function updateTopbarStatus() {
  const pill = document.getElementById('syncPill');
  const publishBtn = document.getElementById('publishBtn');
  const syncCheckBtn = document.getElementById('syncCheckBtn');
  const pendingCount = collectReferencedPendingFiles(state.content, state.pendingUploads).length;

  if (!pill) return;

  if (state.mode === 'demo') {
    pill.className = 'status-pill status-pill--demo';
    pill.textContent = state.dirty
      ? `حالت آزمایشی · تغییرات محلی${pendingCount ? ` (${toPersianDigits(pendingCount)} تصویر)` : ''}`
      : 'حالت آزمایشی لوکال (بدون اتصال گیت‌هاب)';
    if (publishBtn) publishBtn.disabled = true;
    if (syncCheckBtn) syncCheckBtn.hidden = true;
    return;
  }

  if (syncCheckBtn) syncCheckBtn.hidden = false;
  if (publishBtn) publishBtn.disabled = false;

  if (state.dirty) {
    pill.className = 'status-pill status-pill--dirty';
    pill.textContent = `تغییرات منتشرنشده${pendingCount ? ` · ${toPersianDigits(pendingCount)} تصویر جدید` : ''}`;
  } else {
    pill.className = 'status-pill status-pill--saved';
    pill.textContent = 'همگام با گیت‌هاب';
  }
}

function renderSidebar() {
  const nav = document.getElementById('sidebarNav');
  if (!nav) return;

  const peopleTotal = PEOPLE_GROUPS.reduce((sum, g) => sum + (state.content.people[g.key]?.length || 0), 0);

  const items = [
    { group: 'عمومی' },
    { id: 'dashboard', label: 'داشبورد و پشتیبان' },
    { id: 'settings', label: 'تنظیمات و نمایش بخش‌ها' },
    { id: 'overview', label: 'معرفی و محورهای R&D', count: state.content.overview.pillars.length },
    { group: 'مدیریت محتوا' },
    { id: 'games', label: 'ویترین بازی‌ها و ابزارها', count: state.content.games.length },
    { id: 'publications', label: 'انتشارات علمی', count: state.content.publications.length },
    { id: 'events', label: 'کارگاه‌ها و رویدادها', count: state.content.events.length },
    { id: 'news', label: 'اخبار و اطلاعیه‌ها', count: state.content.news.length },
    { id: 'people', label: 'اعضای آزمایشگاه', count: peopleTotal },
    { id: 'equipment', label: 'تجهیزات و آرشیو', count: state.content.equipment.length },
    { group: 'ارتباط و انتشار' },
    { id: 'contact', label: 'اطلاعات تماس و لینک‌ها' },
    { id: 'inbox', label: 'صندوق پیام‌ها', badgeText: 'آینده' },
    { id: 'history', label: 'تاریخچه‌ی تغییرات' },
  ];

  nav.innerHTML = items
    .map((item) => {
      if (item.group) return `<div class="sidebar__group">${escapeHtml(item.group)}</div>`;
      const badge =
        item.badgeText
          ? `<span class="side-badge">${escapeHtml(item.badgeText)}</span>`
          : typeof item.count === 'number'
          ? `<span class="side-badge">${toPersianDigits(item.count)}</span>`
          : '';
      return `
        <button type="button" class="side-btn${state.activeTab === item.id ? ' is-active' : ''}" data-tab="${item.id}" ${tipAttr(`nav.${item.id}`)}>
          <span>${escapeHtml(item.label)}</span>
          ${badge}
        </button>
      `;
    })
    .join('');
}

/* ============================================================================
   کامپوننت کمکی آپلود تصویر (با فشرده‌سازی خودکار و ورود لینک دستی)
   ============================================================================ */
function renderMediaControl({ fieldId, label, value, tipKey = '', prefix = 'img', maxDim = 1600, keepTransparency = false }) {
  const previewSrc = resolveAssetUrl(value, { fromAdmin: true, pendingUploads: state.pendingUploads });
  const pending = state.pendingUploads[value];

  return `
    <div class="field field--full">
      ${renderLabelWithTip(fieldId, label, tipKey)}
      <div class="media-field" data-media-box="${fieldId}">
        <div class="media-field__row">
          <div class="media-thumb" id="${fieldId}_thumb">
            ${previewSrc ? `<img src="${escapeHtml(previewSrc)}" alt="پیش‌نمایش">` : 'بدون تصویر'}
          </div>
          <div style="flex:1; min-width:210px; display:flex; flex-direction:column; gap:0.45rem;">
            <input id="${fieldId}" type="text" class="input mono" dir="ltr" value="${escapeHtml(value || '')}" placeholder="آدرس تصویر یا دکمه‌ی آپلود زیر را بزنید...">
            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.45rem;">
              <label class="btn btn--outline btn--sm" style="margin:0;">
                آپلود و فشرده‌سازی تصویر
                <input type="file" accept="image/*" hidden data-upload-target="${fieldId}" data-upload-prefix="${prefix}" data-upload-maxdim="${maxDim}" data-upload-alpha="${keepTransparency ? '1' : '0'}">
              </label>
              <button type="button" class="btn btn--outline btn--sm" data-clear-media="${fieldId}">حذف تصویر</button>
              <span id="${fieldId}_meta" class="field__hint">
                ${pending ? `آماده انتشار (${formatBytes(pending.sizeBytes)})` : 'تبدیل خودکار به WebP سبک'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

async function handleImageInputChange(fileInput) {
  const file = fileInput.files?.[0];
  if (!file) return;

  const targetId = fileInput.dataset.uploadTarget;
  const prefix = fileInput.dataset.uploadPrefix || 'img';
  const maxDim = Number(fileInput.dataset.uploadMaxdim) || 1600;
  const keepTransparency = fileInput.dataset.uploadAlpha === '1';

  const metaEl = document.getElementById(`${targetId}_meta`);
  if (metaEl) metaEl.textContent = 'در حال بهینه‌سازی تصویر...';

  try {
    const processed = await processImageUpload(file, { prefix, maxDim, keepTransparency });
    state.pendingUploads[processed.path] = processed;

    const textInput = document.getElementById(targetId);
    if (textInput) {
      textInput.value = processed.path;
      textInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const thumb = document.getElementById(`${targetId}_thumb`);
    if (thumb) {
      thumb.innerHTML = `<img src="${processed.dataUrl}" alt="پیش‌نمایش">`;
    }
    if (metaEl) {
      metaEl.textContent = `آماده انتشار (${formatBytes(processed.sizeBytes)})`;
    }
    showToast('تصویر فشرده‌سازی شد و همراه با انتشار بعدی روی گیت‌هاب ثبت می‌شود.', 'ok');
  } catch (err) {
    if (metaEl) metaEl.textContent = 'خطا در پردازش تصویر';
    showToast(err.message || 'خطا در آپلود تصویر', 'error');
  } finally {
    fileInput.value = '';
  }
}

/* ============================================================================
   رندر پنل‌های مختلف
   ============================================================================ */
function renderCurrentPanel() {
  renderSidebar();
  const mount = document.getElementById('panelMount');
  if (!mount) return;

  switch (state.activeTab) {
    case 'dashboard':
      mount.innerHTML = viewDashboard();
      break;
    case 'settings':
      mount.innerHTML = viewSettings();
      break;
    case 'overview':
      mount.innerHTML = viewOverview();
      break;
    case 'games':
      mount.innerHTML = viewCollectionPanel({
        title: 'ویترین بازی‌ها، نمونه‌های اولیه و ابزارهای متن‌باز',
        subtitle: 'بازی‌ها، دموها و ابزارهای ساخته‌شده در آزمایشگاه را اضافه یا مرتب کنید.',
        type: 'games',
        items: state.content.games,
        emptyText: 'فعلاً موردی ثبت نشده است. با دکمه‌ی بالا می‌توانید اولین بازی یا نمونه اولیه را اضافه کنید.',
        renderRow: (g) => ({
          title: g.title || 'بدون عنوان',
          sub: [GAME_CATEGORIES[g.category], g.status, g.year, g.team].filter(Boolean).join(' · '),
          image: g.image,
          fallbackText: 'بازی',
        }),
      });
      break;
    case 'publications':
      mount.innerHTML = viewCollectionPanel({
        title: 'انتشارات علمی (مقالات و پروژه‌ها)',
        subtitle: 'مقالات، پروژه‌های پژوهشی، گزارش‌های فنی و پایان‌نامه‌های آزمایشگاه.',
        type: 'publications',
        items: state.content.publications,
        emptyText: 'هنوز انتشارات علمی ثبت نشده است.',
        renderRow: (p) => ({
          title: p.title || 'بدون عنوان',
          sub: [PUBLICATION_TYPES[p.type], p.year, p.authors].filter(Boolean).join(' · '),
          fallbackText: 'مقاله',
        }),
      });
      break;
    case 'events':
      mount.innerHTML = viewCollectionPanel({
        title: 'کارگاه‌های آموزشی، ارائه‌ها و رویدادها',
        subtitle: 'کارگاه‌ها، سمینارها، جلسات پلی‌تست هفتگی، گیم‌جم و Demo Day.',
        type: 'events',
        items: state.content.events,
        emptyText: 'هنوز رویداد یا کارگاهی ثبت نشده است.',
        renderRow: (e) => ({
          title: e.title || 'بدون عنوان',
          sub: [EVENT_TYPES[e.type], e.status, e.date, e.mode].filter(Boolean).join(' · '),
          image: e.image,
          fallbackText: 'رویداد',
        }),
      });
      break;
    case 'news':
      mount.innerHTML = viewCollectionPanel({
        title: 'اخبار و اطلاعیه‌ها',
        subtitle: 'تازه‌ترین خبرها، اطلاعیه‌ها و فراخوان‌های آزمایشگاه.',
        type: 'news',
        items: state.content.news,
        emptyText: 'هنوز خبر یا اطلاعیه‌ای ثبت نشده است.',
        renderRow: (n) => ({
          title: `${n.pinned ? '★ ' : ''}${n.title || 'بدون عنوان'}`,
          sub: [n.category, n.date, n.summary?.slice(0, 65)].filter(Boolean).join(' · '),
          image: n.image,
          fallbackText: 'خبر',
        }),
      });
      break;
    case 'people':
      mount.innerHTML = viewPeople();
      break;
    case 'equipment':
      mount.innerHTML = viewCollectionPanel({
        title: 'تجهیزات، اتاق پلی‌تست و آرشیو',
        subtitle: 'اتاق پلی‌تست، آرشیو کنسول‌ها و بردگیم‌ها، سیستم‌های توسعه و زیرساخت‌ها.',
        type: 'equipment',
        items: state.content.equipment,
        emptyText: 'هنوز تجهیز یا زیرساختی ثبت نشده است.',
        renderRow: (eq) => ({
          title: eq.name || 'بدون نام',
          sub: [eq.category, eq.status, eq.specs].filter(Boolean).join(' · '),
          image: eq.image,
          fallbackText: 'تجهیز',
        }),
      });
      break;
    case 'contact':
      mount.innerHTML = viewContact();
      break;
    case 'inbox':
      mount.innerHTML = viewInboxShell();
      break;
    case 'history':
      mount.innerHTML = viewHistory();
      break;
  }
}

function viewDashboard() {
  const c = state.content;
  const peopleTotal = PEOPLE_GROUPS.reduce((s, g) => s + (c.people[g.key]?.length || 0), 0);
  const pendingCount = collectReferencedPendingFiles(c, state.pendingUploads).length;
  const activeSections = Object.values(c.sections).filter(Boolean).length;

  return `
    <div class="panel-header">
      <div>
        <h2>داشبورد مدیریت</h2>
        <p>خلاصه‌ی وضعیت محتوا، پشتیبان‌گیری و دسترسی سریع به بخش‌های سایت</p>
      </div>
    </div>

    <div class="guide-strip">
      <span class="guide-strip__icon" aria-hidden="true">؟</span>
      <span>راهنمای هوشمند فعال است: نشانگر ماوس را روی عنوان هر فیلد، علامت «؟» یا هر دکمه‌ای ببرید (یا در موبایل روی «؟» بزنید) تا دقیقاً ببینید آن مورد در کجای سایت اصلی نمایش داده می‌شود.</span>
    </div>

    <div class="stats-grid">
      <div class="stat-card" data-jump-tab="games">
        <span class="stat-card__num">${toPersianDigits(c.games.length)}</span>
        <span class="stat-card__label">بازی و ابزار</span>
      </div>
      <div class="stat-card" data-jump-tab="publications">
        <span class="stat-card__num">${toPersianDigits(c.publications.length)}</span>
        <span class="stat-card__label">انتشارات علمی</span>
      </div>
      <div class="stat-card" data-jump-tab="events">
        <span class="stat-card__num">${toPersianDigits(c.events.length)}</span>
        <span class="stat-card__label">کارگاه و رویداد</span>
      </div>
      <div class="stat-card" data-jump-tab="news">
        <span class="stat-card__num">${toPersianDigits(c.news.length)}</span>
        <span class="stat-card__label">خبر و اطلاعیه</span>
      </div>
      <div class="stat-card" data-jump-tab="people">
        <span class="stat-card__num">${toPersianDigits(peopleTotal)}</span>
        <span class="stat-card__label">اعضای آزمایشگاه</span>
      </div>
      <div class="stat-card" data-jump-tab="equipment">
        <span class="stat-card__num">${toPersianDigits(c.equipment.length)}</span>
        <span class="stat-card__label">تجهیزات و آرشیو</span>
      </div>
    </div>

    <div class="card">
      <h3 class="card__title">وضعیت فعلی سامانه</h3>
      <p style="margin:0 0 0.75rem; font-size:0.88rem; color:var(--ink-secondary);">
        تعداد بخش‌های فعال در صفحه‌ی اصلی: <strong>${toPersianDigits(activeSections)} از ${toPersianDigits(SECTION_META.length)}</strong>
        · تصاویر آماده‌ی انتشار: <strong>${toPersianDigits(pendingCount)}</strong>
        ${c.updatedAt ? ` · آخرین به‌روزرسانی ثبت‌شده: <strong>${escapeHtml(formatPersianDateTime(c.updatedAt))}</strong>` : ''}
      </p>
      <div style="display:flex; flex-wrap:wrap; gap:0.6rem;">
        <button type="button" class="btn btn--primary btn--sm" data-jump-tab="settings">ویرایش عنوان و نمایش بخش‌ها</button>
        <button type="button" class="btn btn--outline btn--sm" data-jump-tab="games">افزودن به ویترین بازی‌ها</button>
        ${
          state.client
            ? `<a href="${escapeHtml(state.client.collaboratorsUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline btn--sm">مدیریت همکاران (Collaborators) در گیت‌هاب</a>`
            : ''
        }
      </div>
    </div>

    <div class="card">
      <h3 class="card__title">پشتیبان‌گیری و بازیابی محتوا (JSON)</h3>
      <p style="margin:0 0 0.9rem; font-size:0.84rem; color:var(--ink-muted);">
        می‌توانید از کل فایل <bdi dir="ltr">content.json</bdi> نسخه‌ی پشتیبان دانلود کنید یا فایل پشتیبان قبلی را بارگذاری نمایید.
      </p>
      <div style="display:flex; flex-wrap:wrap; gap:0.6rem;">
        <button type="button" id="exportJsonBtn" class="btn btn--outline btn--sm" ${tipAttr('dash.export')}>دانلود فایل پشتیبان (JSON)</button>
        <label class="btn btn--outline btn--sm" style="margin:0;" ${tipAttr('dash.import')}>
          بارگذاری فایل پشتیبان (Import)
          <input type="file" id="importJsonInput" accept="application/json,.json" hidden>
        </label>
        <button type="button" id="resetDraftBtn" class="btn btn--danger btn--sm" ${tipAttr('dash.reset')}>بازگردانی پیش‌نویس به آخرین نسخه‌ی منتشرشده</button>
      </div>
    </div>
  `;
}

function viewSettings() {
  const s = state.content.site;
  return `
    <div class="panel-header">
      <div>
        <h2>تنظیمات عمومی و نمایش بخش‌ها</h2>
        <p>نام آزمایشگاه، لوگوی هدر و انتخاب بخش‌هایی که روی سایت اصلی نمایش داده شوند</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card__title">هویت و مشخصات پایه‌ی سایت</h3>
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('st_name', 'نام فارسی آزمایشگاه', 'site.name')}
          <input id="st_name" data-bind="site.name" type="text" class="input" value="${escapeHtml(s.name)}">
        </div>
        <div class="field">
          ${renderLabelWithTip('st_en', 'نام انگلیسی (برچسب بالای صفحه و فوتر)', 'site.englishName')}
          <input id="st_en" data-bind="site.englishName" type="text" class="input mono" dir="ltr" value="${escapeHtml(s.englishName)}">
        </div>
        <div class="field">
          ${renderLabelWithTip('st_uni', 'نام دانشگاه', 'site.university')}
          <input id="st_uni" data-bind="site.university" type="text" class="input" value="${escapeHtml(s.university)}">
        </div>
        <div class="field">
          ${renderLabelWithTip('st_status', 'برچسب وضعیت آزمایشگاه', 'site.statusLabel')}
          <input id="st_status" data-bind="site.statusLabel" type="text" class="input" value="${escapeHtml(s.statusLabel)}" placeholder="مثلاً: فعال، در حال راه‌اندازی">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('st_footer', 'متن کپی‌رایت فوتر', 'site.footerNote')}
          <input id="st_footer" data-bind="site.footerNote" type="text" class="input" value="${escapeHtml(s.footerNote)}">
        </div>
        ${renderMediaControl({
          fieldId: 'st_logo',
          label: 'لوگوی آزمایشگاه',
          tipKey: 'site.logo',
          value: s.logo,
          prefix: 'logo',
          maxDim: 512,
          keepTransparency: true,
        })}
      </div>
    </div>

    <div class="card">
      <div class="label-row" style="margin-block-end:0.5rem;">
        <h3 class="card__title" style="margin:0;">نمایش یا مخفی‌کردن بخش‌های صفحه‌ی اصلی</h3>
        <button type="button" class="tip-badge" ${tipAttr('site.sectionToggle')} aria-label="راهنمای نمایش بخش‌ها">؟</button>
      </div>
      <p style="margin:0 0 0.9rem; font-size:0.84rem; color:var(--ink-muted);">
        هر بخشی را غیرفعال کنید، هم از صفحه‌ی اصلی و هم از منوی بالای سایت پنهان می‌شود (داده‌های آن حذف نمی‌شوند).
      </p>
      <div class="toggle-grid">
        ${SECTION_META.map(
          (sec) => `
          <label class="toggle-item" ${tipAttr('site.sectionToggle')}>
            <span>${escapeHtml(sec.label)}</span>
            <input type="checkbox" data-section-toggle="${sec.key}" ${state.content.sections[sec.key] !== false ? 'checked' : ''}>
          </label>
        `
        ).join('')}
      </div>
    </div>
  `;
}

function viewOverview() {
  const ov = state.content.overview;
  const pillars = ov.pillars || [];
  return `
    <div class="panel-header">
      <div>
        <h2>معرفی، چشم‌انداز و محورهای R&amp;D</h2>
        <p>متن بخش آغازین سایت، تصویر بنر و محورهای پژوهشی آزمایشگاه</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card__title">بخش معرفی و بنر اصلی (Hero)</h3>
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ov_badge', 'برچسب بالای تیتر', 'overview.badge')}
          <input id="ov_badge" data-bind="overview.badge" type="text" class="input" value="${escapeHtml(ov.badge)}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ov_headline', 'تیتر اصلی صفحه', 'overview.headline')}
          <input id="ov_headline" data-bind="overview.headline" type="text" class="input" value="${escapeHtml(ov.headline)}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ov_lead', 'جمله‌ی کلیدی زیر تیتر', 'overview.lead')}
          <input id="ov_lead" data-bind="overview.lead" type="text" class="input" value="${escapeHtml(ov.lead)}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ov_desc', 'توضیح معرفی آزمایشگاه', 'overview.description')}
          <textarea id="ov_desc" data-bind="overview.description" rows="4" class="textarea">${escapeHtml(ov.description)}</textarea>
        </div>
        ${renderMediaControl({
          fieldId: 'ov_heroImg',
          label: 'تصویر بنر اصلی (اختیاری)',
          tipKey: 'overview.heroImage',
          value: ov.heroImage,
          prefix: 'hero',
          maxDim: 1600,
        })}
        <div class="field field--full">
          ${renderLabelWithTip('ov_caption', 'توضیح زیر تصویر بنر (اختیاری)', 'overview.heroCaption')}
          <input id="ov_caption" data-bind="overview.heroCaption" type="text" class="input" value="${escapeHtml(ov.heroCaption)}">
        </div>
      </div>
    </div>

    <div class="card">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; margin-block-end:1rem;">
        <h3 class="card__title" style="margin:0;">محورهای پژوهش و توسعه‌ی کاربردی (R&amp;D)</h3>
        <button type="button" class="btn btn--primary btn--sm" data-add-item="pillars">+ افزودن محور جدید</button>
      </div>
      ${
        pillars.length === 0
          ? `<div class="empty-box">هنوز محوری ثبت نشده است. با دکمه‌ی «افزودن محور جدید» می‌توانید محورهای تخصصی آزمایشگاه را اضافه کنید.</div>`
          : `<div class="item-list">
              ${pillars
                .map(
                  (p, idx) => `
                <div class="item-row">
                  <div class="item-row__main">
                    <div class="item-row__thumb mono">${String(idx + 1).padStart(2, '0')}</div>
                    <div>
                      <h4 class="item-row__title">${escapeHtml(p.title || 'بدون عنوان')}</h4>
                      <p class="item-row__sub">${escapeHtml([p.tag, p.description?.slice(0, 80)].filter(Boolean).join(' · '))}</p>
                    </div>
                  </div>
                  <div class="item-row__actions">
                    <button type="button" class="btn btn--outline btn--icon" data-move="pillars" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} ${tipAttr('row.up')}>↑</button>
                    <button type="button" class="btn btn--outline btn--icon" data-move="pillars" data-idx="${idx}" data-dir="1" ${idx === pillars.length - 1 ? 'disabled' : ''} ${tipAttr('row.down')}>↓</button>
                    <button type="button" class="btn btn--outline btn--sm" data-edit-item="pillars" data-idx="${idx}">ویرایش</button>
                    <button type="button" class="btn btn--danger btn--sm" data-del-item="pillars" data-idx="${idx}">حذف</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>`
      }
    </div>
  `;
}

function viewCollectionPanel({ title, subtitle, type, items, emptyText, renderRow }) {
  return `
    <div class="panel-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p>${escapeHtml(subtitle)}</p>
      </div>
      <button type="button" class="btn btn--primary btn--sm" data-add-item="${type}">+ افزودن مورد جدید</button>
    </div>

    ${
      items.length === 0
        ? `<div class="empty-box">${escapeHtml(emptyText)}</div>`
        : `<div class="item-list">
            ${items
              .map((item, idx) => {
                const row = renderRow(item);
                const imgSrc = row.image
                  ? resolveAssetUrl(row.image, { fromAdmin: true, pendingUploads: state.pendingUploads })
                  : '';
                return `
                  <div class="item-row">
                    <div class="item-row__main">
                      <div class="item-row__thumb">
                        ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="">` : escapeHtml(row.fallbackText || '#')}
                      </div>
                      <div style="min-width:0;">
                        <h4 class="item-row__title">${escapeHtml(row.title)}</h4>
                        ${row.sub ? `<p class="item-row__sub">${escapeHtml(row.sub)}</p>` : ''}
                      </div>
                    </div>
                    <div class="item-row__actions">
                      <button type="button" class="btn btn--outline btn--icon" data-move="${type}" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} ${tipAttr('row.up')}>↑</button>
                      <button type="button" class="btn btn--outline btn--icon" data-move="${type}" data-idx="${idx}" data-dir="1" ${idx === items.length - 1 ? 'disabled' : ''} ${tipAttr('row.down')}>↓</button>
                      <button type="button" class="btn btn--outline btn--sm" data-edit-item="${type}" data-idx="${idx}">ویرایش</button>
                      <button type="button" class="btn btn--danger btn--sm" data-del-item="${type}" data-idx="${idx}">حذف</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

function viewPeople() {
  const groupKey = state.peopleSubTab;
  const list = state.content.people[groupKey] || [];
  const groupLabel = PEOPLE_GROUPS.find((g) => g.key === groupKey)?.label || '';

  return `
    <div class="panel-header">
      <div>
        <h2>اعضای آزمایشگاه</h2>
        <p>مدیریت اعضا در ۴ دسته‌ی اساتید مقیم، مدعو و منتورها، دانشجویان و فارغ‌التحصیلان</p>
      </div>
      <button type="button" class="btn btn--primary btn--sm" data-add-item="people">+ افزودن به «${escapeHtml(groupLabel)}»</button>
    </div>

    <div class="subtabs">
      ${PEOPLE_GROUPS.map((g) => {
        const count = state.content.people[g.key]?.length || 0;
        return `
          <button type="button" class="subtab${groupKey === g.key ? ' is-active' : ''}" data-people-subtab="${g.key}">
            ${escapeHtml(g.label)} (${toPersianDigits(count)})
          </button>
        `;
      }).join('')}
    </div>

    ${
      list.length === 0
        ? `<div class="empty-box">هنوز عضوی در بخش «${escapeHtml(groupLabel)}» ثبت نشده است.</div>`
        : `<div class="item-list">
            ${list
              .map((person, idx) => {
                const avatarSrc = person.avatar
                  ? resolveAssetUrl(person.avatar, { fromAdmin: true, pendingUploads: state.pendingUploads })
                  : '';
                return `
                  <div class="item-row">
                    <div class="item-row__main">
                      <div class="item-row__thumb">
                        ${avatarSrc ? `<img src="${escapeHtml(avatarSrc)}" alt="">` : escapeHtml(getInitials(person.name))}
                      </div>
                      <div style="min-width:0;">
                        <h4 class="item-row__title">${escapeHtml(person.name)}</h4>
                        <p class="item-row__sub">${escapeHtml([person.role, person.focus, person.email].filter(Boolean).join(' · '))}</p>
                      </div>
                    </div>
                    <div class="item-row__actions">
                      <button type="button" class="btn btn--outline btn--icon" data-move="people" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} ${tipAttr('row.up')}>↑</button>
                      <button type="button" class="btn btn--outline btn--icon" data-move="people" data-idx="${idx}" data-dir="1" ${idx === list.length - 1 ? 'disabled' : ''} ${tipAttr('row.down')}>↓</button>
                      <button type="button" class="btn btn--outline btn--sm" data-edit-item="people" data-idx="${idx}">ویرایش</button>
                      <button type="button" class="btn btn--danger btn--sm" data-del-item="people" data-idx="${idx}">حذف</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

function viewContact() {
  const c = state.content.contact;
  const socials = c.socials || [];
  return `
    <div class="panel-header">
      <div>
        <h2>اطلاعات تماس و لینک‌های ارتباطی</h2>
        <p>نشانی، تلفن، ایمیل، کانال‌های ارتباطی و تنظیمات پوسته‌ی فرم تماس</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card__title">اطلاعات دسترسی</h3>
      <div class="form-grid form-grid--2">
        <div class="field field--full">
          ${renderLabelWithTip('ct_addr', 'نشانی کامل', 'contact.address')}
          <textarea id="ct_addr" data-bind="contact.address" rows="2" class="textarea">${escapeHtml(c.address)}</textarea>
        </div>
        <div class="field">
          ${renderLabelWithTip('ct_phone', 'شماره تلفن', 'contact.phone')}
          <input id="ct_phone" data-bind="contact.phone" type="text" class="input mono" dir="ltr" value="${escapeHtml(c.phone)}" placeholder="021-...">
        </div>
        <div class="field">
          ${renderLabelWithTip('ct_ext', 'داخلی (اختیاری)', 'contact.extension')}
          <input id="ct_ext" data-bind="contact.extension" type="text" class="input mono" dir="ltr" value="${escapeHtml(c.extension)}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ct_hours', 'ساعات پاسخگویی', 'contact.hours')}
          <input id="ct_hours" data-bind="contact.hours" type="text" class="input" value="${escapeHtml(c.hours)}" placeholder="مثال: شنبه تا چهارشنبه، ۹ تا ۱۶">
        </div>
        <div class="field">
          ${renderLabelWithTip('ct_email', 'پست الکترونیکی', 'contact.email')}
          <input id="ct_email" data-bind="contact.email" type="email" class="input mono" dir="ltr" value="${escapeHtml(c.email)}" placeholder="gamelab@cuir.ac.ir">
        </div>
      </div>
    </div>

    <div class="card">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; margin-block-end:0.9rem;">
        <div class="label-row">
          <h3 class="card__title" style="margin:0;">کانال‌ها و شبکه‌های ارتباطی (گیت‌هاب، تلگرام، ایتا و ...)</h3>
          <button type="button" class="tip-badge" ${tipAttr('contact.socials')} aria-label="راهنمای شبکه‌های ارتباطی">؟</button>
        </div>
        <button type="button" class="btn btn--primary btn--sm" data-add-item="socials">+ افزودن لینک</button>
      </div>
      ${
        socials.length === 0
          ? `<div class="empty-box">هنوز لینک شبکه‌ی ارتباطی اضافه نشده است.</div>`
          : `<div class="item-list">
              ${socials
                .map(
                  (s, idx) => `
                <div class="item-row">
                  <div class="item-row__main">
                    <div>
                      <h4 class="item-row__title">${escapeHtml(s.label)}</h4>
                      <p class="item-row__sub mono" dir="ltr">${escapeHtml(s.url)}</p>
                    </div>
                  </div>
                  <div class="item-row__actions">
                    <button type="button" class="btn btn--outline btn--sm" data-edit-item="socials" data-idx="${idx}">ویرایش</button>
                    <button type="button" class="btn btn--danger btn--sm" data-del-item="socials" data-idx="${idx}">حذف</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>`
      }
    </div>

    <div class="card">
      <h3 class="card__title">پوسته‌ی فرم تماس (رزرو برای نسخه‌ی بعدی)</h3>
      <div class="form-grid">
        <div class="label-row">
          <label class="checkbox-row" ${tipAttr('contact.formShell')}>
            <input type="checkbox" id="ct_formShell" data-bind-bool="contact.formEnabledShell" ${c.formEnabledShell !== false ? 'checked' : ''}>
            <span>نمایش پوسته‌ی فرم ارسال پیام در بخش تماس سایت</span>
          </label>
          <button type="button" class="tip-badge" ${tipAttr('contact.formShell')} aria-label="راهنمای پوسته‌ی فرم تماس">؟</button>
        </div>
        <div class="field">
          ${renderLabelWithTip('ct_notice', 'پیام راهنمای بالای فرم تماس', 'contact.formNotice')}
          <textarea id="ct_notice" data-bind="contact.formNotice" rows="2" class="textarea">${escapeHtml(c.formNotice)}</textarea>
        </div>
      </div>
    </div>
  `;
}

function viewInboxShell() {
  return `
    <div class="panel-header">
      <div>
        <h2>صندوق پیام‌های دریافتی</h2>
        <p>پوسته‌ی آماده برای نسخه‌ی اصلی آینده (متصل به فرم تماس سایت)</p>
      </div>
      <span class="status-pill status-pill--demo">رزرو برای نسخه‌ی ۲</span>
    </div>

    <div class="card">
      <h3 class="card__title">این بخش در نسخه‌ی بعدی فعال می‌شود</h3>
      <p style="margin:0 0 0.75rem; font-size:0.88rem; color:var(--ink-secondary); line-height:1.9;">
        مطابق تصمیم شما، در این نسخه فرم تماس سایت و این صندوق پیام به‌صورت پوسته‌ی آماده پیاده‌سازی شده‌اند تا هنگام توسعه‌ی نسخه‌ی اصلی (با اتصال یک سرویس دریافت پیام مثل Google Apps Script یا بک‌اند اختصاصی دانشگاه)، تمام پیام‌های کاربران به‌صورت خصوصی و همراه با وضعیت خوانده‌شده و پاسخ مستقیم در همین بخش نمایش داده شوند.
      </p>
      <div class="empty-box" style="margin-block-start:1rem;">
        صندوق پیام‌ها در انتظار اتصال بک‌اند فرم تماس است.
      </div>
    </div>
  `;
}

function viewHistory() {
  if (state.mode === 'demo') {
    return `
      <div class="panel-header">
        <div>
          <h2>تاریخچه‌ی آخرین تغییرات</h2>
          <p>در حالت آزمایشی لوکال در دسترس نیست</p>
        </div>
      </div>
      <div class="empty-box">برای مشاهده‌ی تاریخچه‌ی تغییرات ثبت‌شده روی مخزن، با توکن گیت‌هاب وارد شوید.</div>
    `;
  }

  return `
    <div class="panel-header">
      <div>
        <h2>تاریخچه‌ی آخرین تغییرات</h2>
        <p>فهرست آخرین انتشارهای ثبت‌شده روی شاخه‌ی <bdi dir="ltr">${escapeHtml(state.client.branch)}</bdi></p>
      </div>
      <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
        <button type="button" id="refreshHistoryBtn" class="btn btn--outline btn--sm">به‌روزرسانی فهرست</button>
        <a href="${escapeHtml(state.client.collaboratorsUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline btn--sm">تنظیمات همکاران (Collaborators)</a>
      </div>
    </div>

    <div class="card">
      ${
        state.commitsLoading
          ? `<div class="empty-box">در حال دریافت تاریخچه‌ی تغییرات از گیت‌هاب...</div>`
          : state.commits.length === 0
          ? `<div class="empty-box">هنوز تغییری در تاریخچه یافت نشد.</div>`
          : `<div class="commit-list">
              ${state.commits
                .map(
                  (c) => `
                <div class="commit-row">
                  <div>
                    <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(c.message)}</div>
                    <div style="font-size:0.78rem; color:var(--ink-muted); margin-block-start:0.15rem;">
                      ${escapeHtml(formatPersianDateTime(c.date))}
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:0.55rem;">
                    <span class="mono" style="color:var(--ink-muted);">${escapeHtml(c.shortSha)}</span>
                    <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline btn--sm">مشاهده جزئیات</a>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>`
      }
    </div>
  `;
}

/* ============================================================================
   فرم‌های مودال افزودن و ویرایش برای هر نوع داده
   ============================================================================ */
function getCollectionArray(type) {
  if (type === 'pillars') return state.content.overview.pillars;
  if (type === 'socials') return state.content.contact.socials;
  if (type === 'people') return state.content.people[state.peopleSubTab];
  return state.content[type];
}

function openItemEditor(type, idx = null) {
  const list = getCollectionArray(type);
  const existing = idx !== null && list[idx] ? { ...list[idx] } : null;
  state.editorContext = { type, idx, existing };

  const titleEl = document.getElementById('editorModalTitle');
  const bodyEl = document.getElementById('editorModalBody');
  const modal = document.getElementById('editorModal');
  if (!titleEl || !bodyEl || !modal) return;

  const isEdit = existing !== null;
  const labels = {
    pillars: 'محور پژوهشی',
    games: 'بازی / نمونه اولیه / ابزار',
    publications: 'انتشارات علمی',
    events: 'کارگاه / رویداد',
    news: 'خبر / اطلاعیه',
    people: 'عضو آزمایشگاه',
    equipment: 'تجهیز / زیرساخت',
    socials: 'لینک ارتباطی',
  };
  titleEl.textContent = `${isEdit ? 'ویرایش' : 'افزودن'} ${labels[type] || 'آیتم'}`;
  bodyEl.innerHTML = buildEditorFormHtml(type, existing || {});
  modal.hidden = false;
}

function closeItemEditor() {
  const modal = document.getElementById('editorModal');
  if (modal) modal.hidden = true;
  state.editorContext = null;
}

function buildEditorFormHtml(type, item) {
  if (type === 'pillars') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_title', 'عنوان محور', 'pillar.title', true)}
          <input id="ed_title" type="text" class="input" value="${escapeHtml(item.title || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_tag', 'برچسب کوتاه (اختیاری)', 'pillar.tag')}
          <input id="ed_tag" type="text" class="input" value="${escapeHtml(item.tag || '')}" placeholder="مثلاً: AI / Graphics / Playtest">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_desc', 'شرح محور پژوهشی', 'pillar.desc')}
          <textarea id="ed_desc" rows="3" class="textarea">${escapeHtml(item.description || '')}</textarea>
        </div>
      </div>
    `;
  }

  if (type === 'games') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_title', 'عنوان فارسی', 'game.title', true)}
          <input id="ed_title" type="text" class="input" value="${escapeHtml(item.title || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_en', 'عنوان انگلیسی (اختیاری)', 'game.englishTitle')}
          <input id="ed_en" type="text" class="input mono" dir="ltr" value="${escapeHtml(item.englishTitle || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_cat', 'دسته‌بندی', 'game.category')}
          <select id="ed_cat" class="select">
            ${Object.entries(GAME_CATEGORIES)
              .map(([k, v]) => `<option value="${k}" ${item.category === k ? 'selected' : ''}>${escapeHtml(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_status', 'وضعیت', 'game.status')}
          <select id="ed_status" class="select">
            ${GAME_STATUSES.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_team', 'تیم سازنده / پژوهشگر', 'game.team')}
          <input id="ed_team" type="text" class="input" value="${escapeHtml(item.team || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_year', 'سال', 'game.year')}
          <input id="ed_year" type="text" class="input" value="${escapeHtml(item.year || '')}" placeholder="مثال: ۱۴۰۵">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_tags', 'تگ‌ها (با ویرگول جدا کنید)', 'game.tags')}
          <input id="ed_tags" type="text" class="input" value="${escapeHtml((item.tags || []).join('، '))}" placeholder="Unity، هوش مصنوعی، تک‌نفره">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_summary', 'خلاصه‌ی کوتاه (روی کارت)', 'game.summary')}
          <textarea id="ed_summary" rows="2" class="textarea">${escapeHtml(item.summary || '')}</textarea>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_desc', 'توضیحات کامل (در پنجره‌ی جزئیات)', 'game.description')}
          <textarea id="ed_desc" rows="4" class="textarea">${escapeHtml(item.description || '')}</textarea>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_demo', 'لینک اجرا / دانلود دمو (اختیاری)', 'game.demoUrl')}
          <input id="ed_demo" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.demoUrl || '')}" placeholder="https://...">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_repo', 'لینک مخزن کد / گیت‌هاب (اختیاری)', 'game.repoUrl')}
          <input id="ed_repo" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.repoUrl || '')}" placeholder="https://github.com/...">
        </div>
        ${renderMediaControl({
          fieldId: 'ed_image',
          label: 'تصویر کاور بازی یا ابزار',
          tipKey: 'game.image',
          value: item.image || '',
          prefix: 'game',
          maxDim: 1400,
        })}
      </div>
    `;
  }

  if (type === 'publications') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field field--full">
          ${renderLabelWithTip('ed_title', 'عنوان مقاله یا پروژه‌ی پژوهشی', 'pub.title', true)}
          <input id="ed_title" type="text" class="input" value="${escapeHtml(item.title || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_type', 'نوع اثر', 'pub.type')}
          <select id="ed_type" class="select">
            ${Object.entries(PUBLICATION_TYPES)
              .map(([k, v]) => `<option value="${k}" ${item.type === k ? 'selected' : ''}>${escapeHtml(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_year', 'سال انتشار', 'pub.year')}
          <input id="ed_year" type="text" class="input" value="${escapeHtml(item.year || '')}" placeholder="مثال: ۱۴۰۵ یا 2026">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_authors', 'نویسندگان / مجریان', 'pub.authors')}
          <input id="ed_authors" type="text" class="input" value="${escapeHtml(item.authors || '')}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_venue', 'محل انتشار (کنفرانس، ژورنال یا نام پروژه)', 'pub.venue')}
          <input id="ed_venue" type="text" class="input" value="${escapeHtml(item.venue || '')}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_abstract', 'چکیده (نمایش در پنجره‌ی جزئیات)', 'pub.abstract')}
          <textarea id="ed_abstract" rows="4" class="textarea">${escapeHtml(item.abstract || '')}</textarea>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_pdf', 'لینک فایل PDF (اختیاری)', 'pub.pdfUrl')}
          <input id="ed_pdf" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.pdfUrl || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_doi', 'لینک DOI یا صفحه مقاله (اختیاری)', 'pub.doiUrl')}
          <input id="ed_doi" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.doiUrl || '')}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_code', 'لینک کد / دیتاست (اختیاری)', 'pub.codeUrl')}
          <input id="ed_code" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.codeUrl || '')}">
        </div>
      </div>
    `;
  }

  if (type === 'events') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_code', 'کد یا برچسب رویداد', 'event.code')}
          <input id="ed_code" type="text" class="input" value="${escapeHtml(item.code || '')}" placeholder="مثلاً: کارگاه ۱ یا پلی‌تست هفتگی">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_type', 'نوع رویداد', 'event.type')}
          <select id="ed_type" class="select">
            ${Object.entries(EVENT_TYPES)
              .map(([k, v]) => `<option value="${k}" ${item.type === k ? 'selected' : ''}>${escapeHtml(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_title', 'عنوان کارگاه یا رویداد', 'event.title', true)}
          <input id="ed_title" type="text" class="input" value="${escapeHtml(item.title || '')}" required>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_sub', 'زیرعنوان انگلیسی (اختیاری)', 'event.subtitle')}
          <input id="ed_sub" type="text" class="input mono" dir="ltr" value="${escapeHtml(item.subtitle || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_status', 'وضعیت', 'event.status')}
          <select id="ed_status" class="select">
            ${EVENT_STATUSES.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_mode', 'شیوه‌ی برگزاری', 'event.mode')}
          <select id="ed_mode" class="select">
            ${EVENT_MODES.map((m) => `<option value="${m}" ${item.mode === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
          </select>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_inst', 'مدرس / ارائه‌دهنده', 'event.instructors')}
          <input id="ed_inst" type="text" class="input" value="${escapeHtml(item.instructors || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_date', 'تاریخ برگزاری', 'event.date')}
          <input id="ed_date" type="text" class="input" value="${escapeHtml(item.date || '')}" placeholder="مثال: پنج‌شنبه ۲۰ دی ۱۴۰۵">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_time', 'ساعت برگزاری', 'event.time')}
          <input id="ed_time" type="text" class="input" value="${escapeHtml(item.time || '')}" placeholder="مثال: ۱۴ تا ۱۶">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_loc', 'محل یا بستر برگزاری (اختیاری)', 'event.location')}
          <input id="ed_loc" type="text" class="input" value="${escapeHtml(item.location || '')}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_summary', 'خلاصه‌ی کوتاه', 'event.summary')}
          <textarea id="ed_summary" rows="2" class="textarea">${escapeHtml(item.summary || '')}</textarea>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_desc', 'شرح کامل سرفصل‌ها یا جزئیات', 'event.description')}
          <textarea id="ed_desc" rows="4" class="textarea">${escapeHtml(item.description || '')}</textarea>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_reg', 'لینک ثبت‌نام یا فایل‌ها (اختیاری)', 'event.registerUrl')}
          <input id="ed_reg" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.registerUrl || '')}">
        </div>
        ${renderMediaControl({
          fieldId: 'ed_image',
          label: 'پوستر یا تصویر رویداد (اختیاری)',
          tipKey: 'event.image',
          value: item.image || '',
          prefix: 'event',
          maxDim: 1400,
        })}
      </div>
    `;
  }

  if (type === 'news') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field field--full">
          ${renderLabelWithTip('ed_title', 'تیتر خبر یا اطلاعیه', 'news.title', true)}
          <input id="ed_title" type="text" class="input" value="${escapeHtml(item.title || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_cat', 'دسته', 'news.category')}
          <select id="ed_cat" class="select">
            ${NEWS_CATEGORIES.map((c) => `<option value="${c}" ${item.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_date', 'تاریخ', 'news.date')}
          <input id="ed_date" type="text" class="input" value="${escapeHtml(item.date || '')}" placeholder="مثال: دی ۱۴۰۵">
        </div>
        <div class="field field--full">
          <div class="label-row">
            <label class="checkbox-row" ${tipAttr('news.pinned')}>
              <input id="ed_pinned" type="checkbox" ${item.pinned ? 'checked' : ''}>
              <span>نمایش به‌عنوان خبر/اطلاعیه‌ی ویژه در ابتدای لیست</span>
            </label>
            <button type="button" class="tip-badge" ${tipAttr('news.pinned')} aria-label="راهنمای خبر ویژه">؟</button>
          </div>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_summary', 'خلاصه‌ی کوتاه (روی کارت)', 'news.summary')}
          <textarea id="ed_summary" rows="2" class="textarea">${escapeHtml(item.summary || '')}</textarea>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_body', 'متن کامل خبر (در پنجره‌ی جزئیات)', 'news.body')}
          <textarea id="ed_body" rows="5" class="textarea">${escapeHtml(item.body || '')}</textarea>
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_link', 'لینک مرتبط (اختیاری)', 'news.linkUrl')}
          <input id="ed_link" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.linkUrl || '')}">
        </div>
        ${renderMediaControl({
          fieldId: 'ed_image',
          label: 'تصویر خبر (اختیاری)',
          tipKey: 'news.image',
          value: item.image || '',
          prefix: 'news',
          maxDim: 1400,
        })}
      </div>
    `;
  }

  if (type === 'people') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_name', 'نام و نام خانوادگی', 'person.name', true)}
          <input id="ed_name" type="text" class="input" value="${escapeHtml(item.name || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_role', 'سمت / مقطع', 'person.role')}
          <input id="ed_role" type="text" class="input" value="${escapeHtml(item.role || '')}" placeholder="مثال: سرپرست آزمایشگاه، دانشجوی کارشناسی ارشد">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_focus', 'حوزه‌ی تخصصی / پژوهش', 'person.focus')}
          <input id="ed_focus" type="text" class="input" value="${escapeHtml(item.focus || '')}" placeholder="مثال: طراحی مکانیک، هوش مصنوعی در بازی، گرافیک">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_email', 'ایمیل (اختیاری)', 'person.email')}
          <input id="ed_email" type="email" class="input mono" dir="ltr" value="${escapeHtml(item.email || '')}">
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_web', 'لینک وب‌سایت / گیت‌هاب / لینکدین (اختیاری)', 'person.website')}
          <input id="ed_web" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.website || '')}">
        </div>
        ${renderMediaControl({
          fieldId: 'ed_avatar',
          label: 'تصویر پرسنلی (اختیاری)',
          tipKey: 'person.avatar',
          value: item.avatar || '',
          prefix: 'avatar',
          maxDim: 512,
        })}
      </div>
    `;
  }

  if (type === 'equipment') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_name', 'نام تجهیز یا فضا', 'equip.name', true)}
          <input id="ed_name" type="text" class="input" value="${escapeHtml(item.name || '')}" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_cat', 'دسته‌بندی', 'equip.category')}
          <select id="ed_cat" class="select">
            ${EQUIPMENT_CATEGORIES.map((c) => `<option value="${c}" ${item.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_status', 'وضعیت', 'equip.status')}
          <select id="ed_status" class="select">
            ${EQUIPMENT_STATUSES.map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_specs', 'مشخصات فنی کوتاه (اختیاری)', 'equip.specs')}
          <input id="ed_specs" type="text" class="input" value="${escapeHtml(item.specs || '')}">
        </div>
        <div class="field field--full">
          ${renderLabelWithTip('ed_desc', 'توضیحات', 'equip.description')}
          <textarea id="ed_desc" rows="3" class="textarea">${escapeHtml(item.description || '')}</textarea>
        </div>
        ${renderMediaControl({
          fieldId: 'ed_image',
          label: 'تصویر تجهیز یا فضا (اختیاری)',
          tipKey: 'equip.image',
          value: item.image || '',
          prefix: 'equip',
          maxDim: 1200,
        })}
      </div>
    `;
  }

  if (type === 'socials') {
    return `
      <div class="form-grid form-grid--2">
        <div class="field">
          ${renderLabelWithTip('ed_label', 'عنوان شبکه یا کانال', 'social.label', true)}
          <input id="ed_label" type="text" class="input" value="${escapeHtml(item.label || '')}" placeholder="مثال: گیت‌هاب، تلگرام، ایتا" required>
        </div>
        <div class="field">
          ${renderLabelWithTip('ed_url', 'لینک کامل', 'social.url', true)}
          <input id="ed_url" type="url" class="input mono" dir="ltr" value="${escapeHtml(item.url || '')}" placeholder="https://..." required>
        </div>
      </div>
    `;
  }

  return '';
}

function saveEditorModal() {
  if (!state.editorContext) return;
  const { type, idx, existing } = state.editorContext;
  const val = (id) => (document.getElementById(id)?.value || '').trim();
  const checked = (id) => Boolean(document.getElementById(id)?.checked);

  let record = null;

  if (type === 'pillars') {
    if (!val('ed_title')) return showToast('لطفاً عنوان محور را وارد کنید.', 'error');
    record = { id: existing?.id || uid('pil'), title: val('ed_title'), tag: val('ed_tag'), description: val('ed_desc') };
  } else if (type === 'games') {
    if (!val('ed_title')) return showToast('لطفاً عنوان بازی یا ابزار را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('gam'),
      title: val('ed_title'),
      englishTitle: val('ed_en'),
      category: val('ed_cat') || 'game',
      status: val('ed_status') || 'در حال توسعه',
      team: val('ed_team'),
      year: val('ed_year'),
      tags: val('ed_tags')
        .split(/[,،]/)
        .map((t) => t.trim())
        .filter(Boolean),
      summary: val('ed_summary'),
      description: val('ed_desc'),
      demoUrl: val('ed_demo'),
      repoUrl: val('ed_repo'),
      image: val('ed_image'),
    };
  } else if (type === 'publications') {
    if (!val('ed_title')) return showToast('لطفاً عنوان اثر علمی را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('pub'),
      title: val('ed_title'),
      type: val('ed_type') || 'paper',
      year: val('ed_year'),
      authors: val('ed_authors'),
      venue: val('ed_venue'),
      abstract: val('ed_abstract'),
      pdfUrl: val('ed_pdf'),
      doiUrl: val('ed_doi'),
      codeUrl: val('ed_code'),
    };
  } else if (type === 'events') {
    if (!val('ed_title')) return showToast('لطفاً عنوان کارگاه یا رویداد را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('evt'),
      code: val('ed_code'),
      type: val('ed_type') || 'workshop',
      title: val('ed_title'),
      subtitle: val('ed_sub'),
      status: val('ed_status') || 'در پیش رو',
      mode: val('ed_mode') || 'حضوری',
      instructors: val('ed_inst'),
      date: val('ed_date'),
      time: val('ed_time'),
      location: val('ed_loc'),
      summary: val('ed_summary'),
      description: val('ed_desc'),
      registerUrl: val('ed_reg'),
      image: val('ed_image'),
    };
  } else if (type === 'news') {
    if (!val('ed_title')) return showToast('لطفاً تیتر خبر را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('nws'),
      title: val('ed_title'),
      category: val('ed_cat') || 'خبر',
      date: val('ed_date'),
      pinned: checked('ed_pinned'),
      summary: val('ed_summary'),
      body: val('ed_body'),
      linkUrl: val('ed_link'),
      image: val('ed_image'),
    };
  } else if (type === 'people') {
    if (!val('ed_name')) return showToast('لطفاً نام عضو را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('ppl'),
      name: val('ed_name'),
      role: val('ed_role'),
      focus: val('ed_focus'),
      email: val('ed_email'),
      website: val('ed_web'),
      avatar: val('ed_avatar'),
    };
  } else if (type === 'equipment') {
    if (!val('ed_name')) return showToast('لطفاً نام تجهیز را وارد کنید.', 'error');
    record = {
      id: existing?.id || uid('eqp'),
      name: val('ed_name'),
      category: val('ed_cat') || 'سایر',
      status: val('ed_status') || 'فعال',
      specs: val('ed_specs'),
      description: val('ed_desc'),
      image: val('ed_image'),
    };
  } else if (type === 'socials') {
    if (!val('ed_label') || !val('ed_url')) return showToast('عنوان و لینک هر دو الزامی هستند.', 'error');
    record = { id: existing?.id || uid('soc'), label: val('ed_label'), url: val('ed_url') };
  }

  const list = getCollectionArray(type);
  if (idx !== null && idx >= 0 && idx < list.length) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }

  markDirty();
  closeItemEditor();
  renderCurrentPanel();
  showToast('در پیش‌نویس ذخیره شد. برای اعمال روی سایت، دکمه‌ی «انتشار روی گیت‌هاب» را بزنید.');
}

/* ============================================================================
   پیش‌نمایش زنده، همگام‌سازی و انتشار روی گیت‌هاب
   ============================================================================ */
function openLivePreview() {
  try {
    localStorage.setItem(STORAGE_KEYS.PREVIEW_DRAFT, JSON.stringify(state.content));
    const slimPreviews = {};
    for (const [path, entry] of Object.entries(state.pendingUploads)) {
      if (entry && entry.dataUrl) slimPreviews[path] = entry.dataUrl;
    }
    localStorage.setItem(STORAGE_KEYS.PREVIEW_UPLOADS, JSON.stringify(slimPreviews));
  } catch {
    try {
      localStorage.setItem(STORAGE_KEYS.PREVIEW_DRAFT, JSON.stringify(state.content));
    } catch {}
  }
  window.open('../index.html?preview=1', '_blank', 'noopener');
}

async function checkSyncWithGitHub(silent = false) {
  if (state.mode !== 'github' || !state.client) return;
  try {
    const remote = await state.client.checkRemoteState();
    if (state.contentSha && remote.contentSha !== state.contentSha) {
      state.hasConflict = true;
      const banner = document.getElementById('conflictBanner');
      if (banner) banner.hidden = false;
      if (!silent) showToast('نسخه‌ی جدیدتری روی گیت‌هاب ثبت شده است! هشدار بالا را ببینید.', 'error');
    } else {
      state.hasConflict = false;
      const banner = document.getElementById('conflictBanner');
      if (banner) banner.hidden = true;
      if (!silent) showToast('نسخه‌ی شما با آخرین کامیت گیت‌هاب همگام است.', 'ok');
    }
  } catch (err) {
    if (!silent) showToast(err.message || 'خطا در بررسی همگام‌سازی', 'error');
  }
}

async function pullLatestFromGitHub() {
  if (state.mode !== 'github' || !state.client) return;
  if (state.dirty && !confirm('با دریافت آخرین نسخه از گیت‌هاب، تغییرات منتشرنشده‌ی فعلی شما جایگزین می‌شود. ادامه می‌دهید؟')) {
    return;
  }
  try {
    const res = await state.client.fetchContent();
    state.content = normalizeContent(res.content);
    state.remoteSnapshot = JSON.stringify(state.content);
    state.contentSha = res.contentSha;
    state.headSha = res.headSha;
    state.pendingUploads = {};
    state.dirty = false;
    state.hasConflict = false;
    clearLocalDraft();
    const banner = document.getElementById('conflictBanner');
    if (banner) banner.hidden = true;
    updateTopbarStatus();
    renderCurrentPanel();
    showToast('آخرین نسخه‌ی گیت‌هاب با موفقیت بارگذاری شد.', 'ok');
  } catch (err) {
    showToast(err.message || 'خطا در دریافت آخرین نسخه', 'error');
  }
}

async function loadCommitHistory() {
  if (state.mode !== 'github' || !state.client) return;
  state.commitsLoading = true;
  if (state.activeTab === 'history') renderCurrentPanel();
  try {
    state.commits = await state.client.fetchCommitHistory(15);
  } catch (err) {
    showToast(err.message || 'خطا در دریافت تاریخچه‌ی تغییرات', 'error');
  } finally {
    state.commitsLoading = false;
    if (state.activeTab === 'history') renderCurrentPanel();
  }
}

function openPublishModal() {
  if (state.mode !== 'github' || !state.client) {
    return showToast('برای انتشار روی گیت‌هاب باید با توکن وارد شوید.', 'error');
  }
  const pendingFiles = collectReferencedPendingFiles(state.content, state.pendingUploads);
  const summaryEl = document.getElementById('publishSummary');
  const conflictEl = document.getElementById('publishConflictBox');
  const forceBtn = document.getElementById('publishForceBtn');
  const modal = document.getElementById('publishModal');

  if (conflictEl) conflictEl.hidden = true;
  if (forceBtn) forceBtn.hidden = true;

  if (summaryEl) {
    summaryEl.innerHTML = `
      <div style="font-size:0.86rem; line-height:1.85;">
        <div><strong>مخزن مقصد:</strong> <bdi dir="ltr" class="mono">${escapeHtml(state.client.owner)}/${escapeHtml(state.client.repo)} (${escapeHtml(state.client.branch)})</bdi></div>
        <div><strong>فایل‌های این انتشار:</strong> <bdi dir="ltr" class="mono">data/content.json</bdi>${
          pendingFiles.length > 0 ? ` + <strong>${toPersianDigits(pendingFiles.length)}</strong> تصویر جدید` : ''
        }</div>
        <div style="color:var(--ink-muted); font-size:0.8rem; margin-block-start:0.35rem;">
          تمام تغییرات در قالب یک کامیت واحد ثبت می‌شوند و GitHub Pages ظرف ۱۵ تا ۳۰ ثانیه سایت را به‌روز می‌کند.
        </div>
      </div>
    `;
  }
  if (modal) modal.hidden = false;
}

function closePublishModal() {
  const modal = document.getElementById('publishModal');
  if (modal) modal.hidden = true;
}

async function executePublish(forceOverwrite = false) {
  const confirmBtn = document.getElementById('publishConfirmBtn');
  const forceBtn = document.getElementById('publishForceBtn');
  const conflictEl = document.getElementById('publishConflictBox');
  const msg = document.getElementById('commitMsgInput')?.value || '';
  const pendingFiles = collectReferencedPendingFiles(state.content, state.pendingUploads);

  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'در حال انتشار...';
  }
  if (forceBtn) forceBtn.disabled = true;

  try {
    const result = await state.client.publishAtomic({
      content: state.content,
      expectedContentSha: state.contentSha,
      pendingFiles,
      commitMessage: msg,
      forceOverwrite,
    });

    state.content = normalizeContent(result.content);
    state.remoteSnapshot = JSON.stringify(state.content);
    state.contentSha = result.contentSha;
    state.headSha = result.headSha;
    state.pendingUploads = {};
    state.dirty = false;
    state.hasConflict = false;
    clearLocalDraft();

    const banner = document.getElementById('conflictBanner');
    if (banner) banner.hidden = true;

    closePublishModal();
    updateTopbarStatus();
    renderCurrentPanel();
    loadCommitHistory();
    showToast('انتشار با موفقیت روی گیت‌هاب ثبت شد! سایت ظرف ۱۵ تا ۳۰ ثانیه به‌روز می‌شود.', 'ok');
  } catch (err) {
    if (err.isConflict) {
      state.hasConflict = true;
      const banner = document.getElementById('conflictBanner');
      if (banner) banner.hidden = false;
      if (conflictEl) {
        conflictEl.textContent =
          'تداخل هم‌زمان شناسایی شد: روی گیت‌هاب نسخه‌ی جدیدتری ثبت شده است. می‌توانید ابتدا پنجره را ببندید و آخرین نسخه را دریافت کنید، یا اگر از نسخه‌ی خود مطمئن هستید گزینه‌ی «بازنویسی آگاهانه» را بزنید.';
        conflictEl.hidden = false;
      }
      if (forceBtn) forceBtn.hidden = false;
    } else {
      showToast(err.message || 'خطا در انتشار روی گیت‌هاب', 'error');
    }
  } finally {
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'تأیید و انتشار روی گیت‌هاب';
    }
    if (forceBtn) forceBtn.disabled = false;
  }
}

/* ============================================================================
   ورود به پنل (گیت‌هاب یا حالت آزمایشی لوکال)
   ============================================================================ */
function enterWorkspace() {
  document.getElementById('authScreen').hidden = true;
  document.getElementById('adminApp').hidden = false;

  const badge = document.getElementById('repoBadge');
  const liveLink = document.getElementById('liveSiteLink');
  if (state.mode === 'github' && state.client) {
    if (badge) badge.textContent = `${state.client.owner}/${state.client.repo}`;
    if (liveLink) liveLink.href = state.client.pagesUrl;
  } else {
    if (badge) badge.textContent = 'local-demo';
    if (liveLink) liveLink.href = '../index.html';
  }

  updateTopbarStatus();
  renderCurrentPanel();
}

async function loginWithGitHub({ owner, repo, branch, token, remember }) {
  const errEl = document.getElementById('authError');
  const loginBtn = document.getElementById('loginBtn');
  if (errEl) errEl.hidden = true;
  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.textContent = 'در حال بررسی اتصال و دسترسی...';
  }

  try {
    const client = new GitHubClient({ owner, repo, branch, token });
    await client.verifyAccess();
    const fetched = await client.fetchContent();

    state.mode = 'github';
    state.client = client;
    state.content = normalizeContent(fetched.content);
    state.remoteSnapshot = JSON.stringify(state.content);
    state.contentSha = fetched.contentSha;
    state.headSha = fetched.headSha;
    state.pendingUploads = {};
    state.dirty = false;
    state.hasConflict = false;

    // بررسی وجود پیش‌نویس محلی منتشرنشده از نشست قبلی
    try {
      const savedDraft = localStorage.getItem(STORAGE_KEYS.ADMIN_DRAFT);
      if (savedDraft && savedDraft !== state.remoteSnapshot) {
        if (confirm('یک پیش‌نویس منتشرنشده از نشست قبلی روی این مرورگر پیدا شد. مایلید آن را بازیابی کنید؟')) {
          state.content = normalizeContent(JSON.parse(savedDraft));
          const savedUploads = localStorage.getItem(STORAGE_KEYS.ADMIN_UPLOADS);
          if (savedUploads) state.pendingUploads = JSON.parse(savedUploads);
          state.dirty = true;
        } else {
          clearLocalDraft();
        }
      }
    } catch {}

    saveStoredAuth({ owner, repo, branch, token }, remember);
    enterWorkspace();
    loadCommitHistory();
    showToast('اتصال به مخزن گیت‌هاب با موفقیت برقرار شد.', 'ok');
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || 'خطا در اتصال به گیت‌هاب.';
      errEl.hidden = false;
    }
  } finally {
    if (loginBtn) {
      loginBtn.disabled = false;
      loginBtn.textContent = 'ورود و اتصال به مخزن گیت‌هاب';
    }
  }
}

async function enterDemoMode() {
  try {
    const res = await fetch(`../data/content.json?v=${Date.now()}`, { cache: 'no-cache' });
    const data = res.ok ? await res.json() : createDefaultContent();
    state.mode = 'demo';
    state.client = null;
    state.content = normalizeContent(data);
    state.remoteSnapshot = JSON.stringify(state.content);
    state.pendingUploads = {};
    state.dirty = false;

    try {
      const savedDraft = localStorage.getItem(STORAGE_KEYS.ADMIN_DRAFT);
      if (savedDraft) {
        state.content = normalizeContent(JSON.parse(savedDraft));
        const savedUploads = localStorage.getItem(STORAGE_KEYS.ADMIN_UPLOADS);
        if (savedUploads) state.pendingUploads = JSON.parse(savedUploads);
        state.dirty = JSON.stringify(state.content) !== state.remoteSnapshot;
      }
    } catch {}

    enterWorkspace();
    showToast('وارد حالت آزمایشی لوکال شدید. می‌توانید ویرایش و پیش‌نمایش زنده را تست کنید.');
  } catch (err) {
    showToast('خطا در بارگذاری داده‌ی اولیه.', 'error');
  }
}

/* ============================================================================
   اتصال رویدادهای سراسری
   ============================================================================ */
function setNestedValue(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function bindEvents() {
  // فرم ورود
  document.getElementById('loginForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    loginWithGitHub({
      owner: document.getElementById('repoOwner').value,
      repo: document.getElementById('repoName').value,
      branch: document.getElementById('repoBranch').value,
      token: document.getElementById('patToken').value,
      remember: document.getElementById('rememberToken').checked,
    });
  });

  document.getElementById('demoModeBtn')?.addEventListener('click', enterDemoMode);

  // دکمه‌های نوار بالا
  document.getElementById('previewBtn')?.addEventListener('click', openLivePreview);
  document.getElementById('publishBtn')?.addEventListener('click', openPublishModal);
  document.getElementById('syncCheckBtn')?.addEventListener('click', () => checkSyncWithGitHub(false));
  document.getElementById('pullRemoteBtn')?.addEventListener('click', pullLatestFromGitHub);
  document.getElementById('dismissConflictBtn')?.addEventListener('click', () => {
    document.getElementById('conflictBanner').hidden = true;
  });

  document.getElementById('adminThemeToggle')?.addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, isDark ? 'dark' : 'light');
    } catch {}
  });

  document.getElementById('logoutBtn')?.addEventListener('click', () => {
    if (state.dirty && !confirm('تغییرات منتشرنشده دارید. مایلید از پنل خارج شوید؟')) return;
    clearStoredAuth();
    state.mode = null;
    state.client = null;
    document.getElementById('adminApp').hidden = true;
    document.getElementById('authScreen').hidden = false;
    document.getElementById('patToken').value = '';
  });

  // مودال‌ها
  document.getElementById('editorModalSave')?.addEventListener('click', saveEditorModal);
  document.getElementById('publishConfirmBtn')?.addEventListener('click', () => executePublish(false));
  document.getElementById('publishForceBtn')?.addEventListener('click', () => executePublish(true));

  // تفویض کلیک‌ها
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-editor]')) {
      closeItemEditor();
      return;
    }
    if (e.target.closest('[data-close-publish]')) {
      closePublishModal();
      return;
    }

    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      state.activeTab = tabBtn.dataset.tab;
      renderCurrentPanel();
      if (state.activeTab === 'history' && state.mode === 'github') {
        loadCommitHistory();
      }
      return;
    }

    const jumpBtn = e.target.closest('[data-jump-tab]');
    if (jumpBtn) {
      state.activeTab = jumpBtn.dataset.jumpTab;
      renderCurrentPanel();
      return;
    }

    const subtab = e.target.closest('[data-people-subtab]');
    if (subtab) {
      state.peopleSubTab = subtab.dataset.peopleSubtab;
      renderCurrentPanel();
      return;
    }

    const addBtn = e.target.closest('[data-add-item]');
    if (addBtn) {
      openItemEditor(addBtn.dataset.addItem, null);
      return;
    }

    const editBtn = e.target.closest('[data-edit-item]');
    if (editBtn) {
      openItemEditor(editBtn.dataset.editItem, Number(editBtn.dataset.idx));
      return;
    }

    const delBtn = e.target.closest('[data-del-item]');
    if (delBtn) {
      const type = delBtn.dataset.delItem;
      const idx = Number(delBtn.dataset.idx);
      if (!confirm('این مورد از پیش‌نویس حذف شود؟')) return;
      const list = getCollectionArray(type);
      list.splice(idx, 1);
      markDirty();
      renderCurrentPanel();
      return;
    }

    const moveBtn = e.target.closest('[data-move]');
    if (moveBtn) {
      const type = moveBtn.dataset.move;
      const idx = Number(moveBtn.dataset.idx);
      const dir = Number(moveBtn.dataset.dir);
      const list = getCollectionArray(type);
      const target = idx + dir;
      if (target < 0 || target >= list.length) return;
      [list[idx], list[target]] = [list[target], list[idx]];
      markDirty();
      renderCurrentPanel();
      return;
    }

    const clearMedia = e.target.closest('[data-clear-media]');
    if (clearMedia) {
      const id = clearMedia.dataset.clearMedia;
      const input = document.getElementById(id);
      if (input) {
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const thumb = document.getElementById(`${id}_thumb`);
      if (thumb) thumb.textContent = 'بدون تصویر';
      return;
    }

    if (e.target.closest('#refreshHistoryBtn')) {
      loadCommitHistory();
      checkSyncWithGitHub(true);
      return;
    }

    if (e.target.closest('#exportJsonBtn')) {
      const blob = new Blob([JSON.stringify(state.content, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gamelab-content-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('فایل پشتیبان JSON دانلود شد.', 'ok');
      return;
    }

    if (e.target.closest('#resetDraftBtn')) {
      if (!confirm('تمام تغییرات منتشرنشده‌ی فعلی پاک و به آخرین نسخه‌ی منتشرشده بازگردانده شوند؟')) return;
      state.content = normalizeContent(JSON.parse(state.remoteSnapshot || '{}'));
      state.pendingUploads = {};
      state.dirty = false;
      clearLocalDraft();
      updateTopbarStatus();
      renderCurrentPanel();
      showToast('پیش‌نویس به آخرین نسخه‌ی منتشرشده بازگشت.');
    }
  });

  // همگام‌سازی خودکار فیلدهای مستقیم (settings، overview، contact)
  document.addEventListener('input', (e) => {
    const bindPath = e.target.dataset?.bind;
    if (bindPath) {
      setNestedValue(state.content, bindPath, e.target.value);
      markDirty();
      return;
    }

    // فیلدهای تصویر متصل به تنظیمات مستقیم (لوگو و بنر هیرو)
    if (e.target.id === 'st_logo') {
      state.content.site.logo = e.target.value.trim();
      markDirty();
    } else if (e.target.id === 'ov_heroImg') {
      state.content.overview.heroImage = e.target.value.trim();
      markDirty();
    }

    // به‌روزرسانی زنده‌ی پیش‌نمایش بندانگشتی هنگام تغییر دستی لینک تصویر
    const mediaBox = e.target.closest('[data-media-box]');
    if (mediaBox && e.target.type === 'text') {
      const thumb = document.getElementById(`${e.target.id}_thumb`);
      if (thumb) {
        const src = resolveAssetUrl(e.target.value.trim(), { fromAdmin: true, pendingUploads: state.pendingUploads });
        thumb.innerHTML = src ? `<img src="${escapeHtml(src)}" alt="پیش‌نمایش">` : 'بدون تصویر';
      }
    }
  });

  document.addEventListener('change', (e) => {
    // تغییر نمایش/مخفی بخش‌ها
    const secKey = e.target.dataset?.sectionToggle;
    if (secKey) {
      state.content.sections[secKey] = e.target.checked;
      markDirty();
      return;
    }

    const boolPath = e.target.dataset?.bindBool;
    if (boolPath) {
      setNestedValue(state.content, boolPath, e.target.checked);
      markDirty();
      return;
    }

    // آپلود فایل تصویر
    if (e.target.matches('[data-upload-target]')) {
      handleImageInputChange(e.target);
      return;
    }

    // بارگذاری فایل پشتیبان JSON
    if (e.target.id === 'importJsonInput') {
      const file = e.target.files?.[0];
      if (!file) return;
      file.text().then((txt) => {
        try {
          const parsed = JSON.parse(txt);
          state.content = normalizeContent(parsed);
          markDirty();
          renderCurrentPanel();
          showToast('فایل پشتیبان با موفقیت در پیش‌نویس بارگذاری شد.', 'ok');
        } catch {
          showToast('فایل انتخاب‌شده JSON معتبر نیست.', 'error');
        }
      });
      e.target.value = '';
    }
  });

  // کلید Escape برای بستن مودال‌ها
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeItemEditor();
      closePublishModal();
    }
  });

  // هشدار قبل از بستن تب هنگام وجود تغییرات منتشرنشده
  window.addEventListener('beforeunload', (e) => {
    if (state.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function init() {
  initTooltipSystem();
  bindEvents();

  const detected = detectRepoFromLocation();
  const stored = getStoredAuth();

  document.getElementById('repoOwner').value = stored?.owner || detected.owner;
  document.getElementById('repoName').value = stored?.repo || detected.repo;
  document.getElementById('repoBranch').value = stored?.branch || detected.branch;

  if (stored?.token) {
    document.getElementById('patToken').value = stored.token;
    document.getElementById('rememberToken').checked = Boolean(stored.remember);
    loginWithGitHub(stored);
  }
}

init();
