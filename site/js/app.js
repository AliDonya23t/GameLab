import { STORAGE_KEYS, normalizeContent } from './schema.js';
import {
  renderHeaderAndFooter,
  renderOverview,
  renderGames,
  renderPublications,
  renderEvents,
  renderNews,
  renderPeople,
  renderEquipment,
  renderContact,
  buildModalContent,
} from './render.js';

const state = {
  content: null,
  pendingUploads: {},
  isPreview: false,
  gameFilter: 'all',
  pubFilter: 'all',
  eventFilter: 'all',
  peopleGroup: 'resident',
};

let toastTimer = null;

function showToast(message) {
  const el = document.getElementById('siteToast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3200);
}

async function loadData() {
  const params = new URLSearchParams(window.location.search);
  const previewRequested = params.get('preview') === '1';

  if (previewRequested) {
    try {
      const rawDraft = localStorage.getItem(STORAGE_KEYS.PREVIEW_DRAFT);
      const rawUploads = localStorage.getItem(STORAGE_KEYS.PREVIEW_UPLOADS);
      if (rawDraft) {
        state.isPreview = true;
        state.content = normalizeContent(JSON.parse(rawDraft));
        state.pendingUploads = rawUploads ? JSON.parse(rawUploads) : {};
        const banner = document.getElementById('previewBanner');
        if (banner) banner.hidden = false;
        return;
      }
    } catch (err) {
      console.warn('خطا در خواندن پیش‌نویس محلی:', err);
    }
  }

  const cacheBust = Math.floor(Date.now() / 30000);
  const res = await fetch(`./data/content.json?v=${cacheBust}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  state.content = normalizeContent(json);
  state.pendingUploads = {};
}

function renderAll() {
  if (!state.content) return;
  renderHeaderAndFooter(state.content, state.pendingUploads);
  renderOverview(state.content, state.pendingUploads);
  renderGames(state.content, state, state.pendingUploads);
  renderPublications(state.content, state);
  renderEvents(state.content, state, state.pendingUploads);
  renderNews(state.content, state.pendingUploads);
  renderPeople(state.content, state, state.pendingUploads);
  renderEquipment(state.content, state.pendingUploads);
  renderContact(state.content);
  bindDynamicEvents();
  setupScrollSpy();
}

function openModal(type, itemId) {
  if (!state.content) return;
  const collections = {
    game: state.content.games,
    publication: state.content.publications,
    event: state.content.events,
    news: state.content.news,
  };
  const item = (collections[type] || []).find((x) => x.id === itemId);
  const built = buildModalContent(type, item, state.pendingUploads);
  if (!built) return;

  const modal = document.getElementById('detailModal');
  const metaEl = document.getElementById('modalMeta');
  const bodyEl = document.getElementById('modalBody');
  const panel = modal?.querySelector('.modal__panel');

  if (!modal || !metaEl || !bodyEl) return;
  metaEl.innerHTML = built.meta;
  bodyEl.innerHTML = built.body;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  if (panel) panel.focus();
}

function closeModal() {
  const modal = document.getElementById('detailModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
}

function bindDynamicEvents() {
  // فرم پوسته تماس (آماده برای اتصال به بک‌اند در نسخه‌ی اصلی آینده)
  const form = document.getElementById('contactShellForm');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const feedback = document.getElementById('contactShellFeedback');
      const notice =
        state.content?.contact?.formNotice ||
        'فرم ارسال آنلاین پیام در نسخه‌ی بعدی سامانه فعال می‌شود.';
      if (feedback) feedback.textContent = notice;
      showToast('این فرم پوسته‌ی نمایشی برای نسخه‌ی بعدی است.');
    });
  }
}

let scrollSpyCleanup = null;

function setupScrollSpy() {
  if (scrollSpyCleanup) scrollSpyCleanup();

  const sections = Array.from(document.querySelectorAll('main section[data-section]')).filter(
    (sec) => !sec.hidden
  );
  const allLinks = Array.from(document.querySelectorAll('[data-nav-target]'));

  const setActive = (id) => {
    allLinks.forEach((link) => {
      link.classList.toggle('is-active', link.dataset.navTarget === id);
    });
  };

  const onScroll = () => {
    const pos = window.scrollY + 130;
    let current = sections[0]?.id || '';
    for (const sec of sections) {
      if (sec.offsetTop <= pos) current = sec.id;
    }
    if (current) setActive(current);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  scrollSpyCleanup = () => window.removeEventListener('scroll', onScroll);
}

function bindGlobalInteractions() {
  // سوییچ حالت شب و روز
  const themeBtn = document.getElementById('themeToggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const isDark = document.documentElement.classList.toggle('dark');
      try {
        localStorage.setItem(STORAGE_KEYS.THEME, isDark ? 'dark' : 'light');
      } catch {}
    });
  }

  // منوی موبایل
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const mobileDrawer = document.getElementById('mobileDrawer');
  if (mobileBtn && mobileDrawer) {
    mobileBtn.addEventListener('click', () => {
      const open = mobileDrawer.hidden;
      mobileDrawer.hidden = !open;
      mobileBtn.setAttribute('aria-expanded', String(open));
    });

    mobileDrawer.addEventListener('click', (e) => {
      if (e.target.closest('a')) {
        mobileDrawer.hidden = true;
        mobileBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // دکمه بازخوانی پیش‌نمایش
  const reloadPreview = document.getElementById('previewReloadBtn');
  if (reloadPreview) {
    reloadPreview.addEventListener('click', async () => {
      await loadData();
      renderAll();
      showToast('پیش‌نمایش با آخرین تغییرات پیش‌نویس به‌روز شد.');
    });
  }

  // تفویض رویدادها برای فیلترها، تب‌ها، مودال و کپی
  document.addEventListener('click', (e) => {
    const closeTrigger = e.target.closest('[data-modal-close]');
    if (closeTrigger) {
      closeModal();
      return;
    }

    const gameFilter = e.target.closest('[data-game-filter]');
    if (gameFilter) {
      state.gameFilter = gameFilter.dataset.gameFilter;
      renderGames(state.content, state, state.pendingUploads);
      return;
    }

    const pubFilter = e.target.closest('[data-pub-filter]');
    if (pubFilter) {
      state.pubFilter = pubFilter.dataset.pubFilter;
      renderPublications(state.content, state);
      return;
    }

    const eventFilter = e.target.closest('[data-event-filter]');
    if (eventFilter) {
      state.eventFilter = eventFilter.dataset.eventFilter;
      renderEvents(state.content, state, state.pendingUploads);
      return;
    }

    const peopleTab = e.target.closest('[data-people-group]');
    if (peopleTab) {
      state.peopleGroup = peopleTab.dataset.peopleGroup;
      renderPeople(state.content, state, state.pendingUploads);
      return;
    }

    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      const txt = copyBtn.dataset.copyText;
      if (navigator.clipboard && txt) {
        navigator.clipboard.writeText(txt).then(() => showToast('ایمیل در حافظه کپی شد.'));
      }
      return;
    }

    // اگر روی لینک داخل کارت کلیک شده، مودال باز نشود
    if (e.target.closest('a')) return;

    const modalTrigger = e.target.closest('[data-open-modal]');
    if (modalTrigger) {
      openModal(modalTrigger.dataset.openModal, modalTrigger.dataset.itemId);
    }
  });

  // کلیدهای صفحه‌کلید (Escape برای بستن مودال، Enter روی کارت‌ها)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      return;
    }
    if (e.key === 'Enter' && document.activeElement?.matches('[data-open-modal]')) {
      e.preventDefault();
      openModal(
        document.activeElement.dataset.openModal,
        document.activeElement.dataset.itemId
      );
    }
  });
}

async function init() {
  bindGlobalInteractions();
  try {
    await loadData();
    renderAll();
  } catch (err) {
    console.error('خطا در بارگذاری سایت:', err);
    const errEl = document.getElementById('loadError');
    if (errEl) errEl.hidden = false;
  }
}

init();
